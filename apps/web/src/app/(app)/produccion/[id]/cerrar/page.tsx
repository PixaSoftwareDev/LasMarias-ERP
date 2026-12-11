'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, GitBranch, Lock, Package, Save, ShoppingCart, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { ProductionCostPanel } from '@/components/production-cost-panel';
import { productionApi, inventoryApi, productsApi } from '@/features/api';
import { ApiError } from '@/lib/api-client';
import { type ProductionOrder } from '@lasmarias/shared-schemas';
import { OutputFields } from '@/components/production/output-fields';
import { FormatOutputs, type FormatRow } from '@/components/production/format-outputs';
import { RecalcularReceta } from '@/components/production/recalcular-receta';
import { EnvasesUsados, envaseSinBultos, envasesCorregidos, useEnvasesReceta } from '@/components/production/envases-usados';
import { InsumosFaltantes } from '@/components/production/insumos-faltantes';
import {
  RicotaDelSueroFila,
  SueroDescuentoPrevio,
  SueroResultado,
  mostrarAvisos,
  useRicotaDelSuero,
} from '@/components/production/suero-masa';

// Pantalla de cierre de orden (CLAUDE.md §4.3): se cargan las salidas reales por producto
// y al cerrar se muestra el panel de costo. El cierre es definitivo.

export default function CloseProductionPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const router = useRouter();
  const queryClient = useQueryClient();

  const orderQuery = useQuery({
    queryKey: ['production-order', id],
    queryFn: () => productionApi.get(id),
  });
  const order = orderQuery.data;

  const warehousesQuery = useQuery({
    queryKey: ['warehouses'],
    queryFn: () => inventoryApi.listWarehouses(),
  });

  // Ficha de cada producto: define si se cuenta por bultos y cuántos kg trae uno.
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: () => productsApi.list() });
  const productById = useMemo(
    () => new Map((productsQuery.data ?? []).map((p) => [p.id, p])),
    [productsQuery.data],
  );

  // Cantidad real por producto (kg). La indexamos por productId.
  const [quantities, setQuantities] = useState<Record<string, number | undefined>>({});
  // Bultos (bolsas/cajas) por producto. Opcional: si no se cargan, el lote va sin bultos.
  const [bultos, setBultos] = useState<Record<string, number | undefined>>({});
  // Otros formatos de la misma tachada (plancha + cilindro). Cada uno hace su lote al cerrar.
  const [formatos, setFormatos] = useState<FormatRow[]>([]);
  // Cámara/sector destino de los lotes de producto generados al cerrar (opcional).
  const [warehouseId, setWarehouseId] = useState<string>('');
  // Rendimiento ESPERADO (kg/litro) cargado a mano al cerrar (opcional). Si se carga,
  // habilita la comparación real vs estándar (pedido #12).
  const [expectedYield, setExpectedYield] = useState<string>('');
  // Envases corregidos a mano (productId → unidades; vacío = lo que dice la receta).
  const [envases, setEnvases] = useState<Record<string, string>>({});
  // La orden cerrada (con costBreakdown) tras un cierre exitoso.
  const [closedOrder, setClosedOrder] = useState<ProductionOrder | null>(null);

  // Precarga lo que ya se anotó en la orden sin cerrarla (la crema guardada el día de la
  // elaboración). Así, al día siguiente, el operario solo escribe los kg de masa.
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!order || prefilled || order.status === 'closed') return;
    if (order.actualOutputs.length > 0) {
      setQuantities((q) => ({
        ...q,
        ...Object.fromEntries(order.actualOutputs.map((o) => [o.productId, o.quantity])),
      }));
      setBultos((b) => ({
        ...b,
        ...Object.fromEntries(
          order.actualOutputs.filter((o) => o.bultos != null).map((o) => [o.productId, o.bultos]),
        ),
      }));
    }
    setPrefilled(true);
  }, [order, prefilled]);

  // Si la orden ya está cerrada, mostramos directo su panel de costo.
  useEffect(() => {
    if (order && order.status === 'closed' && !closedOrder) {
      setClosedOrder(order);
    }
  }, [order, closedOrder]);

  const close = useMutation({
    mutationFn: () =>
      productionApi.close(id, {
        actualOutputs: [
          ...(order?.expectedOutputs ?? []).filter((o) => !esRicotaDelSuero(o.productId)).map((o) => ({
            productId: o.productId,
            quantity: Number(quantities[o.productId] ?? 0),
            bultos: bultos[o.productId] != null ? Number(bultos[o.productId]) : undefined,
            isPrincipal: o.isPrincipal,
          })),
          ...formatosValidos.map((f) => ({
            productId: f.productId,
            quantity: Number(f.kg),
            bultos: f.bultos != null ? Number(f.bultos) : undefined,
            isPrincipal: false,
            isFormat: true,
          })),
        ],
        warehouseId: warehouseId || undefined,
        expectedYieldKgPerLiter:
          expectedYield !== '' && Number(expectedYield) > 0 ? Number(expectedYield) : undefined,
        envases: envasesCorregidos(envases),
      }),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ['production-orders'] });
      queryClient.invalidateQueries({ queryKey: ['production-order', id] });
      setClosedOrder(r);
      toast.success(`Orden ${r.code} cerrada`);
      mostrarAvisos(r);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo cerrar la orden'),
  });

  // Guardar lo que salió HOY sin cerrar: la crema se desnata el día de la elaboración y la
  // masa se pesa al día siguiente (pedido del dueño, 29/10/2026). Desde el 04/11/2026 el
  // subproducto guardado entra al stock en el acto (genera su lote), así la crema se puede
  // pasteurizar el mismo día. El costo de la orden se sigue calculando al cerrar.
  const guardarAvance = useMutation({
    mutationFn: () =>
      productionApi.saveProgress(id, {
        outputs: byproducts.filter((o) => !esRicotaDelSuero(o.productId)).map((o) => ({
          productId: o.productId,
          quantity: Number(quantities[o.productId] ?? 0),
          bultos: bultos[o.productId] != null ? Number(bultos[o.productId]) : undefined,
        })),
      }),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ['production-orders'] });
      queryClient.invalidateQueries({ queryKey: ['production-order', id] });
      // Lo guardado ya está en el stock: refrescar las pantallas que lo muestran.
      queryClient.invalidateQueries({ queryKey: ['stock'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['consumable-batches'] });
      queryClient.invalidateQueries({ queryKey: ['product-batches'] });
      toast.success(`Guardado en la orden ${r.code}: lo de hoy ya está en el stock. Cuando peses el producto, cerrala.`);
      router.push('/produccion');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar'),
  });

  const principal = useMemo(
    () => (order?.expectedOutputs ?? []).filter((o) => o.isPrincipal),
    [order],
  );
  const byproducts = useMemo(
    () => (order?.expectedOutputs ?? []).filter((o) => !o.isPrincipal),
    [order],
  );
  // Masa: la ricota del suero no se carga acá, la suma la orden de ricota al cerrar.
  const ricotaDelSuero = useRicotaDelSuero(order?.recipeId, order?.recipeVersionId);
  const esRicotaDelSuero = (productId: string) => ricotaDelSuero.some((b) => b.destinationProductId === productId);
  const hayCargables = byproducts.some((o) => !esRicotaDelSuero(o.productId));

  // Formatos con producto y kg cargados (los vacíos se ignoran).
  const formatosValidos = formatos.filter((f) => f.productId && f.kg != null && f.kg > 0);
  const formatoIncompleto = formatos.some((f) => f.productId && !(f.kg != null && f.kg > 0));
  const canClose = principal.some((o) => Number(quantities[o.productId] ?? 0) > 0) && !formatoIncompleto;
  const envasesReceta = useEnvasesReceta(order?.recipeId, order?.recipeVersionId);
  // Para guardar sin cerrar alcanza con que haya un subproducto cargado.
  const hayAlgoQueGuardar = byproducts.some(
    (o) => !esRicotaDelSuero(o.productId) && Number(quantities[o.productId] ?? 0) > 0,
  );

  // Rendimiento real EN VIVO = kg de producto (principal + otros formatos) ÷ litros de la orden.
  const principalKg =
    principal.reduce((a, o) => a + Number(quantities[o.productId] ?? 0), 0) +
    formatosValidos.reduce((a, f) => a + Number(f.kg), 0);
  // Bultos de la tachada (principal + formatos): cuántos envases "por bulto" se usan.
  const bultosTachada =
    principal.reduce((a, o) => a + Number(bultos[o.productId] ?? 0), 0) +
    formatosValidos.reduce((a, f) => a + Number(f.bultos ?? 0), 0);
  // La bolsa/caja va una por bulto: sin bultos no se puede cerrar (se avisa antes).
  const sinBultos = envaseSinBultos(envasesReceta, bultosTachada, envases);
  const realYield = order && order.totalMilkLiters > 0 && principalKg > 0 ? principalKg / order.totalMilkLiters : null;

  if (orderQuery.isLoading) {
    return <Card className="h-64 animate-pulse bg-surface-subtle" />;
  }

  if (!order) {
    return <Card className="p-8 text-center text-sm text-foreground-muted">No se encontró la orden.</Card>;
  }

  // Vista de orden ya cerrada: panel de costo + confirmación.
  if (closedOrder) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={`Orden ${closedOrder.code}`}
          description="Orden cerrada. El detalle de costo es definitivo."          action={
            <Button asChild variant="ghost">
              <Link href="/produccion">
                <ArrowLeft className="h-4 w-4" /> Volver
              </Link>
            </Button>
          }
        />

        {close.isSuccess && (
          <div className="flex items-center gap-2 rounded-lg border border-primary-100 bg-primary-50 p-3 text-sm text-primary-700">
            <CheckCircle2 className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            <span>Producción cargada y orden cerrada. Se generaron los lotes de cada producto.</span>
          </div>
        )}

        <InsumosFaltantes faltantes={closedOrder.costBreakdown?.insumosFaltantes} />
        <SueroResultado order={closedOrder} />

        {closedOrder.costBreakdown ? (
          <ProductionCostPanel
            breakdown={closedOrder.costBreakdown}
            fijosMasa={closedOrder.costosFijosMasa}
            costoElaborar={closedOrder.costoElaborar}
          />
        ) : (
          <Card className="p-6 text-center text-sm text-foreground-muted">
            Esta orden no tiene desglose de costo disponible.
          </Card>
        )}

        <RecalcularReceta order={closedOrder} onDone={setClosedOrder} />

        {/* Entrada natural a la trazabilidad: seguir cada lote producido. */}
        {closedOrder.actualOutputs.some((o) => o.batchId) && (
          <Card>
            <CardHeader>
              <CardTitle>Seguí estos lotes</CardTitle>
              <p className="text-sm text-foreground-muted">Mirá el recorrido completo: de qué leche salió y a qué clientes llegó.</p>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {closedOrder.actualOutputs
                .filter((o) => o.batchId)
                .map((o) => (
                  <div key={o.batchId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle px-3 py-2">
                    <span className="text-sm">
                      <span className="font-medium text-foreground">{o.productName}</span>{' '}
                      <span className="font-mono text-xs text-foreground-muted">{o.batchCode}</span>
                    </span>
                    <Button asChild size="sm" variant="secondary">
                      <Link href={`/trazabilidad?lote=${o.batchId}`}>
                        <GitBranch className="h-4 w-4" /> Ver recorrido
                      </Link>
                    </Button>
                  </div>
                ))}
            </CardContent>
          </Card>
        )}

        {/* Siguiente paso del pipeline: el producto ya está en stock, listo para vender. */}
        <Card className="border-primary-200 bg-primary-50/40">
          <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-foreground">
              <span className="font-medium">¿Qué sigue?</span> El producto ya entró al stock. Podés despacharlo cuando quieras.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary">
                <Link href="/inventario"><Package className="h-4 w-4" /> Ver en stock</Link>
              </Button>
              <Button asChild>
                <Link href="/ventas"><ShoppingCart className="h-4 w-4" /> Vender</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Vista de cierre: cargar salidas reales.
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Cargar producción — ${order.code}`}
        description={`Receta: ${order.recipeName}. Anotá los kilos reales de cada producto y cerrá la orden.`}        action={
          <Button asChild variant="ghost">
            <Link href="/produccion">
              <ArrowLeft className="h-4 w-4" /> Volver
            </Link>
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Producto principal</CardTitle>
          <p className="text-sm text-foreground-muted">Lo que se elaboró en esta orden.</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {principal.map((o) => (
            <OutputFields
              key={o.productId}
              output={o}
              product={productById.get(o.productId)}
              kg={quantities[o.productId]}
              bultos={bultos[o.productId]}
              placeholder="Ej: 120"
              onKg={(v) => setQuantities((q) => ({ ...q, [o.productId]: v }))}
              onBultos={(v) => setBultos((b) => ({ ...b, [o.productId]: v }))}
            />
          ))}
          {order.wheyFromOrderId && <SueroDescuentoPrevio order={order} kg={principalKg} />}
        </CardContent>
      </Card>

      {principal[0] && (
        <Card>
          <CardHeader>
            <CardTitle>¿Salió también en otro formato?</CardTitle>
            <p className="text-sm text-foreground-muted">
              Si de esta misma tachada salieron, por ejemplo, planchas y también cilindros, cargá acá los kg del otro formato. Comparte el mismo costo por kg y suma al rendimiento.
            </p>
          </CardHeader>
          <CardContent>
            <FormatOutputs
              rows={formatos}
              onChange={setFormatos}
              products={productsQuery.data ?? []}
              principalProductId={principal[0].productId}
            />
            {formatoIncompleto && (
              <p className="mt-2 text-xs font-medium text-amber-700">Cargá los kg del formato agregado (o quitalo).</p>
            )}
          </CardContent>
        </Card>
      )}

      {byproducts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Subproductos</CardTitle>
            <p className="text-sm text-foreground-muted">
              Crema, ricota, suero u otros. Cargá lo que realmente se obtuvo (su valor baja el costo del producto principal).
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {byproducts.map((o) => {
              const ricota = ricotaDelSuero.find((b) => b.destinationProductId === o.productId);
              if (ricota) return <RicotaDelSueroFila key={o.productId} order={order} name={ricota.name} />;
              return (
                <OutputFields
                  key={o.productId}
                  output={o}
                  product={productById.get(o.productId)}
                  kg={quantities[o.productId]}
                  bultos={bultos[o.productId]}
                  placeholder="Ej: 15"
                  onKg={(v) => setQuantities((q) => ({ ...q, [o.productId]: v }))}
                  onBultos={(v) => setBultos((b) => ({ ...b, [o.productId]: v }))}
                />
              );
            })}

            {/* ¿La crema sale hoy y el producto se pesa mañana? Se guarda lo de hoy, entra al
                stock en el acto (se puede pasteurizar ya) y la orden queda en curso. */}
            {hayCargables && (
            <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-subtle p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-foreground-muted">
                ¿Hoy sacaste la crema y el producto lo pesás mañana? Guardá lo que salió hoy sin cerrar la orden: <span className="font-medium text-foreground">entra al stock ya</span> (la podés usar en otra elaboración) y mañana cargás solo los kg.
              </p>
              <Button
                variant="secondary"
                onClick={() => guardarAvance.mutate()}
                loading={guardarAvance.isPending}
                loadingText="Guardando..."
                disabled={!hayAlgoQueGuardar}
                className="sm:flex-shrink-0"
              >
                <Save className="h-4 w-4" /> Guardar lo de hoy
              </Button>
            </div>
            )}
          </CardContent>
        </Card>
      )}

      <EnvasesUsados
        recipeId={order.recipeId}
        recipeVersionId={order.recipeVersionId}
        kg={principalKg}
        bultos={bultosTachada}
        value={envases}
        onChange={setEnvases}
      />

      <Card>
        <CardHeader>
          <CardTitle>Rendimiento</CardTitle>
          <p className="text-sm text-foreground-muted">
            El rendimiento real se calcula solo con los kg que cargaste. Si querés comparar contra un esperado, cargalo (opcional).
          </p>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Rendimiento esperado (kg por litro)" htmlFor="expectedYield" hint="Opcional. Ej: 0.10 = 100 kg cada 1000 L. Habilita el real vs esperado.">
            <Input
              id="expectedYield"
              type="number"
              inputMode="decimal"
              step="0.001"
              min={0}
              placeholder="Ej: 0.10"
              value={expectedYield}
              onChange={(e) => setExpectedYield(e.target.value)}
            />
          </Field>
          <div className="flex flex-col justify-end">
            <p className="mb-1.5 text-sm font-medium text-foreground">Rendimiento real (en vivo)</p>
            <p className="flex min-h-touch items-center text-base font-semibold text-foreground">
              {realYield != null
                ? `${realYield.toLocaleString('es-AR', { maximumFractionDigits: 4 })} kg/L`
                : <span className="text-sm font-normal text-foreground-muted">Cargá los kg para verlo.</span>}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cámara / sector destino</CardTitle>
          <p className="text-sm text-foreground-muted">Opcional. Dónde se guardan los lotes de producto al cerrar la orden.</p>
        </CardHeader>
        <CardContent>
          <Field label="Cámara / sector" htmlFor="warehouseId" hint="Si no elegís, los lotes quedan sin asignar.">
            <select
              id="warehouseId"
              className="flex min-h-touch w-full rounded-md border border-border bg-surface-elevated px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
            >
              <option value="">Sin asignar</option>
              {(warehousesQuery.data ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3">
        {sinBultos ? (
          <p className="flex items-center gap-1.5 text-sm font-medium text-danger" role="alert">
            <TriangleAlert className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            Cargá los bultos: {sinBultos} va uno por bulto.
          </p>
        ) : (
          <p className="hidden text-sm text-foreground-muted sm:flex sm:items-center sm:gap-1.5">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Cerrar la orden es definitivo.
          </p>
        )}
        <div className="flex w-full gap-2 sm:w-auto">
          <Button variant="ghost" onClick={() => router.push('/produccion')}>
            Cancelar
          </Button>
          <Button
            onClick={() => close.mutate()}
            loading={close.isPending}
            loadingText="Cerrando..."
            disabled={!canClose || !!sinBultos}
          >
            Cerrar orden
          </Button>
        </div>
      </div>
    </div>
  );
}
