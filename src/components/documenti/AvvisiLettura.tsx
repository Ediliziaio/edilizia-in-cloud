/** Cosa NON è stato letto di un documento, e se i conti tornano. Sempre in vista: una lettura a metà sembra completa. */
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";

export interface RiepilogoLettura {
  pagine_totali?: number | null;
  pagine_mancanti?: number[];
  pagine_parziali?: number[];
  parziale?: boolean;
  righe_scartate?: number;
  /** Trovati dal server senza AI, vedi `_shared/controlliSenzaAi.ts`. */
  controlli?: {
    importi_da_verificare?: Array<{ riga: string; valore: number }>;
    codici_prezzi_diversi?: string[];
    righe_senza_prezzo?: number;
    codici_fiscali_errati?: string[];
  };
}

/** I primi otto; gli altri si contano, non spariscono. */
const inBreve = (voci: string[]) => voci.length > 8 ? `${voci.slice(0, 8).join("; ")} (+${voci.length - 8})` : voci.join("; ");
export interface QuadraturaLettura {
  quadra: boolean;
  differenza: number;
  segno_da_controllare?: { date: string; description: string; amount: number } | null;
}

export function AvvisiLettura({ lettura, quadratura, fasce }: {
  lettura?: RiepilogoLettura | null;
  quadratura?: QuadraturaLettura | null;
  /** Fasce d'importo di una tabella finanziaria non lette per intero. */
  fasce?: string[] | null;
}) {
  const t = useT();
  const avvisi: string[] = [];
  const mancanti = lettura?.pagine_mancanti ?? [];
  const parziali = lettura?.pagine_parziali ?? [];
  const scartate = lettura?.righe_scartate ?? 0;
  if (mancanti.length) avvisi.push(t("Pagine non lette: {pagine}. Le loro righe mancano dall'elenco.", { pagine: mancanti.join(", ") }));
  if (parziali.length) avvisi.push(t("Pagine lette solo in parte: {pagine}. Confrontale con l'originale.", { pagine: parziali.join(", ") }));
  else if (lettura?.parziale) avvisi.push(t("La lettura si è interrotta: mancano le ultime righe del documento."));
  if (fasce?.length) avvisi.push(t("Fasce d'importo non lette per intero: {fasce}.", { fasce: fasce.join(", ") }));
  if (scartate === 1) avvisi.push(t("1 riga illeggibile è rimasta fuori: aggiungila a mano."));
  if (scartate > 1) avvisi.push(t("{n} righe illeggibili sono rimaste fuori: aggiungile a mano.", { n: scartate }));
  if (quadratura && !quadratura.quadra) {
    avvisi.push(t("I movimenti letti non tornano con i saldi dell'estratto: differenza di {importo}.", { importo: formatCurrency(quadratura.differenza) }));
    const m = quadratura.segno_da_controllare;
    if (m) avvisi.push(t("Controlla se è un'entrata o un'uscita: {data}, {descrizione}.", { data: m.date.split("-").reverse().join("/"), descrizione: m.description }));
  }
  const c = lettura?.controlli;
  if (c?.importi_da_verificare?.length) avvisi.push(t("Importi che non risultano scritti nel PDF, da controllare: {elenco}.", { elenco: inBreve(c.importi_da_verificare.map((v) => `${v.riga} ${formatCurrency(v.valore)}`)) }));
  if (c?.codici_prezzi_diversi?.length) avvisi.push(t("Stesso codice con prezzi diversi: {elenco}.", { elenco: inBreve(c.codici_prezzi_diversi) }));
  if (c?.righe_senza_prezzo) avvisi.push(t("Righe senza prezzo: {n}.", { n: c.righe_senza_prezzo }));
  if (c?.codici_fiscali_errati?.length) avvisi.push(t("Partita IVA o codice fiscale da ricontrollare: {elenco}.", { elenco: inBreve(c.codici_fiscali_errati) }));
  if (avvisi.length) {
    return (
      <div role="alert" className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <ul className="space-y-1">{avvisi.map((a) => <li key={a}>{a}</li>)}</ul>
      </div>
    );
  }
  if (!quadratura?.quadra) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-emerald-700">
      <CheckCircle2 className="h-4 w-4 shrink-0" /> {t("I movimenti letti tornano con i saldi dell'estratto.")}
    </p>
  );
}
