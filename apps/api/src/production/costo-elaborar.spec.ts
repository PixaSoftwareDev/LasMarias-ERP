import { costoElaborar } from './costo-elaborar';

// Costo de elaborar la ricota = costo neto − valor del suero. Verificable a mano.
describe('costoElaborar', () => {
  const suero = (valor: string, aplicado = true) => ({ aplicado, valor, orderCode: 'OP-20261207-0001' });

  it('caso real OP-20261208-0001: 617,8 kg, neto 819.012,76, suero 617,8 × 1.150 = 710.470', () => {
    // 819.012,76 − 710.470,00 = 108.542,76 ; 108.542,76 / 617,8 = 175,6924
    expect(costoElaborar('819012.76', suero('710470.00'), '617.800')).toEqual({
      total: '108542.76',
      porKg: '175.6924',
      suero: '710470.00',
      masaCode: 'OP-20261207-0001',
    });
  });

  it('caso real OP-20261125-0002: 732,1 kg, neto 993.555,88, suero 841.915', () => {
    // 993.555,88 − 841.915,00 = 151.640,88 ; / 732,1 = 207,1314
    const r = costoElaborar('993555.88', suero('841915.00'), 732.1);
    expect(r?.total).toBe('151640.88');
    expect(r?.porKg).toBe('207.1314');
  });

  it('lote chico a mano: 30 kg, insumos 6.000, suero 30 × 1.150 = 34.500 → 200 por kg', () => {
    expect(costoElaborar('40500', suero('34500'), 30)).toMatchObject({ total: '6000.00', porKg: '200.0000' });
  });

  it('el suero no se le descontó a la masa (ya era mozzarella): no hay nada que separar', () => {
    expect(costoElaborar('6000', suero('0', false), 30)).toBeNull();
  });

  it('ricota sin masa vinculada o sin costo: no hay nada que separar', () => {
    expect(costoElaborar('6000', undefined, 30)).toBeNull();
    expect(costoElaborar(null, suero('34500'), 30)).toBeNull();
  });

  it('0 kg: no divide por cero, avisa con null', () => {
    expect(costoElaborar('34500', suero('34500'), 0)).toMatchObject({ total: '0.00', porKg: null });
    expect(costoElaborar('40500', suero('34500'), null)?.porKg).toBeNull();
  });

  it('decimal exacto: 0,30 − 0,10 = 0,20 (no 0,19999…)', () => {
    expect(costoElaborar('0.30', suero('0.10'), 1)).toMatchObject({ total: '0.20', porKg: '0.2000' });
  });
});
