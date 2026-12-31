import { useEffect, useState, useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Loader2, RotateCcw, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ascoltaCaricamenti, caricamentiAttivi, fermaTuttiICaricamenti, inViaggio, togliCaricamento } from "@/lib/caricamenti/registro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { RigaFile } from "./FileCaricamento";
import { avanzamentoFile } from "./tipoFile";

/** Una riga in fondo allo schermo con i file che stanno ancora partendo; si apre per vederli, fermarli o riprovarli. */
export function IndicatoreCaricamenti() {
  const t = useT();
  const tutti = useSyncExternalStore(ascoltaCaricamenti, caricamentiAttivi);
  const [aperto, setAperto] = useState(false);
  const partenza = tutti.some(inViaggio);

  useEffect(() => {
    if (!partenza) return;
    // Chiudere la scheda ferma l'invio: il browser chiede conferma.
    const avvisa = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avvisa);
    return () => window.removeEventListener("beforeunload", avvisa);
  }, [partenza]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT") fermaTuttiICaricamenti(); });
    return () => data.subscription.unsubscribe();
  }, []);

  const elenco = tutti.filter((c) => !c.nascosto);
  if (!elenco.length) return null;
  const vivi = elenco.filter(inViaggio), falliti = elenco.filter((c) => c.stato === "errore");
  const misurati = vivi.filter((c) => c.percentuale !== null);
  const byte = misurati.reduce((s, c) => s + c.byte, 0);
  const media = byte && misurati.length === vivi.length ? Math.floor(misurati.reduce((s, c) => s + c.byte * (c.percentuale ?? 0), 0) / byte) : null;
  const titolo = vivi.length ? t("{n} file in caricamento", { n: vivi.length })
    : falliti.length ? t("{n} file non caricati", { n: falliti.length }) : t("Caricamento completato");

  return (
    <section aria-label={t("File in caricamento")}
      className="fixed inset-x-3 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-sm overflow-hidden rounded-xl border bg-background shadow-lg md:bottom-4 md:w-96">
      {aperto && (
        <ul className="max-h-[40vh] divide-y overflow-y-auto border-b">
          {elenco.map((c) => (
            <li key={c.id} className="flex items-center gap-1 p-2.5">
              <RigaFile nome={c.nome} stato={inViaggio(c) ? "caricamento" : c.stato === "fatto" ? "fatto" : "errore"}
                percentuale={c.percentuale === null ? null : Math.min(c.percentuale, 99)} etichettaBarra={t("Caricamento {nome}", { nome: c.nome })}
                dettaglio={c.stato === "errore" ? c.errore : c.stato === "rete" ? t("Rete assente: riprendo da solo appena torna")
                  : c.stato === "invio" && c.percentuale !== null ? avanzamentoFile(c.percentuale, c.byte) : undefined} />
              {c.stato === "errore" && c.riprova && <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" title={t("Riprova")} aria-label={`${t("Riprova")}: ${c.nome}`} onClick={c.riprova}><RotateCcw className="h-4 w-4" /></Button>}
              {inViaggio(c)
                ? c.annulla && <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" title={t("Annulla caricamento")} aria-label={`${t("Annulla caricamento")}: ${c.nome}`} onClick={c.annulla}><X className="h-4 w-4" /></Button>
                : <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" title={t("Togli dall'elenco")} aria-label={`${t("Togli dall'elenco")}: ${c.nome}`} onClick={() => togliCaricamento(c.id)}><X className="h-4 w-4" /></Button>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" aria-expanded={aperto} onClick={() => setAperto((a) => !a)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium hover:bg-muted/50">
        {vivi.length ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
          : falliti.length ? <AlertCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            : <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate" role="status">{titolo}</span>
        {media !== null && <span className="text-xs tabular-nums text-muted-foreground">{media}%</span>}
        {aperto ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />}
      </button>
      {vivi.length > 0 && <Progress className={`h-1 rounded-none ${media === null ? "file-barra-attesa" : ""}`} value={media} aria-label={t("Avanzamento complessivo")} />}
    </section>
  );
}
