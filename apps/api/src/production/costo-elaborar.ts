import Big from 'big.js';

// Costo de ELABORAR una ricota hecha con el suero de una masa (Pablo 10/12/2026: "el costo de
// la ricota da re mal, toma el suero con un costo altísimo como si fuera masa").
// El costo de la ricota incluye una línea "Suero de OP-…" = kg × valor de recupero, que es
// exactamente lo que se le descontó a la masa. Ese valor NO es plata que se gastó en hacer la
// ricota: es la parte del costo de la leche que la ricota le saca a la masa.
// Esto solo lo muestra aparte; no cambia el costo de la orden ni el del lote.
//   costo de elaborar = costo neto de la ricota − valor del suero
//   por kg            = costo de elaborar / kg de ricota
export interface SueroAplicado {
  aplicado: boolean;
  valor: string;
  orderCode: string;
}

export interface CostoElaborar {
  total: string; // $ de insumos de la ricota (sin el suero)
  porKg: string | null; // null si no hay kg (no se divide por cero)
  suero: string; // $ del suero, lo mismo que se le descontó a la masa
  masaCode: string;
}

export function costoElaborar(
  costoNeto: string | number | null | undefined,
  suero: SueroAplicado | null | undefined,
  kgProducto: string | number | null | undefined,
): CostoElaborar | null {
  // Sin suero aplicado (ricota "sin masa", o la masa ya había pasado a mozzarella) el costo
  // de la orden ya es el de elaborar: no hay nada que separar.
  if (!suero?.aplicado || costoNeto == null || costoNeto === '') return null;
  const total = new Big(String(costoNeto)).minus(suero.valor);
  const kg = new Big(String(kgProducto ?? 0));
  return {
    total: total.toFixed(2),
    porKg: kg.gt(0) ? total.div(kg).toFixed(4) : null,
    suero: new Big(suero.valor).toFixed(2),
    masaCode: suero.orderCode,
  };
}
