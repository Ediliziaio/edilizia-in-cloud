import { VistePronte } from "@/components/admin/VistePronte";
import { useAdminUsers } from "@/hooks/superadmin/useAdminUsers";
import { ALTRE_VISTE_UTENTI, VISTE_UTENTI, type VistaUtenti } from "@/lib/admin/userDirectory";

/** Conteggio di una vista: null finché non è certo (mai uno zero inventato). */
function useConteggio(stato: Exclude<VistaUtenti, "tutti"> | null, enabled: boolean): number | null {
  const { data, error } = useAdminUsers({ stato, page: 0, pageSize: 1 }, { enabled, staleTime: 60_000 });
  return enabled && !error && data ? data.total : null;
}

/** Quante persone in ogni vista, per la tendina e per la fascia dei numeri. Le tre meno usate si contano solo ad apertura del menu. */
export function useConteggiUtenti(vista: VistaUtenti, conConteggi: boolean, aperte: boolean): Partial<Record<VistaUtenti, number | null>> {
  const contaAltre = (id: VistaUtenti) => conConteggi && (aperte || vista === id);
  return {
    tutti: useConteggio(null, conConteggi),
    da_controllare: useConteggio("da_controllare", conConteggi),
    attivi: useConteggio("attivi", conConteggi),
    bloccati: useConteggio("bloccati", conConteggi),
    mai_entrati: useConteggio("mai_entrati", conConteggi),
    collegati: useConteggio("collegati", contaAltre("collegati")),
    nuovi: useConteggio("nuovi", contaAltre("nuovi")),
    fermi: useConteggio("fermi", contaAltre("fermi")),
  };
}

export function UserViews({ vista, conteggi, onApri, onChange }: {
  vista: VistaUtenti; conteggi: ReturnType<typeof useConteggiUtenti>; onApri: () => void; onChange: (vista: VistaUtenti) => void;
}) {
  return (
    <VistePronte nome="Vista utenti" vuota="tutti" scelta={vista} onScegli={onChange} onApri={onApri}
      altre={ALTRE_VISTE_UTENTI.map((v) => ({ ...v, numero: conteggi[v.id] }))}
      viste={VISTE_UTENTI.map((v) => ({ ...v, numero: conteggi[v.id] }))} />
  );
}
