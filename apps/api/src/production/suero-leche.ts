import Big from 'big.js';

// Valor del suero atado al costo de la leche (dic 2026). En vez de un monto fijo por kg de
// ricota, la receta de la masa puede decir "el suero vale X% del costo de la leche":
//   costo de la leche por litro = Σ (cantidad × costo) de los lotes de origen ÷ litros
//   valor por kg de ricota      = X% × costo de la leche por litro ÷ rendimiento esperado
// (rendimiento = kg de ricota por litro de leche de la receta: 1 kg de ricota usa el suero
// de 1 ÷ rendimiento litros). Ese valor entra a la calculadora igual que el monto fijo:
// kg de ricota × valor se le resta a la masa y se le suma a la ricota.
// Todo a 4 decimales, decimal exacto.

const D4 = 4;

// null = orden sin litros (no se divide por cero).
export function costoLechePorLitro(
  inputs: { quantity: string | number; unitCost: string | number }[],
  litros: string | number,
): string | null {
  const l = new Big(String(litros || 0));
  if (!l.gt(0)) return null;
  const total = inputs.reduce((acc, i) => acc.plus(new Big(String(i.quantity)).times(String(i.unitCost))), new Big(0));
  return total.div(l).toFixed(D4);
}

// null = no hay valor (sin costo de leche, leche a $0, o sin rendimiento): no descuenta nada.
export function valorSueroPorKg(
  pct: string | number,
  lechePorLitro: string | number | null | undefined,
  rendimiento: string | number,
): string | null {
  if (lechePorLitro == null || lechePorLitro === '') return null;
  const y = new Big(String(rendimiento || 0));
  if (!y.gt(0)) return null;
  const v = new Big(String(pct)).div(100).times(String(lechePorLitro)).div(y);
  return v.gt(0) ? v.toFixed(D4) : null;
}
