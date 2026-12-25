import { ChevronRight } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euroSub } from "@/lib/subappaltatori/lavoriMisure";
import { cn } from "@/lib/utils";
import { useQuadroDitta } from "./ContrattiSubappalto";
import { FASI_CONTRATTO, type RigaContrattoSub } from "./ElencoContrattiSub";

/**
 * I contratti della ditta in una tabella: a che punto è ognuno e quanto resta da pagare. Si tocca la riga per
 * aprirlo. Sul telefono ogni contratto sta su due righe.
 */
export function ContrattiDittaTabella({ righe, onApri }: { righe: readonly RigaContrattoSub[]; onApri: (id: string) => void }) {
  const t = useT();
  const importo = (n: number) => Number.isFinite(n) ? euroSub(n) : "—";
  const colonne = "sm:grid-cols-[minmax(0,1fr)_7.5rem_7rem_7rem_1rem]";
  return (
    <div className="text-[13px]">
      <div aria-hidden className={cn("hidden gap-3 border-y bg-muted/60 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:grid", colonne)}>
        <span>{t("Commessa e contratto")}</span><span>{t("Avanzamento")}</span><span className="text-right">{t("Valore")}</span><span className="text-right">{t("Da pagare")}</span><span />
      </div>
      <ul className="divide-y">
        {righe.map(({ contratto: c, riepilogo: r }) => {
          const nome = c.commessa?.description || c.descrizione_lavori || c.numero_contratto || t("Contratto senza numero");
          return (
            <li key={c.id}>
              <button type="button" onClick={() => onApri(c.id)}
                className={cn("grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", colonne)}>
                <span className="min-w-0">
                  <span className="block truncate font-medium" title={nome}>{nome}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[c.commessa?.order_code, c.numero_contratto, t(FASI_CONTRATTO[c.stato])].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="flex items-center gap-2 tabular-nums max-sm:order-last max-sm:col-span-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, r.avanzamento))}%` }} /></span>
                  <span className="w-9 text-right text-xs">{r.avanzamento}%</span>
                </span>
                <span className="text-right tabular-nums max-sm:hidden">{importo(r.valore)}</span>
                <strong className={cn("text-right font-semibold tabular-nums", r.daPagare > 0 && "text-orange-800 dark:text-orange-300")}>{importo(r.daPagare)}</strong>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground max-sm:hidden" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Prima di vedere i SAL va scelto il contratto: invece di una tendina e una pagina vuota, l'elenco con i conti. */
export function ScegliContrattoDitta({ subId, onApri }: { subId: string; onApri: (id: string) => void }) {
  const t = useT();
  const { righe, attesa, errore, riprova } = useQuadroDitta(subId);
  return (
    <section aria-label={t("Scegli un contratto")} className="overflow-hidden rounded-xl border bg-card">
      <h3 className="px-3 py-2.5 text-[13px] font-bold text-[color:var(--blu)] dark:text-white">{t("Scegli un contratto")}</h3>
      {errore ? <p role="alert" className="px-3 pb-3 text-sm">{t("Riepilogo non disponibile")} <button type="button" className="font-medium text-primary hover:underline" onClick={riprova}>{t("Riprova")}</button></p>
        : attesa ? <p role="status" className="px-3 pb-3 text-sm text-muted-foreground">{t("Caricamento contratti…")}</p>
        : <ContrattiDittaTabella righe={righe} onApri={onApri} />}
    </section>
  );
}
