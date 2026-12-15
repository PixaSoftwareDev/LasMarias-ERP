import { z } from 'zod';
import { bultosSchema, isoDateTimeSchema, uuidSchema } from './common';

// CLAUDE.md §4.3 — Producción es el núcleo del sistema.

export const productionStatusSchema = z.enum(['open', 'in_progress', 'closed', 'cancelled']);
export type ProductionStatus = z.infer<typeof productionStatusSchema>;

export const productionMilkInputSchema = z.object({
  batchId: uuidSchema,
  batchCode: z.string(),
  liters: z.number().positive(),
  // Categoría del producto del lote (vacío = leche cruda). Solo viene en el detalle de una
  // orden: la pantalla de edición la usa para saber si el lote es masa, reproceso o crema.
  category: z.string().optional(),
});
export type ProductionMilkInput = z.infer<typeof productionMilkInputSchema>;

export const productionOutputSchema = z.object({
  productId: uuidSchema,
  productName: z.string(),
  quantity: z.number().nonnegative(),
  unit: z.enum(['kg', 'litro', 'unidad']),
  // Cantidad de BULTOS (bolsas/cajas) que salieron, además de los kg. Es una cuenta
  // paralela: el kg sigue siendo la unidad de control (stock, FEFO, costo). Entero y
  // opcional — los lotes cargados antes de esto no lo tienen.
  bultos: bultosSchema,
  batchId: uuidSchema.optional(),
  batchCode: z.string().optional(),
  isPrincipal: z.boolean(),
  // Otro FORMATO de la misma elaboración (pedido del dueño, 27/10/2026): de una tachada de
  // mozzarella salen planchas y también cilindros. No es un subproducto: es producto, hereda
  // el mismo costo/kg que el principal y sus kg cuentan para el rendimiento.
  isFormat: z.boolean().optional(),
});
export type ProductionOutput = z.infer<typeof productionOutputSchema>;

// Línea del detalle de costo (una por lote de leche/masa o por insumo): cantidad × precio = subtotal.
export const costDetailLineSchema = z.object({
  name: z.string(),
  cantidad: z.string(),
  unitCost: z.string(),
  subtotal: z.string(),
});
export type CostDetailLine = z.infer<typeof costDetailLineSchema>;

// Ricota hecha con el suero de una masa (ver cost_breakdown.suero). Decimales como string.
export const wheyLinkSchema = z.object({
  orderId: uuidSchema,
  orderCode: z.string(),
  kg: z.string(),
  valor: z.string(),
  unitValue: z.string(),
  aplicado: z.boolean(),
  motivo: z.string().optional(),
});
export type WheyLink = z.infer<typeof wheyLinkSchema>;

// Desglose de costo de una elaboración (calculadora — CLAUDE.md §5). Valores DECIMAL como string.
export const elaborationCostResultSchema = z.object({
  costoInputs: z.string(), // leche o masa
  costoInsumos: z.string(),
  // Detalle línea por línea, verificable a mano. Opcional: las órdenes cerradas antes
  // de este campo no lo tienen guardado.
  detalleInputs: z.array(costDetailLineSchema).optional(),
  detalleInsumos: z.array(costDetailLineSchema).optional(),
  costoBruto: z.string(),
  valorSubproductos: z.string(),
  costoNeto: z.string(),
  rendimiento: z.string().nullable(),
  costoPorKg: z.string().nullable(),
  warnings: z.array(z.string()),
});
export type ElaborationCostResultDto = z.infer<typeof elaborationCostResultSchema>;

export const elaborationVarianceSchema = z.object({
  desvioCostoNeto: z.string(),
  desvioCostoNetoPct: z.string().nullable(),
  desvioCostoPorKg: z.string().nullable(),
  desvioCostoPorKgPct: z.string().nullable(),
  desvioRendimiento: z.string().nullable(),
  desvioRendimientoPct: z.string().nullable(),
});
export type ElaborationVarianceDto = z.infer<typeof elaborationVarianceSchema>;

export const productionCostBreakdownSchema = z.object({
  real: elaborationCostResultSchema,
  // Estándar y variación son null cuando la receta no tiene rendimiento esperado: en ese
  // caso la orden muestra solo el costo real (pedido #12).
  estandar: elaborationCostResultSchema.nullable(),
  variance: elaborationVarianceSchema.nullable(),
  // Rendimiento esperado (kg/L) cargado al cerrar. Se guarda para poder recalcular la orden
  // con la receta corregida sin pedirlo de nuevo. Las órdenes viejas no lo tienen.
  expectedYieldKgPerLiter: z.number().nullable().optional(),
  // Envases que el operario corrigió a mano al cerrar (productId → unidades). Se guardan
  // para que editar o recalcular la orden no los pierda.
  envases: z.record(z.string(), z.number()).optional(),
  // Insumos que no alcanzaron en el stock al cerrar (se descontó lo que había).
  insumosFaltantes: z.array(z.object({ name: z.string(), faltan: z.string() })).optional(),
  // Solo en la ricota hecha con el suero de una masa: lo que se le descontó a esa masa y entró
  // como costo de la ricota (kg ricota × recupero de la receta de la masa). aplicado=false →
  // no se descontó (la masa ya pasó a mozzarella, o su receta no tiene recupero): motivo.
  suero: wheyLinkSchema.optional(),
});
export type ProductionCostBreakdown = z.infer<typeof productionCostBreakdownSchema>;

// "Recalcular con la receta corregida" (pedido del dueño, 09/11/2026): una orden cerrada se
// costeó con una receta que tenía un error; la receta ya se corrigió (versión nueva) y se
// quiere el costo corregido aunque el producto ya se haya vendido. Solo cambia el costo.
const recalcLineSchema = z.object({ cantidad: z.string(), subtotal: z.string() });
export const productionRecalcPreviewSchema = z.object({
  versionActual: z.number().int(),
  versionNueva: z.number().int(),
  antes: z.object({ costoNeto: z.string(), costoPorKg: z.string().nullable() }),
  despues: z.object({ costoNeto: z.string(), costoPorKg: z.string().nullable() }),
  // Insumos que cambian entre la receta vieja y la corregida (los iguales no se listan).
  cambios: z.array(
    z.object({ name: z.string(), antes: recalcLineSchema.nullable(), despues: recalcLineSchema.nullable() }),
  ),
  // Motivo por el que NO se puede recalcular (null = se puede).
  bloqueo: z.string().nullable(),
});
export type ProductionRecalcPreview = z.infer<typeof productionRecalcPreviewSchema>;

export const productionOrderSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  recipeId: uuidSchema,
  recipeVersionId: uuidSchema,
  recipeName: z.string(),
  status: productionStatusSchema,
  startedAt: isoDateTimeSchema,
  closedAt: isoDateTimeSchema.optional(),
  operatorId: uuidSchema,
  operatorName: z.string(),
  milkInputs: z.array(productionMilkInputSchema),
  // ¿La leche de esta orden está realmente descontada del silo (reservada por ELLA)?
  // false = la orden quedó abierta sin reservar (viene de antes de "reservar = consumir"),
  // así que si sus lotes están en cero, la leche se la llevó OTRA orden. La pantalla de
  // edición lo necesita para no decir "reservado en esta orden" cuando no es cierto.
  // Solo viene en el detalle de una orden; en los listados no.
  milkReserved: z.boolean().optional(),
  // Cámara del lote principal producido (solo en el detalle de una orden cerrada): la
  // pantalla de edición la precarga para que al guardar no se pierda.
  warehouseId: uuidSchema.optional(),
  expectedOutputs: z.array(productionOutputSchema),
  actualOutputs: z.array(productionOutputSchema),
  totalMilkLiters: z.number(),
  totalPrincipalKg: z.number().optional(),
  totalCost: z.number().optional(),
  unitCost: z.number().optional(),
  costBreakdown: productionCostBreakdownSchema.optional(),
  // Solo en una ricota cerrada a la que se le cargó el suero de una masa: lo que costó
  // ELABORARLA (sin el suero), para mostrarlo aparte. No cambia totalCost ni unitCost.
  costoElaborar: z
    .object({ total: z.string(), porKg: z.string().nullable(), suero: z.string(), masaCode: z.string() })
    .optional(),
  // Orden de masa de cuyo suero se hizo esta ricota (null = "suero sin masa": no descuenta).
  wheyFromOrderId: uuidSchema.optional(),
  wheyFromOrderCode: z.string().optional(),
  // Solo en el detalle de una MASA: las ricotas hechas con su suero (kg = lo que se le
  // descuenta; null mientras la ricota no esté cerrada).
  wheyRicotas: z
    .array(
      z.object({
        id: uuidSchema,
        code: z.string(),
        status: productionStatusSchema,
        kg: z.string().nullable(),
        aplicado: z.boolean(),
      }),
    )
    .optional(),
  // Solo en el detalle de una orden cerrada hecha con masa: costos fijos que ya trae dentro
  // del costo de la masa (para mostrarlos; no se vuelven a sumar). sinFijos = masas sin ellos.
  costosFijosMasa: z
    .object({ total: z.string(), porKg: z.string().nullable(), sinFijos: z.array(z.string()) })
    .optional(),
  // Avisos de la última operación (abrir/editar/cerrar/borrar). Solo en la respuesta.
  avisos: z.array(z.string()).optional(),
  notes: z.string().max(2000).optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type ProductionOrder = z.infer<typeof productionOrderSchema>;

export const openProductionInputSchema = z.object({
  recipeId: uuidSchema,
  operatorId: uuidSchema,
  startedAt: z.string().min(1),
  // Lotes que consume la orden (leche, masa, reproceso, crema). Puede venir VACÍA: es la
  // orden "sin lote de origen", para lo que se hace con el suero de la prensa (ricota). El
  // suero no se lleva como stock, así que la orden arranca con 0 litros y el costo del lote
  // es solo el de los insumos de la receta (la calculadora ya contempla litros = 0).
  milkInputs: z.array(z.object({ batchId: uuidSchema, liters: z.number().positive() })),
  // Ricota del suero de una masa: la orden de esa masa. Al cerrar la ricota, sus kg × el
  // recupero de la receta de la masa se le descuentan a la masa y entran como costo de la
  // ricota. null/ausente = "suero sin masa" (no descuenta, como antes).
  wheyFromOrderId: uuidSchema.nullable().optional(),
  notes: z.string().max(2000).optional(),
  // Si el sistema detecta una orden igual (misma receta y mismos lotes) abierta hace pocos
  // minutos, frena y avisa: es casi seguro una doble carga. El front reenvía con este flag
  // en true cuando el usuario confirma que es otra elaboración real.
  confirmDuplicate: z.boolean().optional(),
});
export type OpenProductionInput = z.infer<typeof openProductionInputSchema>;

// Editar una orden. Los campos de OPEN siempre aplican (leche, receta, fecha, notas).
// Los campos de CIERRE (producción real) solo se usan cuando la orden editada ya estaba
// CERRADA: al guardar se revierte su efecto y se vuelve a cerrar recalculando el costo.
export const updateProductionInputSchema = openProductionInputSchema.extend({
  actualOutputs: z
    .array(
      z.object({
        productId: uuidSchema,
        quantity: z.number().nonnegative(),
        bultos: bultosSchema,
        isPrincipal: z.boolean(),
        isFormat: z.boolean().optional(),
      }),
    )
    .optional(),
  warehouseId: uuidSchema.optional(),
  expectedYieldKgPerLiter: z.number().positive().optional(),
  envases: z.array(z.object({ productId: uuidSchema, quantity: z.number().int().nonnegative() })).optional(),
});
export type UpdateProductionInput = z.infer<typeof updateProductionInputSchema>;

export const closeProductionInputSchema = z.object({
  actualOutputs: z.array(
    z.object({
      productId: uuidSchema,
      quantity: z.number().nonnegative(),
      // Bultos (bolsas/cajas) realmente obtenidos. Opcional: no afecta el costo.
      bultos: bultosSchema,
      isPrincipal: z.boolean(),
      // Otro formato del mismo producto (plancha + cilindro): comparte el costo/kg.
      isFormat: z.boolean().optional(),
    }),
  ),
  // Cámara/sector donde se almacena el lote de producto resultante (opcional).
  warehouseId: uuidSchema.optional(),
  // Rendimiento ESPERADO (kg/litro) cargado a mano al cerrar (pedido #12: el rendimiento
  // se conoce al producir, no en la receta). Si se carga, habilita la comparación real vs
  // estándar de esta orden; si se omite, se muestra solo el costo real.
  expectedYieldKgPerLiter: z.number().positive().optional(),
  // Envases realmente usados, si no coinciden con la cuenta de la receta (se rompió un
  // balde, un formato va en otro envase…). Solo los que se corrigen.
  envases: z.array(z.object({ productId: uuidSchema, quantity: z.number().int().nonnegative() })).optional(),
  notes: z.string().max(2000).optional(),
});
export type CloseProductionInput = z.infer<typeof closeProductionInputSchema>;

// Guardar lo que YA salió, sin cerrar la orden (pedido del dueño, 29/10/2026). En la planta la
// crema se desnata el MISMO día de la elaboración, pero la masa se pesa recién al día siguiente:
// el día 1 se guardan los subproductos (la orden queda "en curso") y el día 2 se cierra cargando
// solo la masa. Desde el 04/11/2026 el subproducto guardado SÍ entra al stock en el acto (genera
// su lote, porque la crema se pasteuriza el mismo día); el cierre después REUSA ese lote. La
// calculadora no se toca: el costo de la orden se sigue calculando solo al CERRAR (CLAUDE.md §5).
export const saveProductionProgressInputSchema = z.object({
  outputs: z.array(
    z.object({
      productId: uuidSchema,
      quantity: z.number().nonnegative(),
      bultos: bultosSchema,
    }),
  ),
  notes: z.string().max(2000).optional(),
});
export type SaveProductionProgressInput = z.infer<typeof saveProductionProgressInputSchema>;
