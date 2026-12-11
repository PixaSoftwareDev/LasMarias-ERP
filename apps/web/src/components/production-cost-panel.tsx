'use client';

import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { COSTO_FIJO_NOMBRE } from '@lasmarias/shared-schemas';
import type { ProductionCostBreakdown } from '@lasmarias/shared-schemas';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn, formatMoney } from '@/lib/utils';

// Panel de costo — el corazón del sistema (CLAUDE.md §4.7). Muestra el desglose REAL,
// el costo por kg destacado, y la comparación REAL vs ESTÁNDAR con el desvío en $ y %.
// Los valores llegan como string DECIMAL (o null) desde el backend; los formateamos en pesos.

// Mapa amigable de códigos de warning del backend a texto del negocio (cero jerga técnica).
const WARNING_LABELS: Record<string, string> = {
  KG_PRODUCTO_CERO: 'Todavía no se cargó producción, no se puede calcular el costo por kg.',
  LITROS_CERO: 'Esta orden no consumió leche ni masa (por ejemplo, ricota del suero): no hay rendimiento por litro.',
  SIN_RECETA: 'La orden no tiene una receta asociada.',
};

function warningLabel(w: string): string {
  return WARNING_LABELS[w] ?? w;
}

function pesos(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return '—';
  return formatMoney(n);
}

// Precio unitario con hasta 4 decimales: es el que usa la calculadora (ej. $24,8385 por litro).
// Con 2 decimales la cuenta "cantidad × precio" no da el subtotal a mano.
function precioUnit(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return '—';
  return `$${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function pct(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
}

function kg(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return '—';
  return n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
}

// Desvío: si el real está POR DEBAJO del estándar (negativo) es bueno (verde);
// por encima (positivo) es malo (rojo); 0 es neutro.
function varianceTone(value: string | null | undefined): 'good' | 'bad' | 'neutral' {
  if (value === null || value === undefined || value === '') return 'neutral';
  const n = Number(value);
  if (Number.isNaN(n) || n === 0) return 'neutral';
  return n < 0 ? 'good' : 'bad';
}

interface Props {
  breakdown: ProductionCostBreakdown;
  // Costos fijos que ya vienen dentro del costo de la masa (mozzarella, cheddar…).
  fijosMasa?: { total: string; porKg: string | null; sinFijos: string[] };
  // Ricota del suero de una masa: lo que costó ELABORARLA, aparte del suero (que es lo que
  // se le descontó a la masa). Es el número que se destaca; el costo del lote no cambia.
  costoElaborar?: { total: string; porKg: string | null; suero: string; masaCode: string };
  className?: string;
}

export function ProductionCostPanel({ breakdown, fijosMasa, costoElaborar, className }: Props) {
  const { real, estandar, variance } = breakdown;
  // En la ricota del suero no hay litros: ese aviso no dice nada nuevo, el suero ya está a la vista.
  const warnings = costoElaborar ? real.warnings.filter((w) => w !== 'LITROS_CERO') : real.warnings;
  const hasWarnings = warnings.length > 0;
  // Línea de costos fijos de planta (si la orden la tiene): se muestra aparte del resto de insumos.
  const fijo = real.detalleInsumos?.find((l) => l.name === COSTO_FIJO_NOMBRE);
  const costPerKgMissing = real.costoPorKg === null || real.costoPorKg === '';

  const netTone = variance ? varianceTone(variance.desvioCostoNeto) : 'neutral';
  const kgTone = variance ? varianceTone(variance.desvioCostoPorKg) : 'neutral';

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Costo del lote</CardTitle>
        <p className="text-sm text-foreground-muted">
          Costo real de esta elaboración, comparado con el estándar de la receta.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* Aviso si no se puede calcular (ej: no se cargó producción). */}
        {hasWarnings && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
            <ul className="space-y-0.5">
              {warnings.map((w) => (
                <li key={w}>{warningLabel(w)}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Costo por kg destacado — el número que más importa. */}
        <div className="rounded-lg border border-border-subtle bg-surface-subtle/40 p-5 text-center">
          <p className="text-sm font-medium text-foreground-muted">
            {costoElaborar ? 'Costo de elaborar por kg' : 'Costo por kg'}
          </p>
          {costoElaborar ? (
            costoElaborar.porKg === null ? (
              <p className="mt-1 text-2xl font-semibold text-foreground-muted">Sin datos</p>
            ) : (
              <>
                <p className="mt-1 font-display text-4xl font-bold text-foreground">{pesos(costoElaborar.porKg)}</p>
                <p className="mt-1 text-sm text-foreground-muted">Con el suero: {pesos(real.costoPorKg)} por kg</p>
              </>
            )
          ) : costPerKgMissing ? (
            <p className="mt-1 text-2xl font-semibold text-foreground-muted">Sin datos</p>
          ) : (
            <p className="mt-1 font-display text-4xl font-bold text-foreground">{pesos(real.costoPorKg)}</p>
          )}
          {real.rendimiento && (
            <p className="mt-1 text-sm text-foreground-muted">
              Rendimiento: {kg(real.rendimiento)} kg/litro
            </p>
          )}
        </div>

        {/* Desglose del costo real. */}
        <dl className="grid grid-cols-1 gap-y-2 text-sm sm:grid-cols-2 sm:gap-x-8">
          <div className="flex items-center justify-between border-b border-border-subtle py-1.5">
            <dt className="text-foreground-muted">
              {costoElaborar ? `Suero descontado a la masa ${costoElaborar.masaCode}` : 'Costo de leche / masa'}
            </dt>
            <dd className="font-medium">{pesos(real.costoInputs)}</dd>
          </div>
          {fijosMasa && Number(fijosMasa.total) > 0 && (
            <div className="flex items-center justify-between border-b border-border-subtle py-1.5 pl-4 text-sm">
              <dt className="text-foreground-muted">
                incluye costos fijos de la masa{fijosMasa.porKg ? ` (${pesos(fijosMasa.porKg)} por kg)` : ''}
              </dt>
              <dd>{pesos(fijosMasa.total)}</dd>
            </div>
          )}
          {fijosMasa && fijosMasa.sinFijos.length > 0 && (
            <p className="flex items-start gap-2 py-1.5 text-sm text-amber-800 sm:col-span-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span>Masa sin costos fijos: {fijosMasa.sinFijos.join(', ')}</span>
            </p>
          )}
          <div className="flex items-center justify-between border-b border-border-subtle py-1.5">
            <dt className="text-foreground-muted">Costo de insumos</dt>
            <dd className="font-medium">{pesos(real.costoInsumos)}</dd>
          </div>
          {fijo && (
            <div className="flex items-center justify-between border-b border-border-subtle py-1.5 pl-4 text-sm">
              <dt className="text-foreground-muted">incluye costos fijos de planta ({precioUnit(fijo.unitCost)} por litro)</dt>
              <dd>{pesos(fijo.subtotal)}</dd>
            </div>
          )}
          <div className="flex items-center justify-between border-b border-border-subtle py-1.5">
            <dt className="text-foreground-muted">Costo bruto</dt>
            <dd className="font-medium">{pesos(real.costoBruto)}</dd>
          </div>
          <div className="flex items-center justify-between border-b border-border-subtle py-1.5">
            <dt className="text-foreground-muted">Valor recuperado de subproductos</dt>
            <dd className="font-medium text-primary-700">− {pesos(real.valorSubproductos)}</dd>
          </div>
          <div className="flex items-center justify-between py-1.5 sm:col-span-2">
            <dt className="text-base font-semibold text-foreground">Costo neto del lote</dt>
            <dd className="text-base font-bold text-foreground">{pesos(real.costoNeto)}</dd>
          </div>
          {costoElaborar && (
            <div className="flex items-center justify-between border-t border-border-subtle py-1.5 sm:col-span-2">
              <dt className="text-foreground-muted">Costo de elaborar (sin el suero)</dt>
              <dd className="font-medium">{pesos(costoElaborar.total)}</dd>
            </div>
          )}
        </dl>

        {/* Detalle línea por línea (cantidad × precio = subtotal), verificable a mano.
            Las órdenes cerradas antes de que existiera este detalle no lo tienen guardado. */}
        {((real.detalleInputs?.length ?? 0) > 0 || (real.detalleInsumos?.length ?? 0) > 0) && (
          <div>
            <p className="mb-2 text-sm font-semibold text-foreground">Detalle, línea por línea</p>
            <div className="overflow-x-auto rounded-lg border border-border-subtle">
              <table className="w-full min-w-[24rem] text-sm">
                <thead className="bg-surface-subtle/40 text-xs uppercase tracking-wide text-foreground-muted">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Concepto</th>
                    <th className="px-3 py-2 text-right font-medium">Cantidad</th>
                    <th className="px-3 py-2 text-right font-medium">Precio unit.</th>
                    <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {(real.detalleInputs ?? []).map((l) => (
                    <tr key={`input-${l.name}`} className="border-t border-border-subtle">
                      <td className="px-3 py-2">
                        {l.name}{' '}
                        <span className="text-xs text-foreground-muted">
                          {l.name.startsWith('Suero de ') ? '(valor de la ricota)' : '(leche / masa)'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">{kg(l.cantidad)}</td>
                      <td className="px-3 py-2 text-right">{precioUnit(l.unitCost)}</td>
                      <td className="px-3 py-2 text-right font-medium">{pesos(l.subtotal)}</td>
                    </tr>
                  ))}
                  {(real.detalleInsumos ?? []).map((l) => (
                    <tr key={`insumo-${l.name}`} className="border-t border-border-subtle">
                      <td className="px-3 py-2">{l.name}</td>
                      <td className="px-3 py-2 text-right">{kg(l.cantidad)}</td>
                      <td className="px-3 py-2 text-right">{precioUnit(l.unitCost)}</td>
                      <td className="px-3 py-2 text-right font-medium">{pesos(l.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-xs text-foreground-muted">
              El precio de cada insumo se toma de su ficha en Productos al cerrar la orden.
            </p>
          </div>
        )}

        {/* REAL vs ESTÁNDAR con desvío resaltado. Solo si la receta tiene rendimiento
            esperado; si no, mostramos únicamente el costo real (pedido #12). */}
        {!estandar || !variance ? (
          <p className="rounded-lg border border-border-subtle bg-surface-subtle/40 px-3 py-2 text-xs text-foreground-muted">
            La receta no tiene un rendimiento esperado cargado, así que se muestra solo el costo real (sin comparación con el estándar).
          </p>
        ) : (
        <div>
          <p className="mb-2 text-sm font-semibold text-foreground">Real vs. estándar</p>
          <div className="overflow-hidden rounded-lg border border-border-subtle">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle/40 text-xs uppercase tracking-wide text-foreground-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Indicador</th>
                  <th className="px-3 py-2 text-right font-medium">Real</th>
                  <th className="px-3 py-2 text-right font-medium">Estándar</th>
                  <th className="px-3 py-2 text-right font-medium">Desvío</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-border-subtle">
                  <td className="px-3 py-2 text-foreground-muted">Costo neto</td>
                  <td className="px-3 py-2 text-right font-medium">{pesos(real.costoNeto)}</td>
                  <td className="px-3 py-2 text-right text-foreground-muted">{pesos(estandar.costoNeto)}</td>
                  <td className="px-3 py-2 text-right">
                    <VarianceCell tone={netTone} amount={pesos(variance.desvioCostoNeto)} percent={pct(variance.desvioCostoNetoPct)} />
                  </td>
                </tr>
                <tr className="border-t border-border-subtle">
                  <td className="px-3 py-2 text-foreground-muted">{costoElaborar ? 'Costo por kg (con el suero)' : 'Costo por kg'}</td>
                  <td className="px-3 py-2 text-right font-medium">{pesos(real.costoPorKg)}</td>
                  <td className="px-3 py-2 text-right text-foreground-muted">{pesos(estandar.costoPorKg)}</td>
                  <td className="px-3 py-2 text-right">
                    <VarianceCell tone={kgTone} amount={pesos(variance.desvioCostoPorKg)} percent={pct(variance.desvioCostoPorKgPct)} />
                  </td>
                </tr>
                <tr className="border-t border-border-subtle">
                  <td className="px-3 py-2 text-foreground-muted">Rendimiento (kg/l)</td>
                  <td className="px-3 py-2 text-right font-medium">{kg(real.rendimiento)}</td>
                  <td className="px-3 py-2 text-right text-foreground-muted">{kg(estandar.rendimiento)}</td>
                  <td className="px-3 py-2 text-right text-foreground-muted">
                    {variance.desvioRendimiento ? `${kg(variance.desvioRendimiento)} (${pct(variance.desvioRendimientoPct)})` : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-foreground-muted">
            En verde, el costo real quedó por debajo del estándar; en rojo, por encima.
          </p>
        </div>
        )}
      </CardContent>
    </Card>
  );
}

function VarianceCell({ tone, amount, percent }: { tone: 'good' | 'bad' | 'neutral'; amount: string; percent: string }) {
  const Icon = tone === 'good' ? ArrowDownRight : tone === 'bad' ? ArrowUpRight : Minus;
  return (
    <span
      className={cn(
        'inline-flex items-center justify-end gap-1 font-semibold',
        tone === 'good' && 'text-primary-700',
        tone === 'bad' && 'text-red-600',
        tone === 'neutral' && 'text-foreground-muted',
      )}
    >
      <Icon className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
      <span>
        {amount} {percent !== '—' && <span className="font-normal">({percent})</span>}
      </span>
    </span>
  );
}
