import { useState, type ReactNode } from "react";
import { VistePronte } from "@/components/admin/VistePronte";
import { useAdminUsers } from "@/hooks/superadmin/useAdminUsers";
import { ALTRE_VISTE_UTENTI, VISTE_UTENTI, type VistaUtenti } from "@/lib/admin/userDirectory";

const COLORI: Record<VistaUtenti, string> = {
  tutti: "bg-slate-200 text-slate-800", attivi: "bg-emerald-200 text-emerald-950",
  bloccati: "bg-red-200 text-red-950", mai_entrati: "bg-amber-200 text-amber-950",
  collegati: "bg-sky-200 text-sky-950", nuovi: "bg-blue-200 text-blue-950", fermi: "bg-orange-200 text-orange-950",
  da_controllare: "bg-orange-200 text-orange-950",
};

/** Conteggio di una vista: null finché non è certo (mai uno zero inventato). */
function useConteggio(stato: Exclude<VistaUtenti, "tutti"> | null, enabled: boolean): number | null {
  const { data, error } = useAdminUsers({ stato, page: 0, pageSize: 1 }, { enabled, staleTime: 60_000 });
  return enabled && !error && data ? data.total : null;
}

export function UserViews({ vista, conConteggi, children, onChange }: {
  vista: VistaUtenti; conConteggi: boolean; children?: ReactNode; onChange: (vista: VistaUtenti) => void;
}) {
  const [aperte, setAperte] = useState(false);
  const contaAltre = (id: VistaUtenti) => conConteggi && (aperte || vista === id);
  const conteggi: Partial<Record<VistaUtenti, number | null>> = {
    tutti: useConteggio(null, conConteggi),
    da_controllare: useConteggio("da_controllare", conConteggi),
    attivi: useConteggio("attivi", conConteggi),
    bloccati: useConteggio("bloccati", conConteggi),
    mai_entrati: useConteggio("mai_entrati", conConteggi),
    collegati: useConteggio("collegati", contaAltre("collegati")),
    nuovi: useConteggio("nuovi", contaAltre("nuovi")),
    fermi: useConteggio("fermi", contaAltre("fermi")),
  };
  return (
    <VistePronte nome="Viste utenti" scelta={vista} onScegli={onChange} onApriAltre={() => setAperte(true)}
      altre={ALTRE_VISTE_UTENTI.map((v) => ({ ...v, colore: COLORI[v.id], numero: conteggi[v.id] }))}
      viste={VISTE_UTENTI.map((v) => ({ ...v, colore: COLORI[v.id], numero: conteggi[v.id] }))}>{children}</VistePronte>
  );
}
