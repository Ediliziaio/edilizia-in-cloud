/**
 * «Pianifica»: la lavagna della giornata.
 *  - i giorni (due settimane), con quanti cantieri e persone ha già ciascuno: un tocco e si cambia giorno;
 *  - al centro un foglio bianco coi cantieri del giorno, uno per carta: ci si trascinano persone, mezzi e attrezzature,
 *    si sceglie la lavorazione, si scrive la nota per la squadra;
 *  - nella colonna risorse chi c'è: persone, squadre, mezzi, attrezzature, subappaltatori.
 * Stato, salvataggio, annulla e trascinamento sono quelli della Programmazione: qui c'è solo il disegno.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDroppable } from "@dnd-kit/core";
import { AlertTriangle, CalendarRange, ChevronLeft, ChevronRight, Clock, Copy, Crown, Eye, GripVertical, HardHat, MapPin, MoreHorizontal, Package, Plus, ShoppingCart, StickyNote, Trash2, Truck, Users, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconaMeteo } from "@/components/programmazione/IconaMeteo";
import { weatherCodeToLabel, type WeatherDay } from "@/hooks/useWeatherForecast";
import { cn } from "@/lib/utils";
import { oggiRoma } from "@/hooks/useOperai";
import { useIsMobile } from "@/hooks/use-mobile";
import { useGiornatePreparate, useProposteGiorni, type FaseGiorno } from "@/hooks/useProgrammazioneGiornata";
import { coloreIntervento, TONO_SERA } from "@/components/programmazione/aspetto";
import { ContatoreTesto } from "@/components/programmazione/ContatoreTesto";
import { MAX_NOTA } from "@/lib/programmazione/limitiTesto";
import { Avatar, Trascinabile, ZONA_GIORNO, type Trascinato } from "@/components/programmazione/trascina";
import { etichettaAnche } from "@/lib/programmazione/copie";
import { cantiereInCorso, esitoSera, giornoBreve, giornoDellaCommessa, giorniLavorativiDopo, spostaGiorno, testoGiornoCantiere, type Avviso, type CommessaGiorno, type EsternoGiorno, type Giornata, type Intervento, type MerceGiorno, type MezzoGiorno, type PersonaGiorno, type Risorsa } from "@/lib/programmazione/giornata";

const GIORNI_VISIBILI = 14;

function lunediDi(giorno: string): string {
  const d = new Date(`${giorno}T12:00:00Z`);
  return spostaGiorno(giorno, -((d.getUTCDay() + 6) % 7));
}

function parti(giorno: string) {
  const d = new Date(`${giorno}T12:00:00Z`);
  return {
    sett: d.toLocaleDateString("it-IT", { weekday: "short", timeZone: "UTC" }).replace(".", ""),
    num: d.getUTCDate(),
    mese: d.toLocaleDateString("it-IT", { month: "short", timeZone: "UTC" }).replace(".", ""),
    festivo: d.getUTCDay() === 0 || d.getUTCDay() === 6,
  };
}

export function titoloGiorno(giorno: string): string {
  const d = new Date(`${giorno}T12:00:00Z`);
  const t = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** I giorni: due settimane a partire dal lunedì della settimana scelta. */
function ZonaGiorno({ giorno, attiva, children }: { giorno: string; attiva: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${ZONA_GIORNO}${giorno}`, disabled: !attiva });
  return <div ref={setNodeRef} className={cn("rounded-xl", attiva && "ring-1 ring-dashed ring-orange-200", isOver && "ring-2 ring-orange-500 bg-orange-50")}>{children}</div>;
}

export function BinarioGiorni({ visibile=true, giorno, onGiorno, companyId, nelDatabase, attuale, automatico = true, trascinaCarta = false }: {
  visibile?: boolean;
  giorno: string;
  onGiorno: (g: string) => void;
  companyId: string | null;
  nelDatabase: boolean;
  /** La giornata aperta adesso, con le modifiche non ancora salvate: per il giorno scelto vale questa. */
  attuale: Giornata | null;
  automatico?: boolean;
  /** Si sta trascinando una carta: i giorni diventano zone dove lasciarla. */
  trascinaCarta?: boolean;
}) {
  const oggi = oggiRoma();
  const inizio = lunediDi(giorno);
  const giorni = useMemo(() => Array.from({ length: GIORNI_VISIBILI }, (_, n) => spostaGiorno(inizio, n)), [inizio]);
  const preparate = useGiornatePreparate(companyId, giorni, nelDatabase);
  const proposte = useProposteGiorni(automatico ? companyId : null, giorni[0], giorni[giorni.length - 1]);
  const lista = useRef<HTMLOListElement | null>(null);
  useEffect(() => {
    // Solo la striscia dei giorni scorre (su telefono e tablet): scrollIntoView spostava anche la pagina di lato.
    const ol = lista.current;
    const scelto = ol?.querySelector<HTMLElement>("[aria-current='date']");
    if (ol && scelto && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = scelto.offsetLeft - ol.offsetLeft - (ol.clientWidth - scelto.offsetWidth) / 2;
  }, [giorno, visibile]);

  return (
    <nav aria-label="Giorni" className="relative rounded-2xl border border-slate-200 bg-white p-2 max-lg:px-8 max-lg:py-1.5">
      <div className="flex items-center justify-between gap-1 px-1 max-lg:contents lg:mb-1">
        <button type="button" aria-label="Settimana prima" onClick={() => onGiorno(spostaGiorno(giorno, -7))} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 max-lg:absolute max-lg:inset-y-1 max-lg:left-0.5"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" onClick={() => onGiorno(oggi)} className={cn("rounded-md px-2 py-1 text-xs font-semibold max-lg:hidden", giorno === oggi ? "text-orange-700" : "text-slate-600 hover:bg-slate-100")}>Oggi</button>
        <button type="button" aria-label="Settimana dopo" onClick={() => onGiorno(spostaGiorno(giorno, 7))} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 max-lg:absolute max-lg:inset-y-1 max-lg:right-0.5"><ChevronRight className="h-4 w-4" /></button>
      </div>
      {trascinaCarta && <p className="mb-1 rounded-md bg-orange-50 px-2 py-1 text-center text-[11px] font-medium text-orange-700">Lascia su un giorno per spostare il cantiere</p>}
      <ol ref={lista} className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:flex-col lg:overflow-visible lg:pb-0">
        {giorni.map((g, n) => {
          const p = parti(g);
          const dati = g === giorno && attuale?.giorno === g ? attuale : (preparate[n]?.giornata ?? null);
          const cantieri = dati?.interventi.length ?? 0;
          const persone = dati ? new Set(dati.interventi.flatMap((i) => i.persone)).size : 0;
          const scoperti = dati ? dati.interventi.filter((i) => !i.esterni?.length && i.persone.length < Math.max(1,i.servono??0)).length : 0;
          const scelto = g === giorno;
          // Mai preparato (né nel database né aperto adesso): si apre con la proposta delle squadre.
          // Preparato in parte (un cantiere spostato lì): si apre con la proposta più quello che è stato aggiunto.
          const proposta = proposte.data?.[g];
          const parziale = automatico && !!dati?.parziale && !(g === giorno && attuale?.giorno === g);
          const aggiunti = parziale ? dati!.interventi.filter((i) => !i.orderId || !proposta?.commesse.includes(i.orderId)).length : 0;
          const daPreparare = !preparate[n]?.caricamento && !preparate[n]?.errore && (!dati || parziale) ? (proposta?.n ?? 0) + aggiunti : 0;
          return (
            <li key={g} className={cn("shrink-0", n === 7 && "lg:mt-2 lg:border-t lg:border-slate-100 lg:pt-2")}>
              <ZonaGiorno giorno={g} attiva={trascinaCarta && !scelto}>
              <button type="button" onClick={() => onGiorno(g)} aria-current={scelto ? "date" : undefined}
                aria-label={daPreparare ? `${titoloGiorno(g)}: da preparare, ${daPreparare} ${daPreparare === 1 ? "cantiere proposto" : "cantieri proposti"}` : `${titoloGiorno(g)}: ${cantieri} ${cantieri === 1 ? "cantiere" : "cantieri"}, ${persone} ${persone === 1 ? "persona" : "persone"}`}
                className={cn("group flex w-14 flex-col items-center gap-0.5 rounded-xl px-1 py-1 text-left transition-colors lg:w-full lg:flex-row lg:items-center lg:gap-1.5",
                  scelto ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "hover:bg-slate-50", !scelto && p.festivo && "opacity-60")}>
                <span className={cn("text-[10px] font-semibold uppercase tracking-wide lg:w-7", scelto ? "text-orange-700 dark:text-orange-300" : g === oggi ? "text-orange-600" : "text-slate-400")}>{p.sett}</span>
                <span className={cn("text-lg font-semibold leading-none tabular-nums lg:w-6 lg:text-base", scelto ? "text-orange-800 dark:text-orange-200" : "text-slate-900")}>{p.num}</span>
                <span className="hidden min-w-0 flex-1 lg:block">
                  {cantieri > 0 && !daPreparare ? (
                    <span className={cn("block whitespace-normal text-[11px] leading-tight", scelto ? "text-orange-800 dark:text-orange-200" : "text-slate-600")}>
                      {cantieri} {cantieri === 1 ? "cantiere" : "cantieri"}
                      <span className={cn("block", scelto ? "text-orange-700 dark:text-orange-300" : scoperti ? "text-orange-600" : "text-slate-400")}>{scoperti ? `${scoperti} ${scoperti === 1 ? "scoperto" : "scoperti"}` : `${persone} ${persone === 1 ? "persona" : "persone"}`}</span>
                    </span>
                  ) : daPreparare > 0 ? (
                    <span title="Giorno non ancora preparato: aprendolo trovi la proposta dalle squadre e dal calendario" className={cn("block truncate text-[11px] italic leading-tight", scelto ? "text-orange-800 dark:text-orange-200" : "text-slate-500")}>
                      proposta
                      <span className={cn("block not-italic", scelto ? "text-orange-700 dark:text-orange-300" : "text-slate-400")}>{daPreparare} {daPreparare === 1 ? "cantiere" : "cantieri"}</span>
                    </span>
                  ) : (
                    <span className={cn("block text-[11px]", scelto ? "text-orange-700 dark:text-orange-300" : "text-slate-300")}>{g === oggi ? "oggi" : p.num === 1 ? p.mese : "—"}</span>
                  )}
                </span>
                <span aria-hidden="true" className={cn("h-1 w-1 rounded-full lg:hidden", cantieri ? (scelto ? "bg-orange-600" : scoperti ? "bg-orange-500" : "bg-emerald-500") : daPreparare ? (scelto ? "bg-orange-400" : "ring-1 ring-slate-400") : "bg-transparent")} />
              </button>
              </ZonaGiorno>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Quello che la carta sa del cantiere oltre all'intervento: lo calcola la pagina. */
export interface InfoCarta {
  commessa?: CommessaGiorno;
  /** La commessa è stata chiusa o annullata dopo averla messa in giornata. */
  chiusa?: boolean;
  meteo?: WeatherDay;
  /** Capocantiere della commessa (hr_profili.id). */
  capoCommessa: string | null;
  fineLavori: string | null;
  /** Commissioni «prima/dopo» della stessa squadra, mostrate dentro la carta. */
  allegati: Intervento[];
  /** Capo da proporre quando manca (squadra o capocantiere). */
  capoProposto: string | null;
  /** I prossimi 40 giorni di lavoro (senza feste né chiusure): quelli su cui si ripete la scheda. */
  prossimi?: readonly string[];
}

export interface AzioniCarta {
  onFisso: (quanti: number | "fine") => void;
  onSalvaSquadra: () => void;
  onRendiCapo?: (hr: string) => void;
  puoRendereCapo: boolean;
  onStacca: (id: string) => void;
}

interface PropsCarta {
  i: Intervento;
  giorno: string;
  info: InfoCarta;
  extra: AzioniCarta;
  modificabile: boolean;
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  esternoDi: Map<string, EsternoGiorno>;
  fasi: FaseGiorno[];
  avvisi: Avviso[];
  /** Ordini ai fornitori della commessa che arrivano quel giorno. */
  merce: MerceGiorno[];
  assenti: Set<string>;
  senzaDocumenti: Set<string>;
  /** Chi ha aperto il programma pubblicato (hr_profilo → quando). */
  visti: Record<string, string>;
  scelto: Trascinato | null;
  onScegli: (d: Trascinato) => void;
  attiva: boolean;
  onTocca: () => void;
  onCambia: (patch: Partial<Intervento>) => void;
  onTogli: () => void;
  onDuplica: () => void;
  onDettagli: () => void;
  onTogliRisorsa: (r: Risorsa) => void;
  appenaAggiunto: boolean;
}

function testoAvviso(a: Avviso, personaDi: Map<string, PersonaGiorno>): string {
  const nome = (id: string) => personaDi.get(id)?.nome ?? "Una persona";
  switch (a.tipo) {
    case "assente": return `${nome(a.personaId)} è ${personaDi.get(a.personaId)?.assenza?.toLowerCase() ?? "assente"}`;
    case "documenti": return `${nome(a.personaId)} ha documenti scaduti`;
    case "da_completare": return `${nome(a.personaId)}: scheda da completare (contratto, documenti di sicurezza, idoneità e formazione da verificare)`;
    case "mancano": return `Mancano ${a.mancano} ${a.mancano === 1 ? "persona" : "persone"}`;
    case "abilitazione": return `Serve un'abilitazione: ${a.manca}`;
    case "senza_capo": return "Manca chi comanda la squadra";
    case "doppio_persona": return a.presunto ? `${nome(a.personaId)} forse è in due posti: manca un'ora di fine` : `${nome(a.personaId)} è in due posti`;
    case "doppio_mezzo": return a.presunto ? "Un mezzo forse è in due posti: manca un'ora di fine" : "Un mezzo è in due posti";
    case "orario": return a.errore === "fine_prima" ? "La fine viene prima dell'inizio" : "Manca l'ora di inizio";
    case "vuoto": return "Nessuno assegnato";
  }
}

/** Barra dell'avanzamento: quanto è fatto contro quanto tempo è passato (il segno verticale). */
function Avanzamento({ fatto, giorno }: { fatto: number | null; giorno: ReturnType<typeof giornoDellaCommessa> }) {
  const tempo = giorno?.di ? Math.min(100, Math.max(0, ((giorno.n - 1) / giorno.di) * 100)) : null;
  const indietro = fatto != null && tempo != null && fatto + 15 < tempo;
  const testo = [fatto != null ? `${Math.round(fatto)}% fatto` : null, testoGiornoCantiere(giorno)].filter(Boolean).join(" · ");
  return (
    <div className="mt-1.5" title={tempo != null ? `Tempo passato: ${Math.round(tempo)}% dei giorni previsti` : undefined}>
      {fatto != null && (
        <div className="relative h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Avanzamento del lavoro" aria-valuenow={Math.round(fatto)} aria-valuemin={0} aria-valuemax={100}>
          <div className={cn("h-full rounded-full", indietro ? "bg-orange-500" : "bg-emerald-500")} style={{ width: `${Math.min(100, fatto)}%` }} />
          {tempo != null && <div className="absolute inset-y-0 w-0.5 bg-slate-500" style={{ left: `${tempo}%` }} aria-hidden="true" />}
        </div>
      )}
      <p className={cn("mt-0.5 text-[11px]", giorno && giorno.ritardo > 0 ? "font-medium text-rose-700" : indietro ? "font-medium text-orange-700" : "text-slate-400")}>
        {testo}{indietro && !(giorno && giorno.ritardo > 0) ? " · indietro rispetto ai giorni" : ""}
      </p>
    </div>
  );
}

/** `fuori`: non è più negli elenchi (vedi `useRisorseMostrate`). Si dice perché, e da qui si può solo togliere. */
function Chip({ children, onTogli, modificabile, titolo, fuori }: { children: ReactNode; onTogli: () => void; modificabile: boolean; titolo: string; fuori?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-0.5 pr-0.5 text-[13px] sm:gap-1.5 sm:pr-1 text-slate-800 shadow-sm ring-1", fuori ? "bg-orange-50 ring-orange-200" : "bg-white ring-slate-200")}>
      {children}
      {fuori && <span className="shrink-0 pr-1 text-[11px] text-orange-800">{fuori}</span>}
      {modificabile && (
        <button type="button" aria-label={`Togli ${titolo}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onTogli(); }}
          className={cn("flex h-6 min-h-0 w-5 min-w-0 items-center justify-center rounded-full p-0 sm:w-6 hover:bg-slate-100 hover:text-slate-600", fuori ? "text-orange-800" : "text-slate-300")}>
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}

/** L'orario nella scheda: largo quanto serve; vuoto mostra «inizio» o «fine» finché non ci si scrive. */
const ORARIO = "peer h-6 min-h-0 w-[2.8rem] max-sm:w-[3.6rem] rounded border-0 bg-transparent p-0 text-xs font-medium tabular-nums text-slate-700 focus:ring-1 focus:ring-orange-300 [&::-webkit-calendar-picker-indicator]:hidden";
const ORARIO_VUOTO = "text-transparent focus:text-slate-700 dark:text-transparent";
const SEGNAPOSTO = "pointer-events-none absolute right-0 w-[2.8rem] max-sm:w-[3.6rem] text-xs text-slate-400 underline decoration-dotted underline-offset-2 peer-focus:hidden";

function CartaCantiere({ i, giorno, info, extra, modificabile, personaDi, mezzoDi, esternoDi, fasi, avvisi, merce, assenti, senzaDocumenti, visti, scelto, onScegli, attiva, onTocca, onCambia, onTogli, onDuplica, onDettagli, onTogliRisorsa, appenaAggiunto }: PropsCarta) {
  const problema = avvisi.some(a=>a.tipo==="assente"||a.tipo==="orario"||((a.tipo==="doppio_mezzo"||a.tipo==="doppio_persona")&&!a.presunto)) ||
    i.persone.some(id=>!!personaDi.get(id)?.fuoriElenco) ||
    i.mezzi.some(id=>!mezzoDi.has(id)||!!mezzoDi.get(id)?.fuoriElenco||!!mezzoDi.get(id)?.stato&&mezzoDi.get(id)?.stato!=="in_servizio");
  const stato = problema ? ["Problema","bg-red-50 text-red-800"] :
    !i.persone.length&&!i.esterni?.length ? ["Da programmare","bg-slate-100 text-slate-700"] :
    avvisi.length||!i.inizio||!i.fine||(!i.capoId&&i.persone.length>1) ? ["Da completare","bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200"] :
    ["Organizzato","bg-emerald-50 text-emerald-800"];
  const colore = coloreIntervento(i);
  const cantiere = cantiereInCorso(i, info.commessa);
  const giornoCantiere = giornoDellaCommessa(giorno, cantiere);
  // Quanto è fatto: l'avanzamento della commessa, altrimenti la media delle sue lavorazioni.
  const avanzamento = cantiere?.avanzamento != null && cantiere.avanzamento > 0
    ? cantiere.avanzamento
    : fasi.length ? fasi.reduce((t, f) => t + (f.percentuale ?? 0), 0) / fasi.length : cantiere?.avanzamento ?? null;
  const capoDiverso = !!i.capoId && !!i.orderId && i.tipo === "commessa" && i.capoId !== info.capoCommessa && !personaDi.get(i.capoId)?.fuoriElenco;
  const [nota, setNota] = useState(i.note ?? "");
  const [scriviNota, setScriviNota] = useState(false);
  // La nota cambia da fuori (un altro utente, un ricaricamento): si riallinea durante il render.
  const [notaDi, setNotaDi] = useState(i.note);
  if (notaDi !== i.note) { setNotaDi(i.note); setNota(i.note ?? ""); }
  const {setNodeRef, node: nodo, isOver} = useDroppable({id: i.id, disabled: !modificabile});
  useEffect(() => { if (appenaAggiunto) nodo.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [appenaAggiunto, nodo]);

  const mezzi = i.mezzi.map((id) => mezzoDi.get(id)).filter((m): m is MezzoGiorno => !!m);
  const veicoli = mezzi.filter((m) => !m.attrezzatura);
  const attrezzi = mezzi.filter((m) => m.attrezzatura);
  const esterni = (i.esterni ?? []).map((id) => esternoDi.get(id)).filter((e): e is EsternoGiorno => !!e);
  const aperte = fasi.filter((f) => f.stato !== "completata" || f.id === i.faseId);
  const vuota = i.persone.length === 0 && mezzi.length === 0 && esterni.length === 0;
  const seri = avvisi.filter((a) => a.tipo !== "vuoto");
  const prossimi = info.prossimi ?? giorniLavorativiDopo(giorno, 40);
  const tipo = i.tipo === "sopralluogo" ? "Sopralluogo" : i.tipo === "manutenzione" ? "Assistenza" : i.tipo === "commissione" ? "Commissione" : i.tipo === "altro" ? "Lavoro" : null;
  const salvaNota = () => {
    const pulita = nota.trim();
    if (pulita !== (i.note ?? "").trim()) onCambia({ note: pulita || null });
    if (!pulita) setScriviNota(false);
  };
  // Sul telefono un sottomenu a fianco esce dallo schermo: le stesse voci stanno nel menu.
  const telefono = useIsMobile();
  const vociRipeti = <>
    <DropdownMenuItem onSelect={() => extra.onFisso(1)}>{etichettaAnche(prossimi[0], oggiRoma())}</DropdownMenuItem>
    {[5, 10].map((n) => prossimi[n - 1] && <DropdownMenuItem key={n} onSelect={() => extra.onFisso(n)}>Per {n} giorni, fino a {giornoBreve(prossimi[n - 1])}</DropdownMenuItem>)}
    {info.fineLavori && info.fineLavori > giorno && (
      <DropdownMenuItem onSelect={() => extra.onFisso("fine")}>
        Fino a fine lavori ({info.fineLavori.slice(8, 10)}/{info.fineLavori.slice(5, 7)}{prossimi.length >= 40 && prossimi[39] <= info.fineLavori ? ", max 40 giorni" : ""})
      </DropdownMenuItem>
    )}
  </>;

  return (
    <article ref={setNodeRef} aria-label={i.titolo} className={cn("flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition-shadow hover:shadow-md", isOver && "ring-2 ring-orange-400", appenaAggiunto ? "border-orange-300" : "border-slate-200")}>
      <div className="h-1" style={{ backgroundColor: colore }} aria-hidden="true" />
      <header className="flex items-start gap-1.5 px-3 pt-2.5">
        {modificabile && (
          <Trascinabile dato={{ kind: "carta", id: i.id, da: null }} className="-ml-2 mt-0.5 min-h-0 min-w-0 rounded-md p-0.5 text-slate-300 hover:bg-slate-100 hover:text-slate-600">
            <span title="Trascina su una scheda per riordinare o su una data per spostare"><GripVertical className="h-4 w-4" aria-label={`Sposta ${i.titolo} in un altro giorno`} /></span>
          </Trascinabile>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <span className={cn("rounded-full px-2 py-0.5 normal-case tracking-normal",stato[1])}>{stato[0]}</span>
            {i.codice && i.codice.toLowerCase() !== tipo?.toLowerCase() && <span className="font-mono normal-case tracking-normal text-slate-500">{i.codice}</span>}
            {tipo && <span className="inline-flex items-center gap-1 normal-case tracking-normal text-slate-600"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: colore }} aria-hidden="true" />{tipo}</span>}
            {info.chiusa && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] normal-case tracking-normal text-slate-700">Commessa chiusa</span>}
          </div>
          <h3 className="mt-1 text-sm font-semibold leading-snug text-slate-900"><button type="button" onClick={onDettagli} aria-label={`Apri intervento ${i.titolo}`} className="break-words text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">{i.titolo}</button></h3>
          {i.indirizzo && <p className="mt-0.5 flex items-start gap-1 text-xs text-slate-500"><MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{i.indirizzo}</span></p>}
          {(giornoCantiere || avanzamento != null) && <Avanzamento fatto={avanzamento} giorno={giornoCantiere} />}
        </div>
        {seri.length > 0 && (
          <span title={seri.map((a) => testoAvviso(a, personaDi)).join("\n")} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800 ring-1 ring-orange-200">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />{seri.length}
            <span className="sr-only">da controllare: {seri.map((a) => testoAvviso(a, personaDi)).join("; ")}</span>
          </span>
        )}
        {modificabile && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`Azioni ${i.titolo}`} className="-mr-2 shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><MoreHorizontal className="h-4 w-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onDuplica}><Plus className="mr-2 h-4 w-4" /> Un altro lavoro qui</DropdownMenuItem>
              {telefono ? <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="flex items-center font-medium text-slate-500"><CalendarRange className="mr-2 h-4 w-4" /> Ripeti nei giorni dopo</DropdownMenuLabel>
                {vociRipeti}
                <DropdownMenuSeparator />
              </> : (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger><CalendarRange className="mr-2 h-4 w-4" /> Ripeti nei giorni dopo</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>{vociRipeti}</DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {i.orderId && <DropdownMenuItem asChild><a href={`/azienda/ordini/${i.orderId}`} target="_blank" rel="noreferrer"><HardHat className="mr-2 h-4 w-4" /> Apri la commessa</a></DropdownMenuItem>}
              {capoDiverso && extra.onRendiCapo && (
                <DropdownMenuItem disabled={!extra.puoRendereCapo} onSelect={() => extra.onRendiCapo!(i.capoId!)}>
                  <Crown className="mr-2 h-4 w-4" /> Rendi {personaDi.get(i.capoId!)?.nome ?? ""} capocantiere della commessa
                </DropdownMenuItem>
              )}
              {i.persone.length >= 2 && <DropdownMenuItem onSelect={extra.onSalvaSquadra}><Users className="mr-2 h-4 w-4" /> Salva queste persone come squadra…</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-rose-600" onSelect={onTogli}><Trash2 className="mr-2 h-4 w-4" /> Togli dalla giornata</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-3 text-xs text-slate-500">
        <label className="relative inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <input type="time" aria-label={`Inizio ${i.titolo}`} value={i.inizio ?? ""} disabled={!modificabile} onChange={(e) => onCambia({ inizio: e.target.value || null })}
            className={cn(ORARIO, !i.inizio && ORARIO_VUOTO)} />
          {!i.inizio && <span aria-hidden="true" className={SEGNAPOSTO}>inizio</span>}
        </label>
        <span aria-hidden="true">–</span>
        <span className="relative inline-flex items-center">
        <input type="time" aria-label={`Fine ${i.titolo}`} title={i.fine==="24:00"?"Mezzanotte a fine giornata":undefined} value={i.fine==="24:00"?"00:00":i.fine ?? ""} disabled={!modificabile} onChange={(e) => onCambia({ fine: e.target.value==="00:00"&&i.inizio?"24:00":e.target.value || null })}
          className={cn(ORARIO, !i.fine && ORARIO_VUOTO)} />
        {!i.fine && <span aria-hidden="true" className={SEGNAPOSTO}>fine</span>}
        </span>
        {i.fine==="24:00"&&<span className="text-orange-800">+1 giorno</span>}
        {info.meteo && (
          <span title={`${weatherCodeToLabel(info.meteo.code)} · ${Math.round(info.meteo.minTemp)}–${Math.round(info.meteo.maxTemp)}°C · ${info.meteo.precip.toLocaleString("it-IT")} mm`}
            className={cn("inline-flex items-center gap-1 rounded px-1 tabular-nums", info.meteo.precip >= 5 ? "bg-sky-100 text-sky-800" : "text-slate-500")}>
            <IconaMeteo codice={info.meteo.code} className="h-3.5 w-3.5" />{Math.round(info.meteo.maxTemp)}°{info.meteo.precip >= 1 ? ` · ${Math.round(info.meteo.precip)} mm` : ""}
          </span>
        )}
        {i.momento && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">{i.momento === "prima" ? "Prima del cantiere" : "Dopo il cantiere"}</span>}
        {i.servono ? <span className={cn("ml-auto inline-flex items-center gap-1 font-medium", i.persone.length < i.servono ? "text-orange-700" : "text-emerald-700")}><Users className="h-3.5 w-3.5" aria-hidden="true" />{i.persone.length}/{i.servono}</span> : null}
      </div>

      {merce.length > 0 && (
        <ul aria-label="Merce in arrivo" className="mx-3 mt-2 space-y-1">
          {merce.map((m) => (
            <li key={m.id} className="flex items-start gap-1.5 rounded-lg bg-orange-50 px-2 py-1.5 text-xs text-orange-900 ring-1 ring-orange-100">
              <Package className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-semibold">Merce in arrivo</span> · {m.numero}{m.fornitore ? ` · ${m.fornitore}` : ""}
                <span className="block text-orange-800/80">{m.magazzino ? `Da ritirare: ${m.magazzino}${m.magazzinoIndirizzo ? `, ${m.magazzinoIndirizzo}` : ""}` : "Consegna direttamente in cantiere"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className={cn("mx-3 mt-2 rounded-xl", attiva && "ring-2 ring-orange-400 ring-offset-1")}>
        <div role={attiva ? "button" : undefined} tabIndex={attiva ? 0 : undefined} onClick={attiva ? onTocca : undefined}
          onKeyDown={attiva ? (e) => { if (e.key === "Enter") onTocca(); } : undefined}
          className={cn("rounded-xl border border-dashed p-2 transition-colors", vuota ? "border-slate-300 bg-slate-50/70" : "border-slate-200 bg-slate-50/40", attiva && "cursor-pointer")}>
          {vuota ? (
            <p className="flex min-h-14 flex-col items-center justify-center gap-1 text-center text-xs text-slate-500">
              <Users className="h-5 w-5 text-slate-300" aria-hidden="true" />
              {modificabile ? "Trascina qui persone, mezzi e attrezzature" : "Nessuno assegnato"}
            </p>
          ) : (
            <div className="space-y-2">
              {i.persone.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
              {i.persone.length > 1 && modificabile && (
                <Trascinabile scelto={scelto?.kind==="gruppo" && scelto.da===i.id && scelto.id==="carta"} onScegli={()=>onScegli({kind:"gruppo",id:"carta",da:i.id,persone:i.persone,completa:false})} dato={{ kind: "gruppo", id: "carta", da: i.id, persone: i.persone }} className="inline-flex items-center gap-1 rounded-md px-1 h-6 text-[11px] font-medium text-slate-500 hover:bg-white hover:text-slate-700">
                  <GripVertical className="h-3 w-3" aria-hidden="true" />Squadra · {i.persone.length}<span className="sr-only">: trascina per spostare tutte le persone in un altro cantiere</span>
                </Trascinabile>
              )}
                  {i.persone.map((id) => {
                    const p = personaDi.get(id);
                    if (!p) return null;
                    const nome = `${p.nome} ${p.cognome}`.trim();
                    if (p.fuoriElenco) return (
                      <Chip key={id} fuori={p.fuoriElenco} modificabile={modificabile} titolo={nome} onTogli={() => onTogliRisorsa({ tipo: "persona", id })}>
                        <Avatar p={p} piccolo />
                        <span className="truncate">{nome}</span>
                        {i.capoId === id && <Crown className="h-3 w-3 shrink-0 text-orange-500" aria-label="Capo squadra" />}
                      </Chip>
                    );
                    const dato: Trascinato = { kind: "persona", id, da: i.id };
                    return (
                      <Trascinabile key={id} disabled={!modificabile} dato={dato} scelto={scelto?.kind === "persona" && scelto.id === id && scelto.da === i.id} onScegli={() => onScegli(dato)} className="max-w-full rounded-full">
                        <Chip modificabile={modificabile} titolo={nome} onTogli={() => onTogliRisorsa({ tipo: "persona", id })}>
                          <span className="relative shrink-0">
                            <Avatar p={p} piccolo />
                            {(() => { const e = esitoSera(i, p.consuntivo); return e ? <span className={cn("absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-white", TONO_SERA[e].classe)} title={TONO_SERA[e].testo} aria-label={TONO_SERA[e].testo} /> : null; })()}
                          </span>
                          {visti[id] && !p.consuntivo && <Eye className="h-3 w-3 shrink-0 text-sky-600" aria-label="Ha visto il programma" />}
                          <span className={cn("truncate", assenti.has(id) && "text-rose-700 line-through", senzaDocumenti.has(id) && "text-rose-700")}>{p.nome} {p.cognome}</span>
                          {modificabile ? (
                            <button type="button" aria-label={i.capoId === id ? `Togli ${nome} da capo` : `Fai capo ${nome}`} title={i.capoId === id ? "Capo: tocca per toglierlo" : "Fai capo"}
                              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onCambia({ capoId: i.capoId === id ? null : id }); }}
                              className={cn("flex h-6 min-h-0 w-6 min-w-0 items-center justify-center rounded-full p-0", i.capoId === id ? "text-orange-500" : "text-slate-200 hover:text-orange-500 max-sm:hidden")}>
                              <Crown className="h-3 w-3" />
                            </button>
                          ) : i.capoId === id && <Crown className="h-3 w-3 shrink-0 text-orange-500" aria-label="Capo squadra" />}
                        </Chip>
                      </Trascinabile>
                    );
                  })}
              {modificabile && !!i.persone.length && !i.esterni?.length && (
                <Trascinabile scelto={scelto?.kind==="gruppo" && scelto.da===i.id && scelto.id==="completa"} onScegli={()=>onScegli({kind:"gruppo",id:"completa",da:i.id,persone:i.persone,completa:true})} dato={{ kind:"gruppo", id:"completa", da:i.id, persone:i.persone, completa:true }} className="ml-auto inline-flex w-fit h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-slate-500 hover:bg-white hover:text-slate-800">
                  <span title="Trascina su una scheda vuota per spostare squadra, mezzi e orari" className="inline-flex items-center gap-1"><GripVertical className="h-3 w-3" aria-hidden="true"/>Sposta tutto<span className="sr-only">: squadra, mezzi e orari</span></span>
                </Trascinabile>
              )}
                </div>
              )}
              {esterni.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {esterni.map((e) => {
                    const dato: Trascinato = { kind: "esterno", id: e.id, da: i.id };
                    const chip = (
                      <Chip key={e.id} fuori={e.fuoriElenco} modificabile={modificabile} titolo={e.nome} onTogli={() => onCambia({ esterni: (i.esterni ?? []).filter((x) => x !== e.id) })}>
                        <span className="ml-1 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: e.colore || "#8B5CF6" }} aria-hidden="true" />
                        <span className="truncate">{e.nome}</span>
                      </Chip>
                    );
                    return e.fuoriElenco ? chip
                      : <Trascinabile key={e.id} disabled={!modificabile} dato={dato} onScegli={() => onScegli(dato)} className="max-w-full rounded-full">{chip}</Trascinabile>;
                  })}
                </div>
              )}
              {(veicoli.length > 0 || attrezzi.length > 0) && (
                <div className="flex flex-wrap gap-1.5 border-t border-dashed border-slate-200 pt-2">
                  {[...veicoli, ...attrezzi].map((m) => {
                    const dato: Trascinato = { kind: "mezzo", id: m.id, da: i.id };
                    const Icona = m.attrezzatura ? Package : Truck;
                    const chip = (
                      <Chip key={m.id} fuori={m.fuoriElenco} modificabile={modificabile} titolo={m.nome} onTogli={() => onTogliRisorsa({ tipo: "mezzo", id: m.id })}>
                        <span className={cn("ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full", m.attrezzatura ? "bg-teal-50 text-teal-700" : "bg-sky-50 text-sky-700")}><Icona className="h-3 w-3" aria-hidden="true" /></span>
                        <span className="truncate">{m.nome}</span>
                        {m.targa && <span className="hidden font-mono text-[10px] text-slate-400 sm:inline">{m.targa}</span>}
                      </Chip>
                    );
                    return m.fuoriElenco ? chip
                      : <Trascinabile key={m.id} disabled={!modificabile} dato={dato} scelto={scelto?.kind === "mezzo" && scelto.id === m.id && scelto.da === i.id} onScegli={() => onScegli(dato)} className="max-w-full rounded-full">{chip}</Trascinabile>;
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {attiva && modificabile && (
        <button type="button" onClick={onTocca} className="mx-3 mt-2 min-h-9 rounded-lg bg-orange-500 px-3 text-sm font-semibold text-white hover:bg-orange-600">Assegna qui la risorsa selezionata</button>
      )}
      {seri.length > 0 && (
        <ul aria-label="Da controllare" className="mx-3 mt-2 space-y-0.5 text-xs text-rose-700">
          {seri.map((a, n) => <li key={n} className="flex items-start gap-1"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /><span>{testoAvviso(a, personaDi)}</span></li>)}
        </ul>
      )}

      {info.capoProposto && modificabile && (
        <p className="mx-3 mt-2 flex items-center gap-1.5 text-xs text-orange-700">
          <Crown className="h-3 w-3 shrink-0" aria-hidden="true" /> Nessun capo
          <button type="button" onClick={() => onCambia({ capoId: info.capoProposto })} className="rounded bg-orange-100 px-1.5 py-0.5 font-semibold text-orange-900 hover:bg-orange-200">
            Metti {personaDi.get(info.capoProposto)?.nome ?? "lui"}
          </button>
        </p>
      )}
      {info.allegati.length > 0 && (
        <ul aria-label="Giri della stessa squadra" className="mx-3 mt-2 space-y-1">
          {info.allegati.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => extra.onStacca(c.id)} title="Apri come carta separata"
                className="flex w-full min-w-0 items-center gap-1.5 rounded-lg bg-orange-50/70 px-2 py-1 text-left text-xs text-slate-700 ring-1 ring-orange-100 hover:bg-orange-50">
                <ShoppingCart className="h-3 w-3 shrink-0 text-orange-700" aria-hidden="true" />
                <span className="shrink-0 font-semibold text-orange-800">{c.momento === "prima" ? "Prima:" : "Dopo:"}</span>
                <span className="min-w-0 flex-1 truncate">{c.titolo}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {aperte.length > 0 && (
        <div className="mt-2 px-3">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Lavorazione di oggi</p>
          <div className="flex flex-wrap gap-1">
            {aperte.slice(0, 6).map((f) => {
              const sua = i.faseId === f.id;
              return (
                <button key={f.id} type="button" disabled={!modificabile} aria-pressed={sua} onClick={() => onCambia({ faseId: sua ? null : f.id })}
                  className={cn("inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-xs", sua ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 ring-orange-200 dark:ring-orange-500/40 font-medium ring-1" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:ring-slate-300")}>
                  <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", sua ? "bg-orange-400" : f.attivaOggi ? "bg-orange-500" : "bg-slate-300")} aria-hidden="true" />
                  <span className="min-w-0 truncate">{f.nome}</span>
                  <span className={cn("shrink-0 tabular-nums", sua ? "text-orange-600 dark:text-orange-300" : "text-slate-400")}>{Math.round(f.percentuale)}%</span>
                </button>
              );
            })}
            {aperte.length > 6 && <button type="button" onClick={onDettagli} className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">+{aperte.length - 6}</button>}
          </div>
        </div>
      )}

      {(scriviNota || nota) && (
        <div className="mt-2 px-3">
          <label className="block">
            <span className="sr-only">Nota per la squadra</span>
            <textarea value={nota} disabled={!modificabile} autoFocus={scriviNota && !i.note} rows={Math.min(5, Math.max(2, nota.split("\n").length))}
              onChange={(e) => setNota(e.target.value)} onBlur={salvaNota}
              placeholder="Nota per la squadra: cosa portare, chi chiamare, dove parcheggiare…"
              className="w-full resize-none rounded-lg border-0 bg-muted/50 px-2.5 py-2 text-[13px] leading-snug text-slate-800 ring-1 ring-inset ring-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-300" />
            <ContatoreTesto testo={nota} max={MAX_NOTA} />
          </label>
        </div>
      )}

      <footer className="mt-2 flex flex-wrap items-center gap-0.5 border-t border-slate-100 px-1.5 py-1">
        <button type="button" onClick={onDettagli} aria-label={`Dettagli ${i.titolo}`} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Dettagli
        </button>
        {modificabile && <>
          <button type="button" onClick={onDuplica} title="Un altro lavoro sullo stesso cantiere" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100">
            <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Altro lavoro qui
          </button>
          {!scriviNota && !nota && <button type="button" aria-label="Aggiungi una nota" title="Aggiungi una nota per la squadra" onClick={() => setScriviNota(true)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100">
            <StickyNote className="h-3.5 w-3.5" aria-hidden="true" /> Nota
          </button>}
        </>}
        {modificabile && info.fineLavori && info.fineLavori>giorno && i.tipo==="commessa" && <button type="button" className="min-h-8 px-2 text-xs font-medium text-primary" onClick={()=>extra.onFisso("fine")}>Continua fino a fine lavori</button>}
      </footer>
    </article>
  );
}

export function Lavagna({ conNote, giorno, interventi, caricamento, modificabile, aggiungi, onAggiungi, avvisiDi, fasiDi, merceDi, infoDi, extraDi, appenaAggiunto, riepilogo, partenze, ...resto }: Omit<PropsCarta, "i" | "giorno" | "info" | "extra" | "fasi" | "avvisi" | "merce" | "onTocca" | "onCambia" | "onTogli" | "onDuplica" | "onDettagli" | "onTogliRisorsa" | "appenaAggiunto"> & {
  conNote?: boolean;
  giorno: string;
  interventi: Intervento[];
  caricamento: boolean;
  /** Il pulsante «Aggiungi cantiere o lavoro» (lo stesso della Giornata). */
  aggiungi: ReactNode;
  onAggiungi: () => void;
  avvisiDi: (id: string) => Avviso[];
  fasiDi: (i: Intervento) => FaseGiorno[];
  merceDi: (i: Intervento) => MerceGiorno[];
  infoDi: (i: Intervento) => InfoCarta;
  extraDi: (i: Intervento) => AzioniCarta;
  appenaAggiunto: string | null;
  riepilogo: ReactNode;
  /** Scorciatoie per un giorno vuoto (copia il giorno prima, riparti dalle squadre). */
  partenze?: ReactNode;
  azioni: {
    onTocca: (id: string) => void;
    onCambia: (id: string, patch: Partial<Intervento>) => void;
    onTogli: (id: string) => void;
    onDuplica: (i: Intervento) => void;
    onDettagli: (id: string) => void;
    onTogliRisorsa: (id: string, r: Risorsa) => void;
  };
}) {
  const { azioni, ...carta } = resto;
  const [soloScoperti, setSoloScoperti] = useState(false);
  const scoperti = interventi.filter((i) => i.persone.length === 0 && !(i.esterni?.length));
  const mostrati = soloScoperti ? scoperti : interventi;
  return (
    <section id="programma-schede" aria-label="Lavagna del giorno" className="order-3 min-w-0 rounded-2xl md:order-none border border-slate-200 bg-white p-2.5 sm:p-3">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 pl-1">
          <h2 className="text-sm font-semibold text-slate-950">{conNote ? "Lavori della giornata" : <><span className="sr-only">{titoloGiorno(giorno)}:</span> Lavori</>}</h2>
          <div className="text-xs text-slate-500">{riepilogo}</div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {(scoperti.length > 0 || soloScoperti) && interventi.length > 0 && (
            <button type="button" aria-pressed={soloScoperti} onClick={() => setSoloScoperti((v) => !v)}
              className={cn("h-8 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset", soloScoperti ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 ring-orange-200 dark:ring-orange-500/40" : "bg-card text-orange-700 ring-orange-200 hover:bg-orange-50 dark:text-orange-300 dark:ring-orange-500/40")}>
              {soloScoperti ? "Mostra tutti" : `Da assegnare · ${scoperti.length}`}
            </button>
          )}
          {aggiungi}
        </div>
      </div>
      {caricamento ? (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))]">
          {[0, 1, 2].map((n) => <div key={n} className="h-64 animate-pulse rounded-2xl bg-slate-50" />)}
        </div>
      ) : (
        <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))]">
          {mostrati.map((i) => (
            <CartaCantiere key={i.id} i={i} giorno={giorno} info={infoDi(i)} extra={extraDi(i)} modificabile={modificabile} fasi={fasiDi(i)} avvisi={avvisiDi(i.id)} merce={merceDi(i)} appenaAggiunto={appenaAggiunto === i.id} {...carta}
              onTocca={() => azioni.onTocca(i.id)} onCambia={(patch) => azioni.onCambia(i.id, patch)} onTogli={() => azioni.onTogli(i.id)}
              onDuplica={() => azioni.onDuplica(i)} onDettagli={() => azioni.onDettagli(i.id)} onTogliRisorsa={(r) => azioni.onTogliRisorsa(i.id, r)} />
          ))}
          {modificabile && interventi.length === 0 && partenze && (
            <div className="col-span-full flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
              <div>
                <p className="font-semibold text-slate-800">Giorno ancora vuoto</p>
                <p className="mt-1 text-xs text-slate-500">{conNote ? "Aggiungi un lavoro o analizza gli appunti per creare le schede." : "Parti da qualcosa di pronto, poi ritocca trascinando."}</p>
              </div>
              <div className="mt-1 flex flex-wrap gap-2">{partenze}</div>
            </div>
          )}
          {modificabile && !conNote && (
            <button type="button" onClick={onAggiungi}
              className="flex min-h-[4.5rem] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 p-2.5 text-[13px] font-medium text-slate-500 transition-colors hover:border-orange-300 hover:bg-orange-50/40 hover:text-orange-700">
              <span className="inline-flex items-center gap-1.5"><Plus className="h-4 w-4" aria-hidden="true" />Aggiungi cantiere o lavoro</span>
              <span className="mt-0.5 text-center text-[11px] font-normal text-slate-500">Commessa, sopralluogo, assistenza, commissione o lavoro libero</span>
            </button>
          )}
          {!modificabile && interventi.length === 0 && (
            <p className="col-span-full flex flex-col items-center gap-2 py-12 text-sm text-slate-500"><HardHat className="h-8 w-8 text-slate-300" aria-hidden="true" />Nessun cantiere in programma per questo giorno.</p>
          )}
        </div>
      )}
    </section>
  );
}
