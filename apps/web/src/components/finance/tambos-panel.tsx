'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, ChevronRight, HandCoins, Milk, Pencil, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { milkPricesApi, producersApi } from '@/features/api';
import { ApiError } from '@/lib/api-client';
import { useConfirm } from '@/hooks/use-confirm';
import { formatMoney as money, formatDate as dateFmt } from '@/lib/utils';
import { TableSkeleton } from '@/components/ui/skeleton';
import type { ProducerBalance, ProducerPayment, ProducerReceptionLine } from '@lasmarias/shared-schemas';

function balanceTone(b: number) {
  if (b > 0.005) return 'text-danger';
  if (b < -0.005) return 'text-primary-700';
  return 'text-foreground-muted';
}

// Etiqueta del mes actual y los últimos 11, en formato YYYY-MM.
function recentMonths(): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({ value, label: d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' }) });
  }
  return out;
}

const SELECT_CLASS =
  'min-h-touch w-full rounded-md border border-border bg-surface-elevated px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:w-56';

const ICON_BUTTON =
  'flex min-h-touch min-w-touch items-center justify-center rounded-md text-foreground-muted transition-colors hover:bg-surface-subtle hover:text-foreground disabled:opacity-30';

// El pago guarda el día elegido como medianoche UTC: se muestra ese día tal cual
// (con la hora local de Argentina se vería el día anterior).
const payDay = (iso: string) => dateFmt(iso.slice(0, 10));

function invalidatePayments(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['producer-accounts'] });
  queryClient.invalidateQueries({ queryKey: ['producer-account'] });
  queryClient.invalidateQueries({ queryKey: ['cash-flow'] });
  queryClient.invalidateQueries({ queryKey: ['cash-movements'] });
  queryClient.invalidateQueries({ queryKey: ['finance-accounts'] });
}

// Alta de un pago o corrección de uno mal cargado (`editing`): en ese caso se puede
// cambiar también el tambo, para pasar el pago a donde va.
function PaymentForm({
  producerId,
  producerName,
  editing,
  onDone,
}: {
  producerId: string;
  producerName: string;
  editing?: ProducerPayment;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const router = useRouter();
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [occurredAt, setOccurredAt] = useState(() =>
    editing ? editing.occurredAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
  );
  const [method, setMethod] = useState(editing?.method ?? '');
  const [tambo, setTambo] = useState(producerId);
  const tambosQuery = useQuery({
    queryKey: ['producer-accounts'],
    queryFn: () => producersApi.accounts(),
    enabled: !!editing,
  });
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const register = useMutation({
    mutationFn: () =>
      producersApi.registerPayment({
        producerId,
        amount: Number(amount),
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : undefined,
        method: method || undefined,
      }),
    onSuccess: (p) => {
      invalidatePayments(queryClient);
      toast.success(`Pago de ${money(p.amount)} registrado.`, {
        action: { label: 'Ver en caja', onClick: () => router.push('/caja') },
      });
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo registrar el pago.'),
  });

  const update = useMutation({
    mutationFn: () =>
      producersApi.updatePayment(editing!.id, {
        producerId: tambo,
        amount: Number(amount),
        occurredAt: occurredAt ? new Date(occurredAt).toISOString() : undefined,
        method: method || null,
      }),
    onSuccess: () => {
      invalidatePayments(queryClient);
      toast.success('Pago corregido.');
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo corregir el pago.'),
  });

  const pending = register.isPending || update.isPending;
  const canSave = Number(amount) > 0 && !!occurredAt && !pending;

  async function handleSave() {
    if (editing) {
      update.mutate();
      return;
    }
    const ok = await confirm({
      title: 'Confirmar pago',
      message: `Vas a registrar un pago de ${money(Number(amount))} a ${producerName}. Se va a descontar del saldo y queda como egreso en el flujo de caja.`,
      confirmLabel: 'Registrar pago',
    });
    if (ok) register.mutate();
  }

  return (
    <div ref={cardRef}>
    <Card>
      <CardHeader><CardTitle>{editing ? 'Corregir pago' : 'Registrar pago'}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {editing && (
          <Field label="Tambo" htmlFor="pay-tambo">
            <select id="pay-tambo" className={SELECT_CLASS.replace('sm:w-56', 'sm:w-80')} value={tambo} onChange={(e) => setTambo(e.target.value)}>
              {(tambosQuery.data ?? [{ producerId, producerName }]).map((t) => (
                <option key={t.producerId} value={t.producerId}>{t.producerName}</option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Monto" htmlFor="pay-amount" required>
            <Input id="pay-amount" autoFocus type="number" inputMode="decimal" step="0.01" min={0} prefix="$" placeholder="Ej: 150000" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && canSave) { e.preventDefault(); void handleSave(); } }} />
          </Field>
          <Field label="Fecha" htmlFor="pay-date">
            <Input id="pay-date" type="date" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} />
          </Field>
          <Field label="Método" htmlFor="pay-method" hint="Efectivo, transferencia, cheque…">
            <Input id="pay-method" placeholder="Transferencia" value={method} onChange={(e) => setMethod(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {editing && <Button variant="ghost" onClick={onDone} disabled={pending}>Cancelar</Button>}
          <Button onClick={() => void handleSave()} loading={pending} loadingText="Guardando…" disabled={!canSave}>
            <HandCoins className="h-4 w-4" /> {editing ? 'Guardar cambios' : 'Registrar pago'}
          </Button>
        </div>
      </CardContent>
    </Card>
    </div>
  );
}

// Campo para escribir el $/L de un viaje. "+ IVA" le suma la alícuota a lo escrito.
function TripPriceInput({
  value,
  current,
  ivaRate,
  onChange,
  onEnter,
  onEscape,
}: {
  value: string;
  current: number;
  ivaRate?: number;
  onChange: (value: string) => void;
  onEnter: () => void;
  onEscape: () => void;
}) {
  const n = Number(value);
  const lejos = value.trim() !== '' && current > 0 && Math.abs(n - current) / current > 0.3;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center justify-end gap-2">
        <Input
          autoFocus
          aria-label="Precio por litro"
          className="w-32 text-right"
          type="number"
          inputMode="decimal"
          step="0.0001"
          min={0}
          prefix="$"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); onEnter(); }
            if (e.key === 'Escape') onEscape();
          }}
        />
        {ivaRate != null && (
          <Button variant="secondary" size="sm" disabled={!(n > 0)} onClick={() => onChange(String(Number(((n * (100 + ivaRate)) / 100).toFixed(4))))}>
            + IVA
          </Button>
        )}
      </div>
      {lejos && <span className="text-xs text-amber-700">Muy distinto al precio actual ({money(current)})</span>}
    </div>
  );
}

function AccountDetail({ producerId, onBack }: { producerId: string; onBack: () => void }) {
  const months = useMemo(recentMonths, []);
  const [month, setMonth] = useState(months[0]!.value);
  const [showPayment, setShowPayment] = useState(false);
  const [editingPayment, setEditingPayment] = useState<ProducerPayment | null>(null);
  // Viaje cuyo precio se está corrigiendo (uno a la vez) y lo que se va escribiendo.
  const [trip, setTrip] = useState<{ receptionId: string; value: string } | null>(null);
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const detailQuery = useQuery({
    queryKey: ['producer-account', producerId, month],
    queryFn: () => producersApi.account(producerId, month),
  });
  // Solo para el atajo "+ IVA": la alícuota de la empresa viene con los precios del mes.
  const ivaQuery = useQuery({ queryKey: ['milk-prices', month], queryFn: () => milkPricesApi.get(month) });
  const ivaRate = ivaQuery.data?.ivaRate;

  const deletePayment = useMutation({
    mutationFn: (id: string) => producersApi.deletePayment(id),
    onSuccess: () => {
      invalidatePayments(queryClient);
      toast.success('Pago borrado.');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo borrar el pago.'),
  });

  const saveTrip = useMutation({
    mutationFn: (v: { receptionId: string; price: number | null }) =>
      milkPricesApi.setTripPrice(v.receptionId, producerId, v.price),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['producer-account'] });
      queryClient.invalidateQueries({ queryKey: ['producer-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['milk-prices'] });
      const elaborados = Number(res.litrosYaElaborados);
      toast.success('Precio actualizado.', {
        description:
          elaborados > 0 ? `${elaborados.toLocaleString('es-AR')} L ya elaborados quedan con el costo anterior.` : undefined,
      });
      setTrip(null);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'No se pudo cambiar el precio.'),
  });

  async function handleDeletePayment(p: ProducerPayment, producerName: string) {
    const ok = await confirm({
      title: 'Borrar pago',
      message: `${money(p.amount)} a ${producerName} del ${payDay(p.occurredAt)}.`,
      confirmLabel: 'Borrar',
      destructive: true,
    });
    if (ok) deletePayment.mutate(p.id);
  }

  if (detailQuery.isLoading) return <TableSkeleton rows={6} />;
  if (detailQuery.isError || !detailQuery.data) return <p className="text-sm text-danger">No se pudo cargar la cuenta.</p>;

  const d = detailQuery.data;
  // Precio escrito, ya como número; null si todavía no es un precio válido.
  const tripPrice = trip && trip.value.trim() !== '' && Number(trip.value) >= 0 ? Number(trip.value) : null;
  const label = d.balance > 0.005 ? 'Le debés' : d.balance < -0.005 ? 'A favor' : 'Al día';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" /> Volver a tambos
        </Button>
        <Button onClick={() => { setEditingPayment(null); setShowPayment((s) => !s); }}>
          <HandCoins className="h-4 w-4" /> {showPayment ? 'Cerrar' : 'Registrar pago'}
        </Button>
      </div>

      <Card>
        <CardContent className="pt-6">
          <p className="text-base font-medium text-foreground">{d.producerName}</p>
          <p className="mt-3 text-xs uppercase tracking-wide text-foreground-muted">Saldo</p>
          <div className="flex items-baseline gap-3">
            <p className={`font-display text-3xl font-bold tracking-tight ${balanceTone(d.balance)}`}>{money(d.balance)}</p>
            <span className="text-sm text-foreground-muted">{label}</span>
          </div>
        </CardContent>
      </Card>

      {showPayment && !editingPayment && <PaymentForm producerId={producerId} producerName={d.producerName} onDone={() => setShowPayment(false)} />}
      {editingPayment && (
        <PaymentForm
          key={editingPayment.id}
          producerId={producerId}
          producerName={d.producerName}
          editing={editingPayment}
          onDone={() => setEditingPayment(null)}
        />
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <span className="text-sm font-medium text-foreground">Liquidación del mes:</span>
        <select className={SELECT_CLASS} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mes">
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>

      <section>
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-foreground">
          <Milk className="h-5 w-5 text-secondary-600" aria-hidden="true" /> Leche recibida
        </h2>
        <DataTable
          data={d.receptions}
          getKey={(r) => r.receptionId}
          emptyText="No hubo recepciones en el mes elegido."
          columns={[
            { key: 'date', header: 'Fecha', secondary: true, render: (r) => dateFmt(r.receivedAt), sortValue: (r) => new Date(r.receivedAt).getTime() },
            { key: 'code', header: 'Lote', primary: true, render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'liters', header: 'Litros', align: 'right', render: (r) => r.liters.toLocaleString('es-AR'), sortValue: (r) => r.liters },
            {
              key: 'price',
              header: '$/L',
              align: 'right',
              render: (r) =>
                trip?.receptionId === r.receptionId ? (
                  <TripPriceInput
                    value={trip.value}
                    current={r.pricePerLiter}
                    ivaRate={ivaRate}
                    onChange={(value) => setTrip({ receptionId: r.receptionId, value })}
                    onEnter={() => tripPrice !== null && !saveTrip.isPending && saveTrip.mutate({ receptionId: r.receptionId, price: tripPrice })}
                    onEscape={() => setTrip(null)}
                  />
                ) : (
                  <span>
                    {money(r.pricePerLiter)}
                    {r.priceManual && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">a mano</span>}
                  </span>
                ),
            },
            {
              key: 'amount',
              header: 'Importe',
              align: 'right',
              render: (r) => money(trip?.receptionId === r.receptionId && tripPrice !== null ? r.liters * tripPrice : r.amount),
              sortValue: (r) => r.amount,
            },
            {
              key: 'actions',
              header: '',
              align: 'right',
              render: (r: ProducerReceptionLine) =>
                trip?.receptionId === r.receptionId ? (
                  <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                    {r.priceManual && (
                      <Button variant="ghost" size="sm" disabled={saveTrip.isPending} onClick={() => saveTrip.mutate({ receptionId: r.receptionId, price: null })}>
                        Precio del mes
                      </Button>
                    )}
                    <button type="button" aria-label="Cancelar" className={ICON_BUTTON} disabled={saveTrip.isPending} onClick={() => setTrip(null)}>
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <Button size="sm" loading={saveTrip.isPending} loadingText="Guardando…" disabled={tripPrice === null} onClick={() => tripPrice !== null && saveTrip.mutate({ receptionId: r.receptionId, price: tripPrice })}>
                      Guardar
                    </Button>
                  </div>
                ) : (
                  <button type="button" aria-label={`Cambiar precio del viaje ${r.code}`} className={`${ICON_BUTTON} ml-auto`} onClick={() => setTrip({ receptionId: r.receptionId, value: String(r.pricePerLiter) })}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                ),
            },
          ]}
        />
      </section>

      <section>
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-foreground">
          <HandCoins className="h-5 w-5 text-primary-700" aria-hidden="true" /> Pagos
        </h2>
        <DataTable
          data={d.payments}
          getKey={(p) => p.id}
          emptyText="Sin pagos en el mes elegido."
          columns={[
            { key: 'date', header: 'Fecha', secondary: true, render: (p) => payDay(p.occurredAt), sortValue: (p) => new Date(p.occurredAt).getTime() },
            { key: 'method', header: 'Método', primary: true, render: (p) => p.method ?? '—' },
            { key: 'amount', header: 'Importe', align: 'right', render: (p) => <span className="font-semibold text-primary-700">{money(p.amount)}</span>, sortValue: (p) => p.amount },
            { key: 'notes', header: 'Notas', render: (p) => p.notes ?? '—' },
            {
              key: 'actions',
              header: '',
              align: 'right',
              render: (p: ProducerPayment) => (
                <div className="flex items-center justify-end gap-1">
                  <button type="button" aria-label={`Corregir pago de ${money(p.amount)}`} className={ICON_BUTTON} onClick={() => { setShowPayment(false); setEditingPayment(p); }}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={`Borrar pago de ${money(p.amount)}`} disabled={deletePayment.isPending} className={`${ICON_BUTTON} hover:bg-red-50 hover:text-red-600`} onClick={() => void handleDeletePayment(p, d.producerName)}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}

/** Contenido de la sección "Tambos" dentro de la pestaña Pagos. */
export function TambosPanel() {
  const [selected, setSelected] = useState<string | null>(null);
  const accountsQuery = useQuery({ queryKey: ['producer-accounts'], queryFn: () => producersApi.accounts() });
  const accounts = accountsQuery.data ?? [];

  if (selected) {
    return <AccountDetail producerId={selected} onBack={() => setSelected(null)} />;
  }
  if (accountsQuery.isLoading) {
    return <TableSkeleton />;
  }
  if (accounts.length === 0) {
    return <EmptyState icon={Milk} title="No hay tambos cargados" description="Cargá tambos en Datos maestros y, cuando recibas leche, vas a ver acá lo que les debés." />;
  }
  return (
    <DataTable
      data={accounts}
      getKey={(a) => a.producerId}
      onRowClick={(a) => setSelected(a.producerId)}
      getSearchText={(a: ProducerBalance) => a.producerName}
      searchPlaceholder="Buscar tambo…"
      columns={[
        { key: 'name', header: 'Tambo', primary: true, render: (a: ProducerBalance) => a.producerName, sortValue: (a: ProducerBalance) => a.producerName },
        { key: 'received', header: 'Leche recibida', align: 'right', render: (a: ProducerBalance) => money(a.totalReceived), sortValue: (a: ProducerBalance) => a.totalReceived },
        { key: 'paid', header: 'Pagado', align: 'right', render: (a: ProducerBalance) => money(a.totalPaid), sortValue: (a: ProducerBalance) => a.totalPaid },
        { key: 'balance', header: 'Le debés', align: 'right', sortValue: (a: ProducerBalance) => a.balance, render: (a: ProducerBalance) => <span className={`font-semibold ${balanceTone(a.balance)}`}>{money(a.balance)}</span> },
        { key: 'open', header: '', align: 'right', className: 'w-10', render: () => <ChevronRight className="ml-auto h-4 w-4 text-foreground-muted" aria-label="Ver viajes y pagos" /> },
      ]}
    />
  );
}
