/**
 * Più movimenti di banca dello stesso importo per una fattura (11/12/2026): si sceglie quale
 * abbinare. Prima quelli che nominano il fornitore. L'abbinamento lo fa il popup: qui si
 * restituisce solo la scelta.
 */
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ordinaMovimenti, type MovimentoCandidato, type RigaArricchita } from "@/lib/fatturazione/pagamentiSegnatiLogica";

export function PagamentiSegnatiMovimenti({ riga, occupato, onScegli, onClose }: {
  riga: RigaArricchita;
  occupato: boolean;
  onScegli: (m: MovimentoCandidato) => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Scegli il movimento della banca")} · {riga.numero_fattura ?? "—"}</DialogTitle>
          <DialogDescription>
            {riga.fornitore ?? "—"} · {formatCurrency(Number(riga.residuo || 0))}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-80 space-y-1.5 overflow-y-auto text-xs">
          {ordinaMovimenti(riga.movimenti).map((m) => (
            <li key={m.movimento_id} className="flex items-center gap-2 rounded-md border p-2">
              <Landmark className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {formatDateIt(m.data)} · {formatCurrency(m.importo)}
                  {m.nome_combacia ? <span className="ml-1.5 font-normal text-emerald-700 dark:text-emerald-400">{t("Nomina il fornitore")}</span> : null}
                </p>
                <p className="truncate text-muted-foreground" title={m.descrizione ?? undefined}>
                  {m.controparte ?? m.descrizione ?? "—"}
                </p>
                {m.n_fatture > 1 && <p className="text-amber-700 dark:text-amber-400">{t("Serve anche a un'altra fattura")}</p>}
              </div>
              <Button size="sm" variant="outline" disabled={occupato} onClick={() => onScegli(m)}>{t("Abbina")}</Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
