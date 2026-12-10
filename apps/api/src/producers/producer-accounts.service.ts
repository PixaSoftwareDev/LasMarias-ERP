import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type {
  ProducerAccountDetail,
  ProducerBalance,
  ProducerPayment,
  ProducerReceptionLine,
  RegisterProducerPaymentInput,
  UpdateProducerPaymentInput,
} from '@lasmarias/shared-schemas';
import { ProducerEntity } from './producer.entity';
import { ProducerPaymentEntity } from './producer-payment.entity';
import { MilkReceptionEntity } from '../milk-receptions/milk-reception.entity';
import { CashMovementEntity } from '../finance/cash-movement.entity';
import { receptionCharges } from './producer-accounts.helpers';
import { mesDe } from '../milk-receptions/milk-prices.service';
import { lockRow } from '../common/locks';
import type { EntityManager } from 'typeorm';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Cuentas por pagar a tambos. El "debe" se deriva de las recepciones aceptadas
// (litros × precio congelado en el lote); los pagos lo bajan. CLAUDE.md §4 (liquidación simple).
@Injectable()
export class ProducerAccountsService {
  constructor(
    @InjectRepository(ProducerEntity)
    private readonly producers: Repository<ProducerEntity>,
    @InjectRepository(ProducerPaymentEntity)
    private readonly payments: Repository<ProducerPaymentEntity>,
    @InjectRepository(MilkReceptionEntity)
    private readonly receptions: Repository<MilkReceptionEntity>,
    private readonly dataSource: DataSource,
  ) {}

  // Cargos de una recepción, POR TAMBO (delega en la función pura testeada).
  private receptionCharges(r: MilkReceptionEntity) {
    return receptionCharges({
      producerId: r.producerId,
      liters: Number(r.liters),
      batchUnitCost: r.batch?.unitCost != null ? Number(r.batch.unitCost) : null,
      lines: r.lines,
    });
  }

  async listBalances(): Promise<ProducerBalance[]> {
    const producers = await this.producers.find({ where: { isActive: true }, order: { name: 'ASC' } });
    const receptions = await this.receptions.find({ where: { status: 'aceptada' }, relations: { batch: true } });
    const payments = await this.payments.find();

    const chargeBy = new Map<string, number>();
    for (const r of receptions) {
      for (const c of this.receptionCharges(r)) {
        chargeBy.set(c.producerId, (chargeBy.get(c.producerId) ?? 0) + c.amount);
      }
    }
    const paidBy = new Map<string, number>();
    for (const p of payments) {
      paidBy.set(p.producerId, (paidBy.get(p.producerId) ?? 0) + Number(p.amount));
    }

    return producers.map((p) => {
      const totalReceived = round2(chargeBy.get(p.id) ?? 0);
      const totalPaid = round2(paidBy.get(p.id) ?? 0);
      return {
        producerId: p.id,
        producerName: p.name,
        totalReceived,
        totalPaid,
        balance: round2(totalReceived - totalPaid),
      };
    });
  }

  // Detalle: saldo acumulado total + recepciones y pagos del mes (YYYY-MM) si se filtra.
  async getDetail(producerId: string, month?: string): Promise<ProducerAccountDetail> {
    const producer = await this.producers.findOne({ where: { id: producerId } });
    if (!producer) throw new NotFoundException('Tambo no encontrado');

    // Traemos TODAS las recepciones aceptadas: con multi-tambo, este productor puede
    // figurar como una línea de una descarga cuyo tambo "primario" es otro.
    const allReceptions = await this.receptions.find({
      where: { status: 'aceptada' },
      relations: { batch: true },
      order: { receivedAt: 'DESC' },
    });
    const allPayments = await this.payments.find({ where: { producerId }, order: { occurredAt: 'DESC' } });

    // La leche se corta por mes en hora argentina (igual que el precio por mes). Los pagos
    // guardan el día elegido como medianoche UTC: su mes es el de ese día, sin correr la hora.
    const recepcionEnMes = (d: Date) => !month || mesDe(d) === month;
    const pagoEnMes = (d: Date) => !month || d.toISOString().slice(0, 7) === month;

    // Cargos de ESTE productor a lo largo de todas las descargas (una fila por línea suya).
    let totalCharge = 0;
    const receptions: ProducerReceptionLine[] = [];
    for (const r of allReceptions) {
      for (const c of this.receptionCharges(r)) {
        if (c.producerId !== producerId) continue;
        totalCharge += c.amount;
        if (recepcionEnMes(r.receivedAt)) {
          receptions.push({
            receptionId: r.id,
            code: r.code,
            receivedAt: r.receivedAt.toISOString(),
            liters: c.liters,
            pricePerLiter: c.price,
            amount: round2(c.amount),
            ...(c.priceManual ? { priceManual: true } : {}),
          });
        }
      }
    }
    const totalPaid = allPayments.reduce((a, p) => a + Number(p.amount), 0);
    const balance = round2(totalCharge - totalPaid);

    const payments = allPayments.filter((p) => pagoEnMes(p.occurredAt)).map((p) => this.toPaymentDto(p));

    return { producerId, producerName: producer.name, balance, receptions, payments };
  }

  // Registra un pago al tambo: baja el saldo + egreso de caja (espejo del cobro de cliente).
  async registerPayment(input: RegisterProducerPaymentInput, userId: string): Promise<ProducerPayment> {
    const producer = await this.producers.findOne({ where: { id: input.producerId } });
    if (!producer) throw new NotFoundException('Tambo no encontrado');
    const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
    return this.dataSource.transaction(async (manager) => {
      const payment = await manager.getRepository(ProducerPaymentEntity).save(
        manager.getRepository(ProducerPaymentEntity).create({
          producerId: input.producerId,
          amount: String(input.amount),
          occurredAt,
          method: input.method ?? null,
          notes: input.notes ?? null,
          createdById: userId,
        }),
      );
      await manager.getRepository(CashMovementEntity).save(
        manager.getRepository(CashMovementEntity).create({
          kind: 'expense',
          amount: String(input.amount),
          category: 'pago_tambo',
          occurredAt,
          referenceType: 'producer_payment',
          referenceId: payment.id,
          notes: ProducerAccountsService.notaDeCaja(producer.name, input.method ?? null),
          createdById: userId,
        }),
      );
      return this.toPaymentDto(payment);
    });
  }

  // El egreso de caja que se creó junto con el pago (su espejo).
  // Se bloquea: una conciliación simultánea espera, y acá se ve su resultado real.
  private async espejoDeCaja(manager: EntityManager, paymentId: string): Promise<CashMovementEntity | null> {
    await manager.query(
      `SELECT id FROM cash_movements WHERE reference_type = 'producer_payment' AND reference_id = $1 FOR UPDATE`,
      [paymentId],
    );
    return manager
      .getRepository(CashMovementEntity)
      .findOne({ where: { referenceType: 'producer_payment', referenceId: paymentId } });
  }

  private static notaDeCaja(producerName: string, method: string | null): string {
    return `Pago a ${producerName}${method ? ` (${method})` : ''}`;
  }

  private static assertSinConciliar(espejo: CashMovementEntity | null) {
    if (espejo?.reconciled) {
      throw new BadRequestException(
        'Este pago ya está conciliado con el banco. Quitá la conciliación antes de cambiarlo.',
      );
    }
  }

  // Corrige un pago mal cargado (otro tambo, importe, fecha o método). El egreso de caja
  // espejo queda siempre igual al pago; su cuenta y su conciliación no se tocan.
  async updatePayment(id: string, input: UpdateProducerPaymentInput): Promise<ProducerPayment> {
    return this.dataSource.transaction(async (manager) => {
      await lockRow(manager, 'producer_payments', id);
      const repo = manager.getRepository(ProducerPaymentEntity);
      const payment = await repo.findOne({ where: { id } });
      if (!payment) throw new NotFoundException('Pago no encontrado');
      const espejo = await this.espejoDeCaja(manager, id);
      ProducerAccountsService.assertSinConciliar(espejo);

      const producerId = input.producerId ?? payment.producerId;
      const producer = await manager.getRepository(ProducerEntity).findOne({ where: { id: producerId } });
      if (!producer) throw new NotFoundException('Tambo no encontrado');

      payment.producerId = producerId;
      if (input.amount !== undefined) payment.amount = String(input.amount);
      if (input.occurredAt !== undefined) payment.occurredAt = new Date(input.occurredAt);
      if (input.method !== undefined) payment.method = input.method || null;
      if (input.notes !== undefined) payment.notes = input.notes || null;
      const saved = await repo.save(payment);

      const cashRepo = manager.getRepository(CashMovementEntity);
      const caja =
        espejo ??
        cashRepo.create({
          kind: 'expense',
          category: 'pago_tambo',
          referenceType: 'producer_payment',
          referenceId: saved.id,
          createdById: saved.createdById,
        });
      caja.amount = saved.amount;
      caja.occurredAt = saved.occurredAt;
      caja.notes = ProducerAccountsService.notaDeCaja(producer.name, saved.method);
      await cashRepo.save(caja);
      return this.toPaymentDto(saved);
    });
  }

  // Borra un pago mal cargado, como si nunca se hubiera registrado: se va también su egreso de caja.
  async deletePayment(id: string): Promise<{ deleted: true }> {
    return this.dataSource.transaction(async (manager) => {
      await lockRow(manager, 'producer_payments', id);
      const repo = manager.getRepository(ProducerPaymentEntity);
      const payment = await repo.findOne({ where: { id } });
      if (!payment) throw new NotFoundException('Pago no encontrado');
      const espejo = await this.espejoDeCaja(manager, id);
      ProducerAccountsService.assertSinConciliar(espejo);
      if (espejo) await manager.getRepository(CashMovementEntity).remove(espejo);
      await repo.remove(payment);
      return { deleted: true };
    });
  }

  private toPaymentDto(p: ProducerPaymentEntity): ProducerPayment {
    return {
      id: p.id,
      producerId: p.producerId,
      amount: Number(p.amount),
      occurredAt: p.occurredAt.toISOString(),
      method: p.method,
      notes: p.notes,
    };
  }
}
