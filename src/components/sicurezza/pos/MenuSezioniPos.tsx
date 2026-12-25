import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronsDownUp, ChevronsUpDown, ListTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import type { VoceMancante } from "../../../../supabase/functions/_shared/posModello";

export interface VoceMenuSezione {
  id: string;
  titolo: string;
  /** Voci da completare; `undefined` = sezione senza controllo di completezza (Firme e consegna). */
  mancanti?: number;
}

interface MenuProps {
  sezioni: VoceMenuSezione[];
  onVai: (id: string) => void;
  onComprimiComplete: () => void;
  onEspandiTutto: () => void;
}

const Stato = ({ mancanti }: { mancanti?: number }) =>
  {
  const t = useT();
  return (mancanti === undefined ? null
    : mancanti > 0
      ? <span className="rounded-full bg-orange-100 dark:bg-orange-500/15 px-1.5 text-[11px] font-semibold text-orange-800 dark:text-orange-300" aria-label={t("{n} da completare", { n: String(mancanti ?? "") })}>{mancanti}</span>
      : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label={t("completa")} />);
};

/** La sezione che si sta guardando: quella in cima allo schermo, oppure l'ultima scelta dal menu. */
function useSezioneInVista(ids: string): [string | null, (id: string) => void] {
  const [attiva, setAttiva] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const inVista = new Set<string>(), elenco = ids.split(",");
    const osserva = new IntersectionObserver((voci) => {
      for (const v of voci) { const id = v.target.id.slice(4); if (v.isIntersecting) inVista.add(id); else inVista.delete(id); }
      const prima = elenco.find((id) => inVista.has(id));
      if (prima) setAttiva(prima);
      // Una fascia sottile sotto la testata: dentro ci sta una sezione per volta.
    }, { rootMargin: "-22% 0px -68% 0px" });
    for (const id of elenco) { const el = document.getElementById(`pos-${id}`); if (el) osserva.observe(el); }
    return () => osserva.disconnect();
  }, [ids]);
  // All'apertura si è sopra la prima sezione: è quella da cui si comincia.
  return [attiva ?? ids.split(",")[0] ?? null, setAttiva];
}

/**
 * Computer: l'elenco delle sezioni che resta fermo di lato mentre si scorre (grazie a `useStickyNelDocumento`).
 * Sotto, cosa manca nella sezione che si sta guardando: un clic porta al campo (25/12/2026).
 */
export function NavSezioniPos({ sezioni, onVai, onComprimiComplete, onEspandiTutto, voci = [], onVoce }: MenuProps & { voci?: VoceMancante[]; onVoce?: (voce: VoceMancante) => void }) {
  const t = useT();
  const [attiva, setAttiva] = useSezioneInVista(sezioni.map((s) => s.id).join(","));
  const qui = onVoce ? voci.filter((v) => v.sezione === attiva) : [];
  return (
    <nav aria-label={t("Sezioni del POS")} className="hidden lg:block">
      <div style={{ top: "var(--pos-toolbar-offset, 5rem)", maxHeight: "calc(100dvh - var(--pos-toolbar-offset, 5rem) - 1rem)" }} className="sticky top-20 space-y-1 overflow-y-auto rounded-xl border bg-card p-2 text-sm">
        <ol className="space-y-0.5">
          {sezioni.map((s, i) => (
            <li key={s.id}>
              <button type="button" aria-current={attiva === s.id ? "true" : undefined} onClick={() => { setAttiva(s.id); onVai(s.id); }}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted",
                  attiva === s.id && "bg-orange-50 font-semibold text-orange-800 hover:bg-orange-50 dark:bg-orange-500/15 dark:text-orange-300 dark:hover:bg-orange-500/15")}>
                <span className={cn("w-4 text-xs font-normal", attiva !== s.id && "text-muted-foreground")}>{i + 1}</span>
                <span className="min-w-0 flex-1 truncate" title={s.titolo}>{s.titolo}</span>
                <Stato mancanti={s.mancanti} />
              </button>
            </li>
          ))}
        </ol>
        <div className="flex gap-1 border-t pt-1.5">
          <Button type="button" variant="ghost" size="sm" className="h-8 flex-1 gap-1 px-1 text-[11px]" onClick={onComprimiComplete} title={t("Chiude le sezioni complete: restano aperte quelle con voci da completare")}>
            <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />{t("Solo da fare")}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-8 flex-1 gap-1 px-1 text-[11px]" onClick={onEspandiTutto} title={t("Apre tutte le sezioni")}>
            <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />{t("Apri tutto")}
          </Button>
        </div>
        {qui.length > 0 && (
          <section aria-label={t("Cosa manca in questa sezione")} className="border-t px-2 pb-1 pt-2">
            <p className="text-xs font-semibold">{t("Cosa manca qui")}</p>
            <ul className="mt-1 space-y-0.5">
              {qui.slice(0, 6).map((v, i) => (
                <li key={`${v.campo ?? v.lavorazione_id ?? ""}-${i}`}>
                  <button type="button" onClick={() => onVoce?.(v)} title={v.testo} className="line-clamp-2 w-full rounded py-0.5 text-left text-xs text-muted-foreground hover:text-foreground hover:underline">{v.testo}</button>
                </li>
              ))}
            </ul>
            {qui.length > 6 && <p className="pt-0.5 text-xs text-muted-foreground">{t("e altre {n}", { n: qui.length - 6 })}</p>}
          </section>
        )}
      </div>
    </nav>
  );
}

interface BarraProps extends MenuProps {
  mancantiTotali: number;
  onMostraMancanti: () => void;
  sempreVisibile?: boolean;
}

/**
 * Accesso alle sezioni su telefono/tablet e quando il PDF affiancato sostituisce la sidebar.
 * Nessun indicatore grafico duplicato: il prossimo passo e il contatore restano nella testata.
 */
export function BarraSezioniPos({ sezioni, onVai, onComprimiComplete, onEspandiTutto, mancantiTotali, onMostraMancanti, sempreVisibile = false }: BarraProps) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <div style={{ top: "var(--pos-toolbar-guide-offset, 0px)" }} className={`sticky top-0 z-30 w-fit rounded-lg bg-background/95 py-1.5 backdrop-blur ${sempreVisibile ? "" : "lg:hidden"}`} role="region" aria-label={t("Avanzamento del POS")}>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="tap-compact h-9 shrink-0 gap-1.5 px-2.5" onClick={() => setAperto(true)} aria-haspopup="dialog">
          <ListTree className="h-4 w-4" aria-hidden="true" />{t("Sezioni")}
        </Button>
        {mancantiTotali > 0 ? (
          <Button type="button" variant="ghost" size="sm" className={`tap-compact h-9 shrink-0 gap-1 px-2 text-orange-800 dark:text-orange-300 ${sempreVisibile ? "lg:hidden" : ""}`} onClick={onMostraMancanti} aria-label={t("{mancantiTotali} voci da completare: vedi quali", { mancantiTotali: String(mancantiTotali ?? "") })}>
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />{mancantiTotali}
          </Button>
        ) : (
          <span className={`inline-flex h-9 shrink-0 items-center gap-1 px-2 text-xs font-medium text-emerald-700 ${sempreVisibile ? "lg:hidden" : ""}`}><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{t("Completo")}</span>
        )}
      </div>
      <Sheet open={aperto} onOpenChange={setAperto}>
        <SheetContent side="bottom" aria-describedby={undefined} className="space-y-2 p-4">
          <SheetHeader><SheetTitle className="text-base">{t("Sezioni del POS")}</SheetTitle></SheetHeader>
          <ol className="space-y-1">
            {sezioni.map((s, i) => (
              <li key={s.id}>
                <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm active:bg-muted"
                  onClick={() => { setAperto(false); setTimeout(() => onVai(s.id), 60); }}>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-bold text-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1">{s.titolo}</span>
                  <Stato mancanti={s.mancanti} />
                </button>
              </li>
            ))}
          </ol>
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="outline" className="tap-compact h-10 flex-1" onClick={() => { onComprimiComplete(); setAperto(false); }}>{t("Solo da fare")}</Button>
            <Button type="button" variant="outline" className="tap-compact h-10 flex-1" onClick={() => { onEspandiTutto(); setAperto(false); }}>{t("Apri tutto")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
