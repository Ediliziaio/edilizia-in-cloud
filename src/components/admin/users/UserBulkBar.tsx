import { Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copiaTesto } from "@/components/admin/users/copiaTesto";
import { TESTI_INSIEME, type RichiestaInsieme } from "@/components/admin/users/UserBulkDialog";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";
import { motivoEsclusione, type AzioneInsieme } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";

const AZIONI: AzioneInsieme[] = ["rimanda", "blocca", "sblocca"];

/** Azioni sulle persone selezionate: la barra copre l'intestazione, così l'elenco non si sposta. */
export function UserBulkBar({ righe, azioni, scelti, onScelti, onChiedi, ripiego }: {
  righe: AdminUserRow[]; azioni: AzioniUtente; scelti: Set<string>; onScelti: (scelti: Set<string>) => void;
  onChiedi: (richiesta: RichiestaInsieme) => void; ripiego: () => void;
}) {
  const selezionati = righe.filter((u) => scelti.has(u.id));
  if (selezionati.length === 0) return null;
  const email = selezionati.map((u) => u.email).filter((e): e is string => !!e);
  const dividi = (azione: AzioneInsieme): Pick<RichiestaInsieme, "utenti" | "esclusi"> => {
    const utenti: AdminUserRow[] = [];
    const esclusi: RichiestaInsieme["esclusi"] = [];
    for (const utente of selezionati) {
      const motivo = motivoEsclusione(azione, utente, azioni.eProprio(utente));
      if (motivo) esclusi.push({ utente, motivo }); else utenti.push(utente);
    }
    return { utenti, esclusi };
  };
  return (
    <div role="toolbar" aria-label="Azioni sulle persone selezionate"
      className="absolute left-9 right-0 top-0 z-10 hidden h-9 items-center gap-1 border-b-2 border-blue-200 bg-blue-50 px-2 text-sm lg:flex dark:border-blue-800 dark:bg-blue-950">
      <span aria-live="polite" className="mr-2 font-semibold text-blue-900 dark:text-blue-200">{selezionati.length === 1 ? "1 selezionata" : `${selezionati.length} selezionate`}</span>
      {AZIONI.map((azione) => {
        const { utenti, esclusi } = dividi(azione);
        const Icona = TESTI_INSIEME[azione].icona;
        return (
          <Button key={azione} type="button" variant="ghost" size="sm" disabled={utenti.length === 0 || azioni.occupato}
            className={cn("h-7 px-2 hover:bg-white dark:hover:bg-blue-900", azione === "blocca" ? "text-destructive hover:text-destructive" : "text-blue-800 dark:text-blue-200")}
            onClick={(e) => onChiedi({ azione, utenti, esclusi, origine: e.currentTarget })}>
            <Icona aria-hidden="true" className="mr-1 h-3.5 w-3.5" />{TESTI_INSIEME[azione].titolo}{utenti.length > 0 && utenti.length < selezionati.length && ` (${utenti.length})`}
          </Button>
        );
      })}
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-blue-800 hover:bg-white dark:text-blue-200 dark:hover:bg-blue-900" disabled={email.length === 0}
        onClick={() => void copiaTesto(email.join(", "), email.length === 1 ? "Indirizzo email" : `${email.length} indirizzi email`)}>
        <Copy aria-hidden="true" className="mr-1 h-3.5 w-3.5" />Copia email
      </Button>
      <Button type="button" variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label="Annulla selezione" onClick={() => { onScelti(new Set()); ripiego(); }}>
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
