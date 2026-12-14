'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { productionApi } from '@/features/api';
import { ApiError } from '@/lib/api-client';
import { useAuth } from '@/hooks/use-auth';
import { useConfirm } from '@/hooks/use-confirm';
import type { ProductionOrder } from '@lasmarias/shared-schemas';

// Borrar una orden de producción (con confirmación). Lo usan la lista y la pantalla de
// Editar, para que el texto y el comportamiento sean los mismos en los dos lados.
export function useBorrarOrden(onBorrada?: () => void) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const { user } = useAuth();
  // Borrar deshace stock: lo puede hacer quien opera la pantalla (mismo criterio que anular una venta).
  const canDelete = user?.role === 'admin' || user?.role === 'gerente' || user?.role === 'operario';

  const mutation = useMutation({
    mutationFn: (id: string) => productionApi.remove(id),
    onSuccess: (r) => {
      // La reversa toca silos, stock e insumos: invalidamos todo para no dejar datos viejos.
      queryClient.invalidateQueries();
      toast.success(`Orden ${r.code} borrada. El stock volvió a como estaba.`);
      onBorrada?.();
    },
    onError: (err) => {
      if (err instanceof ApiError) toast.error(err.message);
      else toast.error('No se pudo borrar la orden. Probá de nuevo.');
    },
  });

  const borrar = async (o: Pick<ProductionOrder, 'id' | 'code' | 'status'>) => {
    const ok = await confirm({
      title: `Borrar la orden ${o.code}`,
      message:
        o.status === 'closed'
          ? 'Se elimina lo producido y la leche y los insumos vuelven al stock, como si la orden nunca hubiera existido. Solo se puede si lo producido no se vendió ni se usó todavía.'
          : 'Se libera lo que estaba reservado para esta orden.',
      confirmLabel: 'Borrar orden',
      cancelLabel: 'Cancelar',
      destructive: true,
    });
    if (ok) mutation.mutate(o.id);
  };

  return { canDelete, borrar, borrando: mutation.isPending };
}
