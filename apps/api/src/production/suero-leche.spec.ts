import { costoLechePorLitro, valorSueroPorKg } from './suero-leche';

// Suero al X% del costo de la leche. Todos los casos se verifican a mano.
describe('costoLechePorLitro', () => {
  it('un solo lote: 21.500 L a $558,71 → $558,71 por litro (masa real OP-20261208-0002)', () => {
    expect(costoLechePorLitro([{ quantity: '21500', unitCost: '558.71' }], '21500')).toBe('558.7100');
  });

  it('dos lotes: (6.000 × 500 + 4.000 × 600) / 10.000 = 540', () => {
    expect(
      costoLechePorLitro(
        [
          { quantity: 6000, unitCost: 500 },
          { quantity: 4000, unitCost: 600 },
        ],
        10000,
      ),
    ).toBe('540.0000');
  });

  it('masa real del 7/12: $11.252.105,85 en 20.000 L → $562,6053', () => {
    expect(costoLechePorLitro([{ quantity: 1, unitCost: '11252105.85' }], 20000)).toBe('562.6053');
  });

  it('sin litros: no divide por cero', () => {
    expect(costoLechePorLitro([], 0)).toBeNull();
    expect(costoLechePorLitro([{ quantity: 10, unitCost: 5 }], '0')).toBeNull();
  });
});

describe('valorSueroPorKg', () => {
  it('3% de $558,71 ÷ 0,0284 kg/L = 16,7613 ÷ 0,0284 = $590,1866 por kg de ricota', () => {
    expect(valorSueroPorKg(3, '558.7100', 0.0284)).toBe('590.1866');
  });

  it('3% de $562,6053 ÷ 0,0284 = $594,3014 (masa real del 7/12)', () => {
    expect(valorSueroPorKg(3, '562.6053', '0.0284')).toBe('594.3014');
  });

  it('números redondos: 2% de $500 ÷ 0,025 = 10 ÷ 0,025 = $400', () => {
    expect(valorSueroPorKg(2, 500, 0.025)).toBe('400.0000');
  });

  it('sube solo con la leche: la leche pasa de $500 a $600 y el valor de $400 a $480', () => {
    expect(valorSueroPorKg(2, 600, 0.025)).toBe('480.0000');
  });

  it('sin costo de leche, leche a $0 o sin rendimiento: no hay valor', () => {
    expect(valorSueroPorKg(3, null, 0.0284)).toBeNull();
    expect(valorSueroPorKg(3, '0', 0.0284)).toBeNull();
    expect(valorSueroPorKg(3, 500, 0)).toBeNull();
  });
});
