import { FileText, X } from "lucide-react";
import type { TavolaTecnica } from "@/lib/preventivi/tavoleTecniche";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Le tavole tecniche lette e un solo passo avanti. Fatto quel passo, restano una riga: il risultato è nella scheda sopra. */
export function QuoteTavoleCard({ tavole, disabled, preparate, onPrepara, onTogli }: { tavole: readonly TavolaTecnica[]; disabled: boolean; /** Le voci di queste tavole sono già nel preventivo. */ preparate: boolean; onPrepara: () => void; onTogli: (tavola: TavolaTecnica) => void }) {
  const tr = useT();
  const titolo = <>{tr("Tavole del progetto")} · {tavole.length}</>;
  const elenco = <ul>{tavole.map(t => <li key={`${t.id}:${t.page}`} title={t.name}>
    <FileText size={16} aria-hidden="true" />
    <span><b>{t.titolo}</b><small>{t.scala ? tr("scala 1:{n}", { n: t.scala }) : tr("scala non sicura")}</small></span>
    <button type="button" className="quote-tavole-togli" disabled={disabled} aria-label={tr("Togli «{nome}»", { nome: t.titolo })} onClick={() => onTogli(t)}><X size={16} aria-hidden="true" /></button>
  </li>)}</ul>;
  return <section className="quote-tavole" aria-label={tr("Tavole del progetto")}>
    {preparate ? <details><summary>{titolo}</summary>{elenco}<button type="button" disabled={disabled} onClick={onPrepara}>{tr("Aggiorna le voci")}</button></details>
      : <><strong>{titolo}</strong>{elenco}<button type="button" data-primario disabled={disabled} onClick={onPrepara}>{tr("Prepara le voci")}</button></>}
  </section>;
}
