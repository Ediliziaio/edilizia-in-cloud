import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CorreggiRapportino } from "./CorreggiRapportino";
import { AnnullaRapportinoDialog, useDecisioneRapportino } from "./DecisioneRapportino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** La rimozione usa l'annullamento contabile, conservando storico e riferimenti. */
export function AzioniRapportino({ report, orderId, onFatto, compatto }: {
  report: { id: string; user_id?:string|null; updated_at?: string | null; annullato_at?: string | null; approvato?: boolean | null; stato?: string | null; ufficio_employee_id?: string | null };
  orderId: string; onFatto?: () => void;
  /** Sulla riga dell'elenco: solo l'icona di rimozione (stessa logica di annullamento del popup, niente «Correggi»). */
  compatto?: boolean;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const { puoAnnullare,puoCorreggere, annullaMutation } = useDecisioneRapportino(orderId, {
    onAnnullato: () => { setAperto(false); setMotivo(""); onFatto?.(); },
  });
  const canAnnul=puoAnnullare(report.user_id),canCorrect=puoCorreggere(report.user_id);
  if ((!canAnnul && !canCorrect) || report.annullato_at) return null;
  if (!report.updated_at) return compatto ? null : <p role="status" className="text-sm text-muted-foreground">
    {"Ricarica la scheda prima di rimuovere il rapportino."}
  </p>;
  const elimina = !report.approvato && report.stato !== "approvato";
  return <>
    {canCorrect && !(report.ufficio_employee_id && report.stato === "rifiutato") && <CorreggiRapportino compatto={compatto} rapportinoId={report.id} orderId={orderId} onCorretto={onFatto} />}
    {canAnnul && (compatto
      ? <Button type="button" size="sm" variant="ghost" className="h-9 gap-1 text-red-700 hover:text-red-700" disabled={!report.updated_at}
          aria-label={elimina ? t("Elimina rapportino") : t("Annulla rapportino")} title={elimina ? t("Elimina rapportino") : t("Annulla rapportino")}
          onClick={e => { e.stopPropagation(); setAperto(true); }}><Trash2 className="h-4 w-4" aria-hidden="true" /><span className="hidden lg:inline">{elimina ? t("Elimina") : t("Annulla")}</span></Button>
      : <Button type="button" size="sm" variant="outline" className="text-red-700" disabled={!report.updated_at} onClick={() => setAperto(true)}>
          {elimina ? t("Elimina rapportino") : t("Annulla rapportino")}
        </Button>)}
    {aperto && report.updated_at && <AnnullaRapportinoDialog elimina={elimina} motivo={motivo} onMotivo={setMotivo} busy={annullaMutation.isPending}
      rapportino={{ id: report.id, updatedAt: report.updated_at }}
      onClose={() => { if (!annullaMutation.isPending) setAperto(false); }}
      onConferma={(anteprima) => annullaMutation.mutate({ id: report.id, updatedAt: report.updated_at!, motivo, ...(anteprima ? { anteprima } : {}) })} />}
  </>;
}
