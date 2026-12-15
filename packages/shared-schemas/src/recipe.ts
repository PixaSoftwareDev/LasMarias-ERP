import { z } from 'zod';
import { isoDateTimeSchema, uuidSchema } from './common';
import { currencySchema } from './money';

// CLAUDE.md §4.2 — receta formal por producto con rendimiento base,
// lista de insumos (per litro de leche, per kg de producto, o fijos),
// subproductos esperados con destino, merma estándar. Versionado.

export const ingredientBasisSchema = z.enum([
  'per_liter_milk',
  'per_1000_liters_milk', // por cada 1.000 litros de leche (ej: 250 g de calcio /1000 L)
  'per_kg_product',
  'fixed_per_order',
  // Uno (o N) por bulto producido: el envase de cada bolsa/balde/caja (pedido del dueño
  // 12/11/2026). Cuenta los bultos reales del cierre, no los kg.
  'per_bulto',
]);
export type IngredientBasis = z.infer<typeof ingredientBasisSchema>;

export const recipeIngredientSchema = z.object({
  productId: uuidSchema,
  productName: z.string().min(1),
  quantity: z.number().nonnegative(),
  unit: z.enum(['kg', 'litro', 'unidad', 'gramo']),
  basis: ingredientBasisSchema,
  // Costo unitario congelado en la versión de receta, EN PESOS ($/unidad del insumo).
  // Si se cargó en USD/EUR, ya viene convertido a $ con la cotización del día. La
  // calculadora siempre usa este valor en $ (no se toca). Ausente = 0 (CLAUDE.md §5.5).
  unitCost: z.number().nonnegative().optional(),
  // Moneda original con la que se cargó el costo (informativo) y el monto original.
  currency: currencySchema.optional(),
  originalUnitCost: z.number().nonnegative().optional(),
});
export type RecipeIngredient = z.infer<typeof recipeIngredientSchema>;

// 'elaboracion' = se elabora en otra orden (ej: la ricota que sale del suero de la masa).
// No genera lote ni stock: los kg los pone la orden de ricota vinculada a esta orden, y su
// valor de recupero se le descuenta a esta orden y entra como costo de la ricota.
export const byproductDestinationSchema = z.enum(['product', 'sale', 'discard', 'elaboracion']);
export type ByproductDestination = z.infer<typeof byproductDestinationSchema>;

export const recipeByproductSchema = z.object({
  name: z.string().min(1).max(120),
  expectedYield: z.number().nonnegative(),
  unit: z.enum(['kg', 'litro']),
  basis: z.enum(['per_liter_milk', 'per_kg_product']),
  destination: byproductDestinationSchema,
  destinationProductId: uuidSchema.optional(),
  referenceValuePerUnit: z.number().nonnegative().optional(),
  // Solo destino 'elaboracion' (ricota del suero): en vez de un monto fijo, el suero vale
  // este % del costo de la leche de la orden. Valor por kg = % × leche por litro ÷ rendimiento.
  // Si está cargado, manda sobre referenceValuePerUnit.
  referencePctOfMilk: z.number().positive().max(100).optional(),
})
  // Destino "otro producto" sin producto elegido = subproducto que no va a ningún lado: al
  // cerrar la orden no generaría lote y su valor de recupero no descontaría nada.
  .refine((b) => b.destination !== 'product' || !!b.destinationProductId, {
    message: 'Elegí a qué producto va el subproducto',
    path: ['destinationProductId'],
  })
  .refine((b) => b.destination !== 'elaboracion' || !!b.destinationProductId, {
    message: 'Elegí qué producto se elabora con este subproducto',
    path: ['destinationProductId'],
  })
  .refine(
    (b) =>
      b.referencePctOfMilk == null ||
      (b.destination === 'elaboracion' && b.basis === 'per_liter_milk' && b.expectedYield > 0),
    {
      message: 'El % de la leche solo va en lo que se elabora en otra orden, con rendimiento por litro de leche',
      path: ['referencePctOfMilk'],
    },
  );
export type RecipeByproduct = z.infer<typeof recipeByproductSchema>;

export const recipeVersionSchema = z.object({
  id: uuidSchema,
  recipeId: uuidSchema,
  versionNumber: z.number().int().positive(),
  // Rendimiento esperado (kg/litro). OPCIONAL: se conoce recién al producir. Null = sin
  // rendimiento esperado → la orden muestra solo el costo real, sin comparación estándar.
  baseYieldKgPerLiter: z.number().positive().nullable(),
  yieldSensitivityFat: z.number().default(0),
  yieldSensitivityProtein: z.number().default(0),
  baselineFatPercent: z.number().default(3.4),
  baselineProteinPercent: z.number().default(3.2),
  standardWastePercent: z.number().min(0).max(100).default(0),
  ingredients: z.array(recipeIngredientSchema),
  byproducts: z.array(recipeByproductSchema),
  isActive: z.boolean(),
  notes: z.string().max(2000).optional(),
  createdAt: isoDateTimeSchema,
});
export type RecipeVersion = z.infer<typeof recipeVersionSchema>;

export const recipeSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string().min(1),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  activeVersion: recipeVersionSchema.optional(),
  // Historial completo de versiones (incluye la activa), ordenado de más nueva a más vieja.
  versions: z.array(recipeVersionSchema).optional(),
  isActive: z.boolean(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type Recipe = z.infer<typeof recipeSchema>;

export const createRecipeVersionInputSchema = z.object({
  // Opcional al crear la receta: si no se sabe el rendimiento todavía, se carga después
  // (se conoce al producir). Si se ingresa, tiene que ser > 0.
  baseYieldKgPerLiter: z.number().positive('El rendimiento tiene que ser mayor a 0').nullable().optional(),
  yieldSensitivityFat: z.number().default(0),
  yieldSensitivityProtein: z.number().default(0),
  baselineFatPercent: z.number().default(3.4),
  baselineProteinPercent: z.number().default(3.2),
  standardWastePercent: z.number().min(0).max(100).default(0),
  ingredients: z.array(recipeIngredientSchema.omit({ productName: true })).default([]),
  byproducts: z.array(recipeByproductSchema).default([]),
  notes: z.string().max(2000).optional(),
});
export type CreateRecipeVersionInput = z.infer<typeof createRecipeVersionInputSchema>;

export const createRecipeInputSchema = z.object({
  productId: uuidSchema,
  name: z.string().min(1, 'Ingresá el nombre de la receta').max(200),
  description: z.string().max(2000).optional(),
  initialVersion: createRecipeVersionInputSchema,
});
export type CreateRecipeInput = z.infer<typeof createRecipeInputSchema>;

// Corregir nombre/descripción o dar de baja una receta. El producto principal NO se cambia:
// los lotes ya producidos dependen de él (si está mal, se da de baja y se crea bien).
export const updateRecipeInputSchema = z.object({
  name: z.string().min(1, 'Ingresá el nombre de la receta').max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateRecipeInput = z.infer<typeof updateRecipeInputSchema>;

export const simulateRecipeInputSchema = z.object({
  recipeId: uuidSchema,
  liters: z.number().positive(),
  fatPercent: z.number().nonnegative().optional(),
  proteinPercent: z.number().nonnegative().optional(),
});
export type SimulateRecipeInput = z.infer<typeof simulateRecipeInputSchema>;

export const recipeSimulationResultSchema = z.object({
  expectedYieldKg: z.number(),
  appliedYieldKgPerLiter: z.number(),
  ingredients: z.array(
    z.object({ productId: uuidSchema, productName: z.string(), quantity: z.number(), unit: z.string() }),
  ),
  byproducts: z.array(
    z.object({ name: z.string(), expectedQuantity: z.number(), unit: z.string() }),
  ),
});
export type RecipeSimulationResult = z.infer<typeof recipeSimulationResultSchema>;
