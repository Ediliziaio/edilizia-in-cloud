// src/components/orders/generali/PercorsoGenerale.tsx
// In cima a una commessa che sta dentro una generale: la strada per tornare alla generale
// e per passare alle commesse sorelle (precedente, successiva, oppure una qualsiasi dall'elenco).
// Se la commessa non è dentro una generale, o la lettura fallisce, non mostra niente.
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, FileText, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useGeneraleDellaCommessa, useRiepilogoGenerale } from "@/hooks/useCommesseGenerali";
import { nomeCriterio, useQuoteCostiComuni } from "@/hooks/useQuoteCostiComuni";
import { DEFINIZIONI_MODELLI, formattaEuro, quota as quotaDi } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function PercorsoGenerale({ orderId }: { orderId: string }) {
  const t = useT();
  const { data: g } = useGeneraleDellaCommessa(orderId);
  const navigate = useNavigate();
  const { data: r } = useRiepilogoGenerale(g?.id);
  const { quote, errore, ricarica, riprova } = useQuoteCostiComuni(r);
  if (!g) return null;
  const figlia = r?.figlie.find((f) => f.id === orderId) ?? null;
  const quota = quote?.perFiglia.get(orderId) ?? null;
  const mostraQuota = !!quote && quote.totale > 0 && !!quota && !!r?.permessi.margini && !figlia?.divisa;
  const pieno = figlia?.margine != null && quota ? figlia.margine - quota.importo : null;
  const valore = r?.permessi.importi ? r.generale.valore : null;
  const sulValore = figlia?.importo != null && valore ? quotaDi(figlia.importo, valore) : null;

  const def = g.modello ? DEFINIZIONI_MODELLI[g.modello] : null;
  const indice = g.sorelle.findIndex((s) => s.id === orderId);
  const prima = indice > 0 ? g.sorelle[indice - 1] : null;
  const dopo = indice >= 0 && indice < g.sorelle.length - 1 ? g.sorelle[indice + 1] : null;
  const etichetta = (s: { codice: string | null; nome: string }) => [s.codice, s.nome].filter(Boolean).join(" · ");
  const vai = (id: string) => navigate(`/azienda/ordini/${id}`);

  return (
    <nav aria-label={t("Commessa generale")} className="pb-2">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-2 py-1.5 max-sm:gap-0 max-sm:px-1 max-sm:py-0">
        <Link
          to={`/azienda/ordini/${g.id}`}
          className="inline-flex min-w-0 max-w-[22rem] items-center gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-muted max-sm:min-h-12 max-sm:max-w-none max-sm:flex-1 max-sm:gap-2.5" title={[g.codice, g.nome].filter(Boolean).join(" · ")}
        >
          {/* Da telefono la freccia non c'è: sotto, accanto al titolo, ce n'è già una che fa un'altra cosa. */}
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 max-sm:hidden" aria-hidden="true" />
          <Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground max-sm:h-5 max-sm:w-5" aria-hidden="true" />
          <span className="truncate">
            <span className="text-muted-foreground max-sm:block max-sm:truncate">{def ? t("{tipo}: ", { tipo: t(def.nome) }) : t("Parte di ")}</span>
            <span className="font-medium max-sm:block max-sm:truncate max-sm:text-sm">{[g.codice, g.nome].filter(Boolean).join(" · ")}</span>
          </span>
        </Link>
        {sulValore !== null && (
          <span className="hidden whitespace-nowrap text-xs tabular-nums text-muted-foreground 2xl:inline">
            {t("{importo} · {perc}% di {valore}", { importo: formattaEuro(figlia!.importo!), perc: Math.round(sulValore), valore: formattaEuro(valore!) })}
          </span>
        )}
        {g.modello === "appalto" && r?.permessi.importi && <Link to={`/azienda/ordini/${g.id}?scheda=contratto`} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-primary hover:bg-muted max-sm:order-last max-sm:min-h-11 max-sm:w-full"><FileText className="h-3.5 w-3.5" aria-hidden="true" />{t("Contratto della commessa principale")}</Link>}

        {mostraQuota && (
          // La parte dei costi registrati sulla generale (terreno, oneri, costi di cantiere) che tocca a questa commessa.
          // Sulla stessa riga del percorso (19/12/2026): prima era un riquadro a parte.
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-l pl-3 text-xs [&>span]:whitespace-nowrap max-sm:order-last max-sm:w-full max-sm:border-l-0 max-sm:border-t max-sm:px-1.5 max-sm:py-2">
            <span title={t("({perc}% di {totale}, {criterio})", { perc: Math.round(quota!.parte * 1000) / 10, totale: formattaEuro(quote!.totale), criterio: nomeCriterio(quote!.criterio) })}>
              {t("Quota dei costi comuni:")} <span className="font-medium tabular-nums">{formattaEuro(quota!.importo)}</span>
            </span>
            {figlia?.margine != null && pieno !== null && (
              <span>
                {t("Margine diretto")} <span className="tabular-nums">{formattaEuro(figlia.margine)}</span> {t("→ margine pieno")}{" "}
                <span className={cn("font-semibold tabular-nums", pieno < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>{formattaEuro(pieno)}</span>
              </span>
            )}
          </span>
        )}

        {g.sorelle.length > 1 && indice >= 0 && (
          <div className="ml-auto flex items-center gap-1 max-sm:gap-0">
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              disabled={!prima} onClick={() => prima && vai(prima.id)}
              aria-label={prima ? t("Precedente: {nome}", { nome: etichetta(prima) }) : t("Nessuna precedente")}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Select value={orderId} onValueChange={vai}>
              <SelectTrigger className="h-7 w-auto min-w-[7rem] max-w-[16rem] gap-1 text-xs max-sm:min-w-0 max-sm:border-0 max-sm:bg-transparent max-sm:px-1 max-sm:shadow-none" aria-label={t("Vai a un altro {cosa}", { cosa: def ? t(def.figlia.una) : t("lavoro") })}>
                <SelectValue>
                  {t("{fatti} di {totale}", { fatti: indice + 1, totale: g.sorelle.length })}
                  <span className="hidden sm:inline"> · {def ? t(def.figlia.tante).toLowerCase() : t("commesse")}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end" className="max-h-80">
                {g.sorelle.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs">{etichetta(s)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              disabled={!dopo} onClick={() => dopo && vai(dopo.id)}
              aria-label={dopo ? t("Successiva: {nome}", { nome: etichetta(dopo) }) : t("Nessuna successiva")}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
      {errore && r?.permessi.margini && !figlia?.divisa && (
        <div role="alert" className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
          <p>{t("Costi comuni non disponibili. Il margine pieno sarà visibile dopo l’aggiornamento.")}</p>
          <Button size="sm" variant="outline" disabled={ricarica} onClick={() => void riprova()}>{t("Riprova")}</Button>
        </div>
      )}
    </nav>
  );
}
