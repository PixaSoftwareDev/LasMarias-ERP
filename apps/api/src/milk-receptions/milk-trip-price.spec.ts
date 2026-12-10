import { MilkPricesService } from './milk-prices.service';

// Precio de UN viaje escrito a mano desde la cuenta del tambo (pedido del dueño, 10/12/2026).
// Verificable a mano con el viaje real LM-LC-20261204-0001 (16.340 L):
//   Mezzelani  664 L × 676,0391 (558,71 + 21% IVA) =   448.889,9624
//   Otros   15.676 L × 558,71                      = 8.758.337,96
//   Costo del lote = 9.207.227,9224 / 16.340       = 563,4778 $/L
// Si el viaje de Mezzelani pasa a 558,71: lote = 558,7100 y su cargo = 664 × 558,71 = 370.983,44.

jest.mock('../batches/batch.entity', () => ({ BatchEntity: { name: 'BatchEntity' } }));
jest.mock('./milk-reception.entity', () => ({ MilkReceptionEntity: { name: 'MilkReceptionEntity' } }));
jest.mock('../producers/producer.entity', () => ({ ProducerEntity: { name: 'ProducerEntity' } }));
jest.mock('../producers/producer-month-price.entity', () => ({
  ProducerMonthPriceEntity: { name: 'ProducerMonthPriceEntity' },
}));

const MEZZELANI = { id: 'mez', name: 'MEZZELANI (14)', agreedPricePerLiter: '558.71', priceCurrency: 'ARS', priceIvaMode: 'con_iva', isActive: true };
const SANTOS = { id: 'san', name: 'SANTOS (16)', agreedPricePerLiter: '558.71', priceCurrency: 'ARS', priceIvaMode: 'sin_iva', isActive: true };

function viaje(overrides: any = {}) {
  return {
    id: 'rec-1',
    code: 'LM-LC-20261204-0001',
    status: 'aceptada',
    receivedAt: new Date('2026-12-04T13:00:00Z'),
    producerId: 'san',
    producerName: 'SANTOS (16) +1 tambo(s)',
    liters: '16340',
    lines: [
      { producerId: 'san', producerName: 'SANTOS (16)', liters: 15676, pricePerLiter: 558.71 },
      { producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 664, pricePerLiter: 676.0391 },
    ],
    batchIds: ['lote-1'],
    batchId: 'lote-1',
    ...overrides,
  };
}

function makeService(opts: { reception: any; batches: any[]; litrosCerrados?: Record<string, string>; monthPrices?: any[] }) {
  const savedBatches: any[] = [];
  let savedReception: any = null;
  const monthPrices = opts.monthPrices ?? [];

  const receptionRepo = {
    findOne: jest.fn(({ where: { id } }: any) => Promise.resolve(opts.reception?.id === id ? opts.reception : null)),
    save: jest.fn((r: any) => {
      savedReception = JSON.parse(JSON.stringify(r));
      return Promise.resolve(r);
    }),
    createQueryBuilder: jest.fn(() => {
      const qb: any = {};
      qb.where = jest.fn(() => qb);
      qb.andWhere = jest.fn(() => qb);
      qb.orderBy = jest.fn(() => qb);
      qb.getMany = jest.fn(() => Promise.resolve(opts.reception ? [opts.reception] : []));
      return qb;
    }),
  };
  const batchRepo = {
    find: jest.fn(() => Promise.resolve(opts.batches)),
    save: jest.fn((b: any) => {
      savedBatches.push({ ...b });
      return Promise.resolve(b);
    }),
  };
  const producerRepo = {
    findOne: jest.fn(({ where: { id } }: any) => Promise.resolve([MEZZELANI, SANTOS].find((p) => p.id === id) ?? null)),
    find: jest.fn((q: any) => {
      const ids: string[] | undefined = q?.where?.id?._value ?? q?.where?.id?.value;
      return Promise.resolve([MEZZELANI, SANTOS].filter((p) => !ids || ids.includes(p.id)));
    }),
    save: jest.fn((p: any) => Promise.resolve(p)),
  };
  const monthPriceRepo = {
    findOne: jest.fn(({ where: { producerId, month } }: any) =>
      Promise.resolve(monthPrices.find((x) => x.producerId === producerId && x.month === month) ?? null),
    ),
    find: jest.fn(() => Promise.resolve(monthPrices)),
    save: jest.fn((x: any) => {
      const i = monthPrices.findIndex((y) => y.producerId === x.producerId && y.month === x.month);
      if (i >= 0) monthPrices[i] = x;
      else monthPrices.push(x);
      return Promise.resolve(x);
    }),
    delete: jest.fn(() => Promise.resolve({})),
    count: jest.fn(() => Promise.resolve(1)),
    createQueryBuilder: jest.fn(() => {
      const qb: any = {};
      qb.where = jest.fn(() => qb);
      qb.getCount = jest.fn(() => Promise.resolve(0));
      return qb;
    }),
  };

  const manager = {
    // Candados → nada; litros en órdenes cerradas → lo que diga el fixture.
    query: jest.fn((sql: string, params: any[]) =>
      sql.includes('production_orders')
        ? Promise.resolve([{ litros: opts.litrosCerrados?.[params[0]] ?? '0' }])
        : Promise.resolve([]),
    ),
    getRepository: jest.fn((entity: any) => {
      const name = entity?.name ?? '';
      if (name === 'MilkReceptionEntity') return receptionRepo;
      if (name === 'BatchEntity') return batchRepo;
      if (name === 'ProducerEntity') return producerRepo;
      if (name === 'ProducerMonthPriceEntity') return monthPriceRepo;
      throw new Error(`repo no mockeado: ${name}`);
    }),
  };
  const ds = { manager, transaction: jest.fn((cb: any) => cb(manager)) };
  const service = new MilkPricesService(
    ds as any,
    { getIvaRate: async () => 21 } as any,
    { toArs: (a: number | string) => Promise.resolve(a) } as any,
  );
  return { service, savedBatches, getReception: () => savedReception };
}

describe('MilkPricesService.setTripPrice — precio de un viaje a mano', () => {
  it('cambia solo el viaje de ese tambo, lo marca a mano y recalcula el costo del lote', async () => {
    const lote = { id: 'lote-1', unitCost: '563.4778' };
    const { service, savedBatches, getReception } = makeService({ reception: viaje(), batches: [lote] });

    const res = await service.setTripPrice('rec-1', 'mez', 558.71);

    expect(res).toEqual({ pricePerLiter: 558.71, priceManual: true, litrosYaElaborados: '0', diferenciaYaElaborada: '0.00' });
    expect(getReception().lines).toEqual([
      { producerId: 'san', producerName: 'SANTOS (16)', liters: 15676, pricePerLiter: 558.71 },
      { producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 664, pricePerLiter: 558.71, priceManual: true },
    ]);
    // (15.676 × 558,71 + 664 × 558,71) / 16.340 = 558,7100
    expect(savedBatches).toEqual([{ id: 'lote-1', unitCost: '558.7100' }]);
  });

  it('informa la leche ya elaborada, que queda con el costo anterior', async () => {
    const lote = { id: 'lote-1', unitCost: '563.4778' };
    const { service } = makeService({ reception: viaje(), batches: [lote], litrosCerrados: { 'lote-1': '16340' } });

    const res = await service.setTripPrice('rec-1', 'mez', 558.71);

    // 16.340 × (558,7100 − 563,4778) = −77.905,85
    expect(res.litrosYaElaborados).toBe('16340');
    expect(res.diferenciaYaElaborada).toBe('-77905.85');
  });

  it('una descarga repartida en dos silos: los dos lotes quedan con el mismo costo nuevo', async () => {
    const { service, savedBatches } = makeService({
      reception: viaje({ batchIds: ['lote-1', 'lote-2'] }),
      batches: [
        { id: 'lote-1', unitCost: '563.4778' },
        { id: 'lote-2', unitCost: '563.4778' },
      ],
    });

    await service.setTripPrice('rec-1', 'mez', 600);

    // (8.758.337,96 + 664 × 600) / 16.340 = 9.156.737,96 / 16.340 = 560,3879
    expect(savedBatches.map((b) => b.unitCost)).toEqual(['560.3879', '560.3879']);
  });

  it('null vuelve al precio del mes del tambo (con su IVA) y saca la marca', async () => {
    const lote = { id: 'lote-1', unitCost: '558.7100' };
    const rec = viaje();
    rec.lines[1] = { ...rec.lines[1], pricePerLiter: 558.71, priceManual: true };
    const { service, savedBatches, getReception } = makeService({ reception: rec, batches: [lote] });

    const res = await service.setTripPrice('rec-1', 'mez', null);

    // 558,71 × 1,21 = 676,0391
    expect(res.pricePerLiter).toBe(676.0391);
    expect(res.priceManual).toBe(false);
    expect(getReception().lines[1]).toEqual({ producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 664, pricePerLiter: 676.0391 });
    expect(savedBatches[0].unitCost).toBe('563.4778');
  });

  it('si el tambo figura dos veces en la descarga, el precio vale para sus dos líneas', async () => {
    const { service, getReception, savedBatches } = makeService({
      reception: viaje({
        lines: [
          { producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 100, pricePerLiter: 676.0391 },
          { producerId: 'san', producerName: 'SANTOS (16)', liters: 100, pricePerLiter: 558.71 },
          { producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 200, pricePerLiter: 676.0391 },
        ],
      }),
      batches: [{ id: 'lote-1', unitCost: '646.7068' }],
    });

    await service.setTripPrice('rec-1', 'mez', 500);

    expect(getReception().lines.map((l: any) => [l.producerId, l.pricePerLiter, l.priceManual])).toEqual([
      ['mez', 500, true],
      ['san', 558.71, undefined],
      ['mez', 500, true],
    ]);
    // (300 × 500 + 100 × 558,71) / 400 = 205.871 / 400 = 514,6775
    expect(savedBatches[0].unitCost).toBe('514.6775');
  });

  it('una recepción vieja sin detalle por tambo conserva sus litros declarados', async () => {
    const { service, getReception } = makeService({
      reception: viaje({ lines: [], producerId: 'san', producerName: 'SANTOS (16)', liters: '1000', declaredLiters: '1010' }),
      batches: [{ id: 'lote-1', unitCost: '558.7100' }],
    });

    await service.setTripPrice('rec-1', 'san', 600);

    expect(getReception().lines).toEqual([
      { producerId: 'san', producerName: 'SANTOS (16)', liters: 1000, declaredLiters: 1010, pricePerLiter: 600, priceManual: true },
    ]);
  });

  it('precio 0 es válido (leche que no se paga) y no rompe', async () => {
    const { service, savedBatches } = makeService({ reception: viaje(), batches: [{ id: 'lote-1', unitCost: '563.4778' }] });
    await service.setTripPrice('rec-1', 'mez', 0);
    // 8.758.337,96 / 16.340 = 536,0060
    expect(savedBatches[0].unitCost).toBe('536.0060');
  });

  it('decimal exacto: 0,10 + 0,20 no arrastra error binario', async () => {
    const { service, savedBatches } = makeService({
      reception: viaje({
        lines: [
          { producerId: 'san', producerName: 'SANTOS (16)', liters: 1, pricePerLiter: 0.1 },
          { producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 1, pricePerLiter: 9 },
        ],
      }),
      batches: [{ id: 'lote-1', unitCost: '4.5500' }],
    });
    await service.setTripPrice('rec-1', 'mez', 0.2);
    // (0,10 + 0,20) / 2 = 0,1500 exacto
    expect(savedBatches[0].unitCost).toBe('0.1500');
  });

  it('rechaza un viaje anulado, uno que no existe y un tambo que no vino en la descarga', async () => {
    const anulado = makeService({ reception: viaje({ status: 'anulada' }), batches: [] });
    await expect(anulado.service.setTripPrice('rec-1', 'mez', 500)).rejects.toThrow(/anulado/);
    expect(anulado.getReception()).toBeNull();

    const { service, savedBatches, getReception } = makeService({ reception: viaje(), batches: [{ id: 'lote-1', unitCost: '563.4778' }] });
    await expect(service.setTripPrice('otro', 'mez', 500)).rejects.toThrow(/Viaje no encontrado/);
    await expect(service.setTripPrice('rec-1', 'nadie', 500)).rejects.toThrow(/no figura/);
    expect(savedBatches).toEqual([]);
    expect(getReception()).toBeNull();
  });
});

describe('MilkPricesService.save — el precio del mes no pisa un viaje a mano', () => {
  it('el viaje a mano queda igual; los demás viajes del tambo toman el precio nuevo', async () => {
    const rec = viaje({
      lines: [
        { producerId: 'san', producerName: 'SANTOS (16)', liters: 15676, pricePerLiter: 558.71 },
        { producerId: 'mez', producerName: 'MEZZELANI (14)', liters: 664, pricePerLiter: 558.71, priceManual: true },
      ],
    });
    const { service, getReception } = makeService({ reception: rec, batches: [{ id: 'lote-1', unitCost: '558.7100' }] });

    const res = await service.save('2026-12', { prices: [{ producerId: 'mez', price: 600 }, { producerId: 'san', price: 600 }] } as any);

    expect(getReception().lines).toEqual([
      expect.objectContaining({ producerId: 'san', pricePerLiter: 600 }),
      expect.objectContaining({ producerId: 'mez', pricePerLiter: 558.71, priceManual: true }),
    ]);
    // Solo cuenta lo que cambió: 15.676 × 558,71 → 15.676 × 600.
    expect(res.importeAntes).toBe('8758337.96');
    expect(res.importeDespues).toBe('9405600.00');
  });
});
