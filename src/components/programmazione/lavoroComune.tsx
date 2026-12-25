/** Quello che la scheda e la riga di un lavoro hanno in comune: gli stessi dati, lo stesso stato, lo stesso menu. */
import { CalendarRange, Crown, HardHat, MoreHorizontal, Plus, Trash2, Users } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { WeatherDay } from "@/hooks/useWeatherForecast";
import { oggiRoma } from "@/hooks/useOperai";
import { useIsMobile } from "@/hooks/use-mobile";
import type { FaseGiorno } from "@/hooks/useProgrammazioneGiornata";
import type { Trascinato } from "@/components/programmazione/trascina";
import { etichettaAnche } from "@/lib/programmazione/copie";
import { giornoBreve, giorniLavorativiDopo, type Avviso, type CommessaGiorno, type EsternoGiorno, type Intervento, type MerceGiorno, type MezzoGiorno, type PersonaGiorno, type Risorsa } from "@/lib/programmazione/giornata";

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

export interface PropsCarta {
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

export function testoAvviso(a: Avviso, personaDi: Map<string, PersonaGiorno>): string {
  const nome = (id: string) => personaDi.get(id)?.nome ?? "Una persona";
  switch (a.tipo) {
    case "assente": return `${nome(a.personaId)} è ${personaDi.get(a.personaId)?.assenza?.toLowerCase() ?? "assente"}`;
    case "documenti": return `${nome(a.personaId)} ha documenti scaduti`;
    case "da_completare": return `${nome(a.personaId)}: scheda da completare (contratto, documenti di sicurezza, idoneità e formazione da verificare)`;
    case "mancano": return a.mancano === 1 ? "Manca 1 persona" : `Mancano ${a.mancano} persone`;
    case "abilitazione": return `Serve un'abilitazione: ${a.manca}`;
    case "senza_capo": return "Manca chi comanda la squadra";
    case "doppio_persona": return a.presunto ? `${nome(a.personaId)} forse è in due posti: manca un'ora di fine` : `${nome(a.personaId)} è in due posti`;
    case "doppio_mezzo": return a.presunto ? "Un mezzo forse è in due posti: manca un'ora di fine" : "Un mezzo è in due posti";
    case "orario": return a.errore === "fine_prima" ? "La fine viene prima dell'inizio" : "Manca l'ora di inizio";
    case "vuoto": return "Nessuno assegnato";
  }
}

/** Le parole e il colore dello stato di un lavoro: gli stessi nella scheda e nella riga. */
export function statoLavoro({ i, avvisi, personaDi, mezzoDi }: Pick<PropsCarta, "i" | "avvisi" | "personaDi" | "mezzoDi">): readonly [string, string] {
  const problema = avvisi.some(a=>a.tipo==="assente"||a.tipo==="orario"||((a.tipo==="doppio_mezzo"||a.tipo==="doppio_persona")&&!a.presunto)) ||
    i.persone.some(id=>!!personaDi.get(id)?.fuoriElenco) ||
    i.mezzi.some(id=>!mezzoDi.has(id)||!!mezzoDi.get(id)?.fuoriElenco||!!mezzoDi.get(id)?.stato&&mezzoDi.get(id)?.stato!=="in_servizio");
  return problema ? ["Problema","bg-red-50 text-red-800"] :
    !i.persone.length&&!i.esterni?.length ? ["Da programmare","bg-slate-100 text-slate-700"] :
    avvisi.length||!i.inizio||!i.fine||(!i.capoId&&i.persone.length>1) ? ["Da completare","bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200"] :
    ["Organizzato","bg-emerald-50 text-emerald-800"];
}

/** Quanto è fatto: l'avanzamento della commessa, altrimenti la media delle sue lavorazioni. */
export function fattoDelLavoro(cantiere: { avanzamento?: number | null } | undefined, fasi: FaseGiorno[]): number | null {
  if (cantiere?.avanzamento != null && cantiere.avanzamento > 0) return cantiere.avanzamento;
  return fasi.length ? fasi.reduce((t, f) => t + (f.percentuale ?? 0), 0) / fasi.length : cantiere?.avanzamento ?? null;
}

/** Il genere, quando non è una commessa. */
export function tipoLavoro(i: Pick<Intervento, "tipo">): string | null {
  return i.tipo === "sopralluogo" ? "Sopralluogo" : i.tipo === "manutenzione" ? "Assistenza" : i.tipo === "commissione" ? "Commissione" : i.tipo === "altro" ? "Lavoro" : null;
}

/** Il menu «⋯» di un lavoro: un altro lavoro qui, ripeti, apri la commessa, togli. */
export function MenuLavoro({ i, giorno, info, extra, personaDi, onDuplica, onTogli }: Pick<PropsCarta, "i" | "giorno" | "info" | "extra" | "personaDi" | "onDuplica" | "onTogli">) {
  const capoDiverso = !!i.capoId && !!i.orderId && i.tipo === "commessa" && i.capoId !== info.capoCommessa && !personaDi.get(i.capoId)?.fuoriElenco;
  const prossimi = info.prossimi ?? giorniLavorativiDopo(giorno, 40);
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
  );
}
