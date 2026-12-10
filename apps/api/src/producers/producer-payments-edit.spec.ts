import { ProducerAccountsService } from './producer-accounts.service';

// Corregir o borrar un pago a tambo mal cargado (pedido del dueño, 10/12/2026).
// Caso real: el 9/12 se cargaron en BUCHER PEDRO dos pagos que eran de SANTOS
// ($3.739.441,20 y $3.800.110,60). Borrarlos sube el saldo de Pedro exactamente eso:
//   14.693.038,61 + 3.739.441,20 + 3.800.110,60 = 22.232.590,41
// Cada pago tiene un egreso de caja espejo que tiene que quedar siempre igual al pago.

jest.mock('./producer.entity', () => ({ ProducerEntity: { name: 'ProducerEntity' } }));
jest.mock('./producer-payment.entity', () => ({ ProducerPaymentEntity: { name: 'ProducerPaymentEntity' } }));
jest.mock('../milk-receptions/milk-reception.entity', () => ({ MilkReceptionEntity: { name: 'MilkReceptionEntity' } }));
jest.mock('../finance/cash-movement.entity', () => ({ CashMovementEntity: { name: 'CashMovementEntity' } }));
jest.mock('../batches/batch.entity', () => ({ BatchEntity: { name: 'BatchEntity' } }));
jest.mock('./producer-month-price.entity', () => ({ ProducerMonthPriceEntity: { name: 'ProducerMonthPriceEntity' } }));

const PEDRO = { id: 'pedro', name: 'BUCHER PEDRO (18)', isActive: true };
const SANTOS = { id: 'santos', name: 'SANTOS (16)', isActive: true };

function makeService(opts: { payments: any[]; cash: any[]; receptions?: any[] }) {
  const payments = opts.payments;
  const cash = opts.cash;
  const receptions = opts.receptions ?? [];

  const producerRepo = {
    findOne: jest.fn(({ where: { id } }: any) => Promise.resolve([PEDRO, SANTOS].find((p) => p.id === id) ?? null)),
    find: jest.fn(() => Promise.resolve([PEDRO, SANTOS])),
  };
  const paymentRepo = {
    findOne: jest.fn(({ where: { id } }: any) => Promise.resolve(payments.find((p) => p.id === id) ?? null)),
    find: jest.fn((q: any) =>
      Promise.resolve(q?.where?.producerId ? payments.filter((p) => p.producerId === q.where.producerId) : payments),
    ),
    save: jest.fn((p: any) => Promise.resolve(p)),
    remove: jest.fn((p: any) => {
      payments.splice(payments.indexOf(p), 1);
      return Promise.resolve(p);
    }),
  };
  const cashRepo = {
    findOne: jest.fn(({ where: { referenceId } }: any) =>
      Promise.resolve(cash.find((c) => c.referenceType === 'producer_payment' && c.referenceId === referenceId) ?? null),
    ),
    create: jest.fn((c: any) => ({ ...c })),
    save: jest.fn((c: any) => {
      if (!cash.includes(c)) cash.push(c);
      return Promise.resolve(c);
    }),
    remove: jest.fn((c: any) => {
      cash.splice(cash.indexOf(c), 1);
      return Promise.resolve(c);
    }),
  };
  const receptionRepo = { find: jest.fn(() => Promise.resolve(receptions)) };

  const manager = {
    query: jest.fn().mockResolvedValue([]),
    getRepository: jest.fn((entity: any) => {
      const name = entity?.name ?? '';
      if (name === 'ProducerEntity') return producerRepo;
      if (name === 'ProducerPaymentEntity') return paymentRepo;
      if (name === 'CashMovementEntity') return cashRepo;
      throw new Error(`repo no mockeado: ${name}`);
    }),
  };
  const dataSource = { transaction: jest.fn((cb: any) => cb(manager)) };
  const service = new ProducerAccountsService(producerRepo as any, paymentRepo as any, receptionRepo as any, dataSource as any);
  return { service, payments, cash, manager };
}

const pago = (id: string, producerId: string, amount: string, day: string, method: string | null = 'E-CHEQ') => ({
  id,
  producerId,
  amount,
  occurredAt: new Date(`${day}T00:00:00.000Z`),
  method,
  notes: null,
  createdById: 'user-1',
});
const espejo = (paymentId: string, amount: string, day: string, nota: string, extra: any = {}) => ({
  id: `caja-${paymentId}`,
  kind: 'expense',
  category: 'pago_tambo',
  amount,
  occurredAt: new Date(`${day}T00:00:00.000Z`),
  referenceType: 'producer_payment',
  referenceId: paymentId,
  notes: nota,
  accountId: null,
  reconciled: false,
  ...extra,
});

// Leche de Pedro: 100.000 L × 849,6776751 no hace falta; alcanza un cargo que deje el saldo real.
// Cargos = pagado (70.274.728,90) + saldo (14.693.038,61) = 84.967.767,51 → 1 L a ese precio.
const LECHE_PEDRO = [
  {
    id: 'rec-1',
    code: 'LM-LC-X',
    status: 'aceptada',
    receivedAt: new Date('2026-12-04T13:00:00Z'),
    producerId: 'pedro',
    liters: '1',
    lines: [{ producerId: 'pedro', liters: 1, pricePerLiter: 84967767.51 }],
  },
];

function fixtureReal() {
  return {
    payments: [
      pago('resto', 'pedro', '62735177.10', '2026-11-20'),
      pago('mal-1', 'pedro', '3739441.20', '2026-11-27'),
      pago('mal-2', 'pedro', '3800110.60', '2026-12-04'),
    ],
    cash: [
      espejo('resto', '62735177.10', '2026-11-20', 'Pago a BUCHER PEDRO (18) (E-CHEQ)'),
      espejo('mal-1', '3739441.20', '2026-11-27', 'Pago a BUCHER PEDRO (18) (E-CHEQ)'),
      espejo('mal-2', '3800110.60', '2026-12-04', 'Pago a BUCHER PEDRO (18) (E-CHEQ)'),
    ],
    receptions: LECHE_PEDRO,
  };
}

describe('ProducerAccountsService.deletePayment', () => {
  it('borra el pago y su egreso de caja; el saldo del tambo sube exactamente ese importe', async () => {
    const { service, payments, cash } = makeService(fixtureReal());
    expect((await service.getDetail('pedro')).balance).toBe(14693038.61);

    await expect(service.deletePayment('mal-1')).resolves.toEqual({ deleted: true });
    await service.deletePayment('mal-2');

    expect(payments.map((p) => p.id)).toEqual(['resto']);
    expect(cash.map((c) => c.referenceId)).toEqual(['resto']);
    expect((await service.getDetail('pedro')).balance).toBe(22232590.41);
  });

  it('un pago que no existe: avisa y no borra nada', async () => {
    const { service, payments, cash } = makeService(fixtureReal());
    await expect(service.deletePayment('no-existe')).rejects.toThrow(/Pago no encontrado/);
    expect(payments).toHaveLength(3);
    expect(cash).toHaveLength(3);
  });

  it('si el egreso ya está conciliado con el banco, no deja borrar ni editar', async () => {
    const fx = fixtureReal();
    fx.cash[1] = espejo('mal-1', '3739441.20', '2026-11-27', 'Pago a BUCHER PEDRO (18) (E-CHEQ)', { reconciled: true, accountId: 'banco' });
    const { service, payments, cash } = makeService(fx);

    await expect(service.deletePayment('mal-1')).rejects.toThrow(/conciliado/);
    await expect(service.updatePayment('mal-1', { amount: 1 })).rejects.toThrow(/conciliado/);
    expect(payments).toHaveLength(3);
    expect(cash[1].amount).toBe('3739441.20');
  });

  it('bloquea el pago antes de leerlo (dos borrados a la vez no se pisan)', async () => {
    const { service, manager } = makeService(fixtureReal());
    await service.deletePayment('mal-1');
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('FROM producer_payments'), ['mal-1']);
  });
});

describe('ProducerAccountsService.updatePayment', () => {
  it('cambiar de tambo: sale de uno, entra al otro, y la caja dice el tambo nuevo', async () => {
    const { service, payments, cash } = makeService(fixtureReal());

    const dto = await service.updatePayment('mal-1', { producerId: 'santos' });

    expect(dto.producerId).toBe('santos');
    expect(payments.find((p) => p.id === 'mal-1')!.producerId).toBe('santos');
    // Pedro: 14.693.038,61 + 3.739.441,20 = 18.432.479,81. Santos queda con 3.739.441,20 a favor.
    expect((await service.getDetail('pedro')).balance).toBe(18432479.81);
    expect((await service.getDetail('santos')).balance).toBe(-3739441.2);
    const caja = cash.find((c) => c.referenceId === 'mal-1')!;
    expect(caja.notes).toBe('Pago a SANTOS (16) (E-CHEQ)');
    expect(caja.amount).toBe('3739441.20');
  });

  it('corregir importe, fecha y método: el egreso de caja queda igual al pago, sin tocar cuenta ni conciliación', async () => {
    const fx = fixtureReal();
    fx.cash[1] = espejo('mal-1', '3739441.20', '2026-11-27', 'Pago a BUCHER PEDRO (18) (E-CHEQ)', { accountId: 'banco' });
    const { service, cash } = makeService(fx);

    const dto = await service.updatePayment('mal-1', {
      amount: 4464810.06,
      occurredAt: '2026-11-28T00:00:00.000Z',
      method: 'Transferencia',
    });

    expect(dto).toMatchObject({ amount: 4464810.06, occurredAt: '2026-11-28T00:00:00.000Z', method: 'Transferencia' });
    expect(cash[1]).toMatchObject({
      amount: '4464810.06',
      occurredAt: new Date('2026-11-28T00:00:00.000Z'),
      notes: 'Pago a BUCHER PEDRO (18) (Transferencia)',
      accountId: 'banco',
      reconciled: false,
    });
    expect(cash).toHaveLength(3); // no se duplica el egreso
  });

  it('tambo que no existe: avisa y no cambia nada', async () => {
    const { service, payments } = makeService(fixtureReal());
    await expect(service.updatePayment('mal-1', { producerId: 'nadie' })).rejects.toThrow(/Tambo no encontrado/);
    expect(payments.find((p) => p.id === 'mal-1')!.producerId).toBe('pedro');
  });

  it('si el pago no tenía egreso de caja, lo crea', async () => {
    const fx = fixtureReal();
    fx.cash.splice(1, 1);
    const { service, cash } = makeService(fx);

    await service.updatePayment('mal-1', { method: 'EFECTIVO' });

    expect(cash.find((c) => c.referenceId === 'mal-1')).toMatchObject({
      kind: 'expense',
      category: 'pago_tambo',
      amount: '3739441.20',
      notes: 'Pago a BUCHER PEDRO (18) (EFECTIVO)',
    });
  });
});

describe('ProducerAccountsService.getDetail — corte por mes', () => {
  it('el pago se muestra en el mes del día elegido y la leche en el mes de Argentina', async () => {
    const { service } = makeService({
      payments: [pago('p-dic', 'pedro', '100.00', '2026-12-01'), pago('p-nov', 'pedro', '50.00', '2026-11-30')],
      cash: [],
      receptions: [
        // 30/11 22:00 en Argentina = 01/12 01:00 UTC → es leche de NOVIEMBRE.
        { id: 'r-nov', code: 'A', status: 'aceptada', receivedAt: new Date('2026-12-01T01:00:00Z'), producerId: 'pedro', liters: '10', lines: [{ producerId: 'pedro', liters: 10, pricePerLiter: 5, priceManual: true }] },
        { id: 'r-dic', code: 'B', status: 'aceptada', receivedAt: new Date('2026-12-01T13:00:00Z'), producerId: 'pedro', liters: '10', lines: [{ producerId: 'pedro', liters: 10, pricePerLiter: 5 }] },
      ],
    });

    const dic = await service.getDetail('pedro', '2026-12');
    expect(dic.payments.map((p) => p.id)).toEqual(['p-dic']);
    expect(dic.receptions.map((r) => r.code)).toEqual(['B']);
    expect(dic.receptions[0]!.priceManual).toBeUndefined();

    const nov = await service.getDetail('pedro', '2026-11');
    expect(nov.payments.map((p) => p.id)).toEqual(['p-nov']);
    expect(nov.receptions).toEqual([expect.objectContaining({ code: 'A', priceManual: true })]);
  });
});
