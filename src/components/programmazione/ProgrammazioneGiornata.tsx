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
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import {
  AlertTriangle, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock, Copy, Crown, FileText, HardHat, LayoutGrid, Map as MapIcon, MapPin, MoreHorizontal, Plus,
  ShieldAlert, UserRound, Undo2, Redo2, Wand2, Printer, MessageCircle, Package, ShoppingCart, ArrowRight, Eye, CalendarClock,
  Columns3, Building2, Award, Phone, ClipboardList, KanbanSquare,
  RotateCcw, Ruler, Search, Send, Trash2, Truck, Users, Wrench, X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { oggiRoma } from "@/hooks/useOperai";
import { RiepilogoCommessa, RiepilogoFase } from "@/components/programmazione/RiepiloghiProgrammazione";
import {
  chiaveMeteo, conflittoDiVersione, leggiBozza, useBozzaGiornata, useGiornatePreparate, useCercaCommesse, useFasiCommesse, useFasiAssistenze, useMeteoPunti, usePuntiCommesse, type FaseGiorno, type GiornataServer, type StatoSalvataggio,
} from "@/hooks/useProgrammazioneGiornata";
import { weatherCodeToLabel, type WeatherDay } from "@/hooks/useWeatherForecast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import VistaPersone from "@/components/programmazione/VistaPersone";
import { NuovaCommessaVeloce } from "@/components/programmazione/NuovaCommessaVeloce";
import { DettaglioIntervento } from "@/components/programmazione/DettaglioIntervento";
import { NuovoInterventoLibero, type GenereLibero } from "@/components/programmazione/NuovoInterventoLibero";
import type { EsitoCommessaVeloce } from "@/lib/orders/commessaVeloce";
import { usePermissions } from "@/hooks/usePermissions";
import VistaGiorno from "@/components/programmazione/VistaGiorno";
import SalvaComeSquadra from "@/components/programmazione/SalvaComeSquadra";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import VistaSettimana from "@/components/programmazione/VistaSettimana";
import PreparaIntervento, { type ScelteIntervento } from "@/components/programmazione/PreparaIntervento";
import { FoglioStampa, MessaggiSenzaApp, PortaADomani, RiepilogoGiornata, RiempiBuchi } from "@/components/programmazione/DialoghiProgrammazione";
import { IconaMeteo } from "@/components/programmazione/IconaMeteo";
import { coloreIntervento, TONO_SERA } from "@/components/programmazione/aspetto";
import { ID_GRIGLIA, orarioDopoTrascinamento } from "@/lib/programmazione/calendarioGiorno";
import {
  aggiorna, aggiungiMinuti, aggiungiSquadra, aggiungiUsciteMancanti, fasiVisibiliPerIntervento, leggiOrario, avvisi as calcolaAvvisi, conteggi, copiaGiornata, documentiScaduti, esitoSera,
  giorniLavorativiDopo, ripetiSuGiorni, proponiRiempimento, capoMancante, spostaGruppo, unisciIntervento, ABILITAZIONI, type EsternoGiorno, type MerceGiorno,
  type Suggerimento, type EsitoSera, type Giornata, type Punto, interventoDaCommessa, nuovoId, sposta,
  commissioniAgganciate, giornoDelCantiere, type TipoIntervento, spostaGiorno, testoGiornoCantiere, togliIntervento, type Avviso, type CommessaGiorno, type Intervento, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno,
} from "@/lib/programmazione/giornata";

const VistaMappa = lazy(() => import("@/components/programmazione/VistaMappa"));
const ImpostazioniProgrammazione = lazy(() => import("@/components/programmazione/ImpostazioniProgrammazione").then(m => ({ default: m.ImpostazioniProgrammazione })));
const CruscottoProgrammazione = lazy(() => import("@/components/programmazione/CruscottoProgrammazione"));
const ProgrammazionePeriodo = lazy(() => import("@/components/programmazione/ProgrammazionePeriodo"));
const VistaCantieriAperti = lazy(() => import("@/components/programmazione/VistaCantieriAperti"));
import type { ComandoPeriodo } from "@/lib/programmazione/periodo";
import { preparaCantieri } from "@/lib/programmazione/preparaCantieri";
import { dataCivileValida } from "@/lib/programmazione/assegnazioni";
import { useProntezzaOperativa } from "@/hooks/useProntezzaOperativa";
import { ProntezzaPanel } from "@/components/operations/ProntezzaOperativa";
import { Avatar, Trascinabile, Zona, ZONA_ELENCO, ZONA_GIORNO, type Trascinato } from "@/components/programmazione/trascina";
import { BinarioGiorni, Lavagna, titoloGiorno } from "@/components/programmazione/VistaLavagna";

type Vista = "lavagna" | "cantieri" | "giorno" | "persone" | "settimana" | "mappa" | "tutti_cantieri" | "periodo" | "riepilogo";

function etichettaGiorno(giorno: string): string {
  const oggi = oggiRoma();
  const [y, m, d] = giorno.split("-").map(Number);
  const data = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  if (giorno === oggi) return `Oggi, ${data}`;
  if (giorno === spostaGiorno(oggi, 1)) return `Domani, ${data}`;
  if (giorno === spostaGiorno(oggi, -1)) return `Ieri, ${data}`;
  return data.charAt(0).toUpperCase() + data.slice(1);
}

export default function ProgrammazioneGiornata() {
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
  const dati = useBozzaGiornata(giorno);
  const qc = useQueryClient();
  const { giornata, cambia: cambiaNativa, persone, squadre, mezzi, caricamento, errore, companyId } = dati;
  const pickerScope = JSON.stringify([auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, companyId, permessi]);
  const modificabile = !!permessi.canEditOrders && !permessi.solaLettura && !permessi.isLoading && !permessi.loadError;
  const cambia = (f: (g: Giornata) => Giornata, opzioni?: { azzeraStoria?: boolean }) => { if (modificabile) cambiaNativa(f, opzioni); };
  const usciteMancanti = giornata && dati.daBozza ? dati.uscite.filter((u) => !giornata.interventi.some((i) => i.tipo === u.tipo && i.fonteId === u.id)) : [];

  const [trascinato, setTrascinato] = useState<Trascinato | null>(null);
  const [scelto, setScelto] = useState<Trascinato | null>(null);
  const alt = useRef(false);
  // Le scorciatoie leggono sempre le azioni dell'ultimo disegno.
  const tasti = useRef({ annulla: () => {}, rifai: () => {}, giorno: (_n: number) => {}, nuovo: () => {} });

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
        if (e.key === "/") { e.preventDefault(); document.getElementById("cerca-programmazione")?.focus(); return; }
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

  const personaDi = useMemo(() => new Map(persone.map((p) => [p.id, p])), [persone]);
  const commessaDi = useMemo(() => new Map(dati.commesse.map((c) => [c.id, c])), [dati.commesse]);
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
  const vista: Vista = (["lavagna", "cantieri", "giorno", "persone", "settimana", "mappa", "tutti_cantieri", "periodo", "riepilogo"] as string[]).includes(vistaRichiesta ?? "") ? vistaRichiesta as Vista : "lavagna";
  const setVista = (nuova: Vista) => setParametri(prima => { const p = new URLSearchParams(prima); p.set("vista_programmazione", nuova); return p; });
  const vistaDellaGiornata = ["lavagna", "cantieri", "giorno", "persone", "mappa"].includes(vista);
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

  const [periodoRiepilogo, setPeriodoRiepilogo] = useState<"settimana" | "mese">("settimana");
  const inizioSettimana = spostaGiorno(giorno, -((new Date(`${giorno}T12:00:00Z`).getUTCDay() + 6) % 7));
  const inizioRiepilogo = periodoRiepilogo === "mese" ? `${giorno.slice(0, 7)}-01` : inizioSettimana;
  const fineRiepilogo = periodoRiepilogo === "mese" ? new Date(Date.UTC(Number(giorno.slice(0, 4)), Number(giorno.slice(5, 7)), 0, 12)).toISOString().slice(0, 10) : spostaGiorno(inizioRiepilogo, 6);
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
  const scopeCondivisione = JSON.stringify([pickerScope, giorno, vista]);
  if (condivisione && condivisione.scope !== scopeCondivisione) setCondivisione(null);
  const richiestaCondivisione = condivisione?.scope === scopeCondivisione && vistaDellaGiornata;
  const snapshotCondivisione = useGiornatePreparate(companyId, richiestaCondivisione ? [giorno] : [], dati.nelDatabase)[0];
  const puoCondividere = giornataVerificabile && dati.nelDatabase && !!auth.user?.id && auth.effectiveCompany?.id === companyId;
  const giornataCondivisione = puoCondividere && !snapshotCondivisione?.caricamento && !snapshotCondivisione?.errore
    && snapshotCondivisione?.versione === dati.server?.versione ? snapshotCondivisione?.giornata : null;
  const [portaDomani, setPortaDomani] = useState(false);
  const [nuovoAperto, setNuovoAperto] = useState(false);
  const [ambitoPicker, setAmbitoPicker] = useState(pickerScope);
  if (ambitoPicker !== pickerScope) { setAmbitoPicker(pickerScope); setNuovoAperto(false); setScelto(null); }
  const [salvaSquadra, setSalvaSquadra] = useState<Intervento | null>(null);
  /** Quali interventi mostrare: tutti, solo quelli senza nessuno, solo quelli coperti. */
  const [copertura, setCopertura] = useState<"tutti" | "scoperti" | "coperti">("tutti");
  /** Su telefono l'elenco di chi c'è è chiuso: prima si vedono gli interventi da coprire. */
  const [elencoAperto, setElencoAperto] = useState(false);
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
  const setGiorno = (v: string | ((g: string) => string)) => {
    setScelto(null);
    setNuovoAperto(false);
    setRiempi(null);
    setCondivisione(null);
    setPortaDomani(false);
    setSalvaSquadra(null);
    setRipeti(false);
    setStaccati(new Set());
    setAppenaAggiunto(null);
    setGiornoGrezzo(v);
  };

  useEffect(() => {
    tasti.current = {
      annulla: () => { if (modificabile && ["cantieri", "giorno"].includes(vista)) dati.annulla(); },
      rifai: () => { if (modificabile && ["cantieri", "giorno"].includes(vista)) dati.rifai(); },
      giorno: (n: number) => setGiorno((g) => spostaGiorno(g, vista === "settimana" ? n * 7 : n)),
      nuovo: () => { if (modificabile && ["cantieri", "giorno"].includes(vista)) setNuovoAperto(true); },
    };
  });

  const fuoriCalendario = useMemo(() => [...new Set((giornata?.interventi ?? []).filter((i) => !i.punto && i.orderId && !commessaDi.has(i.orderId)).map((i) => i.orderId!))], [giornata, commessaDi]);
  const puntiExtra = usePuntiCommesse(companyId, fuoriCalendario).data;
  const puntoDi = useCallback((i: Intervento): Punto | null =>
    i.punto ?? (i.orderId ? commessaDi.get(i.orderId)?.punto ?? puntiExtra?.get(i.orderId) ?? null : null), [commessaDi, puntiExtra]);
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
  const elencoAvvisi = useMemo(() => (giornata ? calcolaAvvisi(giornata, assenti, senzaDocumenti, abilitazioniDi) : []), [giornata, assenti, senzaDocumenti, abilitazioniDi]);
  const esternoDi = useMemo(() => new Map(dati.esterni.map((e) => [e.id, e])), [dati.esterni]);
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
    : giorno === oggiR && !domaniPreparato.caricamento && !domaniPreparato.giornata ? "prepara"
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
    if (d.kind === "carta") {
      const verso = String(e.over.id);
      if (verso.startsWith(ZONA_GIORNO)) void spostaInGiorno(d.id, verso.slice(ZONA_GIORNO.length));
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
    const ieri = await dati.leggiGiorno(spostaGiorno(giorno, -1));
    if (!ieri || ieri.interventi.length === 0) { toast.info("Il giorno prima non è stato preparato."); return; }
    cambia(() => copiaGiornata(ieri, giorno, assenti));
    toast.success(`Copiati ${ieri.interventi.length} interventi dal giorno prima`);
  };
  const pubblica = async () => {
    if (!modificabile) return;
    if (dati.erroreServer) {
      toast.error("Non riesco a parlare col database", { description: dati.erroreServer.message, action: { label: "Riprova", onClick: () => void dati.ricarica() } });
      return;
    }
    if (!dati.nelDatabase) {
      toast.info("Il salvataggio nel database non è ancora attivo: per ora la giornata resta in questo browser.", { description: "Si attiva applicando la migrazione della programmazione." });
      return;
    }
    try {
      const r = await dati.pubblica();
      if (!r) return;
      const pezzi = [
        r.avvisati ? `${r.avvisati} ${r.avvisati === 1 ? "persona avvisata" : "persone avvisate"}` : "nessun cambio da avvisare",
        r.tolti ? `${r.tolti} ${r.tolti === 1 ? "tolta dal programma" : "tolte dal programma"}` : null,
        r.senza_app ? `${r.senza_app} senza app: avvisale tu` : null,
      ].filter(Boolean);
      toast.success("Giornata pubblicata", { description: pezzi.join(" · ") });
    } catch (e) {
      const err = e as { message?: string };
      const conflitto = conflittoDiVersione(e);
      toast.error(conflitto ? "Qualcun altro ha cambiato la giornata" : "Pubblicazione non riuscita", {
        description: conflitto ? "Ricarica per vedere le sue modifiche, poi pubblica di nuovo." : err.message,
        action: conflitto ? { label: "Ricarica", onClick: () => void dati.ricarica() } : undefined,
      });
    }
  };

  const allegatiDi = useMemo(() => commissioniAgganciate(giornata?.interventi ?? []), [giornata]);
  const agganciate = new Set([...allegatiDi.values()].flat().map((c) => c.id).filter((id) => !staccati.has(id)));
  const apri = (id: string) => { setVista("cantieri"); setStaccati((s) => new Set(s).add(id)); setAppenaAggiunto(id); };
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
      action: { label: "Apri la commessa", onClick: () => window.open(`/azienda/ordini/${esito.orderId}`, "_blank", "noopener") },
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
    const al = i.orderId ? commessaDi.get(i.orderId)?.al ?? null : null;
    if (quanti === "fine" && !al) {
      toast.info("Questa commessa non ha una data di fine lavori.", { description: "Mettila nella commessa, oppure scegli un numero di giorni." });
      return;
    }
    const giorni = quanti === "fine" ? giorniLavorativiDopo(giorno, 40).filter((d) => !!al && d <= al) : giorniLavorativiDopo(giorno, quanti);
    if (giorni.length === 0) { toast.info("La commessa finisce oggi: niente da ripetere."); return; }
    const ultimo = giorni[giorni.length - 1];
    const lunghe = new Set(assenti);
    const giornate: Giornata[] = [];
    for (const d of giorni) {
      const base = (await dati.leggiGiorno(d)) ?? { giorno: d, interventi: [], parziale: true };
      giornate.push({ ...unisciIntervento(base, i, lunghe), giorno: d, parziale: base.parziale });
    }
    try {
      await dati.salvaAltriGiorni(giornate);
      toast.success(`Fisso su ${giornate.length} giorni, fino al ${ultimo.slice(8, 10)}/${ultimo.slice(5, 7)}`, {
        description: "Negli altri giorni si somma a quello che c'è; chi è in ferie oggi è escluso. Ctrl+Z non lo toglie: si toglie giorno per giorno.",
        action: { label: "Vedi la settimana", onClick: () => setVista("settimana") },
      });
    } catch (e) {
      toast.error("Non riuscito", { description: (e as Error).message });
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
  const spostaInGiorno = async (id: string, verso: string) => {
    const i = giornata?.interventi.find((x) => x.id === id);
    if (!i || verso === giorno || !modificabile || !dataCivileValida(verso)) return;
    try {
      const prima = (await dati.leggiGiorno(verso)) ?? { giorno: verso, interventi: [], parziale: true };
      const dopo = { ...unisciIntervento(prima, i, new Set()), parziale: prima.parziale, giorno: verso };
      await dati.salvaAltriGiorni([dopo]);
      cambia((g) => togliIntervento(g, id), { azzeraStoria: true });
      toast.success(`${i.titolo} spostato a ${titoloGiorno(verso).toLowerCase()}`, {
        description: "Controlla lì che le persone non siano già impegnate. Per riportarlo, aprilo in quel giorno e trascinalo su questo.",
        action: { label: "Vai", onClick: () => setGiorno(verso) },
      });
    } catch (e) {
      toast.error("Spostamento non riuscito", { description: (e as Error).message });
    }
  };

  const portaAlGiornoDopo = async (lista: Intervento[]) => {
    const dopo = spostaGiorno(giorno, 1);
    let base = (await dati.leggiGiorno(dopo)) ?? { giorno: dopo, interventi: [], parziale: true };
    for (const i of lista) base = { ...unisciIntervento(base, i, new Set()), parziale: base.parziale };
    try {
      await dati.salvaAltriGiorni([{ ...base, giorno: dopo }]);
      toast.success(`${lista.length} ${lista.length === 1 ? "intervento portato" : "interventi portati"} al giorno dopo`, { action: { label: "Vai", onClick: () => setGiorno(dopo) } });
    } catch (e) {
      toast.error("Non riuscito", { description: (e as Error).message });
    }
  };

  /** Un riquadro della giornata. Fuori dal JSX perché si disegna in più gruppi. */
  const scheda = (i: Intervento) => (
      <SchedaIntervento
        key={i.id}
        modificabile={modificabile}
        i={i}
        allegati={allegatiDi.get(i.id)?.filter((c) => !staccati.has(c.id)) ?? []}
        onStacca={(id) => { setStaccati((s) => new Set(s).add(id)); setAppenaAggiunto(id); }}
        giorno={giorno}
        appenaAggiunto={appenaAggiunto === i.id}
        commessa={i.orderId ? commessaDi.get(i.orderId) : undefined}
        meteo={(() => { const pt = puntoDi(i); return pt ? meteo.get(chiaveMeteo(pt)) : undefined; })()}
        senzaDocumenti={senzaDocumenti}
        esternoDi={esternoDi}
        merce={i.orderId ? mercePerCommessa.get(i.orderId) ?? [] : []}
        visti={visti}
        conAbilitazioni={dati.conAbilitazioni}
        onFisso={(quanti) => void fissaFinoAFine(i, quanti)}
        capoCommessa={i.orderId ? dati.capi.get(i.orderId) ?? null : null}
        squadre={squadre}
        onRendiCapo={i.orderId ? (hr) => void rendiCapocantiere(i.orderId!, hr) : undefined}
        puoRendereCapo={!!dati.nelDatabase}
        onSalvaSquadra={() => setSalvaSquadra(i)}
        fineLavori={i.orderId ? commessaDi.get(i.orderId)?.al ?? null : null}
        personaDi={personaDi}
        mezzoDi={mezzoDi}
        squadraDellaPersona={squadraDellaPersona}
        fasi={fasiVisibiliPerIntervento(i, i.orderId ? fasiPerCommessa.get(i.orderId) ?? [] : [], fasiAssistenze.data ?? [])}
        avvisi={elencoAvvisi}
        quanti={quanti}
        assenti={assenti}
        scelto={scelto}
        onScegli={scegli}
        attiva={!!scelto}
        onTocca={() => toccaIntervento(i.id)}
        onCambia={(patch) => cambia((g) => aggiorna(g, i.id, patch))}
        onTogli={() => cambia((g) => togliIntervento(g, i.id))}
        onDuplica={() => cambia((g) => {
          const pos = g.interventi.findIndex((x) => x.id === i.id);
          const copia: Intervento = { ...i, id: nuovoId(), persone: [], capoId: null, mezzi: [], inizio: null, fine: null };
          return { ...g, interventi: [...g.interventi.slice(0, pos + 1), copia, ...g.interventi.slice(pos + 1)] };
        })}
        onTogliRisorsa={(r) => cambia((g) => sposta(g, r, i.id, null))}
      />
  );

  if (errore) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Non riesco a leggere persone e cantieri del giorno. Serve il permesso «Operai» oltre a «Commesse».
      </div>
    );
  }

  // Si contano chi esce (operai e tecnici) più chi dell'ufficio è stato messo in un intervento.
  const impegnate = persone.filter((p) => !p.assenza && (quanti.persone.get(p.id) ?? 0) > 0).length;
  const disponibili = persone.filter((p) => !p.assenza && (p.ruolo !== "altro" || (quanti.persone.get(p.id) ?? 0) > 0)).length;
  const avvisiSeri = elencoAvvisi.filter((a) => a.tipo !== "vuoto").length;
  // Dove si deve ancora mettere qualcuno, e dove invece è a posto.
  const visibili = (giornata?.interventi ?? []).filter((i) => !agganciate.has(i.id));
  const senzaNessuno = (i: Intervento) => i.persone.length === 0 && !(i.esterni?.length);
  const scoperti = visibili.filter(senzaNessuno);
  const coperti = visibili.filter((i) => !senzaNessuno(i));
  const vuoti = elencoAvvisi.filter((a) => a.tipo === "vuoto").length;

  return (
    <DndContext sensors={sensori} onDragStart={inizio} onDragEnd={fine} onDragCancel={() => setTrascinato(null)}>
      <div className="space-y-2">
        {fasiAssistenze.isError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Non riesco a caricare le lavorazioni delle assistenze. La giornata resta disponibile. <button type="button" className="underline" onClick={() => void fasiAssistenze.refetch()}>Riprova</button></div>}
        <section aria-label="Programmazione" className="relative rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-2 px-4 py-2">
            <h1 className="mr-4 text-lg font-semibold tracking-tight text-slate-950">Programmazione</h1>
            <div role="tablist" aria-label="Vista" className="flex flex-wrap items-center gap-1" onKeyDown={e => {
              const viste = ["lavagna", "cantieri", "settimana", "mappa"] as const;
              const pulsanti = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
              const corrente = pulsanti.indexOf(document.activeElement as HTMLButtonElement);
              if (corrente < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
              e.preventDefault(); e.stopPropagation();
              const prossimo = e.key === "Home" ? 0 : e.key === "End" ? viste.length - 1 : (corrente + (e.key === "ArrowRight" ? 1 : -1) + viste.length) % viste.length;
              setVista(viste[prossimo]); pulsanti[prossimo]?.focus();
            }}>
              {([["lavagna", "Pianifica", KanbanSquare], ["cantieri", "Elenco", LayoutGrid], ["settimana", "Settimana", Columns3], ["mappa", "Mappa", MapIcon]] as const).map(([v, etichetta, Icona], indice) => (
                <button key={v} type="button" role="tab" aria-selected={vista === v} tabIndex={vista === v || indice === 0 && !["lavagna", "cantieri", "settimana", "mappa"].includes(vista) ? 0 : -1} onClick={() => setVista(v)}
                  className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium", vista === v ? "bg-white text-slate-950 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:bg-white hover:text-slate-800")}>
                  <Icona className="h-4 w-4" aria-hidden="true" />{etichetta}
                </button>
              ))}
            </div>
            <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="ghost" className="h-9 text-sm" aria-label="Altre viste">{vista === "giorno" ? "Orari" : vista === "persone" ? "Persone" : vista === "periodo" ? "Periodo" : vista === "riepilogo" ? "Riepilogo" : "Altre viste"}<MoreHorizontal className="ml-1.5 h-4 w-4" aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setVista("giorno")}><CalendarClock className="mr-2 h-4 w-4"/>Orari</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setVista("persone")}><UserRound className="mr-2 h-4 w-4"/>Persone nella giornata</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setVista("periodo")}><CalendarRange className="mr-2 h-4 w-4"/>Periodo</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setVista("riepilogo")}><LayoutGrid className="mr-2 h-4 w-4"/>Riepilogo</DropdownMenuItem>
            </DropdownMenuContent></DropdownMenu>
            <Button type="button" size="sm" variant="ghost" aria-pressed={vista === "tutti_cantieri"} onClick={() => setVista("tutti_cantieri")}
              className={cn("min-h-9 gap-1.5 sm:ml-auto", vista === "tutti_cantieri" && "bg-white text-slate-950 shadow-sm ring-1 ring-slate-200")}>
              <Building2 className="h-4 w-4" aria-hidden="true" />Cantieri e incarichi
            </Button>
            <Suspense fallback={null}><ImpostazioniProgrammazione /></Suspense>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {vista === "tutti_cantieri" && <span className="mr-1 text-xs text-muted-foreground">Giorno da preparare:</span>}
            {vista === "periodo" && <span className="mr-1 text-xs text-muted-foreground">Periodo dalla data:</span>}
            {vista === "riepilogo" && <span className="mr-1 text-xs text-muted-foreground">Riferimento riepilogo:</span>}
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={vista === "settimana" ? "Settimana precedente" : "Giorno prima"} onClick={() => setGiorno((g) => spostaGiorno(g, vista === "settimana" ? -7 : -1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <label className="relative flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
              <CalendarDays className="h-4 w-4 text-orange-500" aria-hidden="true" />
              <span className="text-sm font-semibold text-slate-900">{vista === "settimana" ? `${new Date(`${inizioSettimana}T12:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", timeZone: "UTC" })} – ${new Date(`${spostaGiorno(inizioSettimana, 6)}T12:00:00Z`).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : etichettaGiorno(giorno)}</span>
              <input
                type="date"
                aria-label="Scegli il giorno"
                value={giorno}
                onChange={(e) => e.target.value && setGiorno(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={vista === "settimana" ? "Settimana successiva" : "Giorno dopo"} onClick={() => setGiorno((g) => spostaGiorno(g, vista === "settimana" ? 7 : 1))}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            <div className="ml-1 hidden items-center gap-1 sm:flex">
              {[0, 1].map((n) => {
                const g = spostaGiorno(oggiRoma(), n);
                return (
                  <button key={n} type="button" onClick={() => setGiorno(g)}
                    className={cn("rounded-md px-2 py-1 text-xs font-medium", giorno === g ? "bg-orange-50 text-orange-700 ring-1 ring-orange-200" : "text-slate-500 hover:bg-slate-100")}>
                    {n === 0 ? "Oggi" : "Domani"}
                  </button>
                );
              })}
            </div>
          </div>

          {vistaDellaGiornata && avvisiSeri > 0 && <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{avvisiSeri} da controllare</span>}
          {vistaDellaGiornata && <details className="relative text-sm text-slate-600">
          <summary className="cursor-pointer rounded-lg px-3 py-2 hover:bg-slate-50">Riepilogo giornata</summary>
          <div className="absolute left-0 top-full z-30 mt-2 flex w-72 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-lg">
            <span><strong className="tabular-nums text-slate-900">{giornata?.interventi.length ?? "…"}</strong> interventi</span>
            <span><strong className="tabular-nums text-slate-900">{impegnate}</strong> su {disponibili} persone impegnate</span>
            {vuoti > 0 && <span className="text-amber-700"><strong className="tabular-nums">{vuoti}</strong> senza nessuno</span>}
            {avvisiSeri > 0 && (
              <span className="inline-flex items-center gap-1 text-rose-700"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /><strong className="tabular-nums">{avvisiSeri}</strong> da controllare</span>
            )}
            {sera && (
              <span className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-2 py-0.5 ring-1 ring-slate-200" title="Timbrature e rapportini per assegnazione: chi compare in più interventi viene contato per ciascuno." aria-label="Rilevazioni per assegnazione persona-intervento">
                <span className="font-semibold text-slate-600">{giorno === oggiRoma() ? "Adesso" : "Com'è andata"}</span>
                <span className="text-[9px] text-slate-400">per assegnazione</span>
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
          </div></details>}

          {vista === "tutti_cantieri" && <p className="text-xs text-muted-foreground sm:ml-auto">Usato solo per preparare interventi giornalieri.</p>}
          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
            {vistaDellaGiornata && <>
            <details className="relative">
            <summary className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">Strumenti</summary>
            <div className="absolute right-0 top-full z-30 mt-2 flex w-72 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
            <span className="flex items-center">
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Annulla (Ctrl+Z)" title="Annulla (Ctrl+Z)" disabled={!modificabile || !dati.puoAnnullare} onClick={dati.annulla}><Undo2 className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Rifai (Ctrl+Shift+Z)" title="Rifai (Ctrl+Shift+Z)" disabled={!modificabile || !dati.puoRifare} onClick={dati.rifai}><Redo2 className="h-4 w-4" /></Button>
            </span>
            <Button variant="outline" size="sm" className="h-8 gap-1.5" title="Riempi i buchi" aria-label="Riempi i buchi" disabled={!modificabile || !giornata} onClick={() => giornata && setRiempi(proponiRiempimento({
              giornata, persone, senzaDocumenti, puntoDi,
              squadraDi: new Map(persone.map((p) => [p.id, squadraDellaPersona.get(p.id)?.id ?? null])),
            }))}>
              <Wand2 className="h-3.5 w-3.5" /> <span className="hidden lg:inline">Riempi i buchi</span>
            </Button>
            {vista !== "cantieri" && vista !== "lavagna" && <NuovoIntervento key={pickerScope} persone={persone} mezzi={mezzi} presenti={giornata?.interventi ?? []} onCommessa={aggiungiCommessa} onLibero={aggiungiLibero} merce={dati.merce} commessaDi={commessaDi} aperto={nuovoAperto} onAperto={setNuovoAperto}
              giorno={giorno} puoCreareCommessa={modificabile} modificabile={modificabile && !!giornata && !caricamento && !errore} onCommessaCreata={aggiungiCommessaCreata} />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Altre azioni"><MoreHorizontal className="h-4 w-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={!permessi.canEditOrders || permessi.solaLettura} onSelect={() => { setVista("tutti_cantieri"); setApriIncarichi(n => n + 1); }}>
                  <Users className="mr-2 h-4 w-4" /> Assegna incarichi continuativi
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void copiaIeri()}>
                  <Copy className="mr-2 h-4 w-4" /> Copia il giorno prima
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!giornata?.interventi.length} onSelect={() => setRipeti(true)}>
                  <CalendarRange className="mr-2 h-4 w-4" /> Ripeti nei prossimi giorni…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => dati.ricominciaDallaProposta()}>
                  <RotateCcw className="mr-2 h-4 w-4" /> Riparti dalle squadre
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => cambia((g) => ({ ...g, interventi: g.interventi.map((i): Intervento => ({ ...i, persone: [], capoId: null, mezzi: [] })) }))}>
                  <X className="mr-2 h-4 w-4" /> Svuota persone e mezzi
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!giornata?.interventi.length} onSelect={() => setPortaDomani(true)}>
                  <ArrowRight className="mr-2 h-4 w-4" /> Porta al giorno dopo…
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!puoCondividere || !giornata?.interventi.length} onSelect={() => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "messaggi" }); }}>
                  <MessageCircle className="mr-2 h-4 w-4" /> Messaggi per chi non ha l'app
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => {
                  // Il Calendario ricorda il giorno per azienda e utente (useDataMappaCalendario): lo si porta lì.
                  qc.setQueryData(["memoria-mappa", "giorno:lavori", `${companyId ?? ""}:${user?.id ?? ""}`], new Date(`${giorno}T12:00:00`));
                  naviga("/azienda/calendario?view=day");
                }}>
                  <CalendarDays className="mr-2 h-4 w-4" /> Vedi nel calendario
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!puoCondividere || !giornata?.interventi.length} onSelect={() => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "riepilogo" }); }}>
                  <Printer className="mr-2 h-4 w-4" /> Stampa la giornata
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            </div></details>
            <Button variant="outline" size="sm" className="min-h-10 gap-2" disabled={!puoCondividere || !giornata?.interventi.length} onClick={() => { if (puoCondividere) setCondivisione({ scope: scopeCondivisione, modo: "riepilogo" }); }}><MessageCircle className="h-4 w-4" aria-hidden="true" />Riepilogo e messaggio</Button>
            <Button size="sm" className="h-10 gap-2 px-4 bg-orange-500 hover:bg-orange-600" disabled={!modificabile || dati.pubblicando} onClick={() => void pubblica()}>
              <Send className="h-3.5 w-3.5" /> {dati.pubblicando ? "Pubblico…" : dati.server?.stato === "pubblicata" && !dati.server.modificata_dopo ? "Pubblicata" : "Pubblica"}
            </Button>
            </>}
          </div>
          </div>
        </section>

        {vistaDellaGiornata && promemoria === "prepara" && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
            <span>È sera e domani non è ancora preparato.</span>
            <button type="button" onClick={() => setGiorno(domaniR)} className="rounded-md bg-amber-500 px-2.5 py-1 font-semibold text-white hover:bg-amber-600">Prepara domani</button>
          </div>
        )}
        {vistaDellaGiornata && promemoria === "pubblica" && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
            <span>Domani è pronto ma non è pubblicato: gli operai non lo vedono ancora.</span>
            <button type="button" onClick={() => void pubblica()} className="rounded-md bg-orange-500 px-2.5 py-1 font-semibold text-white hover:bg-orange-600">Pubblica ora</button>
          </div>
        )}
        {!["tutti_cantieri", "periodo", "riepilogo"].includes(vista) && <StatoGiornata nelDatabase={dati.nelDatabase} salvataggio={dati.salvataggio} server={dati.server} erroreServer={dati.erroreServer} onRicarica={() => void dati.ricarica()} />}
        {/* Senza questo le lavorazioni sparivano e la pagina taceva: «non ce ne sono»
            e «non riesco a leggerle» sembravano la stessa cosa. */}
        {fasiQ.error && (
          <p role="status" className="flex items-center gap-1.5 px-1 text-[11px] text-amber-700">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Non riesco a leggere le lavorazioni delle commesse: le schede le mostrano vuote.
          </p>
        )}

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
            <button type="button" className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25" onClick={() => setScelto(null)}>
              Fatto<span className="hidden sm:inline"> · Esc</span>
            </button>
          </div>
        )}

        {vistaDellaGiornata && <ProntezzaPanel key={`${companyId ?? "nessuna"}:${giorno}`} companyId={companyId} giorno={giorno} compact
          orders={ordiniDaMostrare} byOrder={prontezza.byOrder} isPending={prontezza.isPending} error={prontezza.error} scopeConfirmed={ambitoProntezzaConfermato}
          onRefresh={() => letturaProntezza.refetch()} onApri={id => naviga(`/azienda/ordini/${id}?giorno=${giorno}`)} />}

        {vista === "tutti_cantieri" && <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento cantieri…</p>}>
          <VistaCantieriAperti key={companyId ?? "nessuna"} giornoDaPreparare={giorno} apriAssegnazione={apriIncarichi} onFiltroAnomalia={filtro => { setFiltroAnomalia(filtro === "materiali_mancanti" ? "materiali" : filtro === "rapportino_mancante" ? "rapportino_atteso" : filtro); setVista("riepilogo"); }} onComandoPeriodo={comando => { setComandoPeriodo({ ...comando, id: crypto.randomUUID() }); setVista("periodo"); }} onProgramma={(cantieri, personeScelte) => {
            if (!giornata || !permessi.canEditOrders || permessi.solaLettura) { toast.error("La giornata non è disponibile per la modifica."); return; }
            try {
              const preparata = preparaCantieri(giornata, cantieri, personeScelte, assenti);
              cambia(() => preparata); setVista("lavagna");
              toast.success(`${cantieri.length} cantieri preparati nella giornata`, { description: "Controlla orari e disponibilità prima di pubblicare. Puoi annullare con Ctrl+Z." });
            } catch (e) { toast.error(e instanceof Error ? e.message : "Non riesco a preparare la giornata."); }
          }} />
        </Suspense>}
        {vista === "riepilogo" && <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento riepilogo…</p>}>
          <div role="group" aria-label="Periodo del riepilogo" className="mb-4 flex gap-2">
            <Button size="sm" variant={periodoRiepilogo === "settimana" ? "default" : "outline"} aria-pressed={periodoRiepilogo === "settimana"} onClick={() => setPeriodoRiepilogo("settimana")}>Settimana della data</Button>
            <Button size="sm" variant={periodoRiepilogo === "mese" ? "default" : "outline"} aria-pressed={periodoRiepilogo === "mese"} onClick={() => setPeriodoRiepilogo("mese")}>Mese della data</Button>
          </div>
          <CruscottoProgrammazione key={companyId ?? "nessuna"} companyId={companyId} dal={inizioRiepilogo} al={fineRiepilogo} filtroAnomalia={filtroAnomalia}
            onApriGiorno={g => { setGiorno(g); setVista("lavagna"); }} onApriCantiere={id => naviga(`/azienda/commesse/${id}`)} />
        </Suspense>}
        {vista === "periodo" && <Suspense fallback={<p role="status" className="p-8 text-center text-sm text-muted-foreground">Caricamento periodo…</p>}>
          <ProgrammazionePeriodo key={`${companyId ?? "nessuna"}:${giorno}`} companyId={companyId} giorno={giorno} nelDatabase={dati.nelDatabase} persone={persone} squadraDellaPersona={squadraDellaPersona}
            comando={comandoPeriodo} onComandoConsumato={() => setComandoPeriodo(attuale => attuale?.id === comandoPeriodo?.id ? undefined : attuale)}
            onApriGiorno={g => { setGiorno(g); setVista("lavagna"); }} onVerificaGiorni={dati.verificaAltriGiorni} onSalvaGiorni={dati.salvaAltriGiorni} />
        </Suspense>}
        {vista === "settimana" && (
          <VistaSettimana key={pickerScope} companyId={companyId} giorno={giorno} nelDatabase={dati.nelDatabase} persone={persone} mezzi={mezzi} squadraDellaPersona={squadraDellaPersona}
            onApriGiorno={(g) => { setGiorno(g); setVista("lavagna"); }} onVerificaGiorni={dati.verificaAltriGiorni} onSalvaGiorni={dati.salvaAltriGiorni} />
        )}
        {vista === "persone" && giornata && (
          <VistaPersone companyId={companyId} giornata={giornata} persone={persone} squadraDellaPersona={squadraDellaPersona} puntoDi={puntoDi} onApri={apri} />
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

        {vista === "lavagna" && (
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 md:grid-cols-[minmax(0,1fr)_16rem] lg:grid-cols-[10.5rem_minmax(0,1fr)_17rem] 2xl:grid-cols-[10.5rem_minmax(0,1fr)_20rem]">
            <div className="order-1 min-w-0 md:order-none md:col-span-2 lg:col-span-1">
              <BinarioGiorni giorno={giorno} onGiorno={setGiorno} companyId={companyId} nelDatabase={dati.nelDatabase} attuale={giornata} trascinaCarta={trascinato?.kind === "carta"} />
            </div>
            <Lavagna
              giorno={giorno}
              interventi={visibili}
              caricamento={caricamento || !giornata}
              modificabile={modificabile && !!giornata && !caricamento}
              aggiungi={<NuovoIntervento key={pickerScope} persone={persone} mezzi={mezzi} triggerLabel="Aggiungi cantiere o lavoro" modificabile={modificabile && !!giornata && !caricamento && !errore} onCommessa={aggiungiCommessa} onLibero={aggiungiLibero} giorno={giorno} puoCreareCommessa={modificabile} onCommessaCreata={aggiungiCommessaCreata} presenti={giornata?.interventi ?? []} merce={dati.merce} commessaDi={commessaDi} aperto={nuovoAperto} onAperto={setNuovoAperto} />}
              onAggiungi={() => setNuovoAperto(true)}
              partenze={<>
                <Button size="sm" variant="outline" className="gap-1.5 bg-white" onClick={() => void copiaIeri()}><Copy className="h-3.5 w-3.5" aria-hidden="true" />Copia il giorno prima</Button>
                <Button size="sm" variant="outline" className="gap-1.5 bg-white" onClick={() => dati.ricominciaDallaProposta()}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Proponi dalle squadre</Button>
              </>}
              riepilogo={giornata && !caricamento ? <>
                <span className="tabular-nums">{visibili.length}</span> {visibili.length === 1 ? "cantiere" : "cantieri"} · <span className="tabular-nums">{impegnate}</span> su {disponibili} persone impegnate
                {scoperti.length > 0 && <span className="text-amber-700"> · {scoperti.length} senza nessuno</span>}
                {avvisiSeri > 0 && <span className="text-amber-700"> · {avvisiSeri} da controllare</span>}
              </> : "Caricamento…"}
              avvisiDi={(id) => elencoAvvisi.filter((a) => "interventoId" in a ? a.interventoId === id : a.interventi.includes(id))}
              fasiDi={(i) => fasiVisibiliPerIntervento(i, i.orderId ? fasiPerCommessa.get(i.orderId) ?? [] : [], fasiAssistenze.data ?? [])}
              merceDi={(i) => (i.orderId ? mercePerCommessa.get(i.orderId) ?? [] : [])}
              appenaAggiunto={appenaAggiunto}
              personaDi={personaDi}
              mezzoDi={mezzoDi}
              esternoDi={esternoDi}
              assenti={assenti}
              senzaDocumenti={senzaDocumenti}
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
                onDettagli: (id) => { setVista("cantieri"); setAppenaAggiunto(id); },
                onTogliRisorsa: (id, r) => cambia((g) => sposta(g, r, id, null)),
              }}
            />
            <div className="order-2 min-w-0 md:order-none">
              <button type="button" aria-expanded={elencoAperto} onClick={() => setElencoAperto((v) => !v)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm md:hidden">
                <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Persone e mezzi</span>
                <span className="font-normal text-slate-400">{impegnate} su {disponibili} impegnate · {elencoAperto ? "chiudi" : "apri"}</span>
              </button>
              <div className={cn(elencoAperto ? "mt-2 block" : "hidden", "md:mt-0 md:block md:rounded-2xl md:border md:border-slate-200 md:bg-white md:px-3")}>
              <Elenco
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
              />
              </div>
            </div>
          </div>
        )}

        {vista !== "lavagna" && <div className={cn("grid items-start gap-6 md:grid-cols-[17.5rem_minmax(0,1fr)]", vista !== "cantieri" && vista !== "giorno" && "hidden")}>
          {/* Su telefono prima gli interventi: l'elenco di chi c'è è lungo una
              schermata intera e li spingeva tutti sotto la piega. Si apre quando
              serve, e si richiude da solo appena si sceglie qualcuno. */}
          <div>
            <button type="button" aria-expanded={elencoAperto} onClick={() => setElencoAperto((v) => !v)}
              className="mb-2 flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm md:hidden">
              <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Chi c'è oggi</span>
              <span className="font-normal text-slate-400">{impegnate} su {disponibili} impegnate · {elencoAperto ? "chiudi" : "apri"}</span>
            </button>
            <div className={cn(elencoAperto ? "block" : "hidden", "md:block")}>
              <Elenco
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
              />
            </div>
          </div>

          <div className="min-w-0 space-y-2">
            {vista === "cantieri" && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1">
              <h2 className={cn("text-sm font-semibold text-slate-900", giornata && !caricamento && "sr-only")}>Interventi della giornata</h2>
              {giornata && !caricamento && <FiltriCopertura scoperti={scoperti.length} coperti={coperti.length} scelta={copertura} onScegli={setCopertura} />}
              <div className="flex flex-wrap gap-2">
                <NuovoIntervento key={pickerScope} persone={persone} mezzi={mezzi} triggerLabel="Aggiungi alla giornata" modificabile={modificabile && !!giornata && !caricamento && !errore} onCommessa={aggiungiCommessa} onLibero={aggiungiLibero} giorno={giorno} puoCreareCommessa={modificabile} onCommessaCreata={aggiungiCommessaCreata} presenti={giornata?.interventi ?? []} merce={dati.merce} commessaDi={commessaDi} aperto={nuovoAperto} onAperto={setNuovoAperto} />
              </div>
              {!modificabile && <p className="w-full text-xs text-slate-500">Consultazione: le modifiche alla giornata richiedono il permesso di modifica delle commesse.</p>}
            </div>}
            {vista === "giorno" && giornata ? (
              <VistaGiorno companyId={companyId} puntoDi={puntoDi} giornata={giornata} personaDi={personaDi} attiva={!!scelto} onTocca={toccaIntervento} onApri={apri}
                onNodoGriglia={(n) => { grigliaGiorno.current = n; }}
                onCambia={(id, patch) => cambia((g) => aggiorna(g, id, patch))} />
            ) : caricamento || !giornata ? (
              <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,21rem),1fr))]">
                {[0, 1, 2, 3].map((n) => <div key={n} className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />)}
              </div>
            ) : giornata.interventi.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <HardHat className="h-8 w-8 text-slate-300" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-slate-800">Nessun cantiere in calendario per questo giorno</p>
                  <p className="text-xs text-slate-500">Aggiungi una commessa, una manutenzione o un sopralluogo e trascinaci le persone.</p>
                </div>
                <p className="text-sm text-slate-500">Usa «Scegli un cantiere» o «Nuovo intervento» qui sopra per iniziare.</p>
              </div>
            ) : (
              <Copertura scoperti={scoperti} coperti={coperti} scelta={copertura} scheda={scheda} />
            )}
            {usciteMancanti.length > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <span>{usciteMancanti.length} {usciteMancanti.length === 1 ? "assistenza o sopralluogo disponibile" : "assistenze o sopralluoghi disponibili"} nella giornata salvata. Le assegnazioni già preparate restano conservate.</span>
              <Button size="sm" variant="outline" disabled={!permessi.canEditOrders || permessi.solaLettura} onClick={() => cambia((g) => aggiungiUsciteMancanti(g, usciteMancanti))}>Aggiungi alla giornata</Button>
            </div>}
            <details className="border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-500">
            <summary className="cursor-pointer rounded-md py-1 font-medium hover:text-slate-800">Come assegnare le risorse</summary>
            {dati.daBozza && <p className="mt-2">La giornata salvata è indipendente: controlla gli orari e gli interventi cambiati o chiusi nella scheda di origine.</p>}
            <p className="mt-2">
              Trascina o tocca una persona e poi l'intervento. Dall'elenco si aggiunge (anche a più interventi), da un intervento all'altro si sposta, con ⌥/Alt si copia, sull'elenco si toglie.
              {!dati.daBozza ? " Proposta dalle squadre, dal calendario delle commesse, dai sopralluoghi e dalle assistenze." : ""}
            </p>
            </details>
          </div>
        </div>}
      </div>

      {salvaSquadra && (
        <SalvaComeSquadra intervento={salvaSquadra} personaDi={personaDi} squadraDellaPersona={squadraDellaPersona} onChiudi={() => setSalvaSquadra(null)} />
      )}
      {giornata && (
        <>
          {richiestaCondivisione && giornataCondivisione && !fontiInCaricamento && <FoglioStampa giornata={giornataCondivisione} titolo={etichettaGiorno(giorno)} personaDi={risorseCondivisione.personaDi} mezzoDi={risorseCondivisione.mezzoDi} coseDaFare={coseDaFare} avvisoFonti={avvisoFonti} />}
          {riempi && (
            <RiempiBuchi aperto onChiudi={() => setRiempi(null)} suggerimenti={riempi} giornata={giornata} personaDi={personaDi}
              onApplica={(sc) => {
                cambia((g) => sc.reduce((acc, x) => sposta(acc, { tipo: "persona", id: x.personaId }, null, x.interventoId), g));
                toast.success(`${sc.length} ${sc.length === 1 ? "persona messa" : "persone messe"}`, { description: "Ctrl+Z per tornare indietro." });
              }} />
          )}
          {richiestaCondivisione && giornataCondivisione && !fontiInCaricamento && (condivisione?.modo === "messaggi"
            ? <MessaggiSenzaApp key={scopeCondivisione} aperto tutti soloTesto onChiudi={() => setCondivisione(null)} giornata={giornataCondivisione} personaDi={risorseCondivisione.personaDi} mezzoDi={risorseCondivisione.mezzoDi} giornoTesto={etichettaGiorno(giorno)} coseDaFare={coseDaFare} avvisoFonti={avvisoFonti} />
            : <RiepilogoGiornata key={scopeCondivisione} aperto onChiudi={() => setCondivisione(null)} giornata={giornataCondivisione} titolo={etichettaGiorno(giorno)} {...risorseCondivisione} coseDaFare={coseDaFare} avvisoFonti={avvisoFonti} onStampa={() => window.print()} onMessaggi={() => setCondivisione({ scope: scopeCondivisione, modo: "messaggi" })} />)}
          {richiestaCondivisione && (!giornataCondivisione || fontiInCaricamento) && <Dialog open onOpenChange={v => { if (!v) setCondivisione(null); }}><DialogContent><DialogHeader><DialogTitle>Riepilogo della giornata</DialogTitle><DialogDescription>{snapshotCondivisione?.caricamento || fontiInCaricamento ? "Verifico il programma e le fonti autorizzate…" : "Il programma non è verificato oppure è cambiato. Chiudi, salva o ricarica la giornata e riprova."}</DialogDescription></DialogHeader><Button variant="outline" onClick={() => setCondivisione(null)}>Chiudi</Button></DialogContent></Dialog>}
          {portaDomani && (
            <PortaADomani aperto onChiudi={() => setPortaDomani(false)} giornata={giornata} domaniTesto={etichettaGiorno(spostaGiorno(giorno, 1)).split(",")[0].toLowerCase()}
              onConferma={(lista) => void portaAlGiornoDopo(lista)} />
          )}
        </>
      )}
      {giornata && companyId && (
        <RipetiGiorni key={giorno} aperto={ripeti} onChiudi={() => setRipeti(false)} giornata={giornata} companyId={companyId} nelDatabase={dati.nelDatabase} salva={async giornate => { await dati.salvaAltriGiorni(giornate); }}
          assentiOggi={assenti} onFatto={(n) => toast.success(`Giornata copiata su ${n} ${n === 1 ? "giorno" : "giorni"}`, { description: "Le trovi andando avanti coi giorni: lì si ritoccano." })} />
      )}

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
  if (d.kind === "gruppo") return `${squadraDi.get(d.id)?.nome ?? "Squadra"} · ${d.persone.length} ${d.persone.length === 1 ? "persona" : "persone"}`;
  return squadraDi.get(d.id)?.nome ?? "Squadra";
}

// ── Dove sta la giornata: browser o database, salvata, pubblicata ──────────

function StatoGiornata({ nelDatabase, salvataggio, server, erroreServer, onRicarica }: {
  nelDatabase: boolean;
  salvataggio: StatoSalvataggio;
  server: GiornataServer | null;
  /** La lettura dal database è fallita: non è «manca la migrazione». */
  erroreServer: Error | null;
  onRicarica: () => void;
}) {
  if (erroreServer) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-1.5 rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-800 ring-1 ring-rose-200">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        Non riesco a leggere la giornata dal database: quello che prepari resta su questo computer e gli operai non lo vedono.
        <span className="text-rose-600">{erroreServer.message}</span>
        <button type="button" onClick={onRicarica} className="font-semibold underline">Riprova</button>
      </p>
    );
  }
  if (!nelDatabase) {
    return (
      <p className="flex items-center gap-1.5 px-1 text-[11px] text-slate-400">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" aria-hidden="true" />
        Per ora la giornata resta in questo browser: il salvataggio condiviso e «Pubblica» si attivano con la migrazione.
      </p>
    );
  }
  const ora = server?.pubblicata_at ? new Date(server.pubblicata_at).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px]">
      {salvataggio === "conflitto" ? (
        <span className="inline-flex items-center gap-1.5 text-rose-700">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />Qualcun altro ha cambiato questa giornata.
          <button type="button" onClick={onRicarica} className="font-semibold underline">Ricarica la sua versione</button>
        </span>
      ) : salvataggio === "errore" ? (
        <span className="text-rose-700">Non salvato: controlla la connessione, riprovo alla prossima modifica.</span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-slate-500">
          <span className={cn("h-1.5 w-1.5 rounded-full", salvataggio === "in_corso" ? "animate-pulse bg-amber-400" : "bg-emerald-500")} aria-hidden="true" />
          {salvataggio === "in_corso" ? "Salvo…" : "Salvata per tutto l'ufficio"}
        </span>
      )}
      {server?.stato === "pubblicata" && (
        server.modificata_dopo
          ? <span className="font-medium text-amber-700">Cambiata dopo la pubblicazione{ora ? ` (${ora})` : ""}: ripubblica per avvisare chi è toccato</span>
          : <span className="text-emerald-700">Pubblicata{ora ? ` il ${ora}` : ""}: gli operai la vedono nell'app</span>
      )}
    </div>
  );
}

// ── Elenco delle risorse (colonna di sinistra) ─────────────────────────────

export function Elenco({ modificabile, persone, squadre, mezzi, quanti, squadraDellaPersona, scelto, onScegli, trascinando, senzaDocumenti, esterni }: {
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
}) {
  const [mostraAttrezzi, setMostraAttrezzi] = useState(false);
  const [cerca, setCerca] = useState("");
  const [soloLiberi, setSoloLiberi] = useState(false);
  const [mostraAltri, setMostraAltri] = useState(false);
  const [categoria, setCategoria] = useState<"persone" | "mezzi">("persone");
  const q = cerca.trim().toLowerCase();
  const vediPersone = !!q || categoria === "persone";
  const vediMezzi = !!q || categoria === "mezzi";
  const corrisponde = (t: string) => !q || t.toLowerCase().includes(q);
  const èScelto = (kind: string, id: string) => scelto?.kind === kind && scelto.id === id && scelto.da === null;

  const visibile = (p: PersonaGiorno) =>
    !p.assenza && corrisponde(`${p.nome} ${p.cognome} ${p.mansione ?? ""} ${squadraDellaPersona.get(p.id)?.nome ?? ""}`) && (!soloLiberi || !quanti.persone.get(p.id));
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
  const assenti = persone.filter((p) => p.assenza && p.ruolo !== "altro" && corrisponde(`${p.nome} ${p.cognome}`));
  const mezziTutti = mezzi.filter((m) => corrisponde(`${m.nome} ${m.targa ?? ""}`) && (!soloLiberi || !quanti.mezzi.get(m.id)));
  const mezziVisibili = mezziTutti.filter((m) => !m.attrezzatura);
  const attrezzi = mezziTutti.filter((m) => m.attrezzatura);
  const esterniVisibili = esterni.filter((e) => corrisponde(e.nome));
  const altriAperti = mostraAltri || (!!q && altri.length > 0);
  const vuoto = conSquadra.size === 0 && senzaSquadra.length === 0 && tecnici.length === 0;

  const riga = (p: PersonaGiorno, inSquadra = false) => {
    const n = quanti.persone.get(p.id) ?? 0;
    const sq = squadraDellaPersona.get(p.id);
    const sotto = [inSquadra ? (sq?.responsabileId === p.id ? "Responsabile" : null) : sq?.nome, p.mansione].filter(Boolean).join(" · ");
    return (
      <li key={p.id}>
        <Trascinabile disabled={!modificabile} dato={{ kind: "persona", id: p.id, da: null }} scelto={èScelto("persona", p.id)} onScegli={() => onScegli({ kind: "persona", id: p.id, da: null })}
          className="flex min-h-11 items-center gap-2 rounded-lg px-2 py-2 hover:bg-slate-50">
          <Avatar p={p} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-sm font-medium leading-snug text-slate-800">
              <span className="break-words">{p.nome} {p.cognome}</span>
              {senzaDocumenti.has(p.id) && <ShieldAlert className="h-3 w-3 shrink-0 text-rose-500" aria-label="Documenti scaduti" />}
              {p.haApp === false && <Phone className="h-2.5 w-2.5 shrink-0 text-slate-300" aria-label="Senza app: avvisalo con un messaggio" />}
              {!!p.abilitazioni?.length && (
                <span title={p.abilitazioni.map((k) => ABILITAZIONI.find((a) => a.chiave === k)?.nome ?? k).join(", ")}>
                  <Award className="h-2.5 w-2.5 shrink-0 text-violet-500" aria-label="Abilitazioni" />
                </span>
              )}
            </span>
            {sotto && <span className="block truncate text-xs text-slate-400">{sotto}</span>}
          </span>
          {" "}<span className="shrink-0 px-1 py-1 text-[11px] tabular-nums text-slate-500" title="Assegnazioni nel piano, non disponibilità verificata">{n} {n === 1 ? "intervento" : "interventi"}</span>
        </Trascinabile>
      </li>
    );
  };

  return (
    <Zona id={ZONA_ELENCO} attiva={trascinando}
      className="h-fit max-h-64 overflow-y-auto bg-white py-2 md:sticky md:top-2 md:max-h-[calc(100vh-7rem)] md:border-r md:border-slate-200 md:pr-5">
      <div className="mb-2"><h2 className="text-sm font-semibold text-slate-900">Persone e mezzi</h2><p className="sr-only">{modificabile ? "Tocca una risorsa, poi scegli l’intervento." : "Risorse previste nella giornata."}</p></div>
      <div role="group" aria-label="Tipo di risorsa" className="mb-3 grid grid-cols-2 border-b border-slate-200">
        {(["persone", "mezzi"] as const).map(tipo => <button key={tipo} type="button" aria-pressed={categoria === tipo} onClick={() => setCategoria(tipo)} className={cn("inline-flex min-h-10 items-center justify-center gap-2 border-b-2 px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400", categoria === tipo ? "border-orange-500 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900")}>
          {tipo === "persone" ? <Users className="h-4 w-4" aria-hidden="true" /> : <Truck className="h-4 w-4" aria-hidden="true" />}{tipo === "persone" ? "Persone" : "Mezzi"}
        </button>)}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <Input id="cerca-programmazione" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca persona, squadra o mezzo  ( / )" className="min-h-10 pl-8 text-sm" aria-label="Cerca persona, squadra o mezzo" />
      </div>
      <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 px-0.5 text-sm text-slate-500">
        <input type="checkbox" checked={soloLiberi} onChange={(e) => setSoloLiberi(e.target.checked)} className="h-3 w-3 accent-orange-500" />
        Non ancora assegnati
      </label>
      {!!q && <p className="mt-2 text-xs text-slate-500">Ricerca in persone, mezzi e attrezzature.</p>}
      {trascinando && <p className="mt-2 rounded-md bg-orange-50 px-2 py-1 text-center text-sm text-orange-700">Lascia qui per toglierlo dall'intervento</p>}

      {vediPersone && squadre.filter((s) => conSquadra.has(s.id)).map((s) => (
        <section key={s.id} className="mt-3 border-b border-slate-100 pb-2">
          <Trascinabile disabled={!modificabile} dato={{ kind: "squadra", id: s.id, da: null }} scelto={èScelto("squadra", s.id)} onScegli={() => onScegli({ kind: "squadra", id: s.id, da: null })}
            className="flex min-h-10 items-center gap-1.5 rounded-t-lg px-2 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.colore || "#94A3B8" }} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{s.nome}</span>
            <span className="shrink-0 rounded bg-slate-100 px-1 text-[9px] font-medium text-slate-500" title="Trascina la testata per portare tutta la squadra">
              <Users className="mr-0.5 inline h-2.5 w-2.5" aria-hidden="true" />tutta · {conSquadra.get(s.id)!.length}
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
                  <span className="min-w-0 flex-1 break-words">{m.nome}{m.targa && <> <span className="block font-mono text-xs text-slate-500">{m.targa}</span></>}</span>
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
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: e.colore || "#8B5CF6" }} aria-hidden="true" />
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

// ── Scheda di un intervento ────────────────────────────────────────────────

function SchedaIntervento({
  modificabile, i, allegati, onStacca, giorno, appenaAggiunto, commessa, meteo, senzaDocumenti, esternoDi, merce, visti, conAbilitazioni, onFisso, fineLavori,
  capoCommessa, squadre, onRendiCapo, puoRendereCapo, onSalvaSquadra, personaDi, mezzoDi, squadraDellaPersona, fasi, avvisi, quanti, assenti, scelto, onScegli, attiva, onTocca, onCambia, onTogli, onDuplica, onTogliRisorsa,
}: {
  modificabile: boolean;
  i: Intervento;
  /** Carico/scarico in magazzino della stessa squadra, mostrati qui dentro. */
  allegati: Intervento[];
  onStacca: (id: string) => void;
  giorno: string;
  appenaAggiunto: boolean;
  commessa: CommessaGiorno | undefined;
  meteo: WeatherDay | undefined;
  senzaDocumenti: Set<string>;
  esternoDi: Map<string, EsternoGiorno>;
  merce: MerceGiorno[];
  visti: Record<string, string>;
  conAbilitazioni: boolean;
  onFisso: (quanti: number | "fine") => void;
  fineLavori: string | null;
  capoCommessa: string | null;
  squadre: SquadraGiorno[];
  onRendiCapo?: (hrProfiloId: string) => void;
  puoRendereCapo: boolean;
  onSalvaSquadra: () => void;
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  squadraDellaPersona: Map<string, SquadraGiorno>;
  fasi: FaseGiorno[];
  avvisi: Avviso[];
  quanti: { persone: Map<string, number>; mezzi: Map<string, number> };
  assenti: Set<string>;
  scelto: Trascinato | null;
  onScegli: (d: Trascinato) => void;
  attiva: boolean;
  onTocca: () => void;
  onCambia: (patch: Partial<Intervento>) => void;
  onTogli: () => void;
  onDuplica: () => void;
  onTogliRisorsa: (r: { tipo: "persona" | "mezzo"; id: string }) => void;
}) {
  const colore = coloreIntervento(i);
  // La riga mostra subito risorse, note e lavorazioni; la scheda completa
  // conserva telefono e strumenti avanzati, senza interrompere le assegnazioni.
  const [dettaglio, setDettaglio] = useState(false);
  const doppi = new Set(avvisi.filter((a) => a.tipo === "doppio_persona" && a.interventi.includes(i.id)).map((a) => (a as { personaId: string }).personaId));
  const mezziDoppi = new Set(avvisi.filter((a) => a.tipo === "doppio_mezzo" && a.interventi.includes(i.id)).map((a) => (a as { mezzoId: string }).mezzoId));
  // Le squadre presenti, coi loro componenti qui: l'etichetta si trascina per spostarle tutte.
  const squadreQui = squadre
    .map((sq) => ({ sq, qui: i.persone.filter((p) => squadraDellaPersona.get(p)?.id === sq.id) }))
    .filter((x) => x.qui.length > 0);
  const capoProposto = capoMancante(i, capoCommessa, squadre);
  const capoDiverso = !!i.capoId && !!i.orderId && i.tipo === "commessa" && i.capoId !== capoCommessa;
  const aperte = fasi.filter((f) => f.stato !== "completata" || f.id === i.faseId);
  const oggi = aperte.filter((f) => f.attivaOggi);
  // Le lavorazioni da mostrare: quelle in calendario oggi, altrimenti le prime aperte; la scelta sempre.
  const inVista = (() => {
    const base = (oggi.length ? oggi : aperte).slice(0, 3);
    const scelta = fasi.find((f) => f.id === i.faseId);
    return scelta && !base.includes(scelta) ? [scelta, ...base.slice(0, 2)] : base;
  })();
  const restano = aperte.length - inVista.filter((f) => f.stato !== "completata").length;
  const g = commessa ? giornoDelCantiere(giorno, commessa.dal ?? null, commessa.al ?? null) : null;
  const scegliFase = (faseId: string | null) => onCambia({ faseId });
  const nodo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (appenaAggiunto) nodo.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [appenaAggiunto]);
  const etichettaTipo = i.tipo === "sopralluogo" ? "Sopralluogo" : i.tipo === "manutenzione" ? (i.codice ?? "Assistenza") : i.tipo === "commissione" ? "Commissione" : null;
  // Ore della giornata (persone × durata) e costo, se si può vedere.
  const ore = (() => {
    if (!i.inizio || !i.fine || i.persone.length === 0) return null;
    const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
    return ((m(i.fine) - m(i.inizio)) / 60) * i.persone.length;
  })();
  const costo = ore != null && i.persone.every((p) => personaDi.get(p)?.costoOrario != null)
    ? i.persone.reduce((t, p) => t + (personaDi.get(p)!.costoOrario! * (ore / i.persone.length)), 0)
    : null;
  const mancaAbilitazione = avvisi.filter((a) => a.tipo === "abilitazione" && a.interventoId === i.id).map((a) => (a as { manca: string }).manca);

  return (
    <Zona id={i.id} className="rounded-xl transition-shadow">
      <article
        ref={nodo}
        onClick={() => (attiva ? onTocca() : setDettaglio(true))}
        title={attiva ? undefined : "Apri la scheda intera"}
        className={cn("relative h-full rounded-lg bg-white transition-colors",
          attiva ? "cursor-copy bg-orange-50/40 hover:bg-orange-50" : "cursor-pointer hover:bg-slate-50/40",
          appenaAggiunto && "ring-2 ring-orange-300")}
      >
        <span className="absolute inset-y-3 left-0 w-0.5 rounded-full" style={{ backgroundColor: colore }} aria-hidden="true" />
        <div className="grid gap-3 py-2.5 pl-3 pr-1 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1.1fr)] xl:gap-5">
          <div className="min-w-0 space-y-2">
          <header className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-medium text-slate-400">
                {etichettaTipo && (
                  <span className={cn("inline-flex items-center gap-0.5 rounded px-1 font-semibold", i.tipo === "sopralluogo" ? "bg-violet-50 text-violet-700" : i.tipo === "commissione" ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-700")}>
                    {i.tipo === "sopralluogo" ? <Ruler className="h-2.5 w-2.5" aria-hidden="true" /> : i.tipo === "commissione" ? <ShoppingCart className="h-2.5 w-2.5" aria-hidden="true" /> : <Wrench className="h-2.5 w-2.5" aria-hidden="true" />}{etichettaTipo}
                  </span>
                )}
                <span className="truncate">{i.tipo === "sopralluogo" || i.tipo === "commissione" ? i.codice : i.tipo === "manutenzione" ? null : i.codice}</span>
                {squadreQui.map(({ sq, qui }) => (
                  <Trascinabile disabled={!modificabile} key={sq.id} dato={{ kind: "gruppo", id: sq.id, da: i.id, persone: qui }}
                    scelto={scelto?.kind === "gruppo" && scelto.id === sq.id && scelto.da === i.id}
                    onScegli={() => onScegli({ kind: "gruppo", id: sq.id, da: i.id, persone: qui })}
                    className="inline-flex min-w-0 max-w-full items-center gap-1 rounded px-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:ring-slate-400">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: sq.colore || "#94A3B8" }} aria-hidden="true" />
                    <span className="truncate" title={`${sq.nome}: trascina per spostare tutta la squadra`}>{sq.nome}</span>
                  </Trascinabile>
                ))}
              </div>
              {/* Il titolo apriva un suo riepilogo: ora tutto il riquadro apre la
                  scheda intera, e due pannelli diversi sullo stesso clic confondevano. */}
              <h3 className="mt-1 text-base font-semibold leading-snug text-slate-900"><button type="button" className="break-words text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400" onClick={(event) => { event.stopPropagation(); setDettaglio(true); }} aria-label={`Apri intervento ${i.titolo}`}>{i.titolo}</button></h3>
              {i.indirizzo ? (
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.indirizzo)}`} target="_blank" rel="noreferrer"
                  onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 truncate text-sm text-slate-500 hover:text-slate-800">
                  <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{i.indirizzo}</span>
                </a>
              ) : (
                <p className="flex items-center gap-1 text-sm italic text-slate-400"><MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />Indirizzo da completare</p>
              )}
              {g && g.ritardo > 0 && <p className="mt-1 text-xs font-medium text-rose-700">{testoGiornoCantiere(g)}</p>}
              {merce.length > 0 && (
                <p className="flex items-start gap-1 text-xs font-medium text-amber-800" title={merce.map((m) => `${m.numero}${m.fornitore ? ` · ${m.fornitore}` : ""}${m.magazzino ? ` → ${m.magazzino}` : " → in cantiere"}`).join("\n")}>
                  <Package className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
                  Merce in arrivo: {merce.map((m) => `${m.fornitore ?? m.numero}${m.magazzino ? " (in magazzino)" : ""}`).join(", ")}
                </p>
              )}
              {i.tipo === "commessa" && capoCommessa && (capoDiverso || !i.capoId || !i.persone.includes(capoCommessa) || !personaDi.has(capoCommessa)) && (
                <p className="flex items-center gap-1 text-xs text-slate-400">
                  <HardHat className="h-3 w-3 shrink-0" aria-hidden="true" />
                  Capocantiere: {personaDi.get(capoCommessa) ? `${personaDi.get(capoCommessa)!.nome} ${personaDi.get(capoCommessa)!.cognome}` : "—"}
                  {capoDiverso && <span className="text-orange-600">· oggi capo {personaDi.get(i.capoId!)?.nome ?? ""}</span>}
                </p>
              )}
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <button disabled={!modificabile} type="button" aria-label="Azioni intervento" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><MoreHorizontal className="h-4 w-4" /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={onDuplica}><Plus className="mr-2 h-4 w-4" /> Un altro intervento qui</DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger><CalendarRange className="mr-2 h-4 w-4" /> Ripeti nei giorni dopo</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent onClick={(e) => e.stopPropagation()}>
                    <DropdownMenuItem onSelect={() => onFisso(1)}>Anche domani</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onFisso(5)}>Per una settimana (5 giorni)</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onFisso(10)}>Per due settimane</DropdownMenuItem>
                    {fineLavori && fineLavori > giorno && (
                      <DropdownMenuItem onSelect={() => onFisso("fine")}>
                        Fino a fine lavori ({fineLavori.slice(8, 10)}/{fineLavori.slice(5, 7)}{giorniLavorativiDopo(giorno, 40).filter((d) => d <= fineLavori).length >= 40 ? ", max 40 giorni" : ""})
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                {i.orderId && <DropdownMenuItem asChild><a href={`/azienda/ordini/${i.orderId}`} target="_blank" rel="noreferrer"><HardHat className="mr-2 h-4 w-4" /> Apri la commessa</a></DropdownMenuItem>}
                {capoDiverso && onRendiCapo && (
                  <DropdownMenuItem disabled={!puoRendereCapo} onSelect={() => onRendiCapo(i.capoId!)}>
                    <Crown className="mr-2 h-4 w-4" />
                    <span>Rendi {personaDi.get(i.capoId!)?.nome ?? ""} capocantiere della commessa{!puoRendereCapo && <span className="block text-xs text-slate-400">si attiva con la migrazione</span>}</span>
                  </DropdownMenuItem>
                )}
                {i.persone.length >= 2 && (
                  <DropdownMenuItem onSelect={onSalvaSquadra}><Users className="mr-2 h-4 w-4" /> Salva queste persone come squadra…</DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-rose-600" onSelect={onTogli}><Trash2 className="mr-2 h-4 w-4" /> Togli dalla giornata</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </header>

          <div className="flex flex-wrap items-center gap-1.5">
            <Orario disabled={!modificabile} inizio={i.inizio} fine={i.fine} momento={i.momento} onCambia={onCambia} />
            <Servono disabled={!modificabile} messe={i.persone.length} servono={i.servono ?? null} onCambia={(n) => onCambia({ servono: n })} />
            {meteo && (
              <span title={`${weatherCodeToLabel(meteo.code)} · ${Math.round(meteo.minTemp)}–${Math.round(meteo.maxTemp)}°C · ${meteo.precip.toLocaleString("it-IT")} mm`}
                className={cn("inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-sm tabular-nums", meteo.precip >= 5 ? "bg-sky-100 text-sky-800" : "text-slate-500")}>
                <IconaMeteo codice={meteo.code} />{Math.round(meteo.maxTemp)}°
                {meteo.precip >= 1 && <span>{Math.round(meteo.precip)} mm</span>}
              </span>
            )}
          </div>


          </div>
          <div className="min-w-0 space-y-2">
          <div>
            <p className="mb-1 text-xs font-medium text-slate-500">Persone assegnate · {i.persone.length}</p>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              {i.persone.map((id) => {
                const p = personaDi.get(id);
                if (!p) return null;
                const capo = i.capoId === id;
                const problema = assenti.has(id) ? "assente" : senzaDocumenti.has(id) ? "documenti" : doppi.has(id) ? "doppio" : null;
                const esito = esitoSera(i, p.consuntivo);
                const n = quanti.persone.get(id) ?? 0;
                return (
                  <Trascinabile disabled={!modificabile} key={id} dato={{ kind: "persona", id, da: i.id }}
                    scelto={scelto?.kind === "persona" && scelto.id === id && scelto.da === i.id}
                    onScegli={() => onScegli({ kind: "persona", id, da: i.id })}
                    className={cn(
                      "group flex min-h-10 min-w-0 basis-56 grow items-center gap-1.5 rounded-md py-0.5 text-sm font-medium",
                      problema === "assente" || problema === "documenti" ? "bg-rose-50 text-rose-800" : problema === "doppio" ? "bg-amber-50 text-amber-800" : "text-slate-700 hover:bg-slate-50",
                    )}>
                    <span className="relative rounded-full" style={squadraDellaPersona.get(id)?.colore ? { boxShadow: `0 0 0 1.5px ${squadraDellaPersona.get(id)!.colore}` } : undefined}
                      title={squadraDellaPersona.get(id)?.nome}>
                      <Avatar p={p} piccolo />
                      {esito && <span className={cn("absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-white", TONO_SERA[esito].classe)} title={TONO_SERA[esito].testo} aria-label={TONO_SERA[esito].testo} />}
                    </span>
                    {problema === "documenti" && <ShieldAlert className="h-3 w-3 text-rose-500" aria-label="Documenti scaduti" />}
                    {p.consuntivo?.rapportino && <FileText className="h-3 w-3 text-emerald-600" aria-label="Rapportino arrivato" />}
                    {visti[id] && !p.consuntivo && <Eye className="h-3 w-3 text-sky-600" aria-label="Ha visto il programma" />}
                    <span className="min-w-0 flex-1 break-words">{p.nome} {p.cognome}</span>
                    {capo && <span className="text-xs font-normal text-slate-500">Capo</span>}
                    {n > 1 && !problema && <span className="text-[9px] text-sky-600" title={`In ${n} interventi`}>×{n}</span>}
                    <button disabled={!modificabile} type="button" aria-label={capo ? "Togli capocantiere" : "Fai capocantiere"} title={capo ? "Togli capocantiere" : "Fai capocantiere"}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); onCambia({ capoId: capo ? null : id }); }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-orange-600 ">
                      <Crown className="h-3 w-3" />
                    </button>
                    <button disabled={!modificabile} type="button" aria-label="Togli" title="Togli"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); onTogliRisorsa({ tipo: "persona", id }); }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-rose-600 ">
                      <X className="h-3 w-3" />
                    </button>
                  </Trascinabile>
                );
              })}
              {i.persone.length === 0 && !(i.esterni?.length) && (
                <span className="w-full rounded-md border border-dashed border-amber-300 bg-amber-50/50 px-2 py-0.5 text-center text-xs text-amber-700">
                  Trascina qui persone, una squadra o un mezzo
                </span>
              )}
            </div>
          </div>

          {attiva && modificabile && <Button type="button" className="w-full min-h-10 bg-orange-500 hover:bg-orange-600" onClick={event => { event.stopPropagation(); onTocca(); }}>Assegna qui la risorsa selezionata</Button>}
          {(i.esterni ?? []).length > 0 && (
            <div className="flex flex-wrap gap-1">
              {(i.esterni ?? []).map((id) => {
                const e = esternoDi.get(id);
                if (!e) return null;
                return (
                  <Trascinabile disabled={!modificabile} key={id} dato={{ kind: "esterno", id, da: i.id }} scelto={scelto?.kind === "esterno" && scelto.id === id && scelto.da === i.id}
                    onScegli={() => onScegli({ kind: "esterno", id, da: i.id })}
                    className="group inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-sm text-violet-800 ring-1 ring-violet-200">
                    <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 break-words">{e.nome}</span>
                    <button disabled={!modificabile} type="button" aria-label="Togli subappaltatore" onPointerDown={(ev) => ev.stopPropagation()}
                      onClick={(ev) => { ev.stopPropagation(); onCambia({ esterni: (i.esterni ?? []).filter((x) => x !== id) }); }}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:text-rose-600 "><X className="h-3 w-3" /></button>
                  </Trascinabile>
                );
              })}
            </div>
          )}

          {i.mezzi.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 pt-1">
            {i.mezzi.map((id) => {
              const m = mezzoDi.get(id);
              if (!m) return null;
              return (
                <Trascinabile disabled={!modificabile} key={id} dato={{ kind: "mezzo", id, da: i.id }}
                  scelto={scelto?.kind === "mezzo" && scelto.id === id && scelto.da === i.id}
                  onScegli={() => onScegli({ kind: "mezzo", id, da: i.id })}
                  className={cn("group inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 py-0.5 text-sm", mezziDoppi.has(id) ? "bg-amber-100 text-amber-900" : "text-slate-700")}>
                  <Truck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-words">{m.nome}</span>
                  <button disabled={!modificabile} type="button" aria-label="Togli mezzo" onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => { e.stopPropagation(); onTogliRisorsa({ tipo: "mezzo", id }); }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:text-rose-600 "><X className="h-3 w-3" /></button>
                </Trascinabile>
              );
            })}
          </div>
          )}

          {allegati.length > 0 && (
            <ul className="space-y-0.5 border-t border-slate-100 pt-1.5">
              {allegati.map((c) => (
                <li key={c.id}>
                  <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onStacca(c.id); }}
                    title="Apri come scheda per modificarla"
                    className="flex w-full min-w-0 items-center gap-1.5 rounded-md bg-amber-50/70 px-1.5 py-1 text-left text-sm text-slate-700 ring-1 ring-amber-100 hover:bg-amber-50">
                    <ShoppingCart className="h-3 w-3 shrink-0 text-amber-700" aria-hidden="true" />
                    <span className="shrink-0 font-semibold text-amber-800">{c.momento === "prima" ? "Prima:" : "Dopo:"}</span>
                    <span className="min-w-0 flex-1 truncate">{c.titolo}{c.indirizzo ? ` · ${c.indirizzo.split(",").at(-1)?.trim()}` : ""}</span>
                    {c.mezzi.length > 0 && <Truck className="h-3 w-3 shrink-0 text-slate-400" aria-label="Con mezzo" />}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {capoProposto && modificabile && (
            <p className="flex items-center gap-1.5 text-xs text-amber-700">
              <Crown className="h-3 w-3 shrink-0" aria-hidden="true" /> Nessun capocantiere
              <button type="button" onClick={(e) => { e.stopPropagation(); onCambia({ capoId: capoProposto }); }}
                className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900 hover:bg-amber-200">
                Metti {personaDi.get(capoProposto)?.nome ?? "lui"}
              </button>
            </p>
          )}
          {(() => {
            const manca = avvisi.find((a) => a.tipo === "mancano" && a.interventoId === i.id) as { mancano: number } | undefined;
            return manca ? <p className="text-xs font-medium text-amber-700">{manca.mancano === 1 ? "Manca 1 persona" : `Mancano ${manca.mancano} persone`}</p> : null;
          })()}
          {(doppi.size > 0 || mancaAbilitazione.length > 0 || i.persone.some((p) => assenti.has(p) || senzaDocumenti.has(p))) && (
            <p className="flex items-start gap-1 text-xs leading-snug text-rose-700">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
              {[
                ...i.persone.filter((p) => assenti.has(p)).map((p) => `${personaDi.get(p)?.nome ?? "?"} è ${personaDi.get(p)?.assenza?.toLowerCase() ?? "assente"}`),
                ...i.persone.filter((p) => senzaDocumenti.has(p) && !assenti.has(p)).map((p) => `${personaDi.get(p)?.nome ?? "?"} ha documenti scaduti`),
                ...mancaAbilitazione.map((k) => `nessuno ha l'abilitazione «${ABILITAZIONI.find((a) => a.chiave === k)?.nome ?? k}»`),
                // «Alla stessa ora» solo se un'ora c'è: senza orario l'intervento vale
                // tutta la giornata e l'avviso affermava un'ora inesistente.
                ...[...doppi].map((p) => `${personaDi.get(p)?.nome ?? "?"} è anche in un altro intervento${i.inizio ? " alla stessa ora" : ""}`),
              ].join(" · ")}
            </p>
          )}

          </div>
          <div className="min-w-0 space-y-2">
          {i.note && <p className="whitespace-pre-wrap break-words text-sm leading-snug text-slate-700"><span className="font-medium text-slate-500">Note</span><span aria-hidden="true"> · </span>{i.note}</p>}
          {aperte.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-full text-xs font-medium text-slate-500">Cose da fare · lavorazioni</span>
              {inVista.map((f) => {
                const scelta = i.faseId === f.id;
                return (
                  <RiepilogoFase key={f.id} fase={f} giorno={giorno} scelta={scelta} onScegli={scegliFase} servizio={i.tipo === "manutenzione"}>
                    <button type="button"
                      className={cn("inline-flex max-w-full items-center gap-2 rounded-md px-1.5 py-1 text-sm",
                        scelta ? "bg-orange-500 font-medium text-white" : "bg-slate-50 text-slate-700 ring-1 ring-slate-200 hover:ring-slate-300")}>
                      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", scelta ? "bg-white" : f.attivaOggi ? "bg-orange-500" : "bg-slate-300")} aria-hidden="true" />
                      <span className="min-w-0 whitespace-normal break-words text-left">{f.nome}</span>
                      <span className={cn("shrink-0 tabular-nums", scelta ? "text-white/80" : "text-slate-400")}>{Math.round(f.percentuale)}%</span>
                    </button>
                  </RiepilogoFase>
                );
              })}
              {restano > 0 && i.orderId && i.tipo !== "manutenzione" && (
                <RiepilogoCommessa orderId={i.orderId} giorno={giorno} fasi={fasi} faseScelta={i.faseId} onScegliFase={scegliFase}>
                  <button type="button" className="rounded-md px-1.5 py-0.5 text-sm text-slate-500 hover:bg-slate-100">+{restano} lavorazioni</button>
                </RiepilogoCommessa>
              )}
            </div>
          )}

          <details onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} className="border-t border-slate-100 pt-1.5 text-sm text-slate-600">
            <summary className="cursor-pointer rounded-md py-0.5 font-medium hover:text-slate-900">Dettagli intervento</summary>
            <div className="mt-2 space-y-2">
              {g && <p className="text-xs">{testoGiornoCantiere(g)}</p>}
              {commessa?.avanzamento != null && <p className="text-xs">Avanzamento commessa: {Math.round(commessa.avanzamento)}%</p>}
              <div className="flex flex-wrap items-center gap-3">
                <Abilitazioni disabled={!modificabile} scelte={i.richiede ?? []} mancano={mancaAbilitazione} attive={conAbilitazioni} onCambia={(richiede) => onCambia({ richiede })} />
                {ore != null && <span className="text-xs tabular-nums" title={costo != null ? "Ore × costo orario di chi c'è" : "Ore della squadra (persone × durata)"}>{Math.round(ore * 10) / 10} h{costo != null ? ` · ${Math.round(costo).toLocaleString("it-IT")} €` : ""}</span>}
              </div>
            </div>
          </details>
          </div>
        </div>
      </article>
      {dettaglio && (
        <DettaglioIntervento
          aperto onChiudi={() => setDettaglio(false)}
          i={i} giorno={giorno} commessa={commessa} fasi={fasi} meteo={meteo}
          personaDi={personaDi} mezzoDi={mezzoDi} esternoDi={esternoDi} squadraDellaPersona={squadraDellaPersona}
          squadre={squadre} assenti={assenti} senzaDocumenti={senzaDocumenti} visti={visti} merce={merce}
          avvisi={avvisi} capoCommessa={capoCommessa} fineLavori={fineLavori}
          onCambia={onCambia} onTogliRisorsa={onTogliRisorsa} onTogli={onTogli} onDuplica={onDuplica}
          onFisso={onFisso} onSalvaSquadra={onSalvaSquadra}
        />
      )}
    </Zona>
  );
}

// ── Persone che servono: «2/3» si capisce al volo ──────────────────────────

function Servono({ messe, servono, onCambia, disabled = false }: { messe: number; servono: number | null; onCambia: (n: number | null) => void; disabled?: boolean }) {
  const [aperto, setAperto] = useState(false);
  const tono = servono == null ? "text-slate-400 border border-dashed border-slate-200" : messe < servono ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : messe > servono ? "bg-sky-50 text-sky-800 ring-1 ring-sky-200" : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200";
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
        <button disabled={disabled} type="button" title="Persone messe / persone che servono" className={cn("inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-sm tabular-nums", tono)}>
          <Users className="h-3 w-3" aria-hidden="true" />{messe}/{servono ?? "–"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2" onClick={(e) => e.stopPropagation()}>
        <p className="mb-1.5 text-[10px] font-semibold text-slate-500">Quante persone servono?</p>
        <div className="grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5, 6, 7, 8, 10, 12].map((n) => (
            <button key={n} type="button" onClick={() => { onCambia(n); setAperto(false); }}
              className={cn("rounded py-1 text-xs tabular-nums", servono === n ? "bg-orange-500 font-semibold text-white" : "bg-slate-50 text-slate-700 hover:bg-orange-50")}>{n}</button>
          ))}
        </div>
        {servono != null && <button type="button" onClick={() => { onCambia(null); setAperto(false); }} className="mt-1.5 w-full rounded py-1 text-sm text-slate-500 hover:bg-slate-50">Non lo dico</button>}
      </PopoverContent>
    </Popover>
  );
}

// ── Abilitazioni che servono (gru, PLE…) ────────────────────────────────────

function Abilitazioni({ scelte, mancano, attive, onCambia, disabled = false }: { scelte: string[]; mancano: string[]; attive: boolean; onCambia: (v: string[]) => void; disabled?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
        <button disabled={disabled} type="button" title="Abilitazioni che servono"
          className={cn("inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-sm",
            mancano.length ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200" : scelte.length ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200" : "text-slate-300 hover:text-slate-600")}>
          <Award className="h-3 w-3" aria-hidden="true" />
          {scelte.length ? scelte.map((k) => ABILITAZIONI.find((a) => a.chiave === k)?.nome.split(" ")[0] ?? k).join(", ") : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2" onClick={(e) => e.stopPropagation()}>
        <p className="mb-1.5 text-[10px] font-semibold text-slate-500">Cosa serve saper usare qui?</p>
        <div className="space-y-0.5">
          {ABILITAZIONI.map((a) => (
            <label key={a.chiave} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-slate-50">
              <input type="checkbox" className="accent-violet-600" checked={scelte.includes(a.chiave)}
                onChange={(e) => onCambia(e.target.checked ? [...scelte, a.chiave] : scelte.filter((x) => x !== a.chiave))} />
              {a.nome}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-[10px] text-slate-400">
          {attive ? "Si controlla sui corsi di sicurezza validi del Personale." : "Il controllo sui corsi del Personale si attiva con la migrazione: intanto resta come promemoria."}
        </p>
      </PopoverContent>
    </Popover>
  );
}

// ── Ripeti la giornata nei prossimi giorni ─────────────────────────────────

function RipetiGiorni({ aperto, onChiudi, giornata, companyId, nelDatabase, salva, assentiOggi, onFatto }: {
  salva: (g: Giornata[]) => Promise<void>;
  aperto: boolean;
  onChiudi: () => void;
  giornata: Giornata;
  companyId: string;
  nelDatabase: boolean;
  assentiOggi: Set<string>;
  onFatto: (n: number) => void;
}) {
  const giorni = giorniLavorativiDopo(giornata.giorno, 10);
  const [scelti, setScelti] = useState<Set<string>>(() => new Set(giorni.slice(0, 4)));
  // «Già preparato» va chiesto al database, non alla bozza di questo browser:
  // altrimenti il giorno che ha preparato un collega risulta vuoto e si
  // sovrascrive senza che nessuno lo veda.
  const dalServer = useGiornatePreparate(companyId, aperto ? giorni : [], nelDatabase && aperto);
  const giaPronti = giorni.filter((g, k) => !!dalServer[k]?.giornata || !!leggiBozza(companyId, g));
  const sovrascritti = [...scelti].filter((g) => giaPronti.includes(g));
  const etichetta = (g: string) => new Date(`${g}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const conferma = () => {
    // Le assenze dei giorni dopo non le sappiamo qui: chi è in ferie/malattia lunga oggi resta fuori.
    const lunghe = new Set([...assentiOggi]);
    const copie = ripetiSuGiorni(giornata, [...scelti].sort(), () => lunghe);
    salva(copie).then(() => { onFatto(copie.length); onChiudi(); }, (e: Error) => toast.error("Copia non riuscita", { description: e.message }));
  };
  return (
    <Dialog open={aperto} onOpenChange={(v) => !v && onChiudi()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ripeti questa giornata</DialogTitle>
          <DialogDescription>Stessi interventi, persone, mezzi e orari sui giorni che scegli. Poi ogni giorno si ritocca da solo.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200"
            onClick={() => setScelti(new Set(giorni.filter((g) => new Date(`${g}T12:00:00Z`) <= new Date(`${giorni.find((x) => new Date(`${x}T12:00:00Z`).getUTCDay() === 5) ?? giorni[4]}T12:00:00Z`))))}>
            Fino a venerdì
          </button>
          <button type="button" className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200" onClick={() => setScelti(new Set(giorni.slice(0, 5)))}>Prossimi 5</button>
          <button type="button" className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200" onClick={() => setScelti(new Set(giorni))}>Prossimi 10</button>
          <button type="button" className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100" onClick={() => setScelti(new Set())}>Nessuno</button>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {giorni.map((g) => (
            <label key={g} className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs ring-1", scelti.has(g) ? "bg-orange-50 ring-orange-200" : "ring-slate-200 hover:bg-slate-50")}>
              <input type="checkbox" className="accent-orange-500" checked={scelti.has(g)}
                onChange={(e) => setScelti((s) => { const n = new Set(s); if (e.target.checked) n.add(g); else n.delete(g); return n; })} />
              <span className="capitalize">{etichetta(g)}</span>
              {giaPronti.includes(g) && <span className="ml-auto text-[10px] text-amber-700">già preparato</span>}
            </label>
          ))}
        </div>
        {sovrascritti.length > 0 && (
          <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
            {sovrascritti.length === 1 ? "Un giorno è già preparato e verrà sostituito." : `${sovrascritti.length} giorni sono già preparati e verranno sostituiti.`}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onChiudi}>Annulla</Button>
          <Button size="sm" className="bg-orange-500 hover:bg-orange-600" disabled={scelti.size === 0} onClick={conferma}>
            Copia su {scelti.size} {scelti.size === 1 ? "giorno" : "giorni"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Orario: un tocco sull'inizio, uno sulla durata, oppure «8:30-12» ───────

const ORE_INIZIO = Array.from({ length: 23 }, (_, n) => aggiungiMinuti("06:30", n * 30));
const DURATE: { etichetta: string; minuti: number | null }[] = [
  { etichetta: "1 h", minuti: 60 }, { etichetta: "2 h", minuti: 120 }, { etichetta: "3 h", minuti: 180 },
  { etichetta: "4 h", minuti: 240 }, { etichetta: "8 h", minuti: 480 }, { etichetta: "Senza fine", minuti: null },
];

function Orario({ inizio, fine, momento, onCambia, disabled = false }: { inizio: string | null; fine: string | null; momento?: "prima" | "dopo" | null; onCambia: (p: Partial<Intervento>) => void; disabled?: boolean }) {
  const [aperto, setAperto] = useState(false);
  const [testo, setTesto] = useState("");
  const scritto = testo.trim() ? leggiOrario(testo) : null;
  const conferma = () => {
    if (!scritto) return;
    onCambia({ inizio: scritto.inizio, fine: scritto.fine, momento: null });
    setTesto("");
    setAperto(false);
  };
  return (
    <Popover open={aperto} onOpenChange={(v) => { setAperto(v); if (!v) setTesto(""); }}>
      <PopoverTrigger asChild>
        <button disabled={disabled} type="button" onClick={(e) => e.stopPropagation()}
          className={cn("inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-sm tabular-nums",
            inizio ? "bg-slate-900 font-semibold text-white" : momento ? "bg-amber-100 font-semibold text-amber-900" : "border border-dashed border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-700")}>
          <Clock className="h-3 w-3" aria-hidden="true" />
          {inizio ? `${inizio}${fine ? `–${fine}` : ""}` : momento === "prima" ? "Prima del cantiere" : momento === "dopo" ? "Dopo il cantiere" : "In giornata"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-2 p-2.5" onClick={(e) => e.stopPropagation()}>
        <Input autoFocus value={testo} onChange={(e) => setTesto(e.target.value)} onKeyDown={(e) => e.key === "Enter" && conferma()}
          placeholder="Scrivi: 8, 8:30, 8-12" aria-label="Orario" className={cn("h-8 text-xs", testo.trim() && !scritto && "ring-1 ring-rose-300")} />
        {testo.trim() && (
          <p className={cn("text-sm", scritto ? "text-slate-600" : "text-rose-600")}>
            {scritto ? <>Invio per <strong>{scritto.inizio}{scritto.fine ? `–${scritto.fine}` : ""}</strong></> : "Non capisco l'orario: prova «8:30» o «8-12»."}
          </p>
        )}
        <div>
          <p className="mb-1 text-[10px] font-semibold text-slate-500">Inizio</p>
          <div className="grid grid-cols-6 gap-1">
            {ORE_INIZIO.map((h) => (
              <button key={h} type="button"
                onClick={() => onCambia({ inizio: h, fine: fine && fine > h ? fine : null, momento: null })}
                className={cn("rounded px-1 py-1 text-sm tabular-nums", inizio === h ? "bg-orange-500 font-semibold text-white" : "bg-slate-50 text-slate-700 hover:bg-orange-50")}>
                {h}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-[10px] font-semibold text-slate-500">Durata</p>
          <div className="flex flex-wrap gap-1">
            {DURATE.map((d) => (
              <button key={d.etichetta} type="button" disabled={!inizio}
                onClick={() => { if (!inizio) return; onCambia({ fine: d.minuti ? aggiungiMinuti(inizio, d.minuti) : null }); setAperto(false); }}
                className="rounded bg-slate-50 px-2 py-1 text-sm text-slate-700 hover:bg-orange-50 disabled:opacity-40">
                {d.etichetta}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-[10px] font-semibold text-slate-500">Senza orario preciso</p>
          <div className="grid grid-cols-3 gap-1">
            {([["prima", "Prima del cantiere"], [null, "In giornata"], ["dopo", "Dopo il cantiere"]] as const).map(([m, etichetta]) => (
              <button key={etichetta} type="button" onClick={() => { onCambia({ inizio: null, fine: null, momento: m }); setAperto(false); }}
                className={cn("rounded px-1 py-1 text-sm leading-tight", !inizio && (momento ?? null) === m ? "bg-amber-500 font-semibold text-white" : "bg-slate-50 text-slate-700 hover:bg-amber-50")}>
                {etichetta}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10px] text-slate-400">«Dopo il cantiere»: per esempio passare in magazzino stasera. Non si scontra con la giornata in cantiere.</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ── Nuovo intervento ───────────────────────────────────────────────────────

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
    <Popover open={modificabile && aperto} onOpenChange={v => { if (!modificabile) return; if (v) setAperto(true); else chiudi(); }}>
      <PopoverTrigger asChild>
        <Button disabled={!modificabile} variant="outline" size="sm" className={cn("min-h-10 gap-2 text-sm", (soloCantieri || triggerLabel === "Aggiungi alla giornata") && "border-orange-200 bg-orange-50 text-orange-800 hover:border-orange-300 hover:bg-orange-100")} title={triggerLabel === "Nuovo intervento" ? "Nuovo intervento (N)" : triggerLabel} aria-label={triggerLabel}>{soloCantieri ? <Building2 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{triggerLabel}</Button>
      </PopoverTrigger>
      {/* Su uno schermo basso il modulo è più alto del popover: senza lo
          scorrimento il pulsante finisce fuori e non si riesce a premerlo. */}
      <PopoverContent ref={contenutoPopover} align="end" className="max-h-[var(--radix-popover-content-available-height)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto p-3">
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
                <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold text-slate-900">{c.cliente || c.descrizione || c.codice}</span><span className="mt-0.5 block break-words text-xs text-slate-500">{[c.codice, c.indirizzo].filter(Boolean).join(" · ")}</span>{giaPresente && <span className="mt-1 inline-block text-xs font-medium text-orange-700">Già in giornata · altro intervento</span>}</span>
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
        <p className="mt-3 text-xs font-medium text-slate-500">Scegli il tipo · orari e note nel passaggio successivo</p>
        {daRitirare.length > 0 && (
          <div className="mt-1.5 border-t border-slate-100 pt-1.5">
            <p className="px-1 text-xs font-medium text-amber-800">Ritiri pronti in magazzino</p>
            {daRitirare.map((m) => {
              const c = m.orderId ? commessaDi?.get(m.orderId) : undefined;
              return (
                <button key={m.id} type="button"
                  onClick={() => libero("commissione", "Ritiro merce", {
                    titolo: `Ritiro merce ${m.fornitore ?? m.numero}`, codice: m.numero, orderId: m.orderId, indirizzo: m.magazzinoIndirizzo ?? m.magazzino,
                    note: `In magazzino ${m.magazzino}${c ? `, poi al cantiere ${c.cliente ?? c.codice ?? ""}` : ""}`,
                  })}
                  className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">
                  <Package className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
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


// ── Scoperti e coperti: dove si deve ancora mettere qualcuno ───────────────

function Copertura({ scoperti, coperti, scelta, scheda }: {
  scoperti: Intervento[];
  coperti: Intervento[];
  scelta: "tutti" | "scoperti" | "coperti";
  scheda: (i: Intervento) => ReactNode;
}) {
  const griglia = (lista: Intervento[]) => (
    <div className="flex flex-col divide-y divide-slate-200">
      {/* La chiave è già sulla scheda: niente contenitore in più, altrimenti
          la griglia misura il div e non il riquadro. */}
      {lista.map((i) => scheda(i))}
    </div>
  );
  return (
    <div className="space-y-3">
      {scelta === "scoperti" && (scoperti.length ? griglia(scoperti) : <p className="px-1 text-xs text-slate-400">Tutti gli interventi hanno qualcuno.</p>)}
      {scelta === "coperti" && (coperti.length ? griglia(coperti) : <p className="px-1 text-xs text-slate-400">Nessun intervento ha ancora qualcuno.</p>)}
      {scelta === "tutti" && (
        <>
          {/* Prima quelli da coprire: è lì che si deve ancora decidere chi va dove. */}
          {scoperti.length > 0 && (
            <section className="space-y-1.5">
              {coperti.length > 0 && (
                <h3 className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-amber-700">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Senza nessuno ({scoperti.length})
                </h3>
              )}
              {griglia(scoperti)}
            </section>
          )}
          {coperti.length > 0 && (
            <section className="space-y-1.5">
              {scoperti.length > 0 && (
                <h3 className="flex items-center gap-1.5 px-1 pt-1 text-[11px] font-semibold text-emerald-700">
                  <Users className="h-3 w-3" aria-hidden="true" /> Con le persone ({coperti.length})
                </h3>
              )}
              {griglia(coperti)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function FiltriCopertura({ scoperti, coperti, scelta, onScegli }: {
  scoperti: number; coperti: number; scelta: "tutti" | "scoperti" | "coperti";
  onScegli: (v: "tutti" | "scoperti" | "coperti") => void;
}) {
  const voci = [
    { chiave: "tutti" as const, nome: "Tutti", n: scoperti + coperti },
    { chiave: "scoperti" as const, nome: "Senza nessuno", n: scoperti },
    { chiave: "coperti" as const, nome: "Con le persone", n: coperti },
  ];
  return <div role="tablist" aria-label="Quali interventi vedere" className="flex flex-wrap items-center gap-1">
    {voci.map(v => <button key={v.chiave} type="button" role="tab" aria-selected={scelta === v.chiave} onClick={() => onScegli(v.chiave)}
      className={cn("inline-flex min-h-10 items-center gap-2 border-b-2 px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400", scelta === v.chiave ? "border-orange-500 text-slate-900" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900")}>
      {v.nome}<span className="tabular-nums text-slate-500">{v.n}</span>
    </button>)}
  </div>;
}
