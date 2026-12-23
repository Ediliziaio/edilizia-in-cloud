import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { MetodoAddebito } from "@/lib/fatturazione/addebitiRicevute";

const METODI: Array<[MetodoAddebito, string]> = [["rid", "SEPA / RID"], ["carta", "Carta di credito"]];
const segmento = (acceso: boolean) =>
  `h-7 rounded px-2.5 text-xs font-medium ${acceso ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`;

/**
 * Le fatture che la banca addebita da sola (SEPA/RID, carta), con la scadenza già passata:
 * si controllano sull'estratto conto e si segnano pagate insieme. Prima era un pulsante
 * «SEPA e carte» su una riga sua, che non diceva a cosa serviva (22/12/2026).
 */
export function AddebitiAutomatici({ metodo, onMetodo, conteggi, dal, al, oggi, onDal, onAl, pagate, onPagate, stato, proposte, bloccato, onSeleziona, onChiudi }: {
  metodo: MetodoAddebito; onMetodo: (m: MetodoAddebito) => void;
  /** Da confermare per metodo; null mentre si leggono o quando si guardano le pagate. */
  conteggi: Record<MetodoAddebito, number> | null;
  dal: string; al: string; oggi: string; onDal: (v: string) => void; onAl: (v: string) => void;
  pagate: boolean; onPagate: (v: boolean) => void;
  stato: "date" | "errore" | "attesa" | "pronto";
  proposte: { n: number; totale: number } | null;
  bloccato: boolean; onSeleziona: () => void; onChiudi: () => void;
}) {
  const t = useT();
  const data = "h-8 rounded-md border bg-background px-2 text-xs";
  return (
    <section aria-label={t("Addebiti automatici")} className="relative space-y-1.5 rounded-lg border bg-muted/20 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 pr-9 text-xs">
        <div role="group" aria-label={t("Metodo di addebito")} className="flex rounded-md bg-muted p-0.5">
          {METODI.map(([m, nome]) => <button key={m} type="button" aria-pressed={metodo === m} className={segmento(metodo === m)} onClick={() => onMetodo(m)}>
            {t(nome)}{conteggi && <span className="ml-1.5 tabular-nums opacity-70">{conteggi[m]}</span>}
          </button>)}
        </div>
        <div role="group" aria-label={t("Pagamento")} className="flex rounded-md bg-muted p-0.5">
          <button type="button" aria-pressed={!pagate} className={segmento(!pagate)} onClick={() => onPagate(false)}>{t("Da pagare")}</button>
          <button type="button" aria-pressed={pagate} className={segmento(pagate)} onClick={() => onPagate(true)}>{t("Pagate")}</button>
        </div>
        <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
          <label className="flex items-center gap-1.5">{t("Scadenza dal")}<input type="date" className={data} max={oggi} value={dal} onChange={e => onDal(e.target.value)} /></label>
          <label className="flex items-center gap-1.5">{t("al")}<input type="date" className={data} max={oggi} value={al} onChange={e => onAl(e.target.value)} /></label>
        </span>
        <Button size="icon" variant="ghost" className="absolute right-2 top-2 size-8" aria-label={t("Chiudi")} title={t("Chiudi")} onClick={onChiudi}><X /></Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <p role="status" className={`min-w-0 flex-1 basis-60 text-xs ${stato === "date" || stato === "errore" ? "text-destructive" : "text-muted-foreground"}`}>
        {stato === "date" ? t("Controlla le date. La fine del periodo non può superare oggi.")
          : stato === "errore" ? t("Impossibile leggere le rate. Riprova.")
          : stato === "attesa" ? t("Controllo le rate…")
          : t("Fatture che la banca addebita da sola, con la scadenza già passata. Controlla l'estratto conto, poi segnale pagate insieme.")}
      </p>
        {proposte && proposte.n > 0 && <Button size="sm" className="h-8 text-xs" disabled={bloccato} onClick={onSeleziona}>
            {t("Seleziona {n} da confermare", { n: proposte.n })} · {formatCurrency(proposte.totale)}
          </Button>}
      </div>
    </section>
  );
}
