'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Boxes, FileText, Gauge, History, NotebookPen, Plus, Recycle, Trash2 } from 'lucide-react';
import type { IngredientBasis, ByproductDestination, Currency, Product } from '@lasmarias/shared-schemas';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageHeader } from '@/components/page-header';
import { productsApi, recipesApi, exchangeRatesApi } from '@/features/api';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatMoney } from '@/lib/utils';
import { currencySymbol, equivalentArs } from '@/features/currency';
import { NewIngredientDialog } from '@/components/recipes/new-ingredient-dialog';
import { ExchangeRateDialog } from '@/components/recipes/exchange-rate-dialog';
import { CATEGORIAS_DE_ORIGEN, insumosDuplicados } from '@/lib/doble-costo';

interface FormValues {
  name: string;
  description?: string;
  baseYieldKgPerLiter?: number;
  baselineFatPercent: number;
  baselineProteinPercent: number;
  standardWastePercent: number;
  yieldSensitivityFat: number;
  yieldSensitivityProtein: number;
  notes?: string;
}

// Categorías de productos que pueden usarse como insumo de una receta.
const BYPRODUCT_CATEGORIES = ['subproducto', 'intermedio', 'queso'];
// Destinos de subproducto que piden elegir un producto.
const conProducto = (d: ByproductDestination) => d === 'product' || d === 'elaboracion';
const INGREDIENT_CATEGORIES = ['materia_prima', 'insumo', 'envase', 'intermedio'];

const BASIS_OPTIONS: { value: IngredientBasis; label: string }[] = [
  { value: 'per_liter_milk', label: 'por litro (o kg) de lo que entra: leche, masa o crema' },
  { value: 'per_1000_liters_milk', label: 'por cada 1.000 litros' },
  { value: 'per_kg_product', label: 'por kg de producto' },
  { value: 'per_bulto', label: 'por bulto (envase: uno por bolsa, balde o caja)' },
  { value: 'fixed_per_order', label: 'fijo por orden' },
];

const BYPRODUCT_BASIS_OPTIONS: { value: 'per_liter_milk' | 'per_kg_product'; label: string }[] = [
  { value: 'per_liter_milk', label: 'por litro de leche' },
  { value: 'per_kg_product', label: 'por kg de producto' },
];

const DESTINATION_OPTIONS: { value: ByproductDestination; label: string }[] = [
  { value: 'product', label: 'Otro producto' },
  { value: 'sale', label: 'Venta (ej. chanchería)' },
  { value: 'discard', label: 'Descarte' },
  // La ricota que se hace con el suero de la masa: no entra al stock desde esta orden; sus
  // kg los pone la orden de ricota y su valor se le descuenta a esta.
  { value: 'elaboracion', label: 'Se elabora en otra orden (ej: ricota del suero)' },
];

interface IngredientRow {
  productId: string;
  quantity: string;
  unit: 'kg' | 'litro' | 'unidad' | 'gramo';
  basis: IngredientBasis;
  unitCost: string;
  currency: Currency;
}

interface ByproductRow {
  name: string;
  expectedYield: string;
  unit: 'kg' | 'litro';
  basis: 'per_liter_milk' | 'per_kg_product';
  destination: ByproductDestination;
  // Producto del catálogo al que va el subproducto (solo con destino 'product'): es lo que
  // hace que al cerrar la orden genere su propio lote de stock (ej. crema cruda → CLNP).
  destinationProductId: string;
  referenceValuePerUnit: string;
  // Solo "se elabora en otra orden" (ricota del suero): % del costo de la leche. Manda sobre el valor fijo.
  referencePctOfMilk: string;
}

const emptyIngredient: IngredientRow = { productId: '', quantity: '', unit: 'kg', basis: 'per_liter_milk', unitCost: '', currency: 'ARS' };
const emptyByproduct: ByproductRow = {
  name: '',
  expectedYield: '',
  unit: 'litro',
  basis: 'per_liter_milk',
  destination: 'sale',
  destinationProductId: '',
  referenceValuePerUnit: '',
  referencePctOfMilk: '',
};

// Mismo lenguaje visual que <Input>: altura táctil, fondo elevado y foco con ring primario.
const selectClass =
  'flex min-h-touch w-full rounded-md border border-border bg-surface-elevated px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-1';

const fmtDate = (iso: string) => formatDate(iso);

export default function NewRecipeVersionPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const recipeId = params.id;
  const queryClient = useQueryClient();

  const recipe = useQuery({ queryKey: ['recipe', recipeId], queryFn: () => recipesApi.get(recipeId) });
  const products = useQuery({ queryKey: ['products'], queryFn: () => productsApi.list() });
  const latestRate = useQuery({ queryKey: ['exchange-rate-latest'], queryFn: () => exchangeRatesApi.latest() });

  const form = useForm<FormValues>({
    mode: 'onBlur',
    defaultValues: { baselineFatPercent: 3.4, baselineProteinPercent: 3.2, standardWastePercent: 0, yieldSensitivityFat: 0, yieldSensitivityProtein: 0 },
  });

  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [byproducts, setByproducts] = useState<ByproductRow[]>([]);
  // Para no pisar la edición del usuario si refetchea: precargamos una sola vez.
  const [prefilled, setPrefilled] = useState(false);
  // Fila de insumo que abrió el modal "Nuevo insumo" (para auto-seleccionar el creado en ella).
  const [newInsumoForRow, setNewInsumoForRow] = useState<number | null>(null);
  // Diálogo para cargar la cotización de hoy sin salir de la receta.
  const [rateDialogOpen, setRateDialogOpen] = useState(false);

  const active = recipe.data?.activeVersion;

  // Precarga de la versión activa: rendimiento, sensibilidades, insumos y subproductos.
  useEffect(() => {
    if (!active || prefilled) return;
    form.reset({
      name: recipe.data?.name ?? '',
      description: recipe.data?.description ?? '',
      baseYieldKgPerLiter: active.baseYieldKgPerLiter ?? undefined,
      baselineFatPercent: active.baselineFatPercent,
      baselineProteinPercent: active.baselineProteinPercent,
      standardWastePercent: active.standardWastePercent,
      yieldSensitivityFat: active.yieldSensitivityFat,
      yieldSensitivityProtein: active.yieldSensitivityProtein,
      notes: '',
    });
    setIngredients(
      active.ingredients.map((i) => {
        // Precargamos el monto en su moneda original (si se cargó en USD/EUR), no el $ congelado.
        const original = i.originalUnitCost ?? i.unitCost;
        return {
          productId: i.productId,
          quantity: String(i.quantity),
          unit: i.unit,
          basis: i.basis,
          unitCost: original == null ? '' : String(original),
          currency: i.currency ?? 'ARS',
        };
      }),
    );
    setByproducts(
      active.byproducts.map((b) => ({
        name: b.name,
        expectedYield: String(b.expectedYield),
        unit: b.unit,
        basis: b.basis,
        destination: b.destination,
        destinationProductId: b.destinationProductId ?? '',
        referenceValuePerUnit: b.referenceValuePerUnit == null ? '' : String(b.referenceValuePerUnit),
        referencePctOfMilk: b.referencePctOfMilk == null ? '' : String(b.referencePctOfMilk),
      })),
    );
    setPrefilled(true);
  }, [active, prefilled, form, recipe.data]);

  const ingredientProducts = products.data?.filter((p) => INGREDIENT_CATEGORIES.includes(p.category)) ?? [];
  // Productos a los que puede ir un subproducto: lo que se stockea (crema cruda, suero, ricota,
  // masa, queso), menos el producto de esta receta.
  const byproductProducts = products.data?.filter((p) => p.isActive && BYPRODUCT_CATEGORIES.includes(p.category) && p.id !== recipe.data?.productId) ?? [];

  const save = useMutation({
    mutationFn: async (i: FormValues) => {
      // Si corrigió el nombre o la descripción, se guarda en la receta (no en la versión).
      const name = i.name.trim();
      const description = i.description?.trim() ?? '';
      if (name !== (recipe.data?.name ?? '') || description !== (recipe.data?.description ?? '')) {
        await recipesApi.update(recipeId, { name, description: description || null });
      }
      return recipesApi.createVersion(recipeId, {
        baseYieldKgPerLiter: Number(i.baseYieldKgPerLiter) > 0 ? Number(i.baseYieldKgPerLiter) : null,
        baselineFatPercent: Number(i.baselineFatPercent),
        baselineProteinPercent: Number(i.baselineProteinPercent),
        standardWastePercent: Number(i.standardWastePercent),
        yieldSensitivityFat: Number(i.yieldSensitivityFat),
        yieldSensitivityProtein: Number(i.yieldSensitivityProtein),
        notes: i.notes?.trim() ? i.notes.trim() : undefined,
        ingredients: ingredients.map((r) => {
          // El precio vigente vive en la ficha del producto; en la versión solo queda
          // congelado un respaldo (se usa si la ficha no tiene precio al elaborar).
          const p = ingredientProducts.find((x) => x.id === r.productId);
          const fichaCost = p && p.defaultCost != null ? p.defaultCost : null;
          return {
            productId: r.productId,
            quantity: Number(r.quantity),
            unit: r.unit,
            basis: r.basis,
            unitCost: fichaCost != null ? Number(fichaCost) : r.unitCost === '' ? undefined : Number(r.unitCost),
            currency: fichaCost != null ? (p?.defaultCostCurrency ?? 'ARS') : r.currency,
          };
        }),
        byproducts: byproducts.map((r) => ({
          name: r.name.trim(),
          expectedYield: Number(r.expectedYield),
          unit: r.unit,
          basis: r.basis,
          destination: r.destination,
          destinationProductId: conProducto(r.destination) && r.destinationProductId ? r.destinationProductId : undefined,
          referenceValuePerUnit: r.referenceValuePerUnit === '' ? undefined : Number(r.referenceValuePerUnit),
          referencePctOfMilk:
            r.destination === 'elaboracion' && r.referencePctOfMilk !== '' ? Number(r.referencePctOfMilk) : undefined,
        })),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recipes'] });
      queryClient.invalidateQueries({ queryKey: ['recipe', recipeId] });
      toast.success('Receta guardada. La versión anterior quedó archivada.');
      router.push('/recetas');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar la versión. Probá de nuevo.'),
  });

  function validateAndSubmit(v: FormValues) {
    if (!v.name.trim()) { toast.error('Ingresá el nombre de la receta'); return; }
    for (const [idx, r] of ingredients.entries()) {
      if (!r.productId) { toast.error(`Insumo ${idx + 1}: elegí el producto`); return; }
      if (!(Number(r.quantity) > 0)) { toast.error(`Insumo ${idx + 1}: la cantidad tiene que ser mayor a 0`); return; }
      if (r.unitCost !== '' && !(Number(r.unitCost) >= 0)) { toast.error(`Insumo ${idx + 1}: el costo no es válido`); return; }
    }
    for (const [idx, r] of byproducts.entries()) {
      if (!r.name.trim()) { toast.error(`Subproducto ${idx + 1}: ingresá el nombre`); return; }
      if (conProducto(r.destination) && !r.destinationProductId) { toast.error(`Subproducto ${idx + 1}: elegí a qué producto va`); return; }
      if (!(Number(r.expectedYield) > 0)) { toast.error(`Subproducto ${idx + 1}: el rendimiento tiene que ser mayor a 0`); return; }
      if (r.referenceValuePerUnit !== '' && !(Number(r.referenceValuePerUnit) >= 0)) {
        toast.error(`Subproducto ${idx + 1}: el valor de recupero no es válido`);
        return;
      }
      if (r.destination === 'elaboracion' && r.referencePctOfMilk !== '') {
        const pct = Number(r.referencePctOfMilk);
        if (!(pct > 0 && pct <= 100)) { toast.error(`Subproducto ${idx + 1}: el % de la leche tiene que estar entre 0 y 100`); return; }
        if (r.basis !== 'per_liter_milk') { toast.error(`Subproducto ${idx + 1}: para usar el % de la leche, el rendimiento tiene que ser por litro de leche`); return; }
      }
    }
    save.mutateAsync(v);
  }

  function updateIngredient(idx: number, patch: Partial<IngredientRow>) {
    setIngredients((rows) => rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }
  // Vuelca los datos de un producto (precio + moneda + unidad de su ficha) en una fila de insumo.
  // Queda EDITABLE a mano (insumos con precio cargado o masa comprada que cambia por compra).
  function applyProductToRow(idx: number, p: Product) {
    const patch: Partial<IngredientRow> = { productId: p.id };
    if (p.defaultCost != null && String(p.defaultCost) !== '') patch.unitCost = String(p.defaultCost);
    if (p.defaultCostCurrency) patch.currency = p.defaultCostCurrency;
    if ((['kg', 'litro', 'unidad', 'gramo'] as const).includes(p.unit as IngredientRow['unit']))
      patch.unit = p.unit as IngredientRow['unit'];
    updateIngredient(idx, patch);
  }
  // Al elegir el insumo del desplegable, traemos su ficha; si no se encontró, solo guardamos el id.
  function selectIngredientProduct(idx: number, productId: string) {
    const p = ingredientProducts.find((x) => x.id === productId);
    if (p) {
      applyProductToRow(idx, p);
      return;
    }
    const patch: Partial<IngredientRow> = { productId };
    updateIngredient(idx, patch);
  }
  function updateByproduct(idx: number, patch: Partial<ByproductRow>) {
    setByproducts((rows) => rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  if (recipe.isLoading) {
    return (
      <Card className="h-40 animate-pulse bg-surface-subtle" />
    );
  }

  if (recipe.isError || !recipe.data) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Receta no encontrada" />
        <Button variant="secondary" onClick={() => router.push('/recetas')}>Volver a recetas</Button>
      </div>
    );
  }

  const versions = recipe.data.versions ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Modificar receta — ${recipe.data.name}`}
        description="Editá lo que cambia y guardá. El cambio se guarda como una versión nueva: la anterior queda archivada y los lotes ya producidos conservan la versión con la que se hicieron."      />

      <form onSubmit={form.handleSubmit(validateAndSubmit)} className="flex flex-col gap-5">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary-700" aria-hidden="true" />Datos generales</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Nombre de la receta" htmlFor="name" required error={form.formState.errors.name?.message}>
              <Input id="name" {...form.register('name', { required: 'Ingresá el nombre de la receta' })} />
            </Field>
            <Field label="Producto principal" htmlFor="productName" hint="No se puede cambiar: los lotes ya elaborados dependen de él. Si está mal, dá de baja esta receta y creá una nueva.">
              <Input id="productName" value={recipe.data.productName} readOnly disabled />
            </Field>
            <Field label="Descripción" htmlFor="description" className="sm:col-span-2">
              <Input id="description" placeholder="Opcional" {...form.register('description')} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Gauge className="h-5 w-5 text-primary-700" aria-hidden="true" />Parámetros de cálculo (opcional)</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <p className="text-sm text-foreground-muted sm:col-span-2">
              El rendimiento ya no se carga en la receta: se ingresa al cerrar la orden de producción.
            </p>
            <Field label="Merma estándar (%)" htmlFor="standardWastePercent">
              <Input type="number" step="0.1" inputMode="decimal" {...form.register('standardWastePercent', { valueAsNumber: true })} />
            </Field>
            <Field label="Grasa base (%)" htmlFor="baselineFatPercent">
              <Input type="number" step="0.01" inputMode="decimal" {...form.register('baselineFatPercent', { valueAsNumber: true })} />
            </Field>
            <Field label="Proteína base (%)" htmlFor="baselineProteinPercent">
              <Input type="number" step="0.01" inputMode="decimal" {...form.register('baselineProteinPercent', { valueAsNumber: true })} />
            </Field>
            <Field label="Sensibilidad a la grasa" htmlFor="yieldSensitivityFat" hint="Cuánto sube/baja el rendimiento por cada % de grasa">
              <Input type="number" step="0.01" inputMode="decimal" {...form.register('yieldSensitivityFat', { valueAsNumber: true })} />
            </Field>
            <Field label="Sensibilidad a la proteína" htmlFor="yieldSensitivityProtein" hint="Cuánto sube/baja el rendimiento por cada % de proteína">
              <Input type="number" step="0.01" inputMode="decimal" {...form.register('yieldSensitivityProtein', { valueAsNumber: true })} />
            </Field>
          </CardContent>
        </Card>

        {/* Insumos */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2"><Boxes className="h-5 w-5 text-primary-700" aria-hidden="true" />Insumos</CardTitle>
              <Button type="button" size="sm" variant="secondary" onClick={() => setIngredients((r) => [...r, { ...emptyIngredient }])}>
                <Plus className="h-4 w-4" /> Agregar insumo
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-xs text-foreground-muted">
              Cargá fermento, cuajo, sal, mano de obra, energía, envase… El precio de cada insumo se toma de su <strong>ficha en Productos</strong>: actualizalo ahí y las próximas elaboraciones lo usan solas. Lo que se elabora —leche, masa, crema o queso para reproceso— <strong>no va acá</strong>: se elige al abrir la orden y su costo se toma solo del lote.
            </p>
            {ingredients.length === 0 && (
              <p className="rounded-md bg-surface-subtle px-3 py-2 text-xs text-foreground-muted">
                Esta versión no tiene insumos. Podés guardarla así, pero el costo solo reflejará la leche.
              </p>
            )}
            {ingredients.map((row, idx) => (
              <div key={idx} className="rounded-lg border border-border-subtle bg-surface-subtle/40 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">Insumo {idx + 1}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setIngredients((r) => r.filter((_, i) => i !== idx))}>
                    <Trash2 className="h-4 w-4" /> Quitar
                  </Button>
                </div>
                {(() => {
                  // Lo que se elabora (leche, masa, crema, queso) ya se cuesta solo desde el lote de
                  // origen: cargarlo también como insumo lo cobraría DOS veces (aviso, no bloqueo).
                  // También se detecta un insumo "disfrazado" (ej. CREMA DE LECHE PARA PASTEURIZAR).
                  if (!row.productId) return null;
                  const todos = products.data ?? [];
                  const propio = recipe.data?.productId;
                  const [dup] = insumosDuplicados(
                    [{ productId: row.productId, productName: '' }],
                    todos,
                    todos.filter((x) => CATEGORIAS_DE_ORIGEN.includes(x.category) && x.id !== propio),
                  );
                  if (!dup) return null;
                  return (
                    <div className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground">
                      Ojo: <strong>{dup.insumo}</strong>{dup.contra ? <> parece ser lo mismo que <strong>{dup.contra}</strong></> : null}.
                      Lo que se elabora (leche, masa, crema o queso) no va como insumo: se elige al abrir la orden y su costo
                      entra solo desde el lote. Si además lo cargás acá, se cuenta <strong>dos veces</strong> y el lote va a dar más caro de lo real.
                      Para corregirlo, quitá este insumo y guardá la nueva versión.
                    </div>
                  );
                })()}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Producto" htmlFor={`ing-product-${idx}`} required>
                    <select
                      className={selectClass}
                      value={row.productId}
                      onChange={(e) => selectIngredientProduct(idx, e.target.value)}
                    >
                      <option value="">Elegí el insumo</option>
                      {ingredientProducts.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setNewInsumoForRow(idx)}
                      className="mt-1.5 text-left text-xs font-medium text-primary-700 underline"
                    >
                      ¿No está en la lista? Crear insumo nuevo
                    </button>
                  </Field>
                  <Field label="Base de cálculo" htmlFor={`ing-basis-${idx}`} required>
                    <select
                      className={selectClass}
                      value={row.basis}
                      onChange={(e) => updateIngredient(idx, { basis: e.target.value as IngredientBasis })}
                    >
                      {BASIS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Cantidad" htmlFor={`ing-qty-${idx}`} required>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      placeholder="0"
                      value={row.quantity}
                      onChange={(e) => updateIngredient(idx, { quantity: e.target.value })}
                    />
                  </Field>
                  <Field label="Unidad" htmlFor={`ing-unit-${idx}`} required>
                    <select
                      className={selectClass}
                      value={row.unit}
                      onChange={(e) => updateIngredient(idx, { unit: e.target.value as IngredientRow['unit'] })}
                    >
                      <option value="kg">kg</option>
                      <option value="litro">litro</option>
                      <option value="unidad">unidad</option>
                      <option value="gramo">gramo</option>
                    </select>
                  </Field>
                  {(() => {
                    // El precio del insumo vive en la FICHA del producto (Productos):
                    // acá solo se muestra. Al elaborar se usa siempre el precio vigente.
                    const p = ingredientProducts.find((x) => x.id === row.productId);
                    const fichaCost = p && p.defaultCost != null ? p.defaultCost : null;
                    const currency = (p?.defaultCostCurrency ?? 'ARS') as Currency;
                    return (
                      <Field
                        label="Costo unitario"
                        htmlFor={`ing-cost-${idx}`}
                        hint="Se toma de la ficha del producto al elaborar. Si cambia el precio, actualizalo en Productos y las próximas órdenes lo usan solas."
                      >
                        {!row.productId ? (
                          <p className="rounded-md bg-surface-subtle px-3 py-2 text-sm text-foreground-muted">
                            Elegí el insumo: el precio se trae de su ficha de producto.
                          </p>
                        ) : fichaCost != null ? (
                          <div className="flex min-h-touch w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-subtle px-3 py-2 text-base">
                            <span className="font-medium">
                              {currencySymbol(currency)} {Number(fichaCost).toLocaleString('es-AR')} / {p?.unit}
                            </span>
                            <Link href="/productos" className="text-xs font-medium text-primary-700 underline">
                              Cambiar en Productos
                            </Link>
                          </div>
                        ) : row.unitCost !== '' && Number(row.unitCost) > 0 ? (
                          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
                            El producto no tiene costo en su ficha: se usará el guardado en la receta ({currencySymbol(row.currency)}{' '}
                            {Number(row.unitCost).toLocaleString('es-AR')}). Mejor cargalo en{' '}
                            <Link href="/productos" className="font-medium underline">Productos</Link>.
                          </p>
                        ) : (
                          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
                            Sin costo cargado: este insumo va a costear $0. Cargá su precio en{' '}
                            <Link href="/productos" className="font-medium underline">Productos</Link>.
                          </p>
                        )}
                        {fichaCost != null && currency !== 'ARS' && (() => {
                          const eq = equivalentArs(String(fichaCost), currency, latestRate.data ?? undefined);
                          if (eq != null)
                            return (
                              <p className="mt-1 text-xs text-foreground-muted">
                                ≈ {formatMoney(eq)} /{p?.unit} (cotización del {formatDate(latestRate.data!.date)}) ·{' '}
                                <button type="button" onClick={() => setRateDialogOpen(true)} className="font-medium text-primary-700 underline">
                                  Actualizar
                                </button>
                              </p>
                            );
                          return (
                            <p className="mt-1 text-xs text-warning">
                              Falta la cotización del día para ver el equivalente en pesos.{' '}
                              <button type="button" onClick={() => setRateDialogOpen(true)} className="font-medium text-primary-700 underline">
                                Cargarla ahora
                              </button>
                            </p>
                          );
                        })()}
                      </Field>
                    );
                  })()}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Subproductos */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2"><Recycle className="h-5 w-5 text-primary-700" aria-hidden="true" />Subproductos</CardTitle>
              <Button type="button" size="sm" variant="secondary" onClick={() => setByproducts((r) => [...r, { ...emptyByproduct }])}>
                <Plus className="h-4 w-4" /> Agregar subproducto
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-xs text-foreground-muted">
              Lo que sale además del producto principal: suero, ricota. El valor de recupero descuenta su valor del costo del queso.
            </p>
            {byproducts.length === 0 && (
              <p className="rounded-md bg-surface-subtle px-3 py-2 text-xs text-foreground-muted">
                Esta versión no tiene subproductos.
              </p>
            )}
            {byproducts.map((row, idx) => (
              <div key={idx} className="rounded-lg border border-border-subtle bg-surface-subtle/40 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">Subproducto {idx + 1}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setByproducts((r) => r.filter((_, i) => i !== idx))}>
                    <Trash2 className="h-4 w-4" /> Quitar
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Nombre" htmlFor={`bp-name-${idx}`} required>
                    <Input
                      placeholder="Suero / Ricota"
                      value={row.name}
                      onChange={(e) => updateByproduct(idx, { name: e.target.value })}
                    />
                  </Field>
                  <Field label="Destino" htmlFor={`bp-dest-${idx}`} required>
                    <select
                      className={selectClass}
                      value={row.destination}
                      onChange={(e) => {
                        const destination = e.target.value as ByproductDestination;
                        updateByproduct(idx, { destination, ...(!conProducto(destination) ? { destinationProductId: '' } : {}) });
                      }}
                    >
                      {DESTINATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  {conProducto(row.destination) && (
                    <Field
                      label={row.destination === 'elaboracion' ? '¿Qué producto se elabora?' : '¿A qué producto va?'}
                      htmlFor={`bp-product-${idx}`}
                      required
                      hint={
                        row.destination === 'elaboracion'
                          ? 'Los kg los pone la orden de ese producto. Su valor se le descuenta a esta.'
                          : 'Al cerrar la orden, lo que cargues de este subproducto entra al stock de ese producto, con su propio lote.'
                      }
                    >
                      <select
                        id={`bp-product-${idx}`}
                        className={selectClass}
                        value={row.destinationProductId}
                        onChange={(e) => {
                          const p = byproductProducts.find((x) => x.id === e.target.value);
                          // El nombre y el valor de recupero salen de la ficha (se pueden cambiar).
                          // Recupero = costo de referencia en pesos: así la masa descuenta lo mismo
                          // que después paga la elaboración que use esa crema.
                          const fichaArs = p?.defaultCost != null && (p.defaultCostCurrency ?? 'ARS') === 'ARS' ? String(p.defaultCost) : '';
                          updateByproduct(idx, {
                            destinationProductId: e.target.value,
                            ...(p ? { name: p.name, unit: p.unit === 'litro' ? 'litro' : 'kg' } : {}),
                            ...(p && row.referenceValuePerUnit === '' && fichaArs ? { referenceValuePerUnit: fichaArs } : {}),
                          });
                        }}
                      >
                        <option value="">Elegí el producto</option>
                        {byproductProducts.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field label="Rendimiento esperado" htmlFor={`bp-yield-${idx}`} required>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      placeholder="0"
                      value={row.expectedYield}
                      onChange={(e) => updateByproduct(idx, { expectedYield: e.target.value })}
                    />
                  </Field>
                  <Field label="Unidad" htmlFor={`bp-unit-${idx}`} required>
                    <select
                      className={selectClass}
                      value={row.unit}
                      onChange={(e) => updateByproduct(idx, { unit: e.target.value as ByproductRow['unit'] })}
                    >
                      <option value="kg">kg</option>
                      <option value="litro">litro</option>
                    </select>
                  </Field>
                  <Field label="Base de cálculo" htmlFor={`bp-basis-${idx}`} required>
                    <select
                      className={selectClass}
                      value={row.basis}
                      onChange={(e) => updateByproduct(idx, { basis: e.target.value as ByproductRow['basis'] })}
                    >
                      {BYPRODUCT_BASIS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Valor de recupero ($/unidad)" htmlFor={`bp-value-${idx}`} hint="Opcional. Cuánto vale lo recuperado.">
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      placeholder="0"
                      value={row.referenceValuePerUnit}
                      onChange={(e) => updateByproduct(idx, { referenceValuePerUnit: e.target.value })}
                    />
                  </Field>
                  {row.destination === 'elaboracion' && (
                    <Field label="% del costo de la leche" htmlFor={`bp-pct-${idx}`} hint="Opcional. Si lo cargás, reemplaza al valor fijo.">
                      <Input
                        id={`bp-pct-${idx}`}
                        type="number"
                        inputMode="decimal"
                        step="0.1"
                        placeholder="0"
                        value={row.referencePctOfMilk}
                        onChange={(e) => updateByproduct(idx, { referencePctOfMilk: e.target.value })}
                      />
                    </Field>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><NotebookPen className="h-5 w-5 text-primary-700" aria-hidden="true" />Nota del cambio</CardTitle></CardHeader>
          <CardContent>
            <Field label="¿Qué cambió en esta versión?" htmlFor="notes" hint="Opcional. Ej: subimos el cuajo y bajamos la merma.">
              <Input {...form.register('notes')} />
            </Field>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancelar</Button>
          <Button type="submit" loading={save.isPending}>Guardar cambios</Button>
        </div>
      </form>

      {/* Crear un insumo sin salir de la versión: al crearlo queda seleccionado en la fila que lo pidió. */}
      <ExchangeRateDialog open={rateDialogOpen} onClose={() => setRateDialogOpen(false)} current={latestRate.data} />
      <NewIngredientDialog
        open={newInsumoForRow !== null}
        onClose={() => setNewInsumoForRow(null)}
        onCreated={(product) => {
          if (newInsumoForRow !== null) applyProductToRow(newInsumoForRow, product);
        }}
      />

      {/* Historial de versiones */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><History className="h-5 w-5 text-secondary-700" aria-hidden="true" />Historial de versiones</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-2">
          {versions.length === 0 ? (
            <p className="text-sm text-foreground-muted">Todavía no hay versiones registradas.</p>
          ) : (
            versions.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle/40 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">v{v.versionNumber}</span>
                  {v.isActive && <StatusBadge status="success">Activa</StatusBadge>}
                </div>
                <div className="flex items-center gap-3 text-xs text-foreground-muted">
                  <span>{v.ingredients.length} insumos</span>
                  <span>{fmtDate(v.createdAt)}</span>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
