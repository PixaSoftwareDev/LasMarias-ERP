'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Boxes, FileText, Gauge, Plus, Recycle, Trash2 } from 'lucide-react';
import type { IngredientBasis, ByproductDestination, Currency } from '@lasmarias/shared-schemas';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import type { Product } from '@lasmarias/shared-schemas';
import { productsApi, recipesApi, exchangeRatesApi } from '@/features/api';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatMoney } from '@/lib/utils';
import { currencySymbol, equivalentArs } from '@/features/currency';
import { NewIngredientDialog } from '@/components/recipes/new-ingredient-dialog';
import { ExchangeRateDialog } from '@/components/recipes/exchange-rate-dialog';
import { CATEGORIAS_DE_ORIGEN, insumosDuplicados } from '@/lib/doble-costo';

interface FormValues {
  productId: string;
  name: string;
  description?: string;
  baseYieldKgPerLiter?: number;
  baselineFatPercent: number;
  baselineProteinPercent: number;
  standardWastePercent: number;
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

export default function NewRecipePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const products = useQuery({ queryKey: ['products'], queryFn: () => productsApi.list() });
  // Recetas existentes, para "copiar de otra receta" (pedido del dueño 06/11/2026: cheddar x5 y
  // x10, mozzarella plancha y cilindro tienen la misma fórmula y la cargaba dos veces a mano).
  const recipes = useQuery({ queryKey: ['recipes'], queryFn: () => recipesApi.list() });
  const [copiedFrom, setCopiedFrom] = useState('');
  // Última cotización cargada, para mostrar el equivalente en pesos al cargar costos en USD/EUR.
  const latestRate = useQuery({ queryKey: ['exchange-rate-latest'], queryFn: () => exchangeRatesApi.latest() });
  const form = useForm<FormValues>({
    mode: 'onBlur',
    defaultValues: { baselineFatPercent: 3.4, baselineProteinPercent: 3.2, standardWastePercent: 0 },
  });

  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [byproducts, setByproducts] = useState<ByproductRow[]>([]);
  // Fila de insumo que abrió el modal "Nuevo insumo" (para auto-seleccionar el creado en ella).
  const [newInsumoForRow, setNewInsumoForRow] = useState<number | null>(null);
  // Diálogo para cargar la cotización de hoy sin salir de la receta.
  const [rateDialogOpen, setRateDialogOpen] = useState(false);
  // Campos de filas dinámicas que el usuario ya visitó (para validar en vivo, no recién al guardar).
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const touch = (key: string) => setTouched((s) => (s.has(key) ? s : new Set(s).add(key)));

  // Mensajes de error por campo (CLAUDE.md §7 — avisar antes de guardar, mensajes claros).
  function ingError(r: IngredientRow, field: 'productId' | 'quantity' | 'unitCost'): string | undefined {
    if (field === 'productId') return r.productId ? undefined : 'Elegí el insumo';
    if (field === 'quantity') return Number(r.quantity) > 0 ? undefined : 'Tiene que ser mayor a 0';
    return r.unitCost === '' || Number(r.unitCost) >= 0 ? undefined : 'El costo no puede ser negativo';
  }
  function bpError(r: ByproductRow, field: 'name' | 'expectedYield' | 'referenceValuePerUnit' | 'destinationProductId'): string | undefined {
    if (field === 'name') return r.name.trim() ? undefined : 'Ingresá el nombre';
    if (field === 'destinationProductId')
      return !conProducto(r.destination) || r.destinationProductId ? undefined : 'Elegí a qué producto va';
    if (field === 'expectedYield') return Number(r.expectedYield) > 0 ? undefined : 'Tiene que ser mayor a 0';
    return r.referenceValuePerUnit === '' || Number(r.referenceValuePerUnit) >= 0 ? undefined : 'No puede ser negativo';
  }
  // Error a mostrar: sólo si el campo ya fue visitado.
  const shownIng = (idx: number, r: IngredientRow, field: 'productId' | 'quantity' | 'unitCost') =>
    touched.has(`ing-${idx}-${field}`) ? ingError(r, field) : undefined;
  const shownBp = (idx: number, r: ByproductRow, field: 'name' | 'expectedYield' | 'referenceValuePerUnit' | 'destinationProductId') =>
    touched.has(`bp-${idx}-${field}`) ? bpError(r, field) : undefined;

  const ingredientProducts = products.data?.filter((p) => INGREDIENT_CATEGORIES.includes(p.category)) ?? [];
  // Productos a los que puede ir un subproducto: lo que se stockea (crema cruda, suero, ricota,
  // masa, queso), menos el producto de esta receta.
  const byproductProducts = products.data?.filter((p) => p.isActive && BYPRODUCT_CATEGORIES.includes(p.category) && p.id !== form.watch('productId')) ?? [];

  const create = useMutation({
    mutationFn: (i: FormValues) =>
      recipesApi.create({
        productId: i.productId,
        name: i.name,
        description: i.description,
        initialVersion: {
          // Opcional: si no se cargó (o no es > 0), va null y se completa después.
          baseYieldKgPerLiter: Number(i.baseYieldKgPerLiter) > 0 ? Number(i.baseYieldKgPerLiter) : null,
          baselineFatPercent: Number(i.baselineFatPercent),
          baselineProteinPercent: Number(i.baselineProteinPercent),
          standardWastePercent: Number(i.standardWastePercent),
          yieldSensitivityFat: 0,
          yieldSensitivityProtein: 0,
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
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recipes'] });
      toast.success('Receta creada');
      router.push('/recetas');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo crear la receta. Probá de nuevo.'),
  });

  function validateAndSubmit(v: FormValues) {
    // Insumos: producto + cantidad > 0 obligatorios; costo opcional pero válido si se carga.
    for (const [idx, r] of ingredients.entries()) {
      if (!r.productId) { toast.error(`Insumo ${idx + 1}: elegí el producto`); return; }
      if (!(Number(r.quantity) > 0)) { toast.error(`Insumo ${idx + 1}: la cantidad tiene que ser mayor a 0`); return; }
      if (r.unitCost !== '' && !(Number(r.unitCost) >= 0)) { toast.error(`Insumo ${idx + 1}: el costo no es válido`); return; }
    }
    // Subproductos: nombre + rendimiento > 0 obligatorios; valor de recupero opcional.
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
    create.mutateAsync(v);
  }

  // Vuelca la versión vigente de otra receta (insumos, subproductos y datos avanzados) en el
  // formulario. El producto y el nombre NO se copian: son justamente lo que cambia. Todo queda
  // editable, así se corrige lo distinto (ej. el balde de 5 kg en vez del de 10).
  function copyFromRecipe(id: string) {
    setCopiedFrom(id);
    const src = recipes.data?.find((r) => r.id === id);
    const v = src?.activeVersion;
    if (!src || !v) return;
    form.setValue('baselineFatPercent', v.baselineFatPercent);
    form.setValue('baselineProteinPercent', v.baselineProteinPercent);
    form.setValue('standardWastePercent', v.standardWastePercent);
    setIngredients(
      v.ingredients.map((i) => {
        // El monto en su moneda original (si se cargó en USD/EUR), no el $ congelado.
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
      v.byproducts.map((b) => ({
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
    setTouched(new Set());
    toast.success(`Copiado de ${src.name}. Cambiá lo que sea distinto, por ejemplo el envase.`);
  }

  function updateIngredient(idx: number, patch: Partial<IngredientRow>) {
    setIngredients((rows) => rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }
  // Vuelca los datos de un producto (precio + moneda + unidad de su ficha) en una fila de insumo.
  // Queda EDITABLE a mano: sirve tanto para insumos con precio cargado como para la masa
  // comprada, donde el costo se ajusta en cada compra.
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
    if (p) applyProductToRow(idx, p);
    else updateIngredient(idx, { productId });
  }
  function updateByproduct(idx: number, patch: Partial<ByproductRow>) {
    setByproducts((rows) => rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nueva receta"
        description="Cargá el rendimiento, los insumos con su costo y los subproductos. Así el costo se calcula completo, no solo la leche."      />

      <form onSubmit={form.handleSubmit(validateAndSubmit)} className="flex flex-col gap-5">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary-700" aria-hidden="true" />Datos generales</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Producto principal" htmlFor="productId" required error={form.formState.errors.productId?.message}>
              <select className={selectClass} {...form.register('productId', { required: 'Elegí el producto' })}>
                <option value="">Elegí el producto</option>
                {products.data?.filter((p) => p.category === 'queso' || p.category === 'subproducto' || p.category === 'intermedio').map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Nombre de la receta" htmlFor="name" required error={form.formState.errors.name?.message}>
              <Input placeholder="Cremoso clásico" {...form.register('name', { required: 'Ingresá el nombre' })} />
            </Field>
            <Field label="Descripción" htmlFor="description" className="sm:col-span-2">
              <Input {...form.register('description')} />
            </Field>
            <Field
              label="Copiar de otra receta (opcional)"
              htmlFor="copyFrom"
              className="sm:col-span-2"
              hint="Si es la misma fórmula que otro producto (ej. otro tamaño de balde), elegila: se cargan sus insumos y subproductos y cambiás solo lo distinto."
            >
              <select id="copyFrom" className={selectClass} value={copiedFrom} onChange={(e) => copyFromRecipe(e.target.value)}>
                <option value="">Elegí una receta para copiar</option>
                {recipes.data
                  ?.filter((r) => r.isActive && r.activeVersion)
                  .map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
              </select>
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Gauge className="h-5 w-5 text-primary-700" aria-hidden="true" />Parámetros de cálculo (opcional)</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-5">
            <p className="rounded-lg border border-border-subtle bg-surface-subtle/40 px-4 py-3 text-sm text-foreground-muted">
              El <span className="font-medium text-foreground">rendimiento</span> ya no se carga en la receta: se conoce al producir y se ingresa al <span className="font-medium text-foreground">cerrar la orden de producción</span>.
            </p>

            {/* Lo opcional/avanzado, plegado para no abrumar. */}
            <details className="group rounded-lg border border-border-subtle bg-surface-subtle/40">
              <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-medium text-foreground">
                <span>Datos avanzados (opcional)</span>
                <span className="text-xs text-foreground-muted group-open:hidden">Mostrar</span>
                <span className="hidden text-xs text-foreground-muted group-open:inline">Ocultar</span>
              </summary>
              <div className="grid grid-cols-1 gap-5 px-4 pb-4 sm:grid-cols-3">
                <Field label="Merma estándar (%)" htmlFor="standardWastePercent" hint="Pérdida esperada del proceso.">
                  <Input type="number" step="0.1" inputMode="decimal" {...form.register('standardWastePercent', { valueAsNumber: true })} />
                </Field>
                <Field label="Grasa base (%)" htmlFor="baselineFatPercent" hint="Materia grasa de referencia de la leche.">
                  <Input type="number" step="0.01" inputMode="decimal" {...form.register('baselineFatPercent', { valueAsNumber: true })} />
                </Field>
                <Field label="Proteína base (%)" htmlFor="baselineProteinPercent" hint="Proteína de referencia de la leche.">
                  <Input type="number" step="0.01" inputMode="decimal" {...form.register('baselineProteinPercent', { valueAsNumber: true })} />
                </Field>
              </div>
            </details>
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
                Todavía no agregaste insumos. La receta puede crearse sin insumos, pero el costo solo reflejará la leche.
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
                  const propio = form.watch('productId');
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
                    </div>
                  );
                })()}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Producto" htmlFor={`ing-product-${idx}`} required error={shownIng(idx, row, 'productId')}>
                    <select
                      className={selectClass}
                      value={row.productId}
                      onChange={(e) => selectIngredientProduct(idx, e.target.value)}
                      onBlur={() => touch(`ing-${idx}-productId`)}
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
                  <Field label="Cantidad" htmlFor={`ing-qty-${idx}`} required error={shownIng(idx, row, 'quantity')}>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      placeholder="0"
                      invalid={!!shownIng(idx, row, 'quantity')}
                      value={row.quantity}
                      onChange={(e) => updateIngredient(idx, { quantity: e.target.value })}
                      onBlur={() => touch(`ing-${idx}-quantity`)}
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
                Todavía no agregaste subproductos.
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
                  <Field label="Nombre" htmlFor={`bp-name-${idx}`} required error={shownBp(idx, row, 'name')}>
                    <Input
                      placeholder="Suero / Ricota"
                      invalid={!!shownBp(idx, row, 'name')}
                      value={row.name}
                      onChange={(e) => updateByproduct(idx, { name: e.target.value })}
                      onBlur={() => touch(`bp-${idx}-name`)}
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
                      error={shownBp(idx, row, 'destinationProductId')}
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
                        onBlur={() => touch(`bp-${idx}-destinationProductId`)}
                      >
                        <option value="">Elegí el producto</option>
                        {byproductProducts.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field label="Rendimiento esperado" htmlFor={`bp-yield-${idx}`} required error={shownBp(idx, row, 'expectedYield')}>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      placeholder="0"
                      invalid={!!shownBp(idx, row, 'expectedYield')}
                      value={row.expectedYield}
                      onChange={(e) => updateByproduct(idx, { expectedYield: e.target.value })}
                      onBlur={() => touch(`bp-${idx}-expectedYield`)}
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
                  <Field label="Valor de recupero" htmlFor={`bp-value-${idx}`} hint="Opcional. Cuánto vale lo recuperado, por unidad." error={shownBp(idx, row, 'referenceValuePerUnit')}>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      prefix="$"
                      placeholder="0"
                      invalid={!!shownBp(idx, row, 'referenceValuePerUnit')}
                      value={row.referenceValuePerUnit}
                      onChange={(e) => updateByproduct(idx, { referenceValuePerUnit: e.target.value })}
                      onBlur={() => touch(`bp-${idx}-referenceValuePerUnit`)}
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

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancelar</Button>
          <Button type="submit" loading={create.isPending}>Crear receta</Button>
        </div>
      </form>

      {/* Crear un insumo sin salir de la receta: al crearlo queda seleccionado en la fila que lo pidió. */}
      <ExchangeRateDialog open={rateDialogOpen} onClose={() => setRateDialogOpen(false)} current={latestRate.data} />
      <NewIngredientDialog
        open={newInsumoForRow !== null}
        onClose={() => setNewInsumoForRow(null)}
        onCreated={(product) => {
          if (newInsumoForRow !== null) applyProductToRow(newInsumoForRow, product);
        }}
      />
    </div>
  );
}
