import { AlertTriangle, MessageSquareText } from "lucide-react";
import type { DatiEstratti, SafetyAlertStatus } from "@/lib/campo/voiceProposal";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Informazioni del racconto, separate dai campi del rapportino e dai documenti al cliente. */
export function VoceEvidenze({ dati, statoAvviso }: { dati: DatiEstratti; statoAvviso?: SafetyAlertStatus }) {
  const t = useT();
  const sicurezza = dati.sicurezza_alert?.rilevato ? dati.sicurezza_alert : null;
  const incidenti = dati.incidenti_segnalati ?? [];
  if (!sicurezza && !incidenti.length && !dati.qualita_auto_valutazione) return null;
  const qualita = dati.qualita_auto_valutazione === "da_rivedere" ? t("Da rivedere")
    : dati.qualita_auto_valutazione === "ottima" ? t("Ottima") : t("Buona");
  return (
    <aside aria-label={t("Segnalazioni dal racconto")} className="w-full space-y-3 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-left text-sm dark:border-amber-700 dark:bg-amber-950/25">
      <h4 className="flex items-center gap-2 font-semibold"><MessageSquareText className="size-4 shrink-0" aria-hidden="true" />{t("Segnalazioni dal racconto")}</h4>
      {sicurezza && <div role="alert" className="rounded-lg border border-amber-300/60 bg-background/80 p-3 dark:border-amber-800">
        <p className="flex items-start gap-2 font-semibold"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />{t("Sicurezza: serve una verifica umana")}</p>
        {sicurezza.descrizione && <p className="mt-1 whitespace-pre-wrap break-words">{sicurezza.descrizione}</p>}
        {statoAvviso === "failed" && <p className="mt-2 font-semibold text-destructive">{t("L’avviso non è stato registrato. Contatta direttamente il responsabile.")}</p>}
        {statoAvviso === "registered" && <p className="mt-2 text-xs font-medium">{t("Avviso registrato nel sistema. La ricezione da parte del responsabile non è confermata.")}</p>}
        <p className="mt-2 text-xs text-muted-foreground">{t("In caso di pericolo, avvisa subito il responsabile secondo le procedure aziendali. Questa proposta non conferma che l’avviso sia stato ricevuto.")}</p>
      </div>}
      {incidenti.length > 0 && <ul className="list-disc space-y-1 pl-5">{incidenti.map((s, i) => <li className="whitespace-pre-wrap break-words" key={i}>{s}</li>)}</ul>}
      {dati.qualita_auto_valutazione && <p className="text-xs"><span className="font-semibold">{t("Qualità dichiarata")}</span>: {qualita}</p>}
      <p className="text-xs text-muted-foreground">{t("Queste informazioni restano separate dalla descrizione da inserire nel rapportino. Non costituiscono approvazione o certificazione.")}</p>
    </aside>
  );
}
