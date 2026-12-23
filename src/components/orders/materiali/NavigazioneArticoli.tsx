import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GruppoArticoli, VistaArticoli } from "@/lib/distinta/navigazioneArticoli";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Sulla riga della ricerca gli avvisi vanno a capo, sotto tutti i comandi. */
const SOTTO = "md:order-last md:w-full";

export function NavigazioneArticoli({ vista, onVista, gruppi, scelto, onGruppo, totale, aggiornamento, errore, inRiga = false }: {
  vista: VistaArticoli; onVista: (v: VistaArticoli) => void; gruppi: GruppoArticoli[]; scelto: string;
  onGruppo: (id: string) => void; totale: number; aggiornamento?: boolean; errore?: boolean;
  /**
   * Fino a 1536 px sta sulla riga della ricerca (23/12/2026): di fianco, con il menu del gestionale aperto,
   * su un portatile da 1280 px al nome dell'articolo restavano 36 px. Gli stessi gruppi stanno nella tendina.
   */
  inRiga?: boolean;
}) {
  const t = useT();
  const etichetta = vista === "fasi" ? t("Tutte le fasi") : vista === "fornitori" ? t("Tutti i fornitori") : t("Tutti gli articoli");
  const voci = [{ id: "_tutti", nome: etichetta, articoli: Array(totale).fill("") }, ...gruppi];
  return <aside aria-label={t("Navigazione degli articoli")} className={cn("min-w-0 space-y-2",
    inRiga ? "max-md:w-full md:contents md:space-y-0"
      : "rounded-xl border border-border/70 bg-card p-2 shadow-sm max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none lg:sticky lg:top-3 lg:self-start")}>
    <div className={cn("grid grid-cols-3 gap-0.5 rounded-md bg-muted p-0.5", inRiga && "md:w-72 md:shrink-0")} role="group" aria-label={t("Raggruppa articoli")}>
      {(["fasi", "fornitori", "magazzino"] as const).map(v => <Button key={v} type="button" size="sm" variant="ghost"
        className={cn("tap-compact h-8 rounded px-1 text-xs font-medium text-muted-foreground max-md:h-9", vista === v && "bg-background font-semibold text-foreground shadow-sm")} aria-pressed={vista === v} onClick={() => onVista(v)}>
        {{ fasi: t("Fasi"), fornitori: t("Fornitori"), magazzino: t("Magazzino") }[v]}</Button>)}
    </div>
    {/* Sotto i 768px niente tendina: l'elenco è già diviso per gruppo con i titoli, ed era il
        quarto comando impilato sopra gli articoli (collaudo 23/11/2026). */}
    <select aria-label={t("Scegli il gruppo di articoli")} value={scelto} onChange={e => onGruppo(e.target.value)} className={cn("h-9 rounded-md border bg-background px-2 text-sm max-md:hidden", inRiga ? "w-52 xl:w-60" : "w-full lg:hidden")}>
      {voci.map(g => <option key={g.id} value={g.id}>{g.nome} ({g.articoli.length})</option>)}
    </select>
    {aggiornamento && <p role="status" className={cn("px-1 text-xs text-muted-foreground", inRiga && SOTTO)}>{t("Verifico le disponibilità…")}</p>}
    {errore && <p role="alert" className={cn("px-1 text-xs text-amber-800", inRiga && SOTTO)}>{t("Disponibilità non verificabile. Apri il piano acquisti per riprovare.")}</p>}
    <nav className={cn("max-h-[65dvh] space-y-0.5 overflow-y-auto", inRiga ? "hidden" : "max-lg:hidden")} aria-label={vista === "fasi" ? t("Fasi degli articoli") : vista === "fornitori" ? t("Fornitori degli articoli") : t("Disponibilità degli articoli")}>
      {voci.map(g => <button type="button" key={g.id} aria-current={scelto === g.id ? "true" : undefined} onClick={() => onGruppo(g.id)}
        title={g.nome} className={cn("flex w-full items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm", scelto === g.id ? "bg-primary/10 font-semibold text-primary" : "text-foreground hover:bg-muted")}>
        <span className="min-w-0 flex-1 line-clamp-2 text-[13px] leading-5">{g.nome}</span><span className="shrink-0 text-xs leading-5 tabular-nums text-muted-foreground">{g.articoli.length}</span>
      </button>)}
    </nav>
    {vista === "magazzino" && <p className={cn("px-1 text-[11px] text-muted-foreground", inRiga && SOTTO)}>{t("La disponibilità può coprire solo una parte del fabbisogno. Il residuo si verifica nel piano acquisti.")}</p>}
  </aside>;
}
