import {allertaMeteo} from "@/lib/programmazione/turniMeteo";
import {impegniPerRisorsa,liberaTra,etichettaTurno} from "@/lib/programmazione/risorseOrarie";
import {SpostaLavori} from "./SpostaLavori";
import { usePannelli } from "./usePannelli";
import { BordoPannello,PannelliGiornata } from "./PannelliGiornata";
import { useIsMobile } from "@/hooks/use-mobile";
import { NumeriGiornata, PreparaGiornata, type VocePrepara } from "./AzioniGiornata";
import { ElencoControlli } from "./ElencoControlli";
import { AssegnaVeloce } from "./AssegnaVeloce";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { BarraProgrammazione, BarraProgrammazioneTelefono, ModiVista, RigaVista, SceltaGiorno, VoceBarra, type ModoVista } from "./BarraProgrammazione";
import { inizioMese } from "./dateCalendario";
import { BOTTONE_SECONDARIO, MenuAltre, TestataScheda, type VoceAltre } from "@/components/orders/TestataScheda";
import {suggerisciCambio,sostituisci} from "@/lib/programmazione/sostituzioni";
/**
 * Programmazione della giornata (Commesse → Programmazione, 26/11/2026).
 *
 * La sera si prepara il giorno dopo: a sinistra chi c'è (squadre, persone,
 * mezzi), a destra gli interventi. Si trascina, oppure si tocca una persona e
 * poi l'intervento. Una persona può stare in più interventi (geometra,
 * manutentore, pose in fila); da un intervento all'altro si sposta, con ⌥/Alt
 * si copia, sull'elenco si toglie.
 *
 * La giornata viene salvata e pubblicata con le RPC esistenti. Gli incarichi
 * continuativi di «Tutti i cantieri» restano separati dalla presenza giornaliera.
 */
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import {
  AlertTriangle, Bell, List, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Copy, FileText, HardHat, LayoutGrid, MapPin, Plus,
  ShieldAlert, UserRound, Undo2, Redo2, Wand2, Printer, MessageCircle, Package, ShoppingCart, ArrowRight, CalendarClock,
  Building2, Award, Phone, ClipboardList,
  PenLine, Mic, RotateCcw, CalendarX2, Ruler, Search, Send, SlidersHorizontal, Truck, Users, Wrench, X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { oggiRoma } from "@/hooks/useOperai";
import { useRisorseMostrate } from "@/hooks/useRisorseMostrate";
import {
  chiaveMeteo, conflittoDiVersione, leggiBozza, useBozzaGiornata, useGiornatePreparate, useCercaCommesse, useFasiCommesse, useFasiAssistenze, useMeteoPunti, usePuntiCommesse, type FaseGiorno,
} from "@/hooks/useProgrammazioneGiornata";
import { testoCantieriFuori, testoConclusi } from "@/lib/programmazione/lavoriAperti";
import { elencoFonti, riprovabile, testoLettura, testoSalvataggio, tipoErrore } from "@/lib/programmazione/errori";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import VistaPersone from "@/components/programmazione/VistaPersone";
import { NuovaCommessaVeloce } from "@/components/programmazione/NuovaCommessaVeloce";
import { DettaglioIntervento } from "@/components/programmazione/DettaglioIntervento";
import { NuovoInterventoLibero, type GenereLibero } from "@/components/programmazione/NuovoInterventoLibero";
import type { EsitoCommessaVeloce } from "@/lib/orders/commessaVeloce";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import VistaGiorno from "@/components/programmazione/VistaGiorno";
import SalvaComeSquadra from "@/components/programmazione/SalvaComeSquadra";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import PreparaIntervento, { type ScelteIntervento } from "@/components/programmazione/PreparaIntervento";
import { FoglioStampa, MessaggiSenzaApp, PortaADomani, RiepilogoGiornata, RiempiBuchi } from "@/components/programmazione/DialoghiProgrammazione";
import { TONO_SERA } from "@/components/programmazione/aspetto";
import { ID_GRIGLIA, orarioDopoTrascinamento } from "@/lib/programmazione/calendarioGiorno";
import {
  aggiorna, aggiungiSquadra, aggiungiUsciteMancanti, fasiVisibiliPerIntervento, avvisi as calcolaAvvisi, conteggi, copiaGiornata, copiaSettimana, lunediDi, documentiScaduti, esitoSera,
  giorniLavorativiDopo, giornoBreve, senzaCollegamento, usciteCollegate, ripetiSuGiorni, proponiRiempimento, capoMancante, spostaCompleta, spostaGruppo, unisciInterventi, unisciIntervento, ABILITAZIONI, type EsternoGiorno, type MerceGiorno,
  type Suggerimento, type EsitoSera, type Giornata, type Punto, interventoDaCommessa, nuovoId, sposta,
  commissioniAgganciate, giornoDelCantiere, testoGiornoCantiere, type TipoIntervento, spostaGiorno, togliIntervento, type CommessaGiorno, type Intervento, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno,
} from "@/lib/programmazione/giornata";

import { useCalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { useCopiaConEsclusi, type EsitoCopia } from "@/components/programmazione/ChiRestaFuori";
import { festeFra, ultimaPreparata, uscitaResta } from "@/lib/programmazione/copie";

const VistaMappa = lazy(() => import("@/components/programmazione/VistaMappa"));
const ImpostazioniProgrammazione = lazy(() => import("@/components/programmazione/ImpostazioniProgrammazione").then(m => ({ default: m.ImpostazioniProgrammazione })));
const CruscottoProgrammazione = lazy(() => import("@/components/programmazione/CruscottoProgrammazione"));
const ProgrammazionePeriodo = lazy(() => import("@/components/programmazione/ProgrammazionePeriodo"));
const VistaCantieriAperti = lazy(() => import("@/components/programmazione/VistaCantieriAperti"));
import type { ComandoPeriodo } from "@/lib/programmazione/periodo";
import { preparaCantieri } from "@/lib/programmazione/preparaCantieri";
import { dataCivileValida } from "@/lib/programmazione/assegnazioni";
import { useProntezzaOperativa } from "@/hooks/useProntezzaOperativa";
import { ProntezzaPanel, type AzioneMotivo } from "@/components/operations/ProntezzaOperativa";
import type { MotivoProntezza } from "@/lib/operations/readiness";
import { Avatar, Trascinabile, Zona, ZONA_ELENCO, ZONA_GIORNO, type Trascinato } from "@/components/programmazione/trascina";
import { BinarioGiorni, Lavagna } from "@/components/programmazione/VistaLavagna";
import { ContatoreTesto } from "@/components/programmazione/ContatoreTesto";
import { MAX_TITOLO } from "@/lib/programmazione/limitiTesto";
import { SchedaLavoro } from "@/components/programmazione/SchedaLavoro";
import { NuovaPersonaVeloce } from "@/components/programmazione/NuovaPersonaVeloce";

import {ControlloPubblicazione} from "./ControlloPubblicazione";
import {controlliPubblicazione} from "@/lib/programmazione/controlliPubblicazione";
import { GiornataTelefono } from "./telefono/GiornataTelefono";
import { usePaginaLavoro } from "./telefono/usePaginaLavoro";
import { ProgrammaLavoro } from "./telefono/ProgrammaLavoro";
import { CambiaLavoro } from "./telefono/CambiaLavoro";
import { useSalvaLavoro } from "./telefono/useSalvaLavoro";
import { telefonoDiLato } from "./telefono/telefonoDiLato";
const ImportaGiornata = lazy(()=>import("./ImportaGiornata"));
const BloccoNote = lazyWithRetry(() => import("./BloccoNote"));
/** Le quattro voci della barra. «Giorno» e i due periodi si guardano in più modi: stanno nella riga sotto (25/12/2026). */
type Voce = "giorno" | "settimana" | "mese" | "tutti_cantieri";
type Vista = "settimana" | "mese" | "note" | "ibrida" | "lavagna" | "giorno" | "persone" | "mappa" | "tutti_cantieri" | "periodo" | "riepilogo";

function etichettaGiorno(giorno: string, breve = false): string {
  const oggi = oggiRoma();
  const [y, m, d] = giorno.split("-").map(Number);
  const data = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("it-IT", { weekday: breve ? "short" : "long", day: "numeric", month: breve ? "short" : "long", timeZone: "UTC" });
  if (giorno === oggi) return `Oggi, ${data}`;
  if (giorno === spostaGiorno(oggi, 1)) return `Domani, ${data}`;
  if (giorno === spostaGiorno(oggi, -1)) return `Ieri, ${data}`;
  return data.charAt(0).toUpperCase() + data.slice(1);
}

/** «21 – 27 dicembre» o «Dicembre 2026»: nelle viste settimana e mese la barra dice il periodo che si guarda. */
function etichettaPeriodo(giorno: string, passo: "settimana" | "mese"): string {
  const d = new Date(`${giorno}T12:00:00Z`), it = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString("it-IT", { ...o, timeZone: "UTC" });
  if (passo === "mese") { const m = it(d, { month: "long", year: "numeric" }); return m.charAt(0).toUpperCase() + m.slice(1); }
  const dal = new Date(d); dal.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  const al = new Date(dal); al.setUTCDate(dal.getUTCDate() + 6);
  return `${it(dal, dal.getUTCMonth() === al.getUTCMonth() ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${it(al, { day: "numeric", month: dal.getUTCMonth() === al.getUTCMonth() ? "long" : "short" })}`;
}

/** I lavori proposti che nella giornata non ci sono ancora. */
const proposteMancanti = (g: Giornata, proposti: Intervento[]) =>
  proposti.filter(i => !g.interventi.some(x => x.tipo === i.tipo && (i.fonteId ? x.fonteId === i.fonteId : x.orderId === i.orderId)));

export default function ProgrammazioneGiornata() {
  const tr = useT();
  // Dal Calendario («Programma la giornata») si arriva con ?giorno=AAAA-MM-GG.
  const [parametri, setParametri] = useSearchParams();
  const [giorno, setGiornoGrezzo] = useState(() => {
    const g = parametri.get("giorno");
    return g && dataCivileValida(g) ? g : spostaGiorno(oggiRoma(), 1);
  });
  const naviga = useNavigate();
  const auth = useAuth();
  const { user } = auth;
  const permessi = usePermissions();
  const orderAccess = useOrderAuthorization();
  const dati = useBozzaGiornata(giorno);
  const config = dati.config;
  const origine = config?.origine ?? "automatica";
  const modalita = dati.modalita?.attuale;
  const qc = useQueryClient();
  const { giornata, cambia: cambiaNativa, persone, squadre, mezzi, caricamento, errore, companyId } = dati;
  const pickerScope = JSON.stringify([auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, companyId, permessi]);
  const modificabile = !!permessi.canEditOrders && !permessi.solaLettura && !permessi.isLoading && !permessi.loadError;
  const cambia = (f: (g: Giornata) => Giornata, opzioni?: { azzeraStoria?: boolean; conferma?: {nota:number;comando:boolean;versione:number} }) => { if (modificabile) cambiaNativa(f, opzioni); };
  const usciteMancanti = giornata && (dati.daBozza || dati.modificata) ? dati.uscite.filter((u) => !giornata.interventi.some((i) => i.tipo === u.tipo && i.fonteId === u.id)) : [];

  /** Le letture che non rispondono, per nome: la pagina va avanti ma lo dice. */
  const fontiFerme = dati.fontiFerme ?? [];
  /** Che cosa la proposta ha lasciato fuori: oltre il tetto, o perché la commessa è finita. */
  const cantieriFuori = dati.cantieriFuori ?? null, cantieriConclusi = dati.cantieriConclusi ?? [];

  const [trascinato, setTrascinato] = useState<Trascinato | null>(null);
  const [scelto, setScelto] = useState<Trascinato | null>(null);
  const alt = useRef(false);
  // Le scorciatoie leggono sempre le azioni dell'ultimo disegno.
  const tasti = useRef({ cercaRisorse: () => {}, annulla: () => {}, rifai: () => {}, giorno: (_n: number) => {}, nuovo: () => {} });

  useEffect(() => {
    const giu = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const scrivendo = !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
      const mod = e.metaKey || e.ctrlKey;
      if (!scrivendo && mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) tasti.current.rifai(); else tasti.current.annulla(); return; }
      if (!scrivendo && mod && e.key.toLowerCase() === "y") { e.preventDefault(); tasti.current.rifai(); return; }
      // Con un dialogo, un menu o un popover aperto le scorciatoie sono di chi sta
      // lì dentro: le frecce scorrerebbero la giornata sotto senza che si veda.
      const sopra = !!document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"], [data-radix-popper-content-wrapper]');
      if (!scrivendo && !sopra && !mod && !e.altKey) {
        if (e.key === "ArrowLeft") { e.preventDefault(); tasti.current.giorno(-1); return; }
        if (e.key === "ArrowRight") { e.preventDefault(); tasti.current.giorno(1); return; }
        if (e.key === "/") { e.preventDefault(); tasti.current.cercaRisorse(); return; }
        if (e.key.toLowerCase() === "n") { e.preventDefault(); tasti.current.nuovo(); return; }
      }
      alt.current = e.altKey;
      if (e.key === "Escape") setScelto(null);
    };
    const su = (e: KeyboardEvent) => { alt.current = e.altKey; };
    // Tornando da un'altra app il keyup non arriva mai: senza questo, ⌥ resta
    // «premuto» e lo spostamento successivo diventa una copia.
    const fuori = () => { alt.current = false; };
    window.addEventListener("keydown", giu);
    window.addEventListener("keyup", su);
    window.addEventListener("blur", fuori);
    document.addEventListener("visibilitychange", fuori);
    return () => {
      window.removeEventListener("keydown", giu);
      window.removeEventListener("keyup", su);
      window.removeEventListener("blur", fuori);
      document.removeEventListener("visibilitychange", fuori);
    };
  }, []);

  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  // Le copie sui giorni dopo saltano i fine settimana, le feste e le chiusure dell'azienda.
  const { lavorativo, chiusure } = useCalendarioCantiere(Number(giorno.slice(0, 4)));
  const prossimi = useMemo(() => giorniLavorativiDopo(giorno, 40, lavorativo), [giorno, lavorativo]);

  const personaDi = useMemo(() => new Map(persone.map((p) => [p.id, p])), [persone]);
  const proposteDi = useMemo(() => new Map(dati.commesse.map((c) => [c.id, c])), [dati.commesse]);
  // In giornata può esserci una commessa che non si propone: aggiunta a mano, o chiusa dopo averla preparata.
  const nonProposte = useMemo(() => caricamento ? [] : [...new Set((giornata?.interventi ?? []).map((i) => i.orderId).filter((id): id is string => !!id && !proposteDi.has(id)))], [caricamento, giornata, proposteDi]);
  const altreCommesse = usePuntiCommesse(companyId, nonProposte).data;
  const commessaDi = useMemo(() => altreCommesse?.size ? new Map([...altreCommesse, ...proposteDi]) : proposteDi, [altreCommesse, proposteDi]);
  const mezzoDi = useMemo(() => new Map(mezzi.map((m) => [m.id, m])), [mezzi]);
  const squadraDi = useMemo(() => {
    const out = new Map<string, SquadraGiorno>();
    for (const s of squadre) out.set(s.id, s);
    return out;
  }, [squadre]);
  const squadraDellaPersona = useMemo(() => {
    const out = new Map<string, SquadraGiorno>();
    for (const s of squadre) for (const c of s.componenti) out.set(c, s);
    return out;
  }, [squadre]);
  const assenti = useMemo(() => new Set(persone.filter((p) => p.assenza).map((p) => p.id)), [persone]);
  const senzaDocumenti = useMemo(() => new Set(persone.filter((p) => documentiScaduti(p, giorno)).map((p) => p.id)), [persone, giorno]);
  const vistaRichiesta = parametri.get("vista_programmazione");
  const vistaAperta = (["note", "ibrida"].includes(vistaRichiesta ?? "") ? !!config : ["settimana", "mese", "lavagna", "giorno", "persone", "mappa", "tutti_cantieri", "periodo", "riepilogo"].includes(vistaRichiesta ?? "")) ? vistaRichiesta as Vista : null;
  /** Dove si arriva aprendo un giorno: chi parte da una giornata vuota trova gli appunti sopra le schede. */
  const vistaSchede: Vista = config && origine === "manuale" ? "ibrida" : "lavagna";
  const predefinita = config?.vista ?? "lavagna";
  const vista: Vista = vistaAperta ?? (predefinita === "lavagna" ? vistaSchede : predefinita);
  // Elenco e ore di un periodo valgono per la settimana o per il mese: quale, lo dice l'indirizzo.
  const passo: "giorno" | "settimana" | "mese" = vista === "settimana" || vista === "mese" ? vista
    : vista === "periodo" || vista === "riepilogo" ? (parametri.get("passo_programmazione") === "mese" ? "mese" : "settimana") : "giorno";
  const setVista = (nuova: Vista, data=giorno, ogni: "settimana" | "mese" = passo === "mese" ? "mese" : "settimana") => setParametri(prima => {
    const p = new URLSearchParams(prima);
    p.set("vista_programmazione", nuova);
    if (nuova === "periodo" || nuova === "riepilogo") p.set("passo_programmazione", ogni); else p.delete("passo_programmazione");
    if(config)p.set("giorno",data);
    return p;
  });
  const conNote = !!config && (vista === "note" || vista === "ibrida");
  const inserisciNota = useRef<((nome: string) => void) | null>(null);
  const vistaDellaGiornata = ["note","ibrida","lavagna", "giorno", "persone", "mappa"].includes(vista);
  const puoAggiungere = modificabile && ["lavagna", "ibrida", "note", "giorno"].includes(vista);
  const ordiniProntezza = useMemo(() => [...new Map((giornata?.giorno === giorno ? giornata.interventi : [])
    .filter((i): i is Intervento & { orderId: string } => !!i.orderId)
    .map(i => [i.orderId, { id: i.orderId, label: i.codice || i.titolo || "Commessa" }])).values()], [giornata, giorno]);
  // The evaluator reads registered sources. A local draft awaiting native save is not that snapshot.
  const bozzaDaRiconciliare = !!(dati.daBozza && dati.nelDatabase && dati.server?.esiste && giornata?.interventi !== dati.server.interventi);
  const giornataVerificabile = !!companyId && giornata?.giorno === giorno && !caricamento && !errore && !dati.erroreServer
    && !!permessi.canViewOrders && !permessi.isLoading && !permessi.loadError
    && dati.salvataggio === "salvato" && !dati.pubblicando && !bozzaDaRiconciliare;
  const revisioneProntezza = `${dati.server?.versione ?? "proposta"}:${dati.server?.stato ?? "proposta"}:${dati.server?.modificata_dopo ?? false}:${dati.server?.pubblicata_at ?? ""}`;
  const letturaProntezza = useProntezzaOperativa({ companyId, giorno, orderIds: ordiniProntezza.map(o => o.id), enabled: vistaDellaGiornata && giornataVerificabile, revisionKey: revisioneProntezza });
  const prontezza: ReturnType<typeof useProntezzaOperativa> = giornataVerificabile ? letturaProntezza : { ...letturaProntezza, byOrder: {}, programmaConfermato: null, orderIdsConfermati: [], ordiniConfermati: {}, isPending: true };
  const snapshotProntezza = prontezza.programmaConfermato;
  const snapshotCorrente = snapshotProntezza?.companyId === companyId && snapshotProntezza?.giorno === giorno;
  const ordiniDaMostrare = ordiniProntezza.flatMap(order => {
    const confermato = prontezza.ordiniConfermati[order.id];
    return confermato ? [{ id: order.id, label: confermato.codice || confermato.descrizione || "Commessa" }] : [];
  });
  const ambitoProntezzaConfermato = ordiniDaMostrare.length > 0 || ordiniProntezza.length === 0 && snapshotCorrente;

  const inizioSettimana = spostaGiorno(giorno, -((new Date(`${giorno}T12:00:00Z`).getUTCDay() + 6) % 7));
  const inizioRiepilogo = passo === "mese" ? `${giorno.slice(0, 7)}-01` : inizioSettimana;
  const fineRiepilogo = passo === "mese" ? new Date(Date.UTC(Number(giorno.slice(0, 4)), Number(giorno.slice(5, 7)), 0, 12)).toISOString().slice(0, 10) : spostaGiorno(inizioRiepilogo, 6);
  const [filtroAnomalia, setFiltroAnomalia] = useState("");
  const [comandoPeriodo, setComandoPeriodo] = useState<ComandoPeriodo>();
  const [apriIncarichi, setApriIncarichi] = useState(0);
  const [aziendaContesto, setAziendaContesto] = useState(companyId);
  // Reset before committing a different tenant's UI, rather than one frame later.
  if (aziendaContesto !== companyId) {
    setAziendaContesto(companyId);
    setComandoPeriodo(undefined);
    setFiltroAnomalia("");
    setScelto(null);
  }
  const [ripeti, setRipeti] = useState(false);
  const [riempi, setRiempi] = useState<Suggerimento[] | null>(null);
  const [condivisione, setCondivisione] = useState<{ scope: string; modo: "riepilogo" | "messaggi" } | null>(null);
  const [richiestaNota,richiediNota]=useState<{tipo:"scrivi"|"detta";giorno:string;ambito:string}>();
  const [controllo,controlla] = useState<string|null>(null);
  const [schedaRiepilogo, setSchedaRiepilogo] = useState<"anteprima" | "persone">("anteprima");
  const scopeCondivisione = JSON.stringify([pickerScope, giorno, vista]);
  if(controllo && controllo!==scopeCondivisione)controlla(null);
  if (condivisione && condivisione.scope !== scopeCondivisione) setCondivisione(null);
  const richiestaCondivisione = condivisione?.scope === scopeCondivisione && vistaDellaGiornata;
  const snapshotCondivisione = useGiornatePreparate(companyId, richiestaCondivisione ? [giorno] : [], dati.nelDatabase)[0];
  const puoCondividere = giornataVerificabile && dati.nelDatabase && !!auth.user?.id && auth.effectiveCompany?.id === companyId;
  const giornataCondivisione = puoCondividere && !snapshotCondivisione?.caricamento && !snapshotCondivisione?.errore
    && snapshotCondivisione?.versione === dati.server?.versione ? snapshotCondivisione?.giornata : null;
  const [portaDomani, setPortaDomani] = useState(false);
  const [nuovoAperto, setNuovoAperto] = useState(false);
  const [importa,apriImporta]=useState(false);
  const [impostazioni, setImpostazioni] = useState(false);
  const [postoNumeri, setPostoNumeri] = useState<HTMLDivElement | null>(null);
  const [postoLavori, setPostoLavori] = useState<HTMLDivElement | null>(null);
  const [squadreRecenti, mostraSquadreRecenti] = useState(false);
  const [ultimaDelGiorno, setUltimaDelGiorno] = useState<Vista>(vistaDellaGiornata ? vista : vistaSchede);
  if (vistaDellaGiornata && ultimaDelGiorno !== vista) setUltimaDelGiorno(vista);
  const [copiaSett, setCopiaSett] = useState(false);
  const [ambitoPicker, setAmbitoPicker] = useState(pickerScope);
  if (ambitoPicker !== pickerScope) { setAmbitoPicker(pickerScope); setNuovoAperto(false); setScelto(null); }
  const [salvaSquadra, setSalvaSquadra] = useState<Intervento | null>(null);
  /** Su telefono l'elenco di chi c'è è chiuso: prima si vedono gli interventi da coprire. */
  const [elencoAperto, setElencoAperto] = useState(false);
  const mobile = useIsMobile();
  /** Dai 1280 px viste, modi e giorno stanno in una barra sola; sotto, i modi hanno una riga loro. */
  const barraStretta = useSottoLarghezza(1280);
  /** Sul telefono il giorno è una pagina sua: le altre viste (settimana, mese, mappa, appunti) restano quelle. */
  const paginaLavoro = usePaginaLavoro(), cambiaTelefono = paginaLavoro.aperto?.cosa ? paginaLavoro.aperto : null;
  const giornoTelefono = (mobile || (!!paginaLavoro.aperto && telefonoDiLato())) && ["lavagna", "giorno", "ibrida"].includes(vista);
  /** Girato di lato un telefono supera i 768 px: il percorso e il lavoro già aperti non devono sparire. */
  const percorsoAperto = (mobile || telefonoDiLato()) && parametri.get("programma") === "1";
  const [daSpostare, setDaSpostare] = useState<string | null>(null);
  const idPannelli = useId();
  const lavagnaVisibile = vista === "lavagna" || vista === "ibrida" || vista === "note";
  const [pannelli,cambiaPannelli]=usePannelli(user?.id && companyId ? "eic.pannelli."+JSON.stringify([companyId,user.id,auth.viewAsUserId,auth.viewAsRole,mobile]) : null,mobile);
  const comandiPannelli = <PannelliGiornata visibili={pannelli} cambia={cambiaPannelli} id={idPannelli}/>;
  const colonne = pannelli.risorse
    ? pannelli.date
      ? "md:grid-cols-[minmax(0,1fr)_17rem] lg:grid-cols-[var(--date,9.5rem)_minmax(0,1fr)_var(--risorse,18rem)]"
      : "md:grid-cols-[minmax(0,1fr)_17rem] lg:grid-cols-[minmax(0,1fr)_var(--risorse,18rem)]"
    : pannelli.date ? "lg:grid-cols-[var(--date,9.5rem)_minmax(0,1fr)]" : "";
  const [appenaAggiunto, setAppenaAggiunto] = useState<string | null>(null);
  // L'anello arancione serve a trovare la scheda appena nata, non a restare acceso.
  useEffect(() => {
    if (!appenaAggiunto) return;
    const t = setTimeout(() => setAppenaAggiunto(null), 4000);
    return () => clearTimeout(t);
  }, [appenaAggiunto]);
  // Carico/scarico in magazzino dentro la scheda del cantiere; «staccati» = aperti
  // dall'utente come scheda loro (per modificarli), finché non si cambia giorno.
  const [staccati, setStaccati] = useState<Set<string>>(() => new Set());

  /**
   * Cambiando giorno la giornata sotto cambia: i dialoghi aperti parlano di
   * interventi che non ci sono più («Riempi i buchi» andava in errore) e le
   * schede staccate non valgono più.
   */
  const apriGiorno = (data: string) => {
    setScelto(null);
    setNuovoAperto(false);
    setRiempi(null);
    setCondivisione(null);
    setPortaDomani(false);
    apriImporta(false);
    setSalvaSquadra(null);
    setRipeti(false);
    setStaccati(new Set());
    setAppenaAggiunto(null);
    setDaSpostare(null);
    setGiornoGrezzo(data);
  };
  const setGiorno = (v: string | ((g: string) => string)) => {
    const data=typeof v==="function"?v(giorno):v;
    apriGiorno(data);
    if(config)setParametri(prima=>{const p=new URLSearchParams(prima);p.set("giorno",data);return p;},{replace:true});
  };

  useEffect(() => {
    tasti.current = {
      cercaRisorse: () => {
        if (lavagnaVisibile) cambiaPannelli(v=>({...v,risorse:true}));
        if (vista==="giorno") setElencoAperto(true);
        requestAnimationFrame(()=>document.getElementById("cerca-programmazione")?.focus());
      },
      annulla: () => { if (modificabile && ["lavagna", "ibrida", "note", "giorno"].includes(vista)) dati.annulla(); },
      rifai: () => { if (modificabile && ["lavagna", "ibrida", "note", "giorno"].includes(vista)) dati.rifai(); },
      giorno: (n: number) => setGiorno((g) => spostaGiorno(g, n)),
      nuovo: () => { if (puoAggiungere) setNuovoAperto(true); },
    };
  });

  const puntoDi = useCallback((i: Intervento): Punto | null =>
    i.punto ?? (i.orderId ? commessaDi.get(i.orderId)?.punto ?? null : null), [commessaDi]);
  const punti = (giornata?.interventi ?? []).map(puntoDi).filter((x): x is Punto => !!x);
  const meteo = useMeteoPunti(punti, giorno);

  const orderIds = useMemo(() => [...new Set((giornata?.interventi ?? []).map((i) => i.orderId).filter((x): x is string => !!x))], [giornata]);
  const fasiQ = useFasiCommesse(companyId, giorno, orderIds);
  const ticketIds = useMemo(() => [...new Set((giornata?.interventi ?? []).filter(i => i.tipo === "manutenzione" && i.fonteId).map(i => i.fonteId!))], [giornata]);
  const fasiAssistenze = useFasiAssistenze(companyId, giorno, ticketIds, permessi.canViewTickets);
  const fasiPerCommessa = useMemo(() => {
    const out = new Map<string, FaseGiorno[]>();
    for (const f of fasiQ.data ?? []) out.set(f.orderId, [...(out.get(f.orderId) ?? []), f]);
    return out;
  }, [fasiQ.data]);
  const fontiInCaricamento = fasiQ.isFetching || fasiAssistenze.isFetching;
  const avvisoFonti = fasiQ.error || fasiAssistenze.error || ticketIds.length > 0 && !permessi.canViewTickets ? "Cose da fare da verificare: alcune fonti delle lavorazioni non sono disponibili o non sono accessibili con i permessi attuali." : undefined;
  const coseDaFare = useMemo(() => new Map((giornataCondivisione?.interventi ?? []).map(i => [i.id,
    fasiVisibiliPerIntervento(i, i.orderId ? fasiPerCommessa.get(i.orderId) ?? [] : [], fasiAssistenze.data ?? [])
      .filter(f => f.stato !== "completata" || f.id === i.faseId)
      .filter(f => f.attivaOggi || f.id === i.faseId).map(f => f.nome),
  ])), [giornataCondivisione, fasiPerCommessa, fasiAssistenze.data]);

  const abilitazioniDi = useMemo(() => (dati.conAbilitazioni ? new Map(persone.map((p) => [p.id, p.abilitazioni ?? []])) : undefined), [persone, dati.conAbilitazioni]);
  const daCompletare = useMemo(() => new Set(persone.filter((p) => p.daCompletare).map((p) => p.id)), [persone]);
  const elencoAvvisi = useMemo(() => (giornata ? calcolaAvvisi(giornata, assenti, senzaDocumenti, abilitazioniDi, daCompletare) : []), [giornata, assenti, senzaDocumenti, abilitazioniDi, daCompletare]);
  const esternoDi = useMemo(() => new Map(dati.esterni.map((e) => [e.id, e])), [dati.esterni]);
  /** Le stesse mappe più chi è in giornata ma non è più negli elenchi: si mostra, e si può togliere. */
  const mostrate = useRisorseMostrate(companyId, caricamento || dati.elenchiInArrivo ? null : giornata, { personaDi, mezzoDi, esternoDi },
    { completo: dati.elencoCompleto ?? false, fermi: fontiFerme, aggiorna: dati.aggiornaElenchi });
  const nomePersona = (id: string) => { const p = mostrate.personaDi.get(id); return p ? `${p.nome} ${p.cognome}`.trim() : null; };
  const { copia: copiaConEsclusi, finestra: chiRestaFuori } = useCopiaConEsclusi({ salva: (giornate, versioni) => dati.salvaAltriGiorni(giornate, { versioni }), nomeDi: nomePersona });
  const { salva: salvaDalTelefono, avvisa: avvisaTelefono, quandoPubblica } = useSalvaLavoro({ dati, giorno, cambia, copia: copiaConEsclusi });
  /** Finito il percorso si torna al giorno, con la scheda in evidenza; l'indirizzo non lo ricorda più. */
  const chiudiPercorso = (id: string | null, tornaA = giorno) => {
    if (tornaA !== giorno) apriGiorno(tornaA);
    setParametri((prima) => {
      const p = new URLSearchParams(prima);
      for (const k of ["programma", "passo", "commessa", "torna"]) p.delete(k);
      p.set("giorno", tornaA);
      if (id) p.set("vista_programmazione", vistaSchede);
      return p;
    }, { replace: true });
    if (id) setAppenaAggiunto(id);
  };
  const risorseCondivisione = useMemo(() => {
    const interventi = giornataCondivisione?.interventi ?? [];
    const idsPersone = new Set(interventi.flatMap(i => i.persone));
    const idsMezzi = new Set(interventi.flatMap(i => i.mezzi));
    const idsEsterni = new Set(interventi.flatMap(i => i.esterni ?? []));
    return { personaDi: new Map([...personaDi].filter(([id]) => idsPersone.has(id))), mezzoDi: new Map([...mezzoDi].filter(([id]) => idsMezzi.has(id))), esternoDi: new Map([...esternoDi].filter(([id]) => idsEsterni.has(id))) };
  }, [giornataCondivisione, personaDi, mezzoDi, esternoDi]);
  const utenteAPersona = useMemo(() => new Map([...dati.utenteDi.entries()].map(([hr, u]) => [u, hr])), [dati.utenteDi]);
  const mercePerCommessa = useMemo(() => {
    const out = new Map<string, MerceGiorno[]>();
    for (const m of dati.merce) if (m.orderId && m.giorno === giorno) out.set(m.orderId, [...(out.get(m.orderId) ?? []), m]);
    return out;
  }, [dati.merce, giorno]);
  const visti = dati.server?.stato === "pubblicata" ? dati.server.visti ?? {} : {};
  // Promemoria della sera: dalle 16, se domani non è pronto (o non è pubblicato) lo si dice.
  const oggiR = oggiRoma();
  const domaniR = spostaGiorno(oggiR, 1);
  const [domaniPreparato] = useGiornatePreparate(companyId, [domaniR], dati.nelDatabase);
  const dopoLe16 = Number(new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", hour12: false })) >= 16;
  const promemoria = !dopoLe16 ? null
    : giorno === oggiR && !domaniPreparato.caricamento && !domaniPreparato.errore && !domaniPreparato.giornata ? "prepara"
    : giorno === domaniR && dati.nelDatabase && dati.server?.stato !== "pubblicata" && !!giornata?.interventi.length ? "pubblica"
    : null;
  // La sera (oggi o giorni passati): previsto contro timbrature e rapportini.
  const sera = useMemo(() => {
    const conteggio: Record<EsitoSera, number> = { come_previsto: 0, presente: 0, altrove: 0, non_timbrato: 0, assente: 0 };
    let rapportini = 0;
    let confrontate = 0;
    const viste = new Set<string>();
    for (const i of giornata?.interventi ?? []) {
      for (const id of i.persone) {
        const p = personaDi.get(id);
        const e = p ? esitoSera(i, p.consuntivo) : null;
        // Chiave sull'intervento, non sulla commessa: con `orderId` nullo
        // (assistenze, commissioni) tre uscite diverse contavano per una.
        if (!e || viste.has(`${id}:${i.orderId ?? i.id}`)) continue;
        viste.add(`${id}:${i.orderId ?? i.id}`);
        conteggio[e]++;
        confrontate++;
        if (p?.consuntivo?.rapportino) rapportini++;
      }
    }
    return confrontate ? { conteggio, rapportini, confrontate } : null;
  }, [giornata, personaDi]);
  const quanti = useMemo(() => (giornata ? conteggi(giornata) : { persone: new Map(), mezzi: new Map() }), [giornata]);

  const assegna = (d: Trascinato, a: string | null) => {
    if (d.kind === "gruppo") {
      if (d.completa) {
        if (d.da===a) return;
        if (!a || !giornata || spostaCompleta(giornata,d.da,a)===giornata) {
          toast.warning("Scegli una scheda senza persone, mezzi o orari");
          return;
        }
        cambia(g=>spostaCompleta(g,d.da,a));
        return;
      }
      if (a) cambia((g) => spostaGruppo(g, d.persone, d.da, a));
      else cambia((g) => d.persone.reduce((acc, p) => sposta(acc, { tipo: "persona", id: p }, d.da, null), g));
      return;
    }
    if (d.kind === "esterno") {
      if (d.da === a) return;
      cambia((g) => ({ ...g, interventi: g.interventi.map((i) => {
        const prima = i.esterni ?? [];
        let esterni = prima;
        if (i.id === d.da && !alt.current) esterni = esterni.filter((x) => x !== d.id);
        if (i.id === a && !esterni.includes(d.id)) esterni = [...esterni, d.id];
        // Confronto sul contenuto: `[] === []` è sempre falso e riscriveva ogni intervento.
        return esterni.length === prima.length && esterni.every((x, n) => x === prima[n]) ? i : { ...i, esterni };
      }) }));
      return;
    }
    if (d.kind === "squadra") {
      const sq = squadraDi.get(d.id);
      if (sq && a) cambia((g) => aggiungiSquadra(g, sq, a, assenti));
      return;
    }
    if (d.kind === "blocco" || d.kind === "carta") return;
    if (d.da === null && a === null) return;
    const tipo = d.kind;
    if(tipo==="mezzo" && a && mezzoDi.get(d.id)?.stato && mezzoDi.get(d.id)?.stato!=="in_servizio"){
      toast.warning("Il mezzo è fuori servizio. Scegline un altro.");
      return;
    }
    cambia((g) => sposta(g, { tipo, id: d.id }, d.da, a, alt.current));
    if (tipo === "persona" && a && assenti.has(d.id)) {
      toast.warning(`${personaDi.get(d.id)?.nome ?? "Questa persona"} risulta ${personaDi.get(d.id)?.assenza?.toLowerCase() ?? "assente"}`);
    } else if (tipo === "persona" && a && d.da === null && senzaDocumenti.has(d.id)) {
      toast.warning(`${personaDi.get(d.id)?.nome ?? "Questa persona"} ha documenti scaduti (sicurezza, visita medica…)`, { description: "Controlla la sua scheda in Manodopera prima di mandarlo in cantiere." });
    }
  };

  const fine = (e: DragEndEvent) => {
    setTrascinato(null);
    const d = e.active.data.current as Trascinato | undefined;
    if (d?.kind === "blocco") {
      const i = giornata?.interventi.find((x) => x.id === d.id);
      const g = grigliaGiorno.current?.getBoundingClientRect();
      const partenza = e.activatorEvent as PointerEvent | null;
      const y = partenza ? partenza.clientY + e.delta.y : null;
      const x = partenza ? partenza.clientX + e.delta.x : null;
      const sullaGriglia = !!g && y != null && x != null && y >= g.top && y <= g.bottom && x >= g.left && x <= g.right;
      const patch = i ? orarioDopoTrascinamento(i, e.delta.y, y, g?.top ?? null, sullaGriglia) : null;
      if (i && patch) cambia((gg) => aggiorna(gg, i.id, patch));
      return;
    }
    if (!d || !e.over) return;
    if (e.over.id === "appunti-giornata") {
      if (modificabile && (d.kind === "persona" || d.kind === "mezzo" || d.kind === "squadra")) {
        inserisciNota.current?.(nomeDi(d, personaDi, mezzoDi, squadraDi));
      }
      return;
    }
    if (d.kind === "carta") {
      const verso = String(e.over.id);
      if (verso.startsWith(ZONA_GIORNO)) spostaInGiorno(d.id, verso.slice(ZONA_GIORNO.length));
      else if(verso!==d.id) cambia(g=>{
        const lista=g.interventi.slice(), da=lista.findIndex(i=>i.id===d.id), a=lista.findIndex(i=>i.id===verso);
        if(da<0||a<0)return g;
        lista.splice(a,0,...lista.splice(da,1));
        return {...g,interventi:lista};
      });
      return;
    }
    // Una persona o un mezzo lasciato su un giorno non fa niente: si sposta il cantiere, non la risorsa.
    if (String(e.over.id).startsWith(ZONA_GIORNO)) return;
    // Lo spazio vuoto del calendario non è un intervento: lasciarci sopra una
    // persona toglieva la risorsa e registrava un annulla per un nulla di fatto.
    if (e.over.id === ID_GRIGLIA) return;
    const a = e.over.id === ZONA_ELENCO ? null : String(e.over.id);
    assegna(d, a);
  };
  const grigliaGiorno = useRef<HTMLDivElement | null>(null);
  const inizio = (e: DragStartEvent) => {
    setScelto(null);
    setTrascinato((e.active.data.current as Trascinato) ?? null);
  };

  const scegli = (d: Trascinato) => setScelto((s) => (s && s.kind === d.kind && s.id === d.id && s.da === d.da ? null : d));
  const toccaIntervento = (id: string) => {
    if (!scelto) return;
    assegna(scelto, id);
    // Una persona dall'elenco resta scelta: si può mettere in altri interventi di fila.
    if (scelto.da !== null) setScelto(null);
  };

  const copiaIeri = async () => {
    if(config){apriImporta(true);return;}
    let ieri: Giornata | null;
    try { ieri = await ultimaPreparata(dati.leggiGiorno, giorno); }
    catch { toast.error("Impossibile leggere la giornata precedente. Nessuna copia eseguita."); return; }
    if (!ieri) { toast.info("Nei sette giorni prima non è stato preparato niente."); return; }
    const copia = copiaGiornata(ieri, giorno, assenti);
    const agenda = uscitaResta(usciteCollegate(ieri));
    const da = ieri.giorno === spostaGiorno(giorno, -1) ? "dal giorno prima" : `da ${giornoBreve(ieri.giorno)}`;
    if (!copia.interventi.length) { toast.info(`Niente da copiare ${da}`, { description: `${agenda}.` }); return; }
    const aCasa = [...new Set(ieri.interventi.flatMap((i) => i.fonteId ? [] : i.persone))].filter((p) => assenti.has(p)).map((p) => nomePersona(p) ?? "Una persona");
    // Le uscite in agenda di questo giorno restano: la copia non le riguarda.
    cambia((g) => ({ ...copia, interventi: [...copia.interventi, ...usciteCollegate(g)] }));
    toast.success(`${copia.interventi.length === 1 ? "Copiato un intervento" : `Copiati ${copia.interventi.length} interventi`} ${da}`, {
      description: [aCasa.length && `${aCasa.length === 1 ? "Assente, non copiato" : "Assenti, non copiati"}: ${aCasa.join(", ")}.`, agenda && `${agenda}.`].filter(Boolean).join(" ") || undefined,
    });
  };
  const pubblica = async (confermata=false, comunica=false) => {
    if (!modificabile) return;
    if (dati.erroreServer) {
      toast.error("Non riesco a leggere la giornata salvata", { description: "Le tue modifiche restano in questo browser. Pubblica appena il database risponde.", action: { label: "Riprova", onClick: () => void dati.rileggi() } });
      return;
    }
    if (!dati.nelDatabase) {
      toast.info("Il salvataggio nel database non è ancora attivo: per ora la giornata resta in questo browser.", { description: "Si attiva applicando la migrazione della programmazione." });
      return;
    }
    // Il controllo prima di pubblicare dipende dalle impostazioni dell'azienda: finché non si leggono non si pubblica.
    if (dati.caricamentoConfig || dati.configDaLeggere) { toast.info("Sto ancora leggendo le impostazioni della programmazione. Riprova tra un attimo."); return; }
    if (dati.erroreConfig && !config) {
      toast.error("Giornata non pubblicata", { description: "Non riesco a leggere le impostazioni della programmazione, quindi non posso fare il controllo. Le modifiche restano salvate: ricarica la pagina e riprova." });
      return;
    }
    try {
      if(config&&!confermata){
        if(!giornata||!giornataVerificabile){toast.info("Attendi il salvataggio o risolvi il conflitto prima di pubblicare.");return;}
        controlla(scopeCondivisione);
        return;
      }
      const r = await dati.pubblica();
      if (!r) return;
      if(comunica) {setSchedaRiepilogo("persone"); setCondivisione({scope:scopeCondivisione,modo:"riepilogo"});}
      const pezzi = giorno < oggiR ? ["Giornata passata: nessun avviso agli operai"] : [
        r.avvisati ? `${r.avvisati} ${r.avvisati === 1 ? "persona avvisata" : "persone avvisate"}` : "nessun cambio da avvisare",
        r.tolti ? `${r.tolti} ${r.tolti === 1 ? "tolta dal programma" : "tolte dal programma"}` : null,
        r.senza_app ? `${r.senza_app} senza app: avvisale tu` : null,
      ].filter(Boolean);
      toast.success("Giornata pubblicata", {
        description: pezzi.join(" · "),
        // Chi non ha l'app lo sa solo se gli si manda il programma: un tocco e si apre l'invio.
        action: { label: "Manda su WhatsApp", onClick: () => { setSchedaRiepilogo("persone"); setCondivisione({ scope: scopeCondivisione, modo: "riepilogo" }); } },
      });
    } catch (e) {
      const err = e as { message?: string };
      const incerto=!navigator.onLine || /fetch|network|timeout|load failed/i.test(err.message??"");
      if(incerto){
        toast.warning("Esito della pubblicazione da verificare",{description:"Quando torna la connessione controlla lo stato della giornata prima di riprovare."});
        return;
      }
      const conflitto = conflittoDiVersione(e);
      toast.error(conflitto ? "Qualcun altro ha cambiato la giornata" : "Pubblicazione non riuscita", {
        description: conflitto ? "Ricarica per vedere le sue modifiche, poi pubblica di nuovo." : err.message,
        action: conflitto ? { label: "Ricarica", onClick: () => void dati.ricarica() } : undefined,
      });
    }
  };

  useEffect(() => { quandoPubblica(() => void pubblica()); });

  const allegatiDi = useMemo(() => commissioniAgganciate(giornata?.interventi ?? []), [giornata]);
  const agganciate = new Set([...allegatiDi.values()].flat().map((c) => c.id).filter((id) => !staccati.has(id)));
  const [dettaglioId, setDettaglioId] = useState<string | null>(null);
  const [nuovaPersona, setNuovaPersona] = useState(false);
  /** La scheda di riepilogo del lavoro (Dettagli); da lì «Modifica intervento» apre la scheda di modifica. */
  const [schedaId, setSchedaId] = useState<string | null>(null);
  const apri = (id: string) => { if (!lavagnaVisibile) setVista(vistaSchede); setStaccati((s) => new Set(s).add(id)); setAppenaAggiunto(id); setSchedaId(id); };
  /** Gli avvisi dei controlli che si sistemano qui stesso: un bottone invece del link alla stessa pagina. */
  const azioneProntezza = (orderId: string, motivo: MotivoProntezza): AzioneMotivo | null => {
    if (motivo.codice === "programma_cambiato") return { etichetta: "Rivaluta", esegui: () => void letturaProntezza.refetch() };
    if (!modificabile) return null;
    if (motivo.codice === "programma_da_confermare") return { etichetta: "Pubblica", esegui: () => void pubblica() };
    if (motivo.codice === "programma_assente") return { etichetta: "Aggiungi", esegui: () => setNuovoAperto(true) };
    if (!/^(piano|preflight)_/.test(motivo.codice)) return null;
    const lavoro = giornata?.interventi.find(i => i.orderId === orderId);
    if (!lavoro) return null;
    const squadra = motivo.codice === "piano_vuoto" || motivo.codice === "piano_mancano";
    return { etichetta: squadra ? "Assegna squadra" : "Sistema", esegui: () => { if (!lavagnaVisibile) setVista(vistaSchede); setSchedaId(lavoro.id); } };
  };
  const meteoDi = (i: Intervento) => { const pt = puntoDi(i); return pt ? meteo.get(chiaveMeteo(pt)) : undefined; };
  /** Chiusa o annullata dopo averla messa in giornata. Nei giorni passati non si dice: allora il cantiere era aperto. */
  const commessaChiusa = (i: Intervento) => i.tipo === "commessa" && giorno >= oggiR && !!i.orderId && !!commessaDi.get(i.orderId)?.chiusa;
  /** Fino a quando si può ripetere il lavoro: su una commessa chiusa il server non lo accetta più. */
  const fineLavoriDi = (i: Intervento) => { const c = i.orderId ? commessaDi.get(i.orderId) : undefined; return c && !c.chiusa ? c.al ?? null : null; };
  const aggiungiCommessa = (c: Parameters<typeof interventoDaCommessa>[0], scelte?: ScelteIntervento) => {
    if (!modificabile) return;
    const nuovo = interventoDaCommessa(c, scelte);
    setAppenaAggiunto(nuovo.id);
    cambia((g) => ({ ...g, interventi: [...g.interventi, nuovo] }));
  };
  /** Commessa appena creata dal popover: entra nella giornata e si può aprire per rifinirla. */
  const aggiungiCommessaCreata = (c: CommessaGiorno, esito: EsitoCommessaVeloce, scelte?: ScelteIntervento) => {
    if (!modificabile) return;
    aggiungiCommessa(c, scelte);
    toast.success(esito.giaCreata ? "La commessa era già stata creata" : `Commessa ${c.codice ?? ""} creata e aggiunta alla giornata`.replace("  ", " "), {
      description: "Fasi, importi e rate si mettono dalla commessa.",
      ...(orderAccess.read ? {action: { label: "Apri la commessa", onClick: () => window.open(`/azienda/ordini/${esito.orderId}`, "_blank", "noopener") }} : {}),
    });
  };
  const aggiungiLibero = (tipo: TipoIntervento, titolo: string, extra?: Partial<Intervento>) => {
    if (!modificabile) return;
    const id = nuovoId();
    setAppenaAggiunto(id);
    cambia((g) => ({
      ...g,
      interventi: [...g.interventi, {
        id, tipo, orderId: null, codice: null, titolo, indirizzo: null, faseId: null,
        inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null, ...extra,
      }],
    }));
  };

  /** Copia l'intervento sui prossimi giorni lavorativi: n giorni, o fino alla fine prevista della commessa (al massimo 40). */
  const fissaFinoAFine = async (i: Intervento, quanti: number | "fine") => {
    const al = fineLavoriDi(i);
    if (quanti === "fine" && !al) {
      toast.info("Questa commessa non ha una data di fine lavori.", { description: "Mettila nella commessa, oppure scegli un numero di giorni." });
      return;
    }
    const giorni = quanti === "fine" ? prossimi.filter((d) => !!al && d <= al) : prossimi.slice(0, quanti);
    if (giorni.length === 0) { toast.info("Fino a fine lavori non ci sono altri giorni di lavoro: niente da ripetere."); return; }
    const ultimo = giorni[giorni.length - 1];
    if (config && quanti==="fine" && !window.confirm("Copia «"+i.titolo+"» su "+giorni.length+" giorni lavorativi, fino al "+ultimo.split("-").reverse().join("/")+"? Le copie si rimuovono giorno per giorno.")) return;
    // Chi è assente lo dice il server, giorno per giorno: le ferie di oggi non tolgono nessuno dai giorni dopo.
    const giornate: Giornata[] = [];
    const versioni: Record<string, number> = {};
    const prima: Record<string, Giornata> = {};
    try {
      for (const d of giorni) {
        const { versione = 0, ...base } = (await dati.leggiGiorno(d)) ?? { giorno: d, interventi: [], parziale: true };
        versioni[d] = versione;
        prima[d] = base;
        giornate.push({ ...unisciIntervento(base, senzaCollegamento(i)), giorno: d });
      }
      const esito = await copiaConEsclusi(giornate, versioni, { prima, senzaNessuno: "salta" });
      if (!esito) return;
      const n = esito.giornate.length, feste = festeFra(giorno, ultimo, chiusure);
      toast.success(n === 1 ? `Copiato su ${giornoBreve(esito.giornate[0].giorno)}` : `Fisso su ${n} giorni, fino a ${giornoBreve(esito.giornate[n - 1].giorno)}`, {
        description: [
          feste.length > 0 && `Feste e chiusure saltate: ${feste.map(giornoBreve).join(", ")}.`,
          i.fonteId && `Sono lavori a sé: in agenda ${i.tipo === "manutenzione" ? "l'assistenza resta" : "l'uscita resta"} nel suo giorno.`,
          mobile ? "Si somma a quello che c'è già." : "Si somma a quello che c'è già; Ctrl+Z non lo toglie, si toglie giorno per giorno.",
        ].filter(Boolean).join(" "),
        action: mobile ? undefined : { label: "Vedi i giorni", onClick: () => setVista("lavagna") },
      });
    } catch (e) {
      toast.error("Non riuscito", { description: messaggioErrore(e) });
    }
  };

  /** Il capo di oggi diventa capocantiere della commessa (funzione ufficiale, come dalla scheda commessa). */
  const rendiCapocantiere = async (orderId: string, hr: string) => {
    const utente = dati.utenteDi.get(hr);
    if (!utente) { toast.error("Questa persona non ha l'app: non può essere capocantiere nell'app."); return; }
    const { error } = await supabase.rpc("commessa_capocantiere", { p_order_id: orderId, p_user_id: utente });
    if (error) { toast.error("Non riuscito", { description: error.message }); return; }
    toast.success(`${personaDi.get(hr)?.nome ?? "Lui"} ora è il capocantiere della commessa`);
    void qc.invalidateQueries({ queryKey: ["programmazione", "capi"] });
    void qc.invalidateQueries({ queryKey: ["order-campo-assignments"] });
  };

  /** La carta trascinata su un altro giorno: il cantiere passa lì (con persone, mezzi e nota) e lascia questo. */
  const previsioni=new Map<string,string>();
  for(const i of giornata?.interventi??[]){
    const m=meteoDi(i),tipo=allertaMeteo(m);
    if(m&&tipo)previsioni.set(i.id,tipo+" · "+Math.round(m.precip)+" mm");
  }
  const [rinvio,rinvia]=useState<{nuova?:Intervento;previsioni?:Map<string,string>;scope:string;versione:number;ids:string[];verso:string}|null>(null);
  if(rinvio && (rinvio.scope!==scopeCondivisione || !modificabile || (dati.server?.versione??0)!==rinvio.versione || !giornataVerificabile)) rinvia(null);
  const spostaInGiorno=(id:string,verso:string,maltempo=false,nuova?:Intervento)=>{
    if(!modificabile||!giornata||verso===giorno||!dataCivileValida(verso))return;
    if(!giornataVerificabile || (!nuova&&!dati.server?.esiste) || dati.propostaAttiva || !dati.nelDatabase){
      toast.warning("Prima salva la giornata e attendi la sincronizzazione.");
      return;
    }
    rinvia({scope:scopeCondivisione,versione:dati.server?.versione??0,ids:id?[id]:[],verso,nuova,previsioni:maltempo?previsioni:undefined});
  };
  // Spostare vuole la giornata già scritta. Sul telefono non lo si fa fare a chi tocca: prima si salva, poi si apre la domanda.
  const giornataScritta = giornataVerificabile && !!dati.server?.esiste && !dati.propostaAttiva;
  if (daSpostare && giornataScritta) { setDaSpostare(null); spostaInGiorno(daSpostare, prossimi[0]); }
  const spostaDalTelefono = (id: string) => {
    setDaSpostare(id);
    if (!giornataScritta) cambia((g) => ({ ...g, interventi: [...g.interventi] }));
  };


  const portaAlGiornoDopo = async (lista: Intervento[], dopo: string) => {
    try {
      const { versione = 0, ...base } = (await dati.leggiGiorno(dopo)) ?? { giorno: dopo, interventi: [], parziale: true };
      // Tutti in un colpo: uno alla volta, il secondo lavoro sulla stessa commessa prendeva il posto del primo.
      const nuova = { ...unisciInterventi(base, lista), giorno: dopo };
      const esito = await copiaConEsclusi([nuova], { [dopo]: versione }, { prima: { [dopo]: base }, continua: "Porta il resto" });
      if (!esito) return;
      const giaLi = base.interventi.length + lista.length - nuova.interventi.length;
      const portati = lista.length - esito.fuori.filter((f) => !f.personaId).length;
      toast.success(`${portati} ${portati === 1 ? "intervento portato" : "interventi portati"} ${dopo === spostaGiorno(giorno, 1) ? "al giorno dopo" : `a ${giornoBreve(dopo)}`}`, {
        description: !giaLi ? undefined : giaLi === 1 ? "Uno c'era già ed è stato aggiornato." : `${giaLi} c'erano già e sono stati aggiornati.`,
        action: { label: "Vai", onClick: () => setGiorno(dopo) },
      });
    } catch (e) {
      toast.error("Non riuscito", { description: messaggioErrore(e) });
    }
  };


  if (dati.caricamentoConfig) return <p role="status">Carico la programmazione…</p>;
  if (errore) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <p className="min-w-0 flex-1 basis-60">{testoLettura(errore)}</p>
        {/* Un permesso che manca non torna riprovando. */}
        {tipoErrore(errore) !== "permesso" && <Button variant="outline" size="sm" className="min-h-11 bg-white sm:min-h-9" disabled={dati.rilettura} onClick={dati.riprovaLetture}>{dati.rilettura ? "Riprovo…" : "Riprova"}</Button>}
      </div>
    );
  }

  // Si contano chi esce (operai e tecnici) più chi dell'ufficio è stato messo in un intervento.
  const impegnate = persone.filter((p) => !p.assenza && (quanti.persone.get(p.id) ?? 0) > 0).length;
  const disponibili = persone.filter((p) => !p.assenza && (p.ruolo !== "altro" || (quanti.persone.get(p.id) ?? 0) > 0)).length;
  // Dove si deve ancora mettere qualcuno, e dove invece è a posto.
  const visibili = (giornata?.interventi ?? []).filter((i) => !agganciate.has(i.id));

  const rapida=!!config && ["lavagna","note","ibrida","persone"].includes(vista) && !!giornata && !caricamento;
  const verifiche=giornata && !caricamento && vistaDellaGiornata ? controlliPubblicazione(giornata,elencoAvvisi,mostrate.personaDi,mostrate.mezzoDi,puntoDi,prontezza.byOrder):[];
  const cambio=config && giornata && controllo===scopeCondivisione && giornataVerificabile && !config.nascosti?.includes("suggerimenti") ? suggerisciCambio({
    giornata,persone,senzaDocumenti,puntoDi,squadraDi:new Map(persone.map(p=>[p.id,squadraDellaPersona.get(p.id)?.id??null]))
  },elencoAvvisi):undefined;
  // Finché le commesse non sono verificate «verifiche incomplete» è un'attesa, non una cosa da sistemare.
  const daSistemare = prontezza.isPending ? verifiche.filter(c => !c.testo.endsWith("Verifiche di cantiere incomplete")) : verifiche;
  const propostaDaSalvare = !!config && !!giornata && !caricamento && dati.propostaAttiva && giornata.interventi.length > 0;
  const voce: Voce = vista === "tutti_cantieri" ? "tutti_cantieri" : passo;
  const conStato = !["tutti_cantieri", "periodo", "riepilogo", "settimana", "mese"].includes(vista);
  // «Salvata» e «Pubblicata» stanno accanto al titolo; quando c'è da fare qualcosa il messaggio prende una riga sua.
  const statoInTestata = dati.caricamento || (dati.nelDatabase && !dati.erroreServer && dati.server?.esiste === false && (dati.salvataggio === "salvato" || dati.salvataggio === "in_corso")) || (dati.nelDatabase && !dati.erroreServer && dati.salvataggio !== "conflitto" && dati.salvataggio !== "errore" && !cosaManca(dati).manca
    && !(dati.server?.stato === "pubblicata" && dati.server.modificata_dopo));
  const stato = (breve: boolean) => <StatoGiornata breve={breve} dati={dati} onTieniLaMia={() => void dati.tieniLaMia().then(() => toast.success("La tua versione è salvata"), (e: unknown) => toast.error("Non riesco a salvare la tua versione", { description: (e as { message?: string })?.message }))} />;
  const etichettaPubblica = dati.pubblicando ? "Pubblico…" : dati.server?.stato === "pubblicata" && !dati.server.modificata_dopo ? "Pubblicata" : config ? <><span className="max-lg:hidden">Controlla e pubblica</span><span className="lg:hidden">Pubblica</span></> : "Pubblica";
  const lavori = giornata?.interventi.length ?? 0;
  const scriviNota = (tipo: "scrivi" | "detta") => { setScelto(null); richiediNota({ tipo, giorno, ambito: pickerScope }); if (!conNote) setVista("note"); };
  const annullaRifai = [
    { etichetta: "Annulla (Ctrl+Z)", icona: Undo2, disabled: !modificabile || !dati.puoAnnullare, onSelect: dati.annulla },
    { etichetta: "Rifai (Ctrl+Shift+Z)", icona: Redo2, disabled: !modificabile || !dati.puoRifare, onSelect: dati.rifai },
  ];
  const squadreDaRiprendere = lavagnaVisibile && modificabile && dati.nelDatabase && !!companyId && !!giornata && visibili.some(i => i.orderId && !i.persone.length && !i.esterni?.length);
  /** Copiare, ripetere, spostare e scrivere: un menu solo, uguale in tutte le viste del giorno. */
  const vociPrepara: VocePrepara[] = [
    ...(config && modificabile ? [
      { nome: "Scrivi gli appunti", gruppo: "Scrivi", icona: PenLine, portaIlCursore: true, esegui: () => scriviNota("scrivi") },
      { nome: "Detta a voce", gruppo: "Scrivi", icona: Mic, portaIlCursore: true, esegui: () => scriviNota("detta") },
    ] : []),
    { nome: "Riempi i buchi", gruppo: "Assegna", icona: Wand2, spento: !modificabile || !giornata, esegui: () => giornata && setRiempi(proponiRiempimento({
      giornata, persone, senzaDocumenti, puntoDi, verificaTrasferimenti:!!config,
      squadraDi: new Map(persone.map((p) => [p.id, squadraDellaPersona.get(p.id)?.id ?? null])),
    })) },
    // Dove le giornate partono vuote la proposta resta a richiesta, e aggiunge senza togliere quello che c'è già.
    origine === "automatica"
      ? { nome: "Riparti dalle squadre", gruppo: "Assegna", icona: RotateCcw, spento: !modificabile, esegui: () => dati.ricominciaDallaProposta() }
      : { nome: "Proponi dalle squadre", gruppo: "Assegna", icona: RotateCcw, spento: !modificabile || !giornata, esegui: () => {
        const nuovi = proposteMancanti(giornata, dati.suggerimenti ?? []);
        if (!nuovi.length) { toast.info("Nessun altro lavoro da proporre per questo giorno."); return; }
        cambia((g) => ({ ...g, interventi: [...g.interventi, ...proposteMancanti(g, nuovi)] }));
      } },
    ...(squadreDaRiprendere ? [{ nome: tr("Squadre degli ultimi 7 giorni"), gruppo: "Assegna", icona: CalendarClock, esegui: () => mostraSquadreRecenti(true) }] : []),
    { nome: "Assegna incarichi continuativi", gruppo: "Assegna", icona: Users, spento: !permessi.canEditOrders || permessi.solaLettura, esegui: () => { setVista("tutti_cantieri"); setApriIncarichi(n => n + 1); } },
    { nome: !config ? "Copia il giorno prima" : giorno === domaniR ? "Copia oggi su domani…" : "Copia da un altro giorno…", gruppo: "Copia e ripeti", icona: Copy, spento: !modificabile, esegui: () => void copiaIeri() },
    { nome: "Copia la settimana…", gruppo: "Copia e ripeti", icona: CalendarDays, spento: !modificabile || !dati.nelDatabase, esegui: () => setCopiaSett(true) },
    { nome: "Ripeti nei prossimi giorni…", gruppo: "Copia e ripeti", icona: CalendarRange, spento: !lavori, esegui: () => setRipeti(true) },
    { nome: "Porta al giorno dopo…", gruppo: "Sposta", icona: ArrowRight, spento: !lavori, esegui: () => setPortaDomani(true) },
    ...(config ? [{ nome: "Sposta lavori in un altro giorno…", gruppo: "Sposta", icona: CalendarClock, spento: !modificabile || !lavori, esegui: () => spostaInGiorno("", prossimi[0]) }] : []),
    { nome: "Svuota persone e mezzi", gruppo: "Sposta", icona: X, spento: !modificabile || !lavori, esegui: () => cambia((g) => ({ ...g, interventi: g.interventi.map((i): Intervento => ({ ...i, persone: [], capoId: null, mezzi: [] })) })) },
    // La stessa scelta di Impostazioni → Programmazione, dove serve: vale per tutta l'azienda (29/12/2026).
    ...(modalita?.admin && modalita.disponibile ? [
      origine === "automatica"
        ? { nome: "Parti da giornate vuote", gruppo: "Per tutta l'azienda", icona: CalendarX2, spento: dati.modalita.inCorso, esegui: () => dati.modalita.salva({ ...modalita, attiva: true, origine: "manuale" }) }
        : { nome: "Proponi i cantieri da solo", gruppo: "Per tutta l'azienda", icona: Wand2, spento: dati.modalita.inCorso, esegui: () => dati.modalita.salva({ ...modalita, attiva: true, origine: "automatica" }) },
    ] : []),
  ];
  const vociAltre: VoceAltre[] = [
    ...(vistaDellaGiornata ? [
      { etichetta: "Messaggi per chi non ha l'app", gruppo: "Giornata", icona: MessageCircle, disabled: !puoCondividere || !lavori, onSelect: () => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "messaggi" }); } },
      { etichetta: "Stampa la giornata", gruppo: "Giornata", icona: Printer, disabled: !puoCondividere || !lavori, onSelect: () => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "riepilogo" }); } },
      { etichetta: "Vedi nel calendario", gruppo: "Giornata", icona: CalendarDays, onSelect: () => {
        // Il Calendario ricorda il giorno per azienda e utente (useDataMappaCalendario): lo si porta lì.
        qc.setQueryData(["memoria-mappa", "giorno:lavori", `${companyId ?? ""}:${user?.id ?? ""}`], new Date(`${giorno}T12:00:00`));
        naviga("/azienda/calendario?view=day");
      } },
    ] : []),
    ...(permessi.canViewSettingsOrders ? [{ etichetta: "Modalità di lavoro", gruppo: "Impostazioni", icona: SlidersHorizontal, onSelect: () => naviga("/azienda/impostazioni/programmazione-operativa") }] : []),
    { etichetta: "Promemoria, avvisi e ruoli", gruppo: "Impostazioni", icona: Bell, onSelect: () => setImpostazioni(true) },
  ];
  const riepilogoEMessaggio = <Button variant="outline" size="sm" aria-label="Riepilogo e messaggio" className={BOTTONE_SECONDARIO} disabled={!puoCondividere || !lavori} onClick={() => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "riepilogo" }); }}><MessageCircle aria-hidden="true" /><span className="max-lg:hidden">Riepilogo e messaggio</span><span className="lg:hidden">Messaggio</span></Button>;
  // «Giorno» riapre il modo in cui lo si guardava; da settimana a mese resta aperto lo stesso modo.
  const vaiA = (v: Voce) => {
    if (v === voce) return;
    if (v === "tutti_cantieri") setVista(v);
    else if (v === "giorno") setVista(ultimaDelGiorno);
    else if (vista === "periodo" || vista === "riepilogo") setVista(vista, giorno, v);
    else setVista(v);
  };
  const VOCI = [{ id: "giorno", label: "Giorno" }, { id: "settimana", label: "Settimana" }, { id: "mese", label: "Mese" }, { id: "tutti_cantieri", label: "Incarichi" }] as const;
  const modi: ModoVista<string>[] = passo !== "giorno" ? [
    { id: passo, nome: "Calendario", icona: CalendarDays },
    { id: "periodo", nome: "Elenco", icona: List },
    { id: "riepilogo", nome: "Ore e verifiche", icona: ClipboardList },
  ] : [
    { id: "lavagna", nome: "Schede", icona: LayoutGrid },
    ...(config ? [{ id: "note", nome: "Scrittura", icona: PenLine }] : []),
    { id: "giorno", nome: "Orari", icona: CalendarClock },
    { id: "persone", nome: "Persone", icona: UserRound },
    { id: "mappa", nome: "Mappa", icona: MapPin },
  ];
  const sceltaGiorno = <SceltaGiorno giorno={giorno} etichetta={passo === "giorno" ? etichettaGiorno(giorno) : etichettaPeriodo(giorno, passo)} breve={passo === "giorno" ? etichettaGiorno(giorno, true) : etichettaPeriodo(giorno, passo)} passo={passo} oggi={oggiR} domani={spostaGiorno(oggiR, 1)} onGiorno={setGiorno}
            prefisso={vista === "tutti_cantieri" ? "Giorno da preparare:" : undefined}
            onPrima={() => passo === "mese" ? setGiorno(inizioMese(giorno, -1)) : setGiorno((g) => spostaGiorno(g, passo === "settimana" ? -7 : -1))}
            onDopo={() => passo === "mese" ? setGiorno(inizioMese(giorno, 1)) : setGiorno((g) => spostaGiorno(g, passo === "settimana" ? 7 : 1))} />;
  const modiVista = (nellaBarra: boolean) => <ModiVista nellaBarra={nellaBarra} modi={modi} scelto={conNote ? "note" : vista} onModo={(m) => setVista(m as Vista)} etichetta={passo === "giorno" ? "Come vedere il giorno" : passo === "mese" ? "Come vedere il mese" : "Come vedere la settimana"} />;
  const cosaEProposta = <Popover>
    <PopoverTrigger asChild><button type="button" className="-ml-2 inline-flex h-7 items-center rounded-md px-1 text-xs font-medium text-slate-600 underline decoration-dotted underline-offset-2 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">{tr("Cosa vuol dire")}</button></PopoverTrigger>
    <PopoverContent align="start" className="w-72 max-w-[calc(100vw-1rem)] p-3 text-sm">Proposta da calendario e squadre. Alla prima modifica salverai tutte le schede visibili nella bozza.</PopoverContent>
  </Popover>;
  // ── Il giorno sul telefono ─────────────────────────────────────────────────
  const programma = () => setParametri((prima) => { const p = new URLSearchParams(prima); p.set("programma", "1"); p.set("giorno", giorno); return p; }, { state: { programma: 1 } });
  const nonPubblicata = modificabile && dati.nelDatabase && !dati.erroreServer && giorno >= oggiR && lavori > 0 && !["errore", "conflitto"].includes(dati.salvataggio)
    && !(dati.server?.stato === "pubblicata" && !dati.server.modificata_dopo);
  const vociTelefono: VoceAltre[] = giornoTelefono ? [
    { etichetta: tr("Settimana"), gruppo: tr("Vedi"), icona: CalendarDays, onSelect: () => vaiA("settimana") },
    { etichetta: tr("Mese"), gruppo: tr("Vedi"), icona: CalendarRange, onSelect: () => vaiA("mese") },
    { etichetta: tr("Persone"), gruppo: tr("Vedi"), icona: UserRound, onSelect: () => setVista("persone") },
    { etichetta: tr("Mappa"), gruppo: tr("Vedi"), icona: MapPin, onSelect: () => setVista("mappa") },
    { etichetta: tr("Incarichi"), gruppo: tr("Vedi"), icona: HardHat, onSelect: () => setVista("tutti_cantieri") },
    ...(config ? [{ etichetta: tr("Appunti"), gruppo: tr("Vedi"), icona: PenLine, onSelect: () => setVista("note") }] : []),
    { etichetta: tr("Annulla l'ultima modifica"), gruppo: tr("Giornata"), icona: Undo2, disabled: !modificabile || !dati.puoAnnullare, onSelect: dati.annulla },
    ...vociPrepara.filter((v) => ["Copia e ripeti", "Sposta"].includes(v.gruppo) || v.nome === "Riempi i buchi").map((v) => ({ etichetta: v.nome, gruppo: tr("Giornata"), icona: v.icona, disabled: v.spento, onSelect: v.esegui })),
    { etichetta: tr("Riepilogo e messaggio"), gruppo: tr("Giornata"), icona: MessageCircle, disabled: !puoCondividere || !lavori, onSelect: () => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "riepilogo" }); } },
    ...vociAltre.filter((v) => v.etichetta !== "Stampa la giornata"),
  ] : [];
  const testoUscite = `${usciteMancanti.length} ${usciteMancanti.length === 1 ? "assistenza o sopralluogo non ancora nella giornata" : "assistenze o sopralluoghi non ancora nella giornata"}`;
  return (
    <DndContext sensors={sensori} onDragStart={inizio} onDragEnd={fine} onDragCancel={() => setTrascinato(null)}>
      <div className="eic-workspace eic-pagina space-y-3">
        {mobile ? (
          giornoTelefono ? <TestataScheda titolo={tr("Programmazione")} icona={CalendarRange} altre={vociTelefono}
            nuovo={modificabile ? { etichetta: tr("Programma un lavoro"), disabled: !giornata, onClick: programma } : undefined} />
          : <TestataScheda titolo="Programmazione" icona={CalendarRange}
            azioni={vistaDellaGiornata ? riepilogoEMessaggio : undefined}
            altre={[...(vistaDellaGiornata ? annullaRifai : []), ...vociAltre]}
            nuovo={vistaDellaGiornata ? { etichetta: typeof etichettaPubblica === "string" ? etichettaPubblica : "Controlla e pubblica", icona: Send, disabled: !modificabile || dati.pubblicando, onClick: () => void pubblica() } : undefined} />
        ) : (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="eic-workspace-icon eic-icona-pagina"><CalendarRange aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0">
              <h1 className="min-w-0 text-xl font-bold leading-tight tracking-tight max-sm:text-lg max-sm:leading-tight">Programmazione</h1>
            </div>
          </div>
          {conStato && statoInTestata && stato(true)}
          {vistaDellaGiornata && propostaDaSalvare && cosaEProposta}
          <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5">
            {vistaDellaGiornata && <>
            {lavagnaVisibile && comandiPannelli}
            <span className="flex items-center">
              {annullaRifai.map(({ etichetta, icona: Icona, disabled, onSelect }) => <Button key={etichetta} variant="ghost" size="icon" className="h-8 w-8" aria-label={etichetta} title={etichetta} disabled={disabled} onClick={onSelect}><Icona className="h-4 w-4" /></Button>)}
            </span>
            {riepilogoEMessaggio}
            <Button size="sm" className="h-8 gap-1.5 px-3 text-xs font-semibold" disabled={!modificabile || dati.pubblicando} onClick={() => void pubblica()}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> {etichettaPubblica}
            </Button>
            </>}
            <MenuAltre etichetta="Altre azioni" voci={vociAltre} />
          </div>
        </header>
        )}
        <Suspense fallback={null}><ImpostazioniProgrammazione aperto={impostazioni} onAperto={setImpostazioni} /></Suspense>
        {giornoTelefono ? <GiornataTelefono giorno={giorno} oggi={oggiR} onGiorno={setGiorno} giornata={caricamento ? null : giornata} lavori={visibili}
          persone={persone} personaDi={mostrate.personaDi} mezzoDi={mostrate.mezzoDi} esternoDi={mostrate.esternoDi} commessaDi={commessaDi} avvisi={elencoAvvisi} modificabile={modificabile} evidenzia={appenaAggiunto}
          stato={!statoInTestata ? stato(false) : nonPubblicata && dati.server?.modificata_dopo ? null : stato(true)}
          pubblica={nonPubblicata ? { onClick: () => void pubblica(), inCorso: dati.pubblicando, dopo: !!dati.server?.modificata_dopo } : null}
          avviso={usciteMancanti.length > 0 && <div className="flex items-center gap-3 rounded-xl border bg-card py-2 pl-3 pr-2">
            <p className="min-w-0 flex-1 text-[13px] leading-snug">{testoUscite}</p>
            <Button type="button" variant="outline" className="h-11 shrink-0 text-[15px]" disabled={!modificabile} onClick={() => cambia((g) => aggiungiUsciteMancanti(g, usciteMancanti))}>{tr("Aggiungi")}</Button>
          </div>}
          prossimi={prossimi} fineLavori={fineLavoriDi} onProgramma={programma} onCopia={() => void copiaIeri()} onRipeti={(i, quanti) => void fissaFinoAFine(i, quanti)} aperto={percorsoAperto ? null : paginaLavoro.aperto?.id ?? null} onApri={paginaLavoro.apri} onChiudi={paginaLavoro.chiudi} onCambia={paginaLavoro.apri} onSposta={spostaDalTelefono} onDettagli={setSchedaId}
          onTogli={(i) => { cambia((g) => togliIntervento(g, i.id)); avvisaTelefono(tr("Lavoro tolto"), i.titolo); }} />
        : mobile ? <BarraProgrammazioneTelefono vista={voce} viste={VOCI} giorno={sceltaGiorno} onVista={(v) => vaiA(v as Voce)} /> : <BarraProgrammazione vista={voce}
          viste={<nav aria-label="Viste della programmazione" className="flex items-center gap-1">
            {VOCI.map(({ id, label }) => <VoceBarra key={id} scelta={voce === id} aria-pressed={voce === id} onClick={() => vaiA(id)}>{label}</VoceBarra>)}
          </nav>}
          modi={!barraStretta && vista !== "tutti_cantieri" ? modiVista(true) : undefined}
          giorno={sceltaGiorno}
        />}
        {!giornoTelefono && conStato && !statoInTestata && stato(false)}
        {giornoTelefono ? null : vista === "tutti_cantieri" ? <p className="text-xs text-muted-foreground">Il giorno serve solo per preparare interventi giornalieri.</p>
        : <RigaVista modi={mobile || barraStretta ? modiVista(false) : undefined}>
          {!vistaDellaGiornata ? <div ref={setPostoNumeri} className="contents" /> : <>
            {giornata && <span className="flex items-center"><NumeriGiornata g={giornata} persone={persone} apri={(v) => setVista(v === "lavagna" ? vistaSchede : v)} /></span>}
            {sera && (
              <span className="inline-flex h-8 items-center gap-2 rounded-lg bg-slate-50 px-2 text-xs ring-1 ring-inset ring-slate-200 max-sm:hidden" title="Timbrature e rapportini per assegnazione: chi compare in più interventi viene contato per ciascuno." aria-label="Rilevazioni per assegnazione persona-intervento">
                <span className="font-semibold text-slate-600">{giorno === oggiR ? "Adesso" : "Com'è andata"}</span>
                {(Object.keys(sera.conteggio) as EsitoSera[]).filter((k) => sera.conteggio[k] > 0).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1" title={TONO_SERA[k].testo}>
                    <span className={cn("h-2 w-2 rounded-full", TONO_SERA[k].classe)} aria-hidden="true" />
                    <span className="tabular-nums">{sera.conteggio[k]}</span>
                    <span className="sr-only">{TONO_SERA[k].testo}</span>
                  </span>
                ))}
                <span className="inline-flex items-center gap-0.5" title="Rapportini arrivati"><FileText className="h-3 w-3" aria-hidden="true" />{sera.rapportini}/{sera.confrontate}</span>
              </span>
            )}
            <ProntezzaPanel key={`${companyId ?? "nessuna"}:${giorno}`} companyId={companyId} giorno={giorno} compact inLinea
              daSistemare={{ numero: daSistemare.length, bloccanti: daSistemare.filter(c => c.blocco).length, elenco: <ElencoControlli controlli={daSistemare} giornata={giornata} apri={apri} /> }}
              orders={ordiniDaMostrare} byOrder={prontezza.byOrder} isPending={prontezza.isPending} error={prontezza.error} scopeConfirmed={ambitoProntezzaConfermato}
              onRefresh={() => letturaProntezza.refetch()} onApri={id => naviga(`/azienda/ordini/${id}?giorno=${giorno}`)} azioneDi={azioneProntezza} />
            {usciteMancanti.length > 0 && <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label={testoUscite} title={testoUscite} className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg segno-avviso bg-orange-50 px-2.5 text-xs font-semibold text-orange-800 ring-1 ring-inset ring-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 dark:bg-orange-500/15 dark:text-orange-200 dark:ring-orange-500/40">{tr("Da aggiungere")} <span className="tabular-nums">{usciteMancanti.length}</span></button>
              </PopoverTrigger>
              <PopoverContent align="start" collisionPadding={8} className="w-80 max-w-[calc(100vw-1rem)] space-y-2 p-3 text-sm">
                <p>{testoUscite}. Le assegnazioni già preparate restano conservate.</p>
                <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs text-slate-600">{usciteMancanti.map((u) => <li key={`${u.tipo}:${u.id}`}>{u.inizio && <span className="tabular-nums">{u.inizio} · </span>}{u.titolo}</li>)}</ul>
                <Button size="sm" variant="outline" disabled={!modificabile} onClick={() => cambia((g) => aggiungiUsciteMancanti(g, usciteMancanti))}>Aggiungi alla giornata</Button>
              </PopoverContent>
            </Popover>}
            <PreparaGiornata voci={vociPrepara} />
            {lavagnaVisibile ? <><div ref={setPostoLavori} className="contents" />{mobile && comandiPannelli}</> : <NuovoIntervento key={pickerScope} persone={persone} mezzi={mezzi} presenti={giornata?.interventi ?? []} onCommessa={aggiungiCommessa} onLibero={aggiungiLibero} merce={dati.merce} commessaDi={commessaDi} aperto={nuovoAperto} onAperto={setNuovoAperto}
              giorno={giorno} puoCreareCommessa={modificabile && orderAccess.create} modificabile={modificabile && !!giornata && !caricamento && !errore} onCommessaCreata={aggiungiCommessaCreata} />}
          </>}
          {mobile && conStato && statoInTestata && <>{stato(true)}{vistaDellaGiornata && propostaDaSalvare && cosaEProposta}</>}
        </RigaVista>}
        {rapida&&modificabile&&previsioni.size>0&&<button type="button" className="flex w-full flex-wrap items-center justify-between gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-left text-sm text-sky-900"
          onClick={()=>spostaInGiorno("",prossimi[0],true)}>
          <span>Meteo da verificare · {previsioni.size} {previsioni.size===1?"lavoro":"lavori"}</span><strong>Valuta rinvio →</strong>
        </button>}
        {dati.erroreConfig && !config && <p role="alert" className="rounded-md border p-2 text-sm">Preferenze aziendali non disponibili. È aperta la lavagna standard. Verifica le schede proposte prima di salvare.</p>}
        {fasiAssistenze.isError && <div role="alert" className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900">Non riesco a caricare le lavorazioni delle assistenze. La giornata resta disponibile. <button type="button" className="underline" onClick={() => void fasiAssistenze.refetch()}>Riprova</button></div>}
        {vistaDellaGiornata && promemoria === "prepara" && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-orange-50 px-3 py-1.5 text-xs text-orange-900 ring-1 ring-orange-200">
            <span>È sera e domani non è ancora preparato.</span>
            <button type="button" onClick={() => setGiorno(domaniR)} className="shrink-0 whitespace-nowrap rounded-md border border-orange-300 px-2.5 py-1 font-semibold text-orange-800 hover:bg-orange-100 dark:text-orange-300 dark:hover:bg-orange-500/15">Prepara domani</button>
          </div>
        )}
        {vistaDellaGiornata && !giornoTelefono && promemoria === "pubblica" && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-orange-50 px-3 py-1.5 text-xs text-orange-900 ring-1 ring-orange-200">
            <span>{dati.server?.esiste === false ? "Per domani c'è solo una proposta, non ancora salvata: gli operai non la vedono." : "Domani è pronto ma non è pubblicato: gli operai non lo vedono ancora."}</span>
            <button type="button" onClick={() => void pubblica()} className="shrink-0 rounded-md bg-orange-500 px-2.5 py-1 font-semibold text-white hover:bg-orange-600">Pubblica ora</button>
          </div>
        )}

        {fontiFerme.length > 0 && (
          <p role="status" className="flex items-start gap-1.5 px-1 text-[11px] text-orange-700">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              Non riesco a leggere {elencoFonti(fontiFerme)}: quello che vedi può essere incompleto o non aggiornato.{" "}
              <button type="button" disabled={dati.rilettura} onClick={dati.riprovaLetture} className={AZIONE_IN_RIGA}>{dati.rilettura ? "Riprovo…" : "Riprova"}</button>
            </span>
          </p>
        )}
        {/* Senza questo le lavorazioni sparivano e la pagina taceva: «non ce ne sono»
            e «non riesco a leggerle» sembravano la stessa cosa. */}
        {fasiQ.error && (
          <p role="status" className="flex items-center gap-1.5 px-1 text-[11px] text-orange-700">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Non riesco a leggere le lavorazioni delle commesse: le schede le mostrano vuote.
          </p>
        )}
        {vistaDellaGiornata && !giornoTelefono && cantieriFuori && (
          <p role="status" className="flex items-start gap-1.5 px-1 text-[11px] text-orange-700">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              {testoCantieriFuori(cantieriFuori.quanti)}{" "}
              {puoAggiungere && <button type="button" onClick={() => setNuovoAperto(true)} className={AZIONE_IN_RIGA}>Cerca e aggiungi</button>}
            </span>
          </p>
        )}
        {vistaDellaGiornata && !giornoTelefono && cantieriConclusi.length > 0 && <p className="flex flex-wrap gap-x-3 px-1 text-[11px] text-slate-500">
          {cantieriConclusi.length > 0 && <span>{testoConclusi(cantieriConclusi)}</span>}
        </p>}

        {/* Sul telefono era una pastiglia tonda sopra il menu in basso: il testo
            ci girava dentro e copriva i pulsanti. Qui è una barra piena, alzata
            sopra la barra dell'app. */}
        {scelto && (
          <div role="status" className="fixed inset-x-3 bottom-20 z-50 flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-2 text-xs text-white shadow-xl sm:inset-x-auto sm:bottom-5 sm:left-1/2 sm:w-auto sm:-translate-x-1/2 sm:justify-start sm:rounded-full">
            <span className="min-w-0 flex-1">
              Tocca un intervento per metterci <strong>{nomeDi(scelto, personaDi, mezzoDi, squadraDi)}</strong>
              <span className="hidden sm:inline">
                {scelto.da === null && scelto.kind !== "squadra" ? " — resta scelto, puoi metterlo in più interventi" : ""}
              </span>
            </span>
            {conNote && modificabile && (scelto.kind === "persona" || scelto.kind === "squadra" || scelto.kind === "mezzo") &&
              <button type="button" className="rounded-full bg-white px-3 py-2 font-semibold text-slate-900" onClick={()=>{
                if (!inserisciNota.current) return;
                inserisciNota.current(nomeDi(scelto, personaDi, mezzoDi, squadraDi));
                setScelto(null);
              }}>Negli appunti</button>}
            <button type="button" className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25" onClick={() => setScelto(null)}>
              Fatto<span className="hidden sm:inline"> · Esc</span>
            </button>
          </div>
        )}

        {modificabile && rinvio && rinvio.scope===scopeCondivisione && giornata && giornataVerificabile && (dati.server?.versione??0)===rinvio.versione &&
          <SpostaLavori risorse={i=>[
              ...i.persone.map(id=>{const x=mostrate.personaDi.get(id);return x?[x.nome,x.cognome].join(" ").trim():"Persona da verificare"}),
              ...i.mezzi.map(id=>{const m=mostrate.mezzoDi.get(id);return m?[m.nome,m.targa].filter(Boolean).join(" "):"Mezzo da verificare"}),
              ...(i.esterni??[]).map(id=>mostrate.esternoDi.get(id)?.nome??"Squadra esterna")
            ].join(" · ")} nuova={rinvio.nuova} previsioni={rinvio.previsioni} meteoData={(i,data)=>{
            const punto=puntoDi(i),m=punto&&meteo.perData?.(chiaveMeteo(punto),data);
            return m?(allertaMeteo(m)||"Precipitazioni")+" · "+m.precip.toLocaleString("it-IT")+" mm":"";
          }} g={giornata} iniziali={rinvio.ids} verso={rinvio.verso} versione={rinvio.versione} verifica={dati.verificaAltriGiorni} salva={dati.salvaAltriGiorni} nomeDi={nomePersona} chiudi={dest=>{
            rinvia(null);
            if(dest) toast.success("Bozze salvate. Verifica entrambe le date.",{action:{label:"Vai",onClick:()=>setGiorno(dest)}});
          }}/>}
        {config && modificabile && giornata && controllo===scopeCondivisione && <ControlloPubblicazione
          letture={dati.server?.stato==="pubblicata"&&!dati.server.modificata_dopo?Array.from(new Set(giornata.interventi.flatMap(i=>i.persone))).map(id=>{
            const x=mostrate.personaDi.get(id);
            return {id,nome:x?[x.nome,x.cognome].join(" ").trim():"Persona non in elenco",visto:visti[id],app:x?.haApp};
          }):undefined}
          materiali={giornata.interventi.filter(i=>i.orderId&&prontezza.byOrder[i.orderId]?.motivi?.some(m=>m.fonte==="materiali"&&m.livello!=="info"))}
          mezzi={mezzi} sostituisciMezzo={(id,prima,dopo)=>{
            if(!giornataVerificabile)return;
            cambia(g=>({...g,interventi:g.interventi.map(i=>i.id===id?{...i,mezzi:i.mezzi.map(m=>m===prima?dopo:m)}:i)}));
            controlla(null);
          }}
          company={companyId??undefined} pubblicata={dati.server?.pubblicata_at} libere={disponibili-impegnate} assenti={assenti.size} scope={scopeCondivisione} g={giornata} versione={dati.server?.versione??0}
          controlli={verifiche} cambio={cambio} sostituisci={id=>{
            if(!cambio||!giornataVerificabile)return;
            cambia(g=>sostituisci(g,cambio,id));
            controlla(null);
            toast.info("Controlla la bozza aggiornata prima di pubblicare.");
          }}
          pronta={giornataVerificabile&&!prontezza.isPending} verifica={dati.verificaAltriGiorni} nomeDi={nomePersona}
          apri={id=>{controlla(null);apri(id)}} chiudi={()=>controlla(null)}
          conferma={comunica=>{controlla(null);void pubblica(true,comunica)}}/>}

        {rapida&&<div id="programma-contenuto" className="scroll-mt-24"/>}
        {vista === "tutti_cantieri" && <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento cantieri…</p>}>
          <VistaCantieriAperti key={companyId ?? "nessuna"} giornoDaPreparare={giorno} apriAssegnazione={apriIncarichi} onFiltroAnomalia={filtro => { setFiltroAnomalia(filtro === "materiali_mancanti" ? "materiali" : filtro === "rapportino_mancante" ? "rapportino_atteso" : filtro); setVista("riepilogo"); }} onComandoPeriodo={comando => { setComandoPeriodo({ ...comando, id: crypto.randomUUID() }); setVista("periodo"); }} onProgramma={(cantieri, personeScelte) => {
            if (!giornata || !permessi.canEditOrders || permessi.solaLettura) { toast.error("La giornata non è disponibile per la modifica."); return; }
            try {
              const preparata = preparaCantieri(giornata, cantieri, personeScelte, assenti);
              cambia(() => preparata); setVista(vistaSchede);
              toast.success(`${cantieri.length} cantieri preparati nella giornata`, { description: "Controlla orari e disponibilità prima di pubblicare. Puoi annullare con Ctrl+Z." });
            } catch (e) { toast.error(e instanceof Error ? e.message : "Non riesco a preparare la giornata."); }
          }} />
        </Suspense>}
        {vista === "riepilogo" && <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento riepilogo…</p>}>
          <CruscottoProgrammazione key={companyId ?? "nessuna"} companyId={companyId} dal={inizioRiepilogo} al={fineRiepilogo} filtroAnomalia={filtroAnomalia}
            onApriGiorno={g => { setGiorno(g); setVista(vistaSchede,g); }} onApriCantiere={id => naviga(`/azienda/commesse/${id}`)} />
        </Suspense>}
        {(vista === "periodo"||vista==="settimana"||vista==="mese") && <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento periodo…</p>}>
          <ProgrammazionePeriodo key={JSON.stringify([pickerScope,giorno,vista,passo])} modo={vista==="periodo"?undefined:vista} passo={passo==="mese"?"mese":"settimana"} postoNumeri={postoNumeri} cambiaData={setGiorno} companyId={companyId} giorno={giorno} nelDatabase={dati.nelDatabase} persone={persone} squadraDellaPersona={squadraDellaPersona}
            comando={vista==="periodo"?comandoPeriodo:undefined} onComandoConsumato={() => setComandoPeriodo(attuale => attuale?.id === comandoPeriodo?.id ? undefined : attuale)}
            onApriGiorno={g => { setGiorno(g); setVista(vistaSchede,g); }} onVerificaGiorni={dati.verificaAltriGiorni} onSalvaGiorni={dati.salvaAltriGiorni} chiusure={chiusure} />
        </Suspense>}
        {vista === "persone" && giornata && (
          <VistaPersone companyId={companyId} giornata={giornata} persone={[...mostrate.personaDi.values()]} squadraDellaPersona={squadraDellaPersona} puntoDi={puntoDi} onApri={apri} />
        )}
        {vista === "mappa" && (
          <Suspense fallback={<div className="h-[28rem] animate-pulse rounded-xl bg-slate-50" />}>
            <VistaMappa companyId={companyId}
              scopeReady={!!snapshotCorrente && !prontezza.isPending && !prontezza.error}
              giornata={{ giorno, interventi: snapshotCorrente && !prontezza.isPending && !prontezza.error ? snapshotProntezza.interventi : [] }}
              persone={persone} personaDi={personaDi} mezzoDi={mezzoDi}
              utenteAPersona={utenteAPersona} merce={[]} puntoDi={i => i.punto ?? (i.orderId ? prontezza.ordiniConfermati[i.orderId]?.punto : null) ?? null} onApri={apri} prontezza={prontezza} />
          </Suspense>
        )}

        {config && vistaDellaGiornata && giornata && !caricamento && <>
          {origine === "ibrida" && !config.nascosti?.includes("suggerimenti") && modificabile && <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Suggerimenti per la giornata</summary>
            {proposteMancanti(giornata, dati.suggerimenti).map(i =>
              <Button key={i.id} className="m-1" variant="outline" onClick={() => cambia(g => g.interventi.some(x=>x.id===i.id) ? g : {...g,interventi:[...g.interventi,i]})}>+ {i.titolo}</Button>)}
          </details>}
        </>}
        {lavagnaVisibile && !giornoTelefono && (
          <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-3",colonne)}>
            <div id={idPannelli+"-date"} hidden={!pannelli.date}
              className="order-1 min-w-0 md:col-span-full lg:col-span-1 lg:sticky lg:top-[4.25rem]">
              <BordoPannello sinistro/>
              <BinarioGiorni visibile={pannelli.date} giorno={giorno} onGiorno={setGiorno} companyId={companyId} nelDatabase={dati.nelDatabase} automatico={origine === "automatica"} attuale={config && dati.propostaAttiva ? null : giornata} trascinaCarta={trascinato?.kind === "carta"} />
            </div>
            <div className="order-3 min-w-0 space-y-3 md:order-2">
        {config && conNote && companyId && user && giornata && !caricamento &&
          <Suspense fallback={<p>Apro gli appunti…</p>}>
            <BloccoNote notte={i=>spostaInGiorno("",spostaGiorno(giorno,1),false,i)} inserimento={inserisciNota} oggi={oggiR} importaEccezioni={giorno===domaniR&&modificabile?()=>apriImporta(true):undefined} richiesta={richiestaNota?.giorno===giorno&&richiestaNota.ambito===pickerScope?richiestaNota:undefined} admin={config.admin} nascosti={config.nascosti} ripetizione={dati.server?.esiste ? {base:{giorno,interventi:dati.server.interventi}, verifica:dati.verificaAltriGiorni, salva:dati.salvaAltriGiorni, nomeDi:nomePersona, chiusure} : undefined} fasi={fasiQ.data} versioneGiornata={dati.server?.versione??0} ai={config.ai} alias={config.alias} abilitata={dati.nelDatabase && dati.salvataggio==="salvato" && !dati.pubblicando} key={pickerScope+giorno} company={companyId} utente={JSON.stringify([user.id,auth.viewAsUserId,auth.viewAsRole])} giornata={giornata} modificabile={modificabile} persone={persone} mezzi={mezzi} squadre={squadre} commesse={dati.commesse} cambia={cambia}/>
          </Suspense>}
            {squadreRecenti && squadreDaRiprendere && companyId && giornata &&
              <SquadreRecenti key={pickerScope+giorno} company={companyId} g={giornata} visibili={visibili} persone={persone} cambia={cambia} chiudi={() => mostraSquadreRecenti(false)}/>}
            <Lavagna conNote={conNote}
              posto={postoLavori}
              assegnaDi={(i) => <AssegnaVeloce i={i} persone={persone} squadre={squadre} mezzi={mezzi} quanti={quanti} onAssegna={(d) => assegna(d, i.id)} onTogli={(r) => cambia((g) => sposta(g, r, i.id, null))} />}
              giorno={giorno}
              interventi={visibili}
              caricamento={caricamento || !giornata}
              modificabile={modificabile && !!giornata && !caricamento}
              aggiungi={<NuovoIntervento key={pickerScope} persone={persone} mezzi={mezzi} triggerLabel="Aggiungi alla giornata" modificabile={modificabile && !!giornata && !caricamento && !errore} onCommessa={aggiungiCommessa} onLibero={aggiungiLibero} giorno={giorno} puoCreareCommessa={modificabile && orderAccess.create} onCommessaCreata={aggiungiCommessaCreata} presenti={giornata?.interventi ?? []} merce={dati.merce} commessaDi={commessaDi} aperto={nuovoAperto} onAperto={setNuovoAperto} />}
              onAggiungi={() => setNuovoAperto(true)}
              partenze={<>
                <Button size="sm" variant="outline" className="gap-1.5 bg-white" onClick={() => void copiaIeri()}><Copy className="h-3.5 w-3.5" aria-hidden="true" />{config?"Importa da una data":"Copia il giorno prima"}</Button>
                {origine === "automatica" && <Button size="sm" variant="outline" className="gap-1.5 bg-white" onClick={() => dati.ricominciaDallaProposta()}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Proponi dalle squadre</Button>}
              </>}
              avvisiDi={(id) => elencoAvvisi.filter((a) => "interventoId" in a ? a.interventoId === id : a.interventi.includes(id))}
              fasiDi={(i) => fasiVisibiliPerIntervento(i, i.orderId ? fasiPerCommessa.get(i.orderId) ?? [] : [], fasiAssistenze.data ?? [])}
              merceDi={(i) => (i.orderId ? mercePerCommessa.get(i.orderId) ?? [] : [])}
              infoDi={(i) => ({
                commessa: i.orderId ? commessaDi.get(i.orderId) : undefined,
                chiusa: commessaChiusa(i),
                meteo: meteoDi(i),
                capoCommessa: i.orderId ? dati.capi.get(i.orderId) ?? null : null,
                fineLavori: fineLavoriDi(i),
                allegati: allegatiDi.get(i.id)?.filter((c) => !staccati.has(c.id)) ?? [],
                capoProposto: capoMancante(i, i.orderId ? dati.capi.get(i.orderId) ?? null : null, squadre),
                prossimi,
              })}
              extraDi={(i) => ({
                onFisso: (quanti) => void fissaFinoAFine(i, quanti),
                onSalvaSquadra: () => setSalvaSquadra(i),
                onRendiCapo: i.orderId ? (hr) => void rendiCapocantiere(i.orderId!, hr) : undefined,
                puoRendereCapo: !!dati.nelDatabase,
                onStacca: (id) => { setStaccati((s) => new Set(s).add(id)); setAppenaAggiunto(id); },
              })}
              appenaAggiunto={appenaAggiunto}
              personaDi={mostrate.personaDi}
              mezzoDi={mostrate.mezzoDi}
              esternoDi={mostrate.esternoDi}
              assenti={assenti}
              senzaDocumenti={senzaDocumenti}
              visti={visti}
              scelto={scelto}
              onScegli={scegli}
              attiva={!!scelto}
              azioni={{
                onTocca: toccaIntervento,
                onCambia: (id, patch) => cambia((g) => aggiorna(g, id, patch)),
                onTogli: (id) => cambia((g) => togliIntervento(g, id)),
                onDuplica: (i) => cambia((g) => {
                  const pos = g.interventi.findIndex((x) => x.id === i.id);
                  const copia: Intervento = { ...i, id: nuovoId(), persone: [], capoId: null, mezzi: [], esterni: [], faseId: null, note: null, inizio: null, fine: null };
                  setAppenaAggiunto(copia.id);
                  return { ...g, interventi: [...g.interventi.slice(0, pos + 1), copia, ...g.interventi.slice(pos + 1)] };
                }),
                onDettagli: (id) => setSchedaId(id),
                onTogliRisorsa: (id, r) => cambia((g) => sposta(g, r, id, null)),
              }}
            />
            </div>
            <div id={idPannelli+"-risorse"} hidden={!pannelli.risorse}
              className="order-2 min-w-0 rounded-2xl border border-slate-200 bg-white px-3 md:sticky md:top-[6.75rem] xl:top-[4.25rem] md:order-3">
              <BordoPannello/>
              <Elenco interventi={giornata?.interventi}
                modificabile={modificabile}
                persone={persone}
                squadre={squadre}
                mezzi={mezzi}
                quanti={quanti}
                squadraDellaPersona={squadraDellaPersona}
                scelto={scelto}
                onScegli={(d) => { scegli(d); if (mobile) cambiaPannelli(v=>({...v,risorse:false})); }}
                trascinando={!!trascinato && trascinato.da !== null}
                senzaDocumenti={senzaDocumenti}
                esterni={dati.esterni}
                onNuovaPersona={modificabile && permessi.canEditOperai ? () => setNuovaPersona(true) : undefined}
              />
            </div>
          </div>
        )}

        {vista === "giorno" && !giornoTelefono && <div className="grid items-start gap-3 md:grid-cols-[17.5rem_minmax(0,1fr)]">
          {/* Su telefono prima gli interventi: l'elenco di chi c'è è lungo una
              schermata intera e li spingeva tutti sotto la piega. Si apre quando
              serve, e si richiude da solo appena si sceglie qualcuno. */}
          <div>
            <button type="button" aria-expanded={elencoAperto} onClick={() => setElencoAperto((v) => !v)}
              className={cn("flex w-full items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs font-semibold text-slate-700 md:hidden", elencoAperto && "mb-2")}>
              <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Chi c'è oggi</span>
              <span className="font-normal text-slate-400">{impegnate} su {disponibili} impegnate · {elencoAperto ? "chiudi" : "apri"}</span>
            </button>
            <div className={cn(elencoAperto ? "block" : "hidden", "rounded-2xl border bg-card p-3 md:block")}>
              <Elenco interventi={giornata?.interventi}
                modificabile={modificabile}
                persone={persone}
                squadre={squadre}
                mezzi={mezzi}
                quanti={quanti}
                squadraDellaPersona={squadraDellaPersona}
                scelto={scelto}
                onScegli={(d) => { scegli(d); setElencoAperto(false); }}
                trascinando={!!trascinato && trascinato.da !== null}
                senzaDocumenti={senzaDocumenti}
                esterni={dati.esterni}
                onNuovaPersona={modificabile && permessi.canEditOperai ? () => setNuovaPersona(true) : undefined}
              />
            </div>
          </div>

          <div className="min-w-0 space-y-2">
            {giornata && !caricamento ? (
              <VistaGiorno companyId={companyId} puntoDi={puntoDi} giornata={giornata} personaDi={mostrate.personaDi} attiva={!!scelto} onTocca={toccaIntervento} onApri={apri}
                onNodoGriglia={(n) => { grigliaGiorno.current = n; }}
                onCambia={(id, patch) => cambia((g) => aggiorna(g, id, patch))} />
            ) : (
              <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
            )}
          </div>
        </div>}
      </div>

      {(() => {
        const i = schedaId && !dettaglioId ? giornata?.interventi.find((x) => x.id === schedaId) : undefined;
        if (!i) return null;
        return (
          <SchedaLavoro aperto onChiudi={() => setSchedaId(null)} onModifica={() => setDettaglioId(i.id)}
            i={i} giorno={giorno} companyId={companyId} commessa={i.orderId ? commessaDi.get(i.orderId) : undefined}
            fasi={fasiVisibiliPerIntervento(i, i.orderId ? fasiPerCommessa.get(i.orderId) ?? [] : [], fasiAssistenze.data ?? [])}
            meteo={meteoDi(i)} personaDi={mostrate.personaDi} mezzoDi={mostrate.mezzoDi} esternoDi={mostrate.esternoDi}
            merce={i.orderId ? mercePerCommessa.get(i.orderId) ?? [] : []} modificabile={modificabile} />
        );
      })()}
      {(() => {
        const i = dettaglioId ? giornata?.interventi.find((x) => x.id === dettaglioId) : undefined;
        if (!i) return null;
        return (
          <DettaglioIntervento
            aperto onChiudi={() => setDettaglioId(null)}
            i={i} giorno={giorno} commessa={i.orderId ? commessaDi.get(i.orderId) : undefined}
            fasi={fasiVisibiliPerIntervento(i, i.orderId ? fasiPerCommessa.get(i.orderId) ?? [] : [], fasiAssistenze.data ?? [])}
            meteo={meteoDi(i)} personaDi={mostrate.personaDi} mezzoDi={mostrate.mezzoDi} esternoDi={mostrate.esternoDi} squadraDellaPersona={squadraDellaPersona}
            squadre={squadre} assenti={assenti} senzaDocumenti={senzaDocumenti} visti={visti} merce={i.orderId ? mercePerCommessa.get(i.orderId) ?? [] : []}
            avvisi={elencoAvvisi} capoCommessa={i.orderId ? dati.capi.get(i.orderId) ?? null : null} fineLavori={fineLavoriDi(i)} prossimo={prossimi[0]}
            onCambia={(patch) => cambia((g) => aggiorna(g, i.id, patch))}
            onTogliRisorsa={(r) => cambia((g) => sposta(g, r, i.id, null))}
            onTogli={() => { setDettaglioId(null); cambia((g) => togliIntervento(g, i.id)); }}
            onDuplica={() => cambia((g) => {
              const pos = g.interventi.findIndex((x) => x.id === i.id);
              const copia: Intervento = { ...i, id: nuovoId(), persone: [], capoId: null, mezzi: [], esterni: [], faseId: null, note: null, inizio: null, fine: null };
              return { ...g, interventi: [...g.interventi.slice(0, pos + 1), copia, ...g.interventi.slice(pos + 1)] };
            })}
            onFisso={(quanti) => void fissaFinoAFine(i, quanti)}
            onSalvaSquadra={() => setSalvaSquadra(i)}
          />
        );
      })()}
      {nuovaPersona && giornata && (
        <NuovaPersonaVeloce aperto onChiudi={() => setNuovaPersona(false)} persone={persone} interventi={visibili}
          onMetti={(id, interventoId) => { if (interventoId) cambia((g) => sposta(g, { tipo: "persona", id }, null, interventoId)); }} />
      )}
      {salvaSquadra && (
        <SalvaComeSquadra intervento={salvaSquadra} personaDi={personaDi} squadraDellaPersona={squadraDellaPersona} onChiudi={() => setSalvaSquadra(null)} />
      )}
      {giornata && (
        <>
          {richiestaCondivisione && giornataCondivisione && !fontiInCaricamento && <FoglioStampa azienda={(auth.effectiveCompany as { name?: string | null } | null)?.name ?? ""} giornata={giornataCondivisione} titolo={etichettaGiorno(giorno)} personaDi={risorseCondivisione.personaDi} mezzoDi={risorseCondivisione.mezzoDi} coseDaFare={coseDaFare} avvisoFonti={avvisoFonti} />}
          {riempi && (
            <RiempiBuchi aperto onChiudi={() => setRiempi(null)} suggerimenti={riempi} giornata={giornata} personaDi={personaDi}
              onApplica={(sc) => {
                cambia((g) => sc.reduce((acc, x) => sposta(acc, { tipo: "persona", id: x.personaId }, null, x.interventoId), g));
                toast.success(`${sc.length} ${sc.length === 1 ? "persona messa" : "persone messe"}`, { description: "Ctrl+Z per tornare indietro." });
              }} />
          )}
          {richiestaCondivisione && giornataCondivisione && !fontiInCaricamento && (condivisione?.modo === "messaggi"
            ? <MessaggiSenzaApp key={scopeCondivisione} aperto tutti soloTesto onChiudi={() => setCondivisione(null)} giornata={giornataCondivisione} personaDi={risorseCondivisione.personaDi} mezzoDi={risorseCondivisione.mezzoDi} giornoTesto={etichettaGiorno(giorno)} coseDaFare={coseDaFare} avvisoFonti={avvisoFonti} />
            : <RiepilogoGiornata squadre={squadre} key={scopeCondivisione} aperto schedaIniziale={schedaRiepilogo} companyId={companyId} puoInviare={modificabile} onChiudi={() => { setCondivisione(null); setSchedaRiepilogo("anteprima"); }} giornata={giornataCondivisione} titolo={etichettaGiorno(giorno)} {...risorseCondivisione} coseDaFare={coseDaFare} avvisoFonti={avvisoFonti} onStampa={() => window.print()} onMessaggi={() => setCondivisione({ scope: scopeCondivisione, modo: "messaggi" })} />)}
          {richiestaCondivisione && (!giornataCondivisione || fontiInCaricamento) && <Dialog open onOpenChange={v => { if (!v) setCondivisione(null); }}><DialogContent><DialogHeader><DialogTitle>Riepilogo della giornata</DialogTitle><DialogDescription>{snapshotCondivisione?.caricamento || fontiInCaricamento ? "Verifico il programma e le fonti autorizzate…" : "Il programma non è verificato oppure è cambiato. Chiudi, salva o ricarica la giornata e riprova."}</DialogDescription></DialogHeader><Button variant="outline" onClick={() => setCondivisione(null)}>Chiudi</Button></DialogContent></Dialog>}
          {portaDomani && (
            <PortaADomani aperto onChiudi={() => setPortaDomani(false)} giornata={giornata} prossimo={prossimi[0]} domani={domaniR}
              onConferma={(lista, dopo) => void portaAlGiornoDopo(lista, dopo)} />
          )}
        </>
      )}
      {importa && config && giornata && modificabile && <Suspense fallback={<p>Carico le giornate…</p>}>
        <ImportaGiornata key={pickerScope+giorno} ambito={pickerScope} attuale={giornata} versione={dati.server?.versione??0} assenti={assenti} leggi={dati.leggiGiorno} verifica={dati.verificaAltriGiorni} applica={g=>cambia(()=>g)} nomeDi={nomePersona} chiudi={()=>apriImporta(false)}/>
      </Suspense>}
      {copiaSett && companyId && (
        <CopiaSettimana key={`copia-settimana-${lunediDi(giorno)}`} onChiudi={() => setCopiaSett(false)} giorno={giorno} attuale={giornata} leggiGiorno={dati.leggiGiorno}
          companyId={companyId} commessaDi={commessaDi} chiusure={chiusure} salva={copiaConEsclusi}
          onFatto={(esito) => { const n = esito.giornate.length; toast.success(`Settimana copiata: ${n} ${n === 1 ? "giorno" : "giorni"}`, { description: "Controlla gli orari giorno per giorno prima di pubblicare.", action: { label: "Vai", onClick: () => setGiorno(esito.giornate[0].giorno) } }); }} />
      )}
      {giornata && companyId && (
        <RipetiGiorni key={giorno} aperto={ripeti} onChiudi={() => setRipeti(false)} giornata={giornata} companyId={companyId} nelDatabase={dati.nelDatabase} salva={copiaConEsclusi}
          lavorativo={lavorativo} chiusure={chiusure} onFatto={(esito) => { const n = esito.giornate.length; toast.success(`Giornata copiata su ${n} ${n === 1 ? "giorno" : "giorni"}`, { description: "Le trovi andando avanti coi giorni: lì si ritoccano." }); }} />
      )}
      {chiRestaFuori}
      {percorsoAperto && modificabile && <ProgrammaLavoro key={pickerScope} dati={dati} giorno={giorno} ambito={`${companyId ?? ""}:${user?.id ?? ""}`} lavorativo={lavorativo}
        onGiorno={apriGiorno} onSalva={salvaDalTelefono} onChiudi={chiudiPercorso} />}
      {(() => {
        const i = giornoTelefono && cambiaTelefono && !percorsoAperto ? giornata?.interventi.find((x) => x.id === cambiaTelefono.id) : undefined;
        return i && giornata && <CambiaLavoro key={`${i.id}:${cambiaTelefono!.cosa}`} i={i} cosa={cambiaTelefono!.cosa!} giornata={giornata} persone={persone} squadre={squadre} mezzi={mezzi}
          onChiudi={paginaLavoro.chiudi} onSalva={(f) => { cambia(f); avvisaTelefono(tr("Salvato"), i.titolo); }} />;
      })()}

      <DragOverlay dropAnimation={null}>
        {trascinato?.kind === "carta" ? (
          <div className="max-w-xs rounded-xl bg-white px-3 py-2 text-sm font-semibold text-slate-900 shadow-xl ring-2 ring-orange-400">
            {giornata?.interventi.find((x) => x.id === trascinato.id)?.titolo ?? "Cantiere"}
            <span className="block text-xs font-normal text-slate-500">Lascialo su un giorno a sinistra</span>
          </div>
        ) : trascinato && trascinato.kind !== "blocco" ? (
          <div className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 shadow-lg ring-1 ring-orange-300">
            {nomeDi(trascinato, personaDi, mezzoDi, squadraDi)}
            {trascinato.kind === "squadra" && <span className="ml-1 font-normal text-slate-500">· tutta la squadra</span>}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function nomeDi(d: Trascinato, personaDi: Map<string, PersonaGiorno>, mezzoDi: Map<string, MezzoGiorno>, squadraDi: Map<string, SquadraGiorno>) {
  if (d.kind === "persona") {
    const p = personaDi.get(d.id);
    return p ? `${p.nome} ${p.cognome}`.trim() : "Persona";
  }
  if (d.kind === "mezzo") return mezzoDi.get(d.id)?.nome ?? "Mezzo";
  if (d.kind === "esterno") return "Subappaltatore";
  if (d.kind === "blocco" || d.kind === "carta") return "";
  if (d.kind === "gruppo" && d.completa) return "Squadra, mezzi e orari";
  if (d.kind === "gruppo") return `${squadraDi.get(d.id)?.nome ?? "Squadra"} · ${d.persone.length} ${d.persone.length === 1 ? "persona" : "persone"}`;
  return squadraDi.get(d.id)?.nome ?? "Squadra";
}

// ── Dove sta la giornata: browser o database, salvata, pubblicata ──────────

/** «Riprova» in coda a una frase: si tocca bene col dito ma non alza la riga. */
const AZIONE_IN_RIGA = "-my-2 whitespace-nowrap py-2 font-semibold underline disabled:no-underline disabled:opacity-60";

type DatiStato = Pick<ReturnType<typeof useBozzaGiornata>, "caricamento" | "nelDatabase" | "salvataggio" | "erroreSalvataggio" | "server" | "erroreServer" | "giornata" | "daBozza" | "modificata" | "usciteNonLette" | "rilettura" | "ricarica" | "riprova" | "rileggi">;

/** Che cosa di quello che si vede non è ancora nel database: `null` se c'è tutto. */
function cosaManca(dati: Pick<DatiStato, "server" | "giornata" | "daBozza" | "modificata" | "usciteNonLette">) {
  const { server } = dati;
  const aSchermo = dati.giornata?.interventi.length ?? 0;
  // Preparata solo in parte («fisso fino a fine lavori», o una fonte ferma): il resto a schermo è la proposta.
  const conProposta = server?.completa === false && !dati.modificata && aSchermo > (server.interventi?.length ?? 0);
  const manca = server?.esiste === false ? `${aSchermo === 0 ? "Giornata vuota" : dati.daBozza ? "Bozza di questo browser" : "Proposta"}, non ancora salvata`
    : conProposta ? "Preparata in parte: il resto è una proposta, non ancora salvata"
    : server?.completa === false && dati.usciteNonLette ? "Salvata, ma incompleta: mancano sopralluoghi o assistenze"
    : null;
  return { manca, conProposta };
}

/**
 * Dice «Giornata salvata» solo quando il database ha tutto quello che si vede. Fino al 24/12/2026 lo diceva anche
 * di una proposta mai salvata, e di una giornata completata a schermo con lavori che il database non aveva.
 */
export function StatoGiornata({ breve = false, dati, onTieniLaMia }: {
  /** Accanto al titolo: due parole, il resto nel suggerimento. */
  breve?: boolean;
  dati: DatiStato;
  onTieniLaMia?: () => void;
}) {
  const { server, salvataggio, erroreSalvataggio, nelDatabase } = dati;
  if (dati.caricamento) return <p className="px-1 text-[11px] text-slate-400">Leggo la giornata…</p>;
  if (dati.erroreServer && salvataggio !== "conflitto") {
    return (
      <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-800 ring-1 ring-rose-200">
        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0">
          Non riesco a leggere la giornata salvata: quello che prepari resta in questo browser e lo mando appena il database risponde.{" "}
          <button type="button" disabled={dati.rilettura} onClick={() => void dati.rileggi()} className={AZIONE_IN_RIGA}>{dati.rilettura ? "Riprovo…" : "Riprova"}</button>
        </span>
      </p>
    );
  }
  if (!nelDatabase && salvataggio !== "conflitto") {
    return (
      <p className="flex items-center gap-1.5 px-1 text-[11px] text-slate-400">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" aria-hidden="true" />
        Per ora la giornata resta in questo browser: il salvataggio condiviso e «Pubblica» si attivano con la migrazione.
      </p>
    );
  }
  const { manca, conProposta } = cosaManca(dati);
  const ora = server?.pubblicata_at ? new Date(server.pubblicata_at).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
  if (breve) {
    const pubblicata = server?.stato === "pubblicata", daSalvare = manca && salvataggio !== "in_corso";
    return (
      <p className={cn("flex items-center gap-1.5 whitespace-nowrap text-xs", daSalvare ? "text-orange-700 dark:text-orange-300" : "text-slate-500")} title={manca ?? (pubblicata ? "Gli operai la vedono nell'app" : "Salvata per tutto l'ufficio")}>
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", salvataggio === "in_corso" ? "animate-pulse bg-orange-400" : manca ? "bg-orange-400" : "bg-emerald-500")} aria-hidden="true" />
        {salvataggio === "in_corso" ? "Salvo…" : manca ?? (pubblicata ? `Pubblicata${ora ? ` il ${ora}` : ""}` : "Giornata salvata")}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px]">
      {salvataggio === "conflitto" ? (
        <span className="inline-flex flex-wrap items-center gap-x-1.5 text-rose-700">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />Qualcun altro ha cambiato questa giornata.
          <button type="button" onClick={() => void dati.ricarica()} className="font-semibold underline">Ricarica la sua versione</button>
          {onTieniLaMia && <button type="button" onClick={() => { if (window.confirm("Salvo la tua versione sopra la sua: le modifiche dell'altra persona su questa giornata si perdono. Procedo?")) onTieniLaMia(); }} className="font-semibold underline">Tieni la mia</button>}
        </span>
      ) : salvataggio === "errore" ? (
        <span role="alert" className="min-w-0 text-rose-700">
          <span>{erroreSalvataggio ? testoSalvataggio(erroreSalvataggio) : "Modifiche non ancora salvate, rimaste in questo browser."}</span>{" "}
          {(!erroreSalvataggio || riprovabile(erroreSalvataggio)) && <button type="button" onClick={() => void dati.riprova()} className={AZIONE_IN_RIGA}>{erroreSalvataggio ? "Riprova ora" : "Salva ora"}</button>}
        </span>
      ) : (
        <span className={cn("inline-flex items-center gap-1.5", manca && salvataggio !== "in_corso" ? "text-orange-700" : "text-slate-500")}>
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", salvataggio === "in_corso" ? "animate-pulse bg-orange-400" : manca ? "bg-orange-400" : "bg-emerald-500")} aria-hidden="true" />
          {salvataggio === "in_corso" ? "Salvo…" : manca ?? <span>Giornata salvata<span className="max-sm:hidden"> per tutto l'ufficio</span></span>}
        </span>
      )}
      {server?.stato === "pubblicata" && (
        server.modificata_dopo
          ? <span className="font-medium text-orange-700">Cambiata dopo la pubblicazione: nell'app gli operai vedono ancora quella{ora ? ` del ${ora}` : " pubblicata"}. Ripubblica per aggiornarla.</span>
          : <span className="text-emerald-700">Pubblicata{ora ? ` il ${ora}` : ""}{conProposta ? ": gli operai vedono solo la parte salvata" : <span className="max-sm:hidden">: gli operai la vedono nell'app</span>}</span>
      )}
    </div>
  );
}

// ── Elenco delle risorse (colonna di sinistra) ─────────────────────────────

export function Elenco({ interventi, modificabile, persone, squadre, mezzi, quanti, squadraDellaPersona, scelto, onScegli, trascinando, senzaDocumenti, esterni, onNuovaPersona }: {
  interventi?:Intervento[];
  modificabile: boolean;
  persone: PersonaGiorno[];
  squadre: SquadraGiorno[];
  mezzi: MezzoGiorno[];
  quanti: { persone: Map<string, number>; mezzi: Map<string, number> };
  squadraDellaPersona: Map<string, SquadraGiorno>;
  scelto: Trascinato | null;
  onScegli: (d: Trascinato) => void;
  trascinando: boolean;
  senzaDocumenti: Set<string>;
  esterni: EsternoGiorno[];
  /** «Persona non in elenco»: c'è solo per chi può creare operai. */
  onNuovaPersona?: () => void;
}) {
  const [mostraAttrezzi, setMostraAttrezzi] = useState(false);
  const [cerca, setCerca] = useState("");
  const turni=useMemo(()=>impegniPerRisorsa(interventi??[],"persone"),[interventi]);
  const veicoli=useMemo(()=>impegniPerRisorsa(interventi??[],"mezzi"),[interventi]);
  const [da,dalle]=useState("08:00");
  const [a,alle]=useState("12:00");
  const [fascia,filtra]=useState(false);
  const [soloLiberi, setSoloLiberi] = useState(false);
  const [mostraAltri, setMostraAltri] = useState(false);
  const [categoria, setCategoria] = useState<"persone" | "mezzi">("persone");
  const q = cerca.trim().toLowerCase();
  const vediPersone = !!q || categoria === "persone";
  const vediMezzi = !!q || categoria === "mezzi";
  const corrisponde = (t: string) => !q || t.toLowerCase().includes(q);
  const èScelto = (kind: string, id: string) => scelto?.kind === kind && scelto.id === id && scelto.da === null;

  const visibile = (p: PersonaGiorno) =>
    !p.assenza && (!fascia||liberaTra(turni.get(p.id),da,a)) && corrisponde(`${p.nome} ${p.cognome} ${p.mansione ?? ""} ${p.abilitazioni?.map(k=>ABILITAZIONI.find(x=>x.chiave===k)?.nome??k).join(" ")??""} ${squadraDellaPersona.get(p.id)?.nome ?? ""}`) && (!soloLiberi || !quanti.persone.get(p.id));
  const presenti = persone.filter(visibile);
  const conSquadra = new Map<string, PersonaGiorno[]>();
  const senzaSquadra: PersonaGiorno[] = [];
  const tecnici: PersonaGiorno[] = [];
  const altri: PersonaGiorno[] = [];
  for (const p of presenti) {
    const sq = squadraDellaPersona.get(p.id);
    if (sq && p.ruolo !== "altro") conSquadra.set(sq.id, [...(conSquadra.get(sq.id) ?? []), p]);
    else if (p.ruolo === "operaio") senzaSquadra.push(p);
    else if (p.ruolo === "tecnico") tecnici.push(p);
    else altri.push(p);
  }
  const assenti = persone.filter((p) => !fascia && p.assenza && p.ruolo !== "altro" && corrisponde(`${p.nome} ${p.cognome}`));
  const mezziTutti = mezzi.filter((m) => (!fascia||((!m.stato||m.stato==="in_servizio")&&liberaTra(veicoli.get(m.id),da,a))) && corrisponde(`${m.nome} ${m.targa ?? ""}`) && (!soloLiberi || !quanti.mezzi.get(m.id)));
  const mezziVisibili = mezziTutti.filter((m) => !m.attrezzatura);
  const attrezzi = mezziTutti.filter((m) => m.attrezzatura);
  const esterniVisibili = fascia?[]:esterni.filter((e) => corrisponde(e.nome));
  const altriAperti = mostraAltri || (!!q && altri.length > 0);
  const vuoto = conSquadra.size === 0 && senzaSquadra.length === 0 && tecnici.length === 0;

  const riga = (p: PersonaGiorno, inSquadra = false) => {
    const n = quanti.persone.get(p.id) ?? 0;
    const sq = squadraDellaPersona.get(p.id);
    const sotto = [inSquadra ? (sq?.responsabileId === p.id ? "Responsabile" : null) : sq?.nome, p.mansione].filter(Boolean).join(" · ");
    return (
      <li key={p.id}>
        <Trascinabile disabled={!modificabile} dato={{ kind: "persona", id: p.id, da: null }} scelto={èScelto("persona", p.id)} onScegli={() => onScegli({ kind: "persona", id: p.id, da: null })}
          className="flex min-h-10 items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-50">
          <Avatar p={p} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-[13px] font-medium leading-snug text-slate-800">
              <span className="truncate" title={`${p.nome} ${p.cognome}`}>{p.nome} {p.cognome}</span>
              {senzaDocumenti.has(p.id) && <ShieldAlert className="h-3 w-3 shrink-0 text-rose-500" aria-label="Documenti scaduti" />}
              {p.daCompletare && !senzaDocumenti.has(p.id) && <ShieldAlert className="h-3 w-3 shrink-0 text-orange-500" aria-label="Scheda da completare" />}
              {p.haApp === false && <Phone className="h-2.5 w-2.5 shrink-0 text-slate-300" aria-label="Senza app: avvisalo con un messaggio" />}
              {!!p.abilitazioni?.length && (
                <span title={p.abilitazioni.map((k) => ABILITAZIONI.find((a) => a.chiave === k)?.nome ?? k).join(", ")}>
                  <Award className="h-2.5 w-2.5 shrink-0 text-sky-600" aria-label="Abilitazioni" />
                </span>
              )}
            </span>
            {n>0 && turni.has(p.id) && <span className="block truncate text-[11px] leading-tight text-blue-700">{etichettaTurno(turni.get(p.id))}</span>}
            {sotto && <span className="block truncate text-[11px] leading-tight text-slate-500">{sotto}</span>}
          </span>
          {" "}<span className={cn("shrink-0 text-[11px] font-medium tabular-nums", n ? "rounded-md bg-blue-50 px-1.5 py-0.5 text-blue-800" : "text-emerald-700 dark:text-emerald-300")} title="Assegnazioni nel piano, non disponibilità verificata">{n ? n + (n === 1 ? " intervento" : " interventi") : "Da assegnare"}</span>
        </Trascinabile>
      </li>
    );
  };

  return (
    <Zona id={ZONA_ELENCO} attiva={trascinando}
      className="h-fit max-h-64 overflow-y-auto bg-white py-2 md:max-h-[calc(100dvh-12rem)] md:pr-1">
      <div className="md:sticky md:top-0 z-10 bg-white pb-2 pt-2 -mt-2 border-b border-slate-100">
      <div className="mb-2 flex h-7 items-center justify-between gap-2"><h2 className="whitespace-nowrap text-sm font-semibold text-slate-900">Persone e mezzi</h2>
        {onNuovaPersona && <button type="button" onClick={onNuovaPersona} aria-label="Persona non in elenco" title="Persona non in elenco" className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs font-medium text-orange-700 hover:bg-orange-50 dark:text-orange-300 dark:hover:bg-orange-500/15"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Persona</button>}</div>
      <div className="mb-2"><p className="sr-only">{modificabile ? "Tocca una risorsa, poi scegli l’intervento." : "Risorse previste nella giornata."}</p></div>
      <div role="group" aria-label="Tipo di risorsa" className="mb-2 grid grid-cols-2 gap-0.5 rounded-lg bg-muted/50 p-0.5">
        {(["persone", "mezzi"] as const).map(tipo => <button key={tipo} type="button" aria-pressed={categoria === tipo} onClick={() => setCategoria(tipo)} className={cn("inline-flex h-8 items-center justify-center gap-1.5 rounded-md border px-2 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400", categoria === tipo ? "border-orange-100 bg-orange-50 font-semibold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white" : "border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10")}>
          {tipo === "persone" ? <Users className="h-4 w-4" aria-hidden="true" /> : <Truck className="h-4 w-4" aria-hidden="true" />}{tipo === "persone" ? "Persone" : "Mezzi"}
        </button>)}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <Input id="cerca-programmazione" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Nome, ruolo o mezzo…" className="h-9 min-h-0 pl-8 pr-8 text-sm" aria-label="Cerca persona, squadra o mezzo" />
        {cerca && <button type="button" className="absolute right-0 top-0 h-9 min-h-0 w-8 text-lg text-slate-500" aria-label="Cancella ricerca risorse" onClick={()=>{
          setCerca("");
          document.getElementById("cerca-programmazione")?.focus();
        }}>×</button>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
        <input type="checkbox" checked={soloLiberi} onChange={(e) => {setSoloLiberi(e.target.checked);filtra(false)}} className="h-3 w-3 accent-orange-500" />
        <span aria-hidden="true">Non assegnati</span><span className="sr-only">Non ancora assegnati</span>
      </label>
      {interventi && <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs text-slate-600"><input className="h-3 w-3 accent-orange-500" type="checkbox" checked={fascia} onChange={e=>{filtra(e.target.checked);setSoloLiberi(false)}}/>Liberi nella fascia</label>}
      </div>
      {interventi && <>
        {fascia&&<div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-orange-50 p-2 text-xs">
          <input type="time" aria-label="Liberi dalle" value={da} onChange={e=>dalle(e.target.value)} className="min-w-0 rounded border p-1"/>
          <input type="time" aria-label="Liberi fino alle" value={a} onChange={e=>alle(e.target.value)} className="min-w-0 rounded border p-1"/>
          <span className="col-span-2">{!da||!a||da>=a?"Controlla gli orari":"In base agli impegni in programma"}</span>
        </div>}
      </>}
      </div>
      {trascinando && <p className="mt-2 rounded-md bg-orange-50 px-2 py-1 text-center text-sm text-orange-700">Lascia qui per toglierlo dall'intervento</p>}

      {vediPersone && squadre.filter((s) => conSquadra.has(s.id)).map((s) => (
        <section key={s.id} className="mt-3 border-b border-slate-100 pb-2">
          <Trascinabile disabled={!modificabile||fascia||soloLiberi} dato={{ kind: "squadra", id: s.id, da: null }} scelto={èScelto("squadra", s.id)} onScegli={() => onScegli({ kind: "squadra", id: s.id, da: null })}
            className="flex min-h-10 items-center gap-1.5 rounded-t-lg px-2 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.colore || "#94A3B8" }} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{s.nome}</span>
            <span className="shrink-0 rounded bg-slate-100 px-1 text-[9px] font-medium text-slate-500" title="Trascina la testata per portare tutta la squadra">
              <Users className="mr-0.5 inline h-2.5 w-2.5" aria-hidden="true" />{fascia||soloLiberi?"visibili":"tutta"} · {conSquadra.get(s.id)!.length}
            </span>
          </Trascinabile>
          <ul className="space-y-0.5 px-0.5 pb-1">{conSquadra.get(s.id)!.map((p) => riga(p, true))}</ul>
        </section>
      ))}

      {vediPersone && senzaSquadra.length > 0 && (
        <Sezione titolo={`${conSquadra.size ? "Operai senza squadra" : "Operai"} · ${senzaSquadra.length}`} icona={<HardHat className="h-3.5 w-3.5" />}>
          <ul className="space-y-0.5">{senzaSquadra.map((p) => riga(p))}</ul>
        </Sezione>
      )}

      {vediPersone && tecnici.length > 0 && (
        <Sezione titolo={`Tecnici e sopralluoghi · ${tecnici.length}`} icona={<Ruler className="h-3.5 w-3.5" />}>
          <ul className="space-y-0.5">{tecnici.map((p) => riga(p))}</ul>
        </Sezione>
      )}

      {vediPersone && vuoto && !altri.length && !assenti.length && !esterniVisibili.length && (!q || !mezziTutti.length) && <p className="mt-3 px-1.5 text-sm text-slate-500">{q ? "Nessuna risorsa trovata." : soloLiberi ? "Nessuna persona da assegnare con questo filtro." : "Nessun operaio o tecnico: segna «Lavora in cantiere» nel Personale."}</p>}

      {vediPersone && altri.length > 0 && (
        <section className="mt-3">
          <button type="button" onClick={() => setMostraAltri((v) => !v)}
            className="flex w-full items-center gap-1.5 rounded-md px-0.5 py-0.5 text-sm font-semibold text-slate-400 hover:text-slate-600">
            <ChevronRight className={cn("h-3 w-3 transition-transform", altriAperti && "rotate-90")} aria-hidden="true" />
            Ufficio e senza mansione · {altri.length}
          </button>
          {altriAperti && <ul className="mt-1 space-y-0.5 opacity-80">{altri.map((p) => riga(p))}</ul>}
        </section>
      )}

      {vediMezzi && !mezziTutti.length && !q && <p className="mt-3 px-1.5 text-sm text-slate-500">{soloLiberi ? "Nessun mezzo da assegnare con questo filtro." : "Nessun mezzo o attrezzatura nell’elenco."}</p>}
      {vediMezzi && mezziVisibili.length > 0 && (
        <Sezione titolo={`Mezzi · ${mezziVisibili.length}`} icona={<Truck className="h-3.5 w-3.5" />}>
          <div className="space-y-1">
            {mezziVisibili.map((m) => {
              const n = quanti.mezzi.get(m.id) ?? 0;
              return (
                <Trascinabile disabled={!modificabile} key={m.id} dato={{ kind: "mezzo", id: m.id, da: null }} scelto={èScelto("mezzo", m.id)} onScegli={() => onScegli({ kind: "mezzo", id: m.id, da: null })}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  <Truck className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-words">{m.nome}{m.stato&&m.stato!=="in_servizio"?<span className="block text-xs text-red-700">Fuori servizio</span>:<span className="block text-xs text-blue-700">{etichettaTurno(veicoli.get(m.id))}</span>}{m.targa && <> <span className="block font-mono text-xs text-slate-500">{m.targa}</span></>}</span>
                  {" "}<span className="shrink-0 text-[11px] tabular-nums text-slate-500" title="Assegnazioni nel piano, non disponibilità verificata">{n} {n === 1 ? "intervento" : "interventi"}</span>
                </Trascinabile>
              );
            })}
          </div>
        </Sezione>
      )}

      {vediPersone && esterniVisibili.length > 0 && (
        <Sezione titolo={`Subappaltatori · ${esterniVisibili.length}`} icona={<Building2 className="h-3.5 w-3.5" />}>
          <div className="flex flex-wrap gap-1">
            {esterniVisibili.map((e) => (
              <Trascinabile disabled={!modificabile} key={e.id} dato={{ kind: "esterno", id: e.id, da: null }} scelto={èScelto("esterno", e.id)} onScegli={() => onScegli({ kind: "esterno", id: e.id, da: null })}
                className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: e.colore || "#0F766E" }} aria-hidden="true" />
                <span className="truncate">{e.nome}</span>
              </Trascinabile>
            ))}
          </div>
        </Sezione>
      )}

      {vediMezzi && attrezzi.length > 0 && (
        <section className="mt-3">
          <button type="button" onClick={() => setMostraAttrezzi((v) => !v)} className="flex w-full items-center gap-1.5 px-0.5 py-0.5 text-sm font-semibold text-slate-500 hover:text-slate-700">
            <ChevronRight className={cn("h-3 w-3 transition-transform", (mostraAttrezzi || q) && "rotate-90")} aria-hidden="true" />
            <Package className="h-3.5 w-3.5" aria-hidden="true" /> Attrezzature · {attrezzi.length}
          </button>
          {(mostraAttrezzi || !!q) && (
            <div className="mt-1 flex flex-wrap gap-1">
              {attrezzi.map((m) => (
                <Trascinabile disabled={!modificabile} key={m.id} dato={{ kind: "mezzo", id: m.id, da: null }} scelto={èScelto("mezzo", m.id)} onScegli={() => onScegli({ kind: "mezzo", id: m.id, da: null })}
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  <Package className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="break-words">{m.nome}</span>
                </Trascinabile>
              ))}
            </div>
          )}
        </section>
      )}

      {vediPersone && assenti.length > 0 && (
        <Sezione titolo={`Assenti · ${assenti.length}`}>
          <ul className="space-y-0.5">
            {assenti.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-1.5 py-0.5 opacity-60">
                <Avatar p={p} piccolo />
                <span className="truncate text-sm text-slate-600">{p.nome} {p.cognome}</span>
                <span className="ml-auto shrink-0 text-xs text-sky-700">{p.assenza}</span>
              </li>
            ))}
          </ul>
        </Sezione>
      )}
    </Zona>
  );
}

function Sezione({ titolo, icona, children }: { titolo: string; icona?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-3">
      <h3 className="mb-1 flex items-center gap-1.5 px-0.5 text-[11px] font-semibold text-slate-500">{icona}{titolo}</h3>
      {children}
    </section>
  );
}

// ── Ripeti la giornata nei prossimi giorni ─────────────────────────────────

const NESSUNA_CHIUSURA: ReadonlySet<string> = new Set();

/** Salva le copie: `null` se chi copia ha annullato davanti all'elenco di chi resta fuori. */
type SalvaCopie = (g: Giornata[], versioni: Record<string, number>) => Promise<EsitoCopia | null>;

export function RipetiGiorni({ aperto, onChiudi, giornata, companyId, nelDatabase, salva, lavorativo, chiusure = NESSUNA_CHIUSURA, onFatto }: {
  salva: SalvaCopie;
  aperto: boolean;
  onChiudi: () => void;
  giornata: Giornata;
  companyId: string;
  nelDatabase: boolean;
  /** I giorni di lavoro dell'azienda; senza, dal lunedì al venerdì. */
  lavorativo?: (giorno: string) => boolean;
  chiusure?: ReadonlySet<string>;
  onFatto: (esito: EsitoCopia) => void;
}) {
  const qc = useQueryClient();
  const giorni = giorniLavorativiDopo(giornata.giorno, 10, lavorativo);
  const feste = festeFra(giornata.giorno, giorni.at(-1) ?? giornata.giorno, chiusure);
  // Assistenze e sopralluoghi in agenda stanno in un giorno solo: si ripete il resto.
  const agenda = usciteCollegate(giornata);
  const daCopiare = giornata.interventi.length - agenda.length;
  const [inCorso, setInCorso] = useState(false);
  // «Già preparato» va chiesto al database, non alla bozza di questo browser:
  // altrimenti il giorno che ha preparato un collega risulta vuoto e si
  // sovrascrive senza che nessuno lo veda.
  const dalServer = useGiornatePreparate(companyId, aperto ? giorni : [], nelDatabase && aperto);
  // L'ultima risposta di ogni giorno resta mentre si rilegge (ogni minuto). Un giorno mai letto non si può scegliere.
  const [lette, ricorda] = useState<Record<string, { versione: number; pronta: boolean }>>({});
  const nuove = dalServer.filter((r) => !r.caricamento && !r.errore && (!lette[r.giorno] || lette[r.giorno].versione !== r.versione || lette[r.giorno].pronta !== !!r.giornata));
  if (nuove.length > 0) ricorda({ ...lette, ...Object.fromEntries(nuove.map((r) => [r.giorno, { versione: r.versione, pronta: !!r.giornata }])) });
  const inLettura = dalServer.some((r) => r.caricamento && !lette[r.giorno]);
  const nonLetti = dalServer.filter((r) => !r.caricamento && r.errore && !lette[r.giorno]).map((r) => r.giorno);
  const giaPronti = giorni.filter((g) => lette[g]?.pronta || !!leggiBozza(companyId, g));
  const liberi = (quali: string[]) => quali.filter((g) => !!lette[g] && !giaPronti.includes(g));
  // Finché non si tocca niente: i prossimi quattro, meno quelli già preparati.
  const [aMano, setAMano] = useState<Set<string> | null>(null);
  const scelti = aMano ?? new Set(inLettura ? [] : liberi(giorni.slice(0, 4)));
  const sovrascritti = [...scelti].filter((g) => giaPronti.includes(g));
  const etichetta = (g: string) => new Date(`${g}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const rileggi = (quali: string[]) => { for (const g of quali) void qc.invalidateQueries({ queryKey: ["programmazione", "preparata", companyId, g] }); };
  const conferma = () => {
    // Le assenze le sa il server, giorno per giorno: chi manca lo dice prima di scrivere, e si può proseguire senza.
    const copie = ripetiSuGiorni(giornata, [...scelti].sort());
    setInCorso(true);
    salva(copie, Object.fromEntries(copie.map((c) => [c.giorno, lette[c.giorno]?.versione ?? 0]))).then(
      (esito) => { setInCorso(false); if (!esito) return; setAMano(null); onFatto(esito); onChiudi(); },
      (e: unknown) => { setInCorso(false); rileggi(giorni); toast.error("Copia non riuscita", { description: messaggioErrore(e) }); },
    );
  };
  // Il primo venerdì di calendario, anche se è festa: altrimenti si finirebbe a quello di due settimane dopo.
  const venerdi = [1, 2, 3, 4, 5, 6, 7].map((n) => spostaGiorno(giornata.giorno, n)).find((g) => new Date(`${g}T12:00:00Z`).getUTCDay() === 5)!;
  const finoAVenerdi = giorni.filter((g) => g <= venerdi);
  const rapido = "rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200 disabled:opacity-50";
  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ripeti questa giornata</DialogTitle>
          <DialogDescription>Stessi interventi, persone, mezzi e orari sui giorni che scegli. Poi ogni giorno si ritocca da solo.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={inLettura || !finoAVenerdi.length} className={rapido} onClick={() => setAMano(new Set(liberi(finoAVenerdi)))}>Fino a venerdì</button>
          <button type="button" disabled={inLettura} className={rapido} onClick={() => setAMano(new Set(liberi(giorni.slice(0, 5))))}>Prossimi 5</button>
          <button type="button" disabled={inLettura} className={rapido} onClick={() => setAMano(new Set(liberi(giorni)))}>Prossimi 10</button>
          <button type="button" className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100" onClick={() => setAMano(new Set())}>Nessuno</button>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {giorni.map((g) => (
            <label key={g} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-xs ring-1", lette[g] ? "cursor-pointer" : "text-slate-400", scelti.has(g) ? "bg-orange-50 ring-orange-200" : "ring-slate-200 hover:bg-slate-50")}>
              <input type="checkbox" className="accent-orange-500" checked={scelti.has(g)} disabled={!lette[g]}
                onChange={(e) => { const n = new Set(scelti); if (e.target.checked) n.add(g); else n.delete(g); setAMano(n); }} />
              <span className="capitalize">{etichetta(g)}</span>
              {nonLetti.includes(g) ? <span className="ml-auto text-[10px] text-rose-700">non letto</span>
                : !lette[g] ? <span className="ml-auto text-[10px]">…</span>
                : giaPronti.includes(g) && <span className="ml-auto text-[10px] text-orange-700">già preparato</span>}
            </label>
          ))}
        </div>
        {(feste.length > 0 || agenda.length > 0) && (
          <p className="text-[11px] text-slate-500">
            {[feste.length > 0 && `Feste e chiusure saltate: ${feste.map(etichetta).join(", ")}.`,
              agenda.length > 0 && `${daCopiare ? "" : "Niente da copiare: "}${uscitaResta(agenda)}.`].filter(Boolean).join(" ")}
          </p>
        )}
        {nonLetti.length > 0 && (
          <p role="alert" className="rounded-md bg-rose-50 px-2 py-1.5 text-[11px] text-rose-800">
            <span>{nonLetti.length === 1 ? "Un giorno non si legge: potrebbe essere già preparato, quindi non si può scegliere." : `${nonLetti.length} giorni non si leggono: potrebbero essere già preparati, quindi non si possono scegliere.`}</span>{" "}
            <button type="button" className={AZIONE_IN_RIGA} onClick={() => rileggi(nonLetti)}>Riprova</button>
          </p>
        )}
        {sovrascritti.length > 0 && (
          <p className="rounded-md bg-orange-50 px-2 py-1.5 text-[11px] text-orange-800">
            {sovrascritti.length === 1 ? "Un giorno è già preparato e verrà sostituito." : `${sovrascritti.length} giorni sono già preparati e verranno sostituiti.`}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onChiudi}>Annulla</Button>
          <Button size="sm" disabled={scelti.size === 0 || !daCopiare || inLettura || inCorso} onClick={conferma}>
            {inCorso ? "Copio…" : inLettura ? "Leggo i giorni…" : `Copia su ${scelti.size} ${scelti.size === 1 ? "giorno" : "giorni"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Una giornata con la versione che aveva quando è stata letta. */
type GiornataLetta = Giornata & { versione?: number };

/** Copia la settimana del giorno aperto su una delle prossime: un giorno sull'altro, lunedì su lunedì. */
function CopiaSettimana({ onChiudi, giorno, attuale, leggiGiorno, companyId, commessaDi, chiusure, salva, onFatto }: {
  onChiudi: () => void;
  giorno: string;
  attuale: Giornata | null;
  leggiGiorno: (giorno: string) => Promise<GiornataLetta | null>;
  companyId: string;
  /** Le commesse del giorno aperto; quelle degli altri giorni si leggono qui. */
  commessaDi: Map<string, CommessaGiorno>;
  /** Feste e chiusure: su quei giorni non si copia niente. Il sabato sì, se quella settimana ci si è lavorato. */
  chiusure: ReadonlySet<string>;
  salva: SalvaCopie;
  onFatto: (esito: EsitoCopia) => void;
}) {
  const lunedi = lunediDi(giorno);
  const [settimane, setSettimane] = useState(1);
  const [sostituisci, setSostituisci] = useState(false);
  const [inCorso, setInCorso] = useState(false);
  const sorgenti = useMemo(() => Array.from({ length: 6 }, (_, k) => spostaGiorno(lunedi, k)), [lunedi]);
  const arrivi = useMemo(() => sorgenti.map((g) => spostaGiorno(g, 7 * settimane)), [sorgenti, settimane]);
  // Una lettura sola all'apertura: la settimana e le tre possibili di arrivo (18 giorni).
  const [letti, setLetti] = useState<Map<string, GiornataLetta | null> | null>(null);
  useEffect(() => {
    let vivo = true;
    const tutti = [0, 1, 2, 3].flatMap((n) => sorgenti.map((g) => spostaGiorno(g, 7 * n)));
    Promise.all(tutti.map(async (g) => [g, await leggiGiorno(g)] as const))
      .then((coppie) => { if (vivo) setLetti(new Map(coppie)); }, (e: unknown) => { if (vivo) { toast.error("Non riesco a leggere le giornate", { description: messaggioErrore(e) }); onChiudi(); } });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- si legge una volta per settimana aperta
  }, [sorgenti]);
  const daLeggere = useMemo(() => [...new Set(sorgenti.flatMap((g) => letti?.get(g)?.interventi ?? []).map((i) => i.orderId).filter((id): id is string => !!id && !commessaDi.has(id)))], [sorgenti, letti, commessaDi]);
  const altre = usePuntiCommesse(companyId, daLeggere);
  const caricamento = letti === null || altre.isLoading;
  /** Se una commessa non si riesce a leggere la si tiene: è il server che la rifiuta, e dice qual è. */
  const ancoraAperta = (orderId: string, g: string) => {
    const c = commessaDi.get(orderId) ?? altre.data?.get(orderId);
    return !c || (!c.chiusa && !(c.al && c.al < g));
  };
  // Il giorno aperto conta con le modifiche non ancora salvate.
  const giornate: Giornata[] = sorgenti.map((g) => g === attuale?.giorno ? attuale : letti?.get(g) ?? { giorno: g, interventi: [] });
  const giaPronti = new Set(arrivi.filter((g) => !chiusure.has(g) && (letti?.get(g)?.interventi.length ?? 0) > 0));
  const copie = copiaSettimana(giornate, settimane, { salta: new Set([...(sostituisci ? [] : giaPronti), ...arrivi.filter((g) => chiusure.has(g))]), ancoraAperta });
  const agenda = giornate.flatMap(usciteCollegate);
  const breve = (g: string) => new Date(`${g}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const conferma = () => {
    setInCorso(true);
    // Con la versione letta all'apertura: se intanto un collega ha cambiato uno di quei giorni non si copia niente.
    salva(copie, Object.fromEntries(copie.map((c) => [c.giorno, letti?.get(c.giorno)?.versione ?? 0]))).then((esito) => { setInCorso(false); if (!esito) return; onFatto(esito); onChiudi(); }, (e: unknown) => { setInCorso(false); toast.error("Copia non riuscita", { description: messaggioErrore(e) }); });
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Copia la settimana</DialogTitle>
          <DialogDescription>Interventi, persone, mezzi e orari da {breve(sorgenti[0])} a {breve(sorgenti[5])}, lunedì su lunedì. Si copiano i giorni salvati; le commesse chiuse o finite restano fuori.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Su quale settimana" className="flex gap-1.5">
          {[1, 2, 3].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={settimane === n} onClick={() => setSettimane(n)}
              className={cn("min-h-9 flex-1 rounded-md px-2 text-xs font-medium ring-1", settimane === n ? "bg-orange-50 text-orange-800 ring-orange-300" : "text-slate-600 ring-slate-200 hover:bg-slate-50")}>
              {n === 1 ? "Settimana dopo" : `Fra ${n} settimane`}
            </button>
          ))}
        </div>
        <ul aria-label="Giorni da copiare" className="divide-y rounded-md border text-xs">
          {sorgenti.map((g, k) => {
            const n = giornate[k].interventi.length;
            const arrivo = arrivi[k];
            const copia = copie.find((c) => c.giorno === arrivo);
            const inAgenda = usciteCollegate(giornate[k]).length;
            const finiti = n - inAgenda - (copia?.interventi.length ?? 0);
            const fuori = [finiti > 0 && `${finiti} ${finiti === 1 ? "finito" : "finiti"}`, inAgenda > 0 && `${inAgenda} in agenda`].filter(Boolean).join(" · ");
            const stato = n === 0 ? "non preparato" : chiusure.has(arrivo) ? "festa o chiusura, si salta" : giaPronti.has(arrivo) && !sostituisci ? "già preparato, resta com'è" : copia ? `${copia.interventi.length} ${copia.interventi.length === 1 ? "intervento" : "interventi"}${fuori ? ` · ${fuori}` : ""}${giaPronti.has(arrivo) ? " · sostituisce" : ""}` : `${fuori}, niente da copiare`;
            return (
              <li key={g} className="flex items-center gap-2 px-2.5 py-1.5">
                <span className="w-24 capitalize">{breve(g)}</span>
                <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span className="w-24 capitalize">{breve(arrivo)}</span>
                <span className={cn("ml-auto text-right", copia ? (giaPronti.has(arrivo) ? "text-orange-700" : "text-slate-700") : "text-slate-400")}>{caricamento ? "…" : stato}</span>
              </li>
            );
          })}
        </ul>
        {!caricamento && agenda.length > 0 && <p className="text-[11px] text-slate-500">{uscitaResta(agenda)}.</p>}
        {giaPronti.size > 0 && (
          <label className="flex items-center gap-2 rounded-md bg-orange-50 px-2.5 py-2 text-xs text-orange-900">
            <input type="checkbox" className="accent-orange-500" checked={sostituisci} onChange={(e) => setSostituisci(e.target.checked)} />
            Sostituisci {giaPronti.size === 1 ? "il giorno già preparato" : `i ${giaPronti.size} giorni già preparati`}
          </label>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onChiudi}>Annulla</Button>
          <Button size="sm" disabled={caricamento || inCorso || copie.length === 0} onClick={conferma}>
            {inCorso ? "Copio…" : copie.length === 0 ? "Niente da copiare" : `Copia ${copie.length} ${copie.length === 1 ? "giorno" : "giorni"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Nuovo intervento ───────────────────────────────────────────────────────

/** Com'è il cantiere nel giorno che si prepara: chiuso, finito, non ancora iniziato o a che giorno è. */
function StatoCantiereNelGiorno({ c, giorno }: { c: CommessaGiorno; giorno: string }) {
  const breve = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  if (c.chiusa) return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">Chiusa</span>;
  if (c.al && c.al < giorno) return <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-800" title="La data di fine lavori è già passata">Lavori finiti il {breve(c.al)}</span>;
  if (c.dal && c.dal > giorno) return <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800">Inizia il {breve(c.dal)}</span>;
  const g = giornoDelCantiere(giorno, c.dal ?? null, c.al ?? null);
  if (g && g.n > 0) return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">{testoGiornoCantiere(g)}</span>;
  return null;
}

function NuovoIntervento({ onCommessa, onLibero, merce = [], commessaDi, aperto: apertoEsterno, onAperto, giorno, puoCreareCommessa = false, onCommessaCreata, modificabile = true, triggerLabel = "Nuovo intervento", soloCantieri = false, tipoIniziale = "ricerca", presenti = [], persone = [], mezzi = [] }: {
  modificabile?: boolean;
  triggerLabel?: string;
  soloCantieri?: boolean;
  tipoIniziale?: "ricerca" | "libero";
  presenti?: Intervento[];
  persone?: PersonaGiorno[];
  mezzi?: MezzoGiorno[];
  onCommessa: (c: Parameters<typeof interventoDaCommessa>[0], scelte?: ScelteIntervento) => void;
  onLibero: (tipo: TipoIntervento, titolo: string, extra?: Partial<Intervento>) => void;
  merce?: MerceGiorno[];
  commessaDi?: Map<string, CommessaGiorno>;
  aperto?: boolean;
  onAperto?: (v: boolean) => void;
  /** Il giorno in preparazione: diventa l'inizio lavori della commessa creata qui. */
  giorno: string;
  /** Senza «Commesse → modifica» non si crea niente: la riga non compare. */
  puoCreareCommessa?: boolean;
  onCommessaCreata?: (c: CommessaGiorno, esito: EsitoCommessaVeloce, scelte?: ScelteIntervento) => void;
}) {
  const [ambitoPrecedente, setAmbitoPrecedente] = useState({ giorno, modificabile });
  const [apertoInterno, setApertoInterno] = useState(false);
  const aperto = apertoEsterno ?? apertoInterno;
  const setAperto = (v: boolean) => { setApertoInterno(v); onAperto?.(v); };
  const [testo, setTesto] = useState("");
  const [testoAttivita, setTestoAttivita] = useState("");
  const [statoRicerca, setStatoRicerca] = useState<"aperti" | "tutti">("aperti");
  const [soloRecenti, setSoloRecenti] = useState(false);
  const ambitoRicerca = JSON.stringify([testo, statoRicerca, soloRecenti, giorno, modificabile]);
  const [navigazioneRicerca, setNavigazioneRicerca] = useState({ ambito: ambitoRicerca, pagina: 0 });
  // Derive zero immediately: no request for an old page can accompany a new filter.
  const paginaRicerca = navigazioneRicerca.ambito === ambitoRicerca ? navigazioneRicerca.pagina : 0;
  if (navigazioneRicerca.ambito !== ambitoRicerca) setNavigazioneRicerca({ ambito: ambitoRicerca, pagina: 0 });
  const listaCantieri = useRef<HTMLUListElement | null>(null);
  const posizioneRisultati = useRef(0);
  useLayoutEffect(() => { posizioneRisultati.current = 0; }, [ambitoRicerca, paginaRicerca]);
  const titoloAttivitaId = useId();
  const [sezione, setSezione] = useState<"cantieri" | "attivita">("cantieri");
  const [modo, setModo] = useState<"ricerca" | "nuova" | "libero">(tipoIniziale);
  const [genere, setGenere] = useState<GenereLibero>("altro");
  type Preparazione = { intervento: Intervento } & (
    | { tipo: "commessa"; commessa: CommessaGiorno; creata?: EsitoCommessaVeloce }
    | { tipo: "libero"; genere: TipoIntervento; titolo: string; extra?: Partial<Intervento> }
  );
  const [preparazione, setPreparazione] = useState<Preparazione | null>(null);
  const contenutoPopover = useRef<HTMLDivElement | null>(null);
  const bottone = useRef<HTMLButtonElement | null>(null);
  // Da telefono il popover si apre sotto il bottone: appena aperto si porta il bottone in
  // cima, così il modulo ha tutto lo schermo invece di finire fuori. Si scorre DOPO
  // l'apertura: scorrere durante il clic spostava il bottone e il clic andava perso.
  useEffect(() => {
    const b = bottone.current;
    if (!aperto || !b || window.innerWidth >= 640) return;
    if (b.getBoundingClientRect().top > 120) b.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
  }, [aperto]);
  const apri = () => setAperto(true);
  const sceltaPrecedente = useRef<HTMLDivElement | null>(null);
  const titoloCatalogo = useRef<HTMLHeadingElement | null>(null);
  const ripristinaScelta = useRef(false);
  const preparazioneId = preparazione?.intervento.id;
  useLayoutEffect(() => {
    if (preparazioneId || !ripristinaScelta.current) return;
    ripristinaScelta.current = false;
    if (!aperto || !modificabile) return;
    const destinazione = modo === "libero" ? sceltaPrecedente.current?.querySelector<HTMLButtonElement>("button") : titoloCatalogo.current;
    if (destinazione?.isConnected) destinazione.focus({ preventScroll: true });
  }, [preparazioneId, modo, aperto, modificabile]);
  useLayoutEffect(() => { if (preparazioneId && contenutoPopover.current) contenutoPopover.current.scrollTop = 0; }, [preparazioneId]);
  const confermato = useRef(false);
  const [sessione, setSessione] = useState(0);
  const [aperturaPrecedente, setAperturaPrecedente] = useState(aperto);
  if (aperturaPrecedente !== aperto) { setAperturaPrecedente(aperto); setSessione(s => s + 1); }
  const attivo = useRef(true);
  useLayoutEffect(() => { attivo.current = true; return () => { attivo.current = false; }; }, []);
  const contesto = useRef({ giorno, modificabile, aperto, persone, mezzi, sessione, preparazioneId: preparazione?.intervento.id });
  useLayoutEffect(() => { contesto.current = { giorno, modificabile, aperto, persone, mezzi, sessione, preparazioneId: preparazione?.intervento.id }; });
  const preparaCommessa = (commessa: CommessaGiorno, creata?: EsitoCommessaVeloce) => {
    if (!attivo.current || !contesto.current.modificabile || !contesto.current.aperto || contesto.current.giorno !== giorno || contesto.current.sessione !== sessione) return;
    confermato.current = false;
    setModo("ricerca");
    setPreparazione({ tipo: "commessa", commessa, creata, intervento: interventoDaCommessa(commessa) });
  };
  const preparaLibero = (genere: TipoIntervento, titolo: string, extra?: Partial<Intervento>) => {
    if (!attivo.current || !contesto.current.modificabile || !contesto.current.aperto || contesto.current.giorno !== giorno || contesto.current.sessione !== sessione) return;
    confermato.current = false;
    setPreparazione({ tipo: "libero", genere, titolo, extra, intervento: {
      id: nuovoId(), tipo: genere, titolo, orderId: null, codice: null, indirizzo: null, faseId: null,
      inizio: null, fine: null, persone: [], mezzi: [], capoId: null, note: null, ...extra,
    } });
  };
  const ricercaAbilitata = modificabile && aperto && !preparazione && modo === "ricerca" && sezione === "cantieri";
  const ricerca = useCercaCommesse(testo, { enabled: ricercaAbilitata, pagina: paginaRicerca, stato: statoRicerca, recenti: soloRecenti });
  const ricercaInCaricamento = ricerca.isFetching || ricerca.isPending;
  const risultatiConfermati = ricercaAbilitata && !ricercaInCaricamento && !ricerca.error;
  const righeRicerca = risultatiConfermati ? ricerca.data ?? [] : [];
  useLayoutEffect(() => {
    if (risultatiConfermati && listaCantieri.current) listaCantieri.current.scrollTop = posizioneRisultati.current;
  }, [risultatiConfermati, ricerca.data, preparazioneId]);
  if (ambitoPrecedente.giorno !== giorno || ambitoPrecedente.modificabile !== modificabile) {
    setSessione(s => s + 1);
    setAmbitoPrecedente({ giorno, modificabile }); setApertoInterno(false); setTesto(""); setTestoAttivita(""); setStatoRicerca("aperti"); setSoloRecenti(false); setNavigazioneRicerca({ ambito: "", pagina: 0 }); setSezione("cantieri"); setModo(tipoIniziale); setPreparazione(null);
  }
  // Close controlled state after a committed day/readiness change; restored sources cannot reopen it.
  const ultimoAmbito = useRef({ giorno, modificabile });
  useEffect(() => {
    const precedente = ultimoAmbito.current;
    ultimoAmbito.current = { giorno, modificabile };
    if (precedente.giorno !== giorno || precedente.modificabile !== modificabile) onAperto?.(false);
  }, [giorno, modificabile, onAperto]);
  const daRitirare = merce.filter((m) => m.magazzino);
  const chiudi = () => { ripristinaScelta.current = false; contesto.current = { ...contesto.current, aperto: false, sessione: -1 }; setSessione(s => s + 1); confermato.current = true; setAperto(false); setTesto(""); setTestoAttivita(""); setStatoRicerca("aperti"); setSoloRecenti(false); setNavigazioneRicerca({ ambito: "", pagina: 0 }); setSezione("cantieri"); setModo(tipoIniziale); setPreparazione(null); };
  const libero = (tipo: TipoIntervento, predefinito: string, extra?: Partial<Intervento>) => {
    preparaLibero(tipo, testoAttivita.trim() || predefinito, extra);
  };
  const confermaPreparazione = (scelte: ScelteIntervento) => {
    const corrente = contesto.current;
    if (!attivo.current || !corrente.modificabile || !corrente.aperto || corrente.giorno !== giorno || corrente.sessione !== sessione || !preparazione || corrente.preparazioneId !== preparazione.intervento.id || confermato.current) return false;
    const personeValide = new Set(corrente.persone.filter(p => !p.assenza).map(p => p.id));
    const mezziValidi = new Set(corrente.mezzi.map(m => m.id));
    const oraValida = (ora: string | null) => ora === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(ora);
    if (scelte.momento != null && scelte.momento !== "prima" && scelte.momento !== "dopo" || !oraValida(scelte.inizio) || !oraValida(scelte.fine) || scelte.fine && (!scelte.inizio || scelte.fine <= scelte.inizio)
      || scelte.persone.some(id => !personeValide.has(id)) || scelte.mezzi.some(id => !mezziValidi.has(id))
      || scelte.capoId && !scelte.persone.includes(scelte.capoId)) {
      toast.error("Controlla orari e risorse prima di aggiungere l’intervento"); return false;
    }
    const verificate: ScelteIntervento = {
      inizio: scelte.inizio, fine: scelte.fine, momento: scelte.inizio ? null : scelte.momento,
      persone: [...new Set(scelte.persone)], mezzi: [...new Set(scelte.mezzi)], capoId: scelte.capoId,
    };
    if (preparazione.tipo === "commessa" && preparazione.creata && !onCommessaCreata) return false;
    confermato.current = true;
    try {
      if (preparazione.tipo === "commessa") {
        if (preparazione.creata) onCommessaCreata?.(preparazione.commessa, preparazione.creata, verificate);
        else onCommessa(preparazione.commessa, verificate);
      } else onLibero(preparazione.genere, preparazione.titolo, { ...preparazione.extra, ...verificate });
      chiudi();
      return true;
    } catch (error) { confermato.current = false; throw error; }
  };
  const apriLibero = (g: GenereLibero) => { setGenere(g); setModo("libero"); };
  return (
    <Popover open={modificabile && aperto} onOpenChange={v => { if (!modificabile) return; if (v) apri(); else chiudi(); }}>
      <PopoverTrigger asChild>
        <Button ref={bottone} disabled={!modificabile} variant="outline" size="sm" className={cn("h-8 scroll-mt-20 gap-1.5 px-2.5 text-xs font-semibold", (soloCantieri || triggerLabel === "Aggiungi alla giornata") && "border-orange-200 bg-orange-50 text-orange-800 hover:border-orange-300 hover:bg-orange-100")} title={triggerLabel === "Nuovo intervento" ? "Nuovo intervento (N)" : triggerLabel} aria-label={triggerLabel}>{soloCantieri ? <Building2 className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}{triggerLabel === "Aggiungi alla giornata" ? <span>Aggiungi<span className="max-[1399px]:hidden"> alla giornata</span></span> : triggerLabel}</Button>
      </PopoverTrigger>
      {/* Su uno schermo basso il modulo è più alto del popover: senza lo
          scorrimento il pulsante finisce fuori e non si riesce a premerlo. */}
      <PopoverContent ref={contenutoPopover} align="end" collisionPadding={8} className="max-h-[var(--radix-popover-content-available-height)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto p-3">
        {preparazione && <>
          {preparazione.tipo === "commessa" && preparazione.creata && <p role="status" className="mb-3 rounded-lg bg-orange-50 p-3 text-sm text-orange-900">Cantiere creato. Ora prepara l’intervento. Tornare indietro o chiudere non elimina la commessa creata.</p>}
          <PreparaIntervento key={preparazione.intervento.id} intervento={preparazione.intervento} giorno={giorno} persone={persone} mezzi={mezzi} presenti={presenti} onConferma={confermaPreparazione} onIndietro={() => { ripristinaScelta.current = true; setPreparazione(null); }} />
        </>}
        <div ref={sceltaPrecedente} hidden={!!preparazione}>
        {modo === "libero" ? (
          <NuovoInterventoLibero
            genere={genere}
            submitLabel="Continua"
            testo={testoAttivita}
            onIndietro={() => setModo("ricerca")}
            onAggiungi={preparaLibero}
          />
        ) : modo === "nuova" ? (
          <NuovaCommessaVeloce
            testo={testo}
            submitLabel="Crea cantiere e continua"
            giorno={giorno}
            onIndietro={() => setModo("ricerca")}
            onFatto={(c, esito) => preparaCommessa(c, esito)}
          />
        ) : (
        <>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div><h3 ref={titoloCatalogo} tabIndex={-1} className="text-base font-semibold text-slate-900 focus:outline-none">{soloCantieri ? "Scegli un cantiere" : "Aggiungi alla giornata"}</h3><p className="mt-0.5 text-xs text-slate-500">{new Date(`${giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</p></div>
          <button type="button" aria-label="Chiudi aggiunta alla giornata" onClick={chiudi} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        {!soloCantieri && <div role="group" aria-label="Cosa aggiungere" className="mb-3 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
          <button type="button" aria-pressed={sezione === "cantieri"} onClick={() => setSezione("cantieri")} className={cn("flex min-h-9 items-center justify-center gap-2 rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400", sezione === "cantieri" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}><Building2 className="h-4 w-4" aria-hidden="true" />Cantieri</button>
          <button type="button" aria-pressed={sezione === "attivita"} onClick={() => setSezione("attivita")} className={cn("flex min-h-9 items-center justify-center gap-2 rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400", sezione === "attivita" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}><ClipboardList className="h-4 w-4" aria-hidden="true" />Altre attività</button>
        </div>}
        {(soloCantieri || sezione === "cantieri") ? <>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" aria-hidden="true" /><Input autoFocus aria-label="Cerca cantiere da programmare" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Cantiere, cliente, codice o indirizzo…" className="min-h-10 pl-9 text-sm" /></div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="min-w-0 space-y-1 text-xs font-medium text-slate-600"><span>Stato</span><select aria-label="Stato dei cantieri" value={statoRicerca} onChange={e => setStatoRicerca(e.target.value as "aperti" | "tutti")} className="min-h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"><option value="aperti">Cantieri aperti</option><option value="tutti">Tutti i cantieri</option></select></label>
          <label className="min-w-0 space-y-1 text-xs font-medium text-slate-600"><span>Periodo di creazione</span><select aria-label="Periodo di creazione dei cantieri" value={soloRecenti ? "recenti" : "tutti"} onChange={e => setSoloRecenti(e.target.value === "recenti")} className="min-h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"><option value="tutti">Qualsiasi data</option><option value="recenti">Creati negli ultimi 30 giorni</option></select></label>
        </div>
        <p className="mt-3 px-1 text-xs font-medium text-slate-500">{testo.trim() ? "Risultati della ricerca" : statoRicerca === "aperti" ? "Cantieri aperti" : "Tutti i cantieri"}<span className="font-normal"> · più recenti prima</span></p>
        <ul ref={listaCantieri} aria-label="Risultati cantieri" onScroll={e => { if (risultatiConfermati) posizioneRisultati.current = e.currentTarget.scrollTop; }} className="my-1 max-h-64 divide-y divide-slate-100 overflow-y-auto">
          {righeRicerca.map((c) => {
            const giaPresente = presenti.some(i => i.orderId === c.id);
            return <li key={c.id}>
              <button type="button" aria-label={`${c.cliente || c.descrizione || c.codice} · ${c.codice ?? ""} · ${giaPresente ? "Già presente · aggiungi un altro intervento" : "Aggiungi alla giornata"}`} onClick={() => { posizioneRisultati.current = listaCantieri.current?.scrollTop ?? 0; preparaCommessa(c); }}
                className="flex min-h-16 w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5"><span className="break-words text-sm font-semibold text-slate-900">{c.cliente || c.descrizione || c.codice}</span><StatoCantiereNelGiorno c={c} giorno={giorno} /></span>
                  {c.cliente && c.descrizione && <span className="mt-0.5 block break-words text-xs text-slate-700">{c.descrizione}</span>}
                  <span className="mt-0.5 block break-words text-xs text-slate-500">{[c.codice, c.indirizzo].filter(Boolean).join(" · ")}{c.avanzamento ? ` · ${Math.round(c.avanzamento)}% fatto` : ""}</span>
                  {giaPresente && <span className="mt-1 inline-block text-xs font-medium text-orange-700">Già in giornata · altro intervento</span>}
                </span>
                <Plus className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
              </button>
            </li>;
          })}
          {ricercaInCaricamento && <li role="status" className="px-2 py-3 text-sm text-slate-500">Cerco i cantieri autorizzati…</li>}
          {ricerca.error && <li role="alert" className="px-2 py-3 text-sm text-rose-700">Non riesco a leggere i cantieri. Chiudi e riprova.</li>}
          {!ricercaInCaricamento && !ricerca.error && righeRicerca.length === 0 && <li role="status" className="px-2 py-4 text-sm text-slate-500">{testo.trim() ? "Nessuna commessa corrisponde alla ricerca." : "Nessuna commessa disponibile."}</li>}
        </ul>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <span role="status" aria-live="polite" aria-atomic="true" className="shrink-0 text-xs tabular-nums text-slate-500">Pagina {paginaRicerca + 1}</span>
          <div className="flex gap-1">
            <Button type="button" variant="ghost" size="sm" aria-label="Pagina precedente dei cantieri" disabled={!risultatiConfermati || paginaRicerca === 0} onClick={() => setNavigazioneRicerca({ ambito: ambitoRicerca, pagina: Math.max(0, paginaRicerca - 1) })} className="min-h-9 gap-1 px-2 text-xs"><ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />Precedente</Button>
            <Button type="button" variant="ghost" size="sm" aria-label="Pagina successiva dei cantieri" disabled={!risultatiConfermati || !ricerca.hasNext} onClick={() => setNavigazioneRicerca({ ambito: ambitoRicerca, pagina: paginaRicerca + 1 })} className="min-h-9 gap-1 px-2 text-xs">Successiva<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Button>
          </div>
        </div>
        {puoCreareCommessa && <button type="button" onClick={() => setModo("nuova")} className="mt-2 flex min-h-10 w-full items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-left text-sm font-medium text-orange-800 hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"><Plus className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{testo.trim() ? `Crea cantiere «${testo.trim()}»` : "Crea un nuovo cantiere"}</span></button>}
        </> : <>
        <label htmlFor={titoloAttivitaId} className="mb-1.5 block text-sm font-medium text-slate-700">Cosa devi fare?</label>
        <Input id={titoloAttivitaId} aria-label="Descrivi l’attività" value={testoAttivita} onChange={e => setTestoAttivita(e.target.value)} placeholder="Es. Ritiro materiali per il cantiere…" className="min-h-10 text-sm" />
        <ContatoreTesto testo={testoAttivita} max={MAX_TITOLO} />
        <p className="mt-3 text-xs font-medium text-slate-500">Scegli il tipo · orari e note nel passaggio successivo</p>
        {daRitirare.length > 0 && (
          <div className="mt-1.5 border-t border-slate-100 pt-1.5">
            <p className="px-1 text-xs font-medium text-orange-800">Ritiri pronti in magazzino</p>
            {daRitirare.map((m) => {
              const c = m.orderId ? commessaDi?.get(m.orderId) : undefined;
              return (
                <button key={m.id} type="button"
                  onClick={() => libero("commissione", "Ritiro merce", {
                    titolo: `Ritiro merce ${m.fornitore ?? m.numero}`, codice: m.numero, orderId: m.orderId, indirizzo: m.magazzinoIndirizzo ?? m.magazzino,
                    note: `In magazzino ${m.magazzino}${c ? `, poi al cantiere ${c.cliente ?? c.codice ?? ""}` : ""}`,
                  })}
                  className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">
                  <Package className="h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm text-slate-800">{m.fornitore ?? "Fornitore"} · {m.numero}</span>
                    <span className="block break-words text-xs text-slate-500">{m.magazzino}{c ? ` → ${c.cliente ?? c.codice}` : ""}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <Button variant="ghost" size="sm" className="min-h-11 h-auto justify-start gap-2 whitespace-normal rounded-lg border border-slate-200 px-2 py-2 text-left text-sm" onClick={() => apriLibero("ritiro")}>
            <Package className="h-4 w-4 shrink-0" /> Ritiro in magazzino
          </Button>
          <Button variant="ghost" size="sm" className="min-h-11 h-auto justify-start gap-2 whitespace-normal rounded-lg border border-slate-200 px-2 py-2 text-left text-sm" onClick={() => apriLibero("acquisto")}>
            <ShoppingCart className="h-4 w-4 shrink-0" /> Acquisto
          </Button>
          <Button variant="ghost" size="sm" className="min-h-11 h-auto justify-start gap-2 whitespace-normal rounded-lg border border-slate-200 px-2 py-2 text-left text-sm" onClick={() => apriLibero("assistenza")}>
            <Wrench className="h-4 w-4 shrink-0" /> Assistenza
          </Button>
          <Button variant="ghost" size="sm" className="min-h-11 h-auto justify-start gap-2 whitespace-normal rounded-lg border border-slate-200 px-2 py-2 text-left text-sm" onClick={() => apriLibero("sopralluogo")}>
            <MapPin className="h-4 w-4 shrink-0" /> Sopralluogo
          </Button>
          <Button variant="outline" size="sm" className="col-span-2 mt-1 min-h-10 justify-start gap-2 text-sm" onClick={() => apriLibero("altro")}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Attività libera
          </Button>
        </div>
        </>}
        </>
        )}
        </div>
      </PopoverContent>
    </Popover>
  );
}


function SquadreRecenti({company,g,visibili,persone,cambia,chiudi}:{chiudi:()=>void;company:string;g:Giornata;visibili:Intervento[];persone:PersonaGiorno[];cambia:(f:(g:Giornata)=>Giornata)=>void}) {
  const tr = useT();
  const giorni=useGiornatePreparate(company,Array.from({length:7},(_,k)=>spostaGiorno(g.giorno,-1-k)),true);
  const occupati=new Set(g.interventi.flatMap(i=>i.persone));
  const registro=new Map(persone.map(p=>[p.id,p]));
  const proposte=visibili.map(i=>{
    if(!i.orderId || i.persone.length || i.esterni?.length) return null;
    const giorno=giorni.find(d=>d.giornata?.interventi.some(x=>x.orderId===i.orderId && x.persone.length));
    const prima=giorno?.giornata?.interventi.find(x=>x.orderId===i.orderId && x.persone.length);
    if(!prima || !giorno) return null;
    const ids=prima.persone.filter(id=>registro.has(id)&&!registro.get(id)?.assenza&&!occupati.has(id));
    return <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
      <div><strong>{i.titolo}</strong> · {giorno.giorno.split("-").reverse().join("/")}
        <p>{prima.persone.map(id=>{
          const p=registro.get(id);
          return p?[p.nome,p.cognome,p.assenza || (occupati.has(id)?"(già assegnato)":"")].join(" ").trim():"Fuori elenco";
        }).join(", ")}</p>
      </div>
      <button type="button" className="rounded-md bg-orange-50 px-2.5 py-1.5 text-xs font-medium text-orange-800 disabled:text-slate-500" disabled={!ids.length}
        onClick={()=>cambia(v=>{
          if(v.giorno!==g.giorno || v.interventi.some(x=>x.persone.some(id=>ids.includes(id)))) return v;
          return {...v,interventi:v.interventi.map(x=>x.id===i.id&&x.orderId===i.orderId&&!x.persone.length&&!x.esterni?.length?
            {...x,persone:ids,capoId:prima.capoId&&ids.includes(prima.capoId)?prima.capoId:null}:x)};
        })}>Assegna disponibili · {ids.length}</button>
    </div>;
  }).filter(Boolean);
  return <section aria-label={tr("Squadre degli ultimi 7 giorni")} className="rounded-lg border bg-white px-3 text-sm text-slate-700">
    <div className="flex items-center justify-between gap-2 py-1"><h3 className="text-xs font-semibold">{tr("Squadre degli ultimi 7 giorni")}</h3><Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={chiudi}>{tr("Chiudi")}</Button></div>
    {giorni.some(d=>d.errore)?<p>Storico incompleto. Riprova riaprendo il pannello.</p>:giorni.some(d=>d.caricamento)?<p>Caricamento…</p>:proposte.length?proposte:<p className="pb-2">Nessuna squadra recente per queste commesse.</p>}
  </section>;
}
