import { FooterLavorazioniProvider } from "./AzioniLavorazioni";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight, HardHat, Layers3, ListTree, Maximize2, Minimize2, PanelLeft, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { nomeBreve } from "@/lib/acquisti/fabbisogno";
import { selezionaLavorazione, type AmbitoLavoro } from "@/lib/orders/previsionaleLavoro";
import type { AperturaSubappalto } from "./SubappaltoLavorazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { OrderWorkspaceNav } from "./OrderWorkspaceNav";
import "./fasi-griglia.css";

export type SezioneLavoro = "sottofasi" | "economia" | "chi" | "mezzi" | "materiali" | "note" | "subappalto" | "previsionale";
export interface AperturaLavoro {
  attiva: string;
  ids: string[];
  sezione: SezioneLavoro;
  subappalto?: AperturaSubappalto;
}

/** Le sezioni che lavorano su tutte le lavorazioni spuntate; le altre mostrano solo quella aperta. */
const DI_GRUPPO: ReadonlySet<SezioneLavoro> = new Set(["chi", "previsionale", "subappalto"]);

const titoloAmbito = (r: AmbitoLavoro) => r.faseId && r.id !== r.faseId && r.nome.length > 85 ? nomeBreve(r.nome).titolo : r.nome;

export function OrganizzaLavoroDialog({ apertura, albero, sezioni, conteggi, scoperte, occupato, onCambio, onChiudi, onCronoprogramma, children }: {
  apertura: AperturaLavoro;
  albero: readonly AmbitoLavoro[];
  sezioni: Array<[SezioneLavoro, string]>;
  /** Quanti elementi ci sono già in ogni sezione («Materiali 3»). */
  conteggi?: Partial<Record<SezioneLavoro, number>>;
  /** Le fasi ancora da finire a cui non lavora nessuno: l'indice lo dice accanto al nome. */
  scoperte?: ReadonlySet<string>;
  occupato: boolean;
  onCambio: (a: AperturaLavoro) => void;
  onChiudi: () => void;
  onCronoprogramma?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [testata, setTestata] = useState<HTMLDivElement | null>(null);
  const [cerca, setCerca] = useState("");
  const [soloScoperte, setSoloScoperte] = useState(false);
  const [esteso, estendi] = useState(false);
  const [indice, mostraIndice] = useState(true);
  const [naviga, setNaviga] = useState(false);
  const [espansione, setEspansione] = useState<Record<string, boolean>>({});
  const corpo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (corpo.current) corpo.current.scrollTop = 0;
  }, [apertura.attiva, apertura.sezione]);
  const scelte = new Set(apertura.ids);
  const attiva = albero.find((r) => r.id === apertura.attiva);
  const padre = attiva && albero.find((r) => r.id === attiva.faseId && r.id !== attiva.id);
  const vicine = attiva?.faseId ? albero.filter((r) => padre ? r.faseId === padre.id && r.id !== padre.id : r.faseId === r.id) : [];
  const posizione = vicine.findIndex((r) => r.id === attiva?.id);
  const spuntate = albero.filter((r) => scelte.has(r.id));
  const attivaSpuntata = !!attiva && scelte.has(attiva.id);
  const diGruppo = DI_GRUPPO.has(apertura.sezione);
  const vai = (r: AmbitoLavoro) => {
    onCambio({ attiva: r.id, ids: [r.id], sezione: apertura.sezione });
    setNaviga(false);
  };
  const q = cerca.trim().toLocaleLowerCase("it");
  const nScoperte = scoperte?.size ?? 0;
  const filtraScoperte = soloScoperte && nScoperte > 0 && !q;
  const gruppi = useMemo(() => {
    const voci = new Map<string, AmbitoLavoro[]>();
    for (const r of albero) {
      if (r.faseId && r.id !== r.faseId) {
        const gruppo = voci.get(r.faseId) ?? [];
        gruppo.push(r);
        voci.set(r.faseId, gruppo);
      }
    }
    return albero.filter((r) => r.id === r.faseId).map((fase) => {
      const tutte = voci.get(fase.id) ?? [];
      const corrisponde = !q || fase.nome.toLocaleLowerCase("it").includes(q);
      return { fase, tutte, viste: corrisponde ? tutte : tutte.filter((v) => v.nome.toLocaleLowerCase("it").includes(q)), corrisponde };
    }).filter(({ corrisponde, viste }) => corrisponde || viste.length > 0)
      .filter(({ fase }) => !filtraScoperte || scoperte?.has(fase.id));
  }, [albero, q, filtraScoperte, scoperte]);

  const riga = (r: AmbitoLavoro, guida?: ReactNode) => (
    <div className={cn("flex min-w-0 items-center gap-2 rounded-lg px-2",
      apertura.attiva === r.id ? "bg-orange-50 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:ring-orange-500/40" : "hover:bg-muted/80")}>
      {guida}
      <Checkbox aria-label={t("Seleziona {nome}", { nome: r.nome })} checked={scelte.has(r.id)} disabled={occupato}
        onCheckedChange={(si) => {
          onCambio({ ...apertura, ...selezionaLavorazione(albero, apertura, r, si === true) });
        }} />
      <button type="button" className={cn("min-w-0 flex-1 rounded-sm py-1.5 text-left text-[13px] leading-snug",
        apertura.attiva === r.id ? "font-semibold text-orange-800 dark:text-orange-300" : "text-foreground")} disabled={occupato}
        aria-current={apertura.attiva === r.id ? "true" : undefined}
        aria-label={r.nome}
        title={titoloAmbito(r) !== r.nome ? r.nome : undefined}
        onClick={() => vai(r)}>
        <span className="line-clamp-2 break-words">{titoloAmbito(r)}</span>
      </button>
      {scoperte?.has(r.id) && !filtraScoperte && <span className="shrink-0 text-[11px] font-medium text-orange-700 dark:text-orange-300" title={t("Nessuna persona, squadra o ditta assegnata.")}>{t("nessuno")}</span>}
    </div>
  );
  const nFasi = albero.filter((r) => r.id === r.faseId).length;
  const nVoci = albero.filter((r) => r.faseId && r.id !== r.faseId).length;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !occupato) onChiudi(); }}>
      <DialogContent className={cn("finestra-lavoro flex w-full flex-col gap-0 overflow-hidden p-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:rounded-none",
        esteso ? "h-[100dvh] max-w-none rounded-none sm:max-w-none" : "h-[94dvh] sm:max-w-[min(100rem,96vw)]")}
        onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0 border-b px-4 py-2 pr-14 text-left sm:flex-row sm:items-center sm:gap-2.5 sm:space-y-0">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-orange-50 text-orange-800 max-sm:hidden dark:bg-orange-950/50 dark:text-orange-300"><HardHat className="size-4" /></span>
          <DialogTitle className="text-[15px] font-bold tracking-normal">{t("Organizza il lavoro")}</DialogTitle>
          <DialogDescription className="text-xs">{`${t(nFasi === 1 ? "{n} fase" : "{n} fasi", { n: nFasi })} · ${t(nVoci === 1 ? "{n} voce" : "{n} voci", { n: nVoci })}`}</DialogDescription>
          <div className="ml-auto hidden gap-2 md:flex">
            {onCronoprogramma && <Button size="sm" variant="outline" className="h-8" disabled={occupato} onClick={onCronoprogramma}><CalendarRange aria-hidden="true" />{t("Cronoprogramma")}</Button>}
            <Button size="sm" variant="outline" className="h-8" aria-expanded={indice} onClick={() => mostraIndice(!indice)}><PanelLeft aria-hidden="true" />{indice ? t("Nascondi indice") : t("Mostra indice")}</Button>
            <Button size="sm" variant="outline" className="h-8" aria-pressed={esteso} onClick={() => estendi(!esteso)}>{esteso ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}{esteso ? t("Riduci") : t("Schermo intero")}</Button>
          </div>
          {/* Da telefono sta accanto al titolo: su una riga sua toglieva spazio al lavoro. */}
          <Button type="button" variant="outline" size="sm" className="absolute right-12 top-2 !mt-0 h-9 px-2.5 text-xs md:hidden" aria-label={naviga ? t("Torna al dettaglio") : undefined} aria-expanded={naviga} onClick={() => setNaviga(!naviga)}>
            <ListTree aria-hidden="true" className="h-4 w-4 max-[379px]:hidden" />{naviga ? t("Dettaglio") : t("Fasi e voci")}
          </Button>
        </DialogHeader>
        <div className={cn("relative flex min-h-0 flex-1", indice && "md:pl-56 lg:pl-72")}>
          <aside aria-label={t("Fasi e voci")} className={cn("w-full shrink-0 flex-col border-r md:absolute md:inset-y-0 md:left-0 md:w-56 lg:w-72", naviga ? "flex" : "hidden", indice ? "md:flex" : "md:hidden")}>
            <div className="shrink-0 px-3 pb-2 pt-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground sm:top-2" />
                <Input type="search" className="h-9 pl-8 sm:h-8 md:text-[13px]" aria-label={t("Cerca fasi e voci")} placeholder={t("Cerca fase o voce")} value={cerca} onChange={(e) => setCerca(e.target.value)} />
              </div>
              {/* Con tante fasi la domanda è una: dove manca ancora qualcuno? */}
              {nScoperte > 0 && <div role="group" aria-label={t("Quali fasi mostrare")} className="sal-viste mt-2">
                {[false, true].map((solo) => <button key={String(solo)} type="button" className="flex-1" aria-pressed={!q && soloScoperte === solo}
                  onClick={() => { setSoloScoperte(solo); setCerca(""); }}>{solo ? t("Senza nessuno") : t("Tutte")} <span>{solo ? nScoperte : albero.filter((r) => r.id === r.faseId).length}</span></button>)}
              </div>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
              {albero[0] && riga(albero[0], <Layers3 size={16} className="mx-1 shrink-0 text-muted-foreground" aria-hidden="true" />)}
              <div className="mt-1.5 space-y-0.5 border-t border-border/70 pt-1.5">
                {gruppi.map(({ fase, tutte, viste }) => {
                  const espansa = !!q || (espansione[fase.id] ?? (attiva?.faseId === fase.id));
                  return <div key={fase.id}>
                    {riga(fase, tutte.length > 0 ? <button type="button" className="grid h-8 w-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                      aria-label={t("Voci di {nome}", { nome: fase.nome })} aria-expanded={espansa}
                      onClick={() => setEspansione((prima) => ({ ...prima, [fase.id]: !espansa }))}>{espansa ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                      : <span className="w-6 shrink-0" />)}
                    {espansa && viste.length > 0 && <div className="ml-5 mt-0.5 space-y-0.5 border-l border-border pl-2">
                      {viste.map((v) => <div key={v.id}>{riga(v)}</div>)}
                    </div>}
                  </div>;
                })}
                {q && !gruppi.length && <p className="p-2 text-sm text-muted-foreground">{t("Nessuna lavorazione trovata.")}</p>}
              </div>
            </div>
          </aside>
          <section className={cn("min-w-0 flex-1 flex-col", naviga ? "hidden md:flex" : "flex")} aria-label={t("Dettaglio lavorazione")}>
            <div className="shrink-0 space-y-2 border-b px-4 pb-2.5 pt-2.5">
              <div className="flex items-start justify-between gap-3 max-md:flex-col max-md:gap-1">
                <div className="min-w-0">
                  {padre && <p className="truncate text-xs text-muted-foreground">{padre.nome}</p>}
                  <h3 className="break-words text-[15px] font-bold leading-6">{attiva ? titoloAmbito(attiva) : t("Lavorazioni")}</h3>
                </div>
                <div className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground max-md:w-full max-md:justify-between">
                  <div ref={setTestata} className="flex items-center gap-1 empty:hidden" />
                  {vicine.length > 1 && <>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={occupato || posizione < 1}
                    aria-label={padre ? t("Voce prima") : t("Fase prima")} onClick={() => vai(vicine[posizione - 1])}><ChevronLeft size={15} /></Button>
                  <span className="tabular-nums">{t("{posizione} di {totale}", { posizione: posizione + 1, totale: vicine.length })}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={occupato || posizione >= vicine.length - 1}
                    aria-label={padre ? t("Voce dopo") : t("Fase dopo")} onClick={() => vai(vicine[posizione + 1])}><ChevronRight size={15} /></Button>
                  </>}
                </div>
              </div>
              <OrderWorkspaceNav label="Sezioni lavorazione" senzaDescrizione spenta={occupato} value={apertura.sezione} counts={conteggi}
                views={sezioni.map(([value, label]) => ({ value, label, description: "" }))} onChange={(sezione) => onCambio({ ...apertura, sezione })} />
              {/* Su cosa si sta lavorando, detto prima di toccare qualcosa: con più caselle spuntate non si vede altrimenti. */}
              {(scelte.size > 1 || !attivaSpuntata) && attiva && <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-orange-200 px-3 py-1.5 text-xs dark:border-orange-500/40">
                <strong className="font-semibold text-orange-800 dark:text-orange-300">{!diGruppo ? t("Qui lavori solo su «{nome}»", { nome: titoloAmbito(attiva) })
                  : scelte.size > 1 ? t("Quello che fai qui vale per {n} lavorazioni", { n: scelte.size })
                  : scelte.size === 1 ? t("Quello che fai qui vale per «{nome}»", { nome: titoloAmbito(spuntate[0] ?? attiva) }) : t("Nessuna lavorazione spuntata")}</strong>
                {diGruppo && scelte.size > 1 && <span className="min-w-0 flex-1 truncate text-muted-foreground" title={spuntate.map((r) => r.nome).join(" · ")}>{spuntate.map(titoloAmbito).join(" · ")}</span>}
                {!diGruppo && scelte.size > 1 && <span className="min-w-0 flex-1 text-muted-foreground">{t("Le altre spuntate valgono in Chi lavora, Previsionale e Subappalto.")}</span>}
                <button type="button" disabled={occupato} className="ml-auto shrink-0 font-semibold text-primary underline-offset-2 hover:underline" onClick={() => vai(attiva)}>{t("Solo questa")}</button>
              </div>}
            </div>
            <div ref={corpo} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 outline-none sm:px-4 [scrollbar-gutter:stable]" tabIndex={0}>
              {attiva && titoloAmbito(attiva) !== attiva.nome && <details key={attiva.id} className="mb-3 rounded-xl border px-3 py-2 text-[13px]">
                <summary className="cursor-pointer font-medium text-muted-foreground">{t("Descrizione completa")}</summary>
                <p className="mt-2 break-words">{attiva.nome}</p>
              </details>}
              <FooterLavorazioniProvider value={naviga ? null : footer} testata={naviga ? null : testata}>{children}</FooterLavorazioniProvider>
            </div>
          </section>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))]">
          <span className={cn("text-xs text-muted-foreground", scelte.size !== 1 && "font-semibold text-orange-800 dark:text-orange-300")}>{scelte.size === 1 ? t("1 lavorazione selezionata") : t("{n} lavorazioni selezionate", { n: scelte.size })}</span>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={occupato} onClick={onChiudi}>{t("Chiudi")}</Button>
            <div ref={setFooter} className="finestra-lavoro-azioni" />
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
