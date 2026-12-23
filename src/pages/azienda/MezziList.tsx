/**
 * /azienda/mezzi — Mezzi e attrezzature (24/09/2026, divisi il 05/10/2026).
 *
 * Due elenchi: i mezzi (furgoni, auto, mezzi d'opera, gru, rimorchi) per tipo,
 * le attrezzature per categoria. In cima quello che è scaduto o sta per
 * scadere, con il pallino dello stato peggiore su ogni riga: le scadenze
 * vengono dalla vista mezzi_scadenze, la stessa che fa partire l'avviso
 * giornaliero. Le attrezzature a quantità (ponteggi, transenne) mostrano quanto
 * è montato e quanto resta in magazzino. Dall'ufficio si scansiona un QR, si
 * stampano le etichette, si fa l'inventario.
 *
 * 06/10/2026, come i subappaltatori: tre viste (per tipo o categoria, dove
 * sono, elenco), riquadri che contano e filtrano, gruppi che si aprono e si
 * chiudono (i piccoli affiancati), e su ogni mezzo i documenti che mancano.
 */
import { RICERCA_BARRA, TENDINA_STATO_BARRA, BOTTONE_SECONDARIO, BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, ChevronRight, ClipboardCheck, HardHat, Loader2, MapPin, Plus, QrCode, Search, Settings2,
  Receipt, Route, Truck, UserRound, Warehouse, Wrench, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useMeseSenzaFile } from "@/hooks/usePedaggi";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import {
  useCopertineMezzi, useCostiParco, useDocumentiRegistrati, useMezzi, useMezziCategorie, useMezziDisponibilita, useMezziScadenze,
  useMontaggiInCorso, useSegnalazioniAperte, useUltimeViste,
} from "@/hooks/useMezzi";
import { useIsMobile } from "@/hooks/use-mobile";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  SezioneApribile, TABELLONE_GRUPPI, apriGruppo, gruppoPiccolo, larghezzaGruppo,
} from "@/components/common/SezioneApribile";
import {
  IN_MAGAZZINO, IN_SEDE, documentiRichiesti, doveSiTrova, mancanzeMezzo, raggruppaPerPosto, type DocumentoRichiesto, type TipoPosto,
} from "@/lib/mezzi/gruppiMezzi";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { MezzoFormDialog } from "@/components/mezzi/MezzoFormDialog";
import { MezziSenzaVoceListino } from "@/components/mezzi/MezziSenzaVoceListino";
import { IconaMezzo } from "@/components/mezzi/IconaMezzo";
import { ScansionaMezzoButton } from "@/components/mezzi/ScansionaMezzo";
import { EtichetteQrDialog } from "@/components/mezzi/EtichetteQrDialog";
import { CategorieAttrezziDialog } from "@/components/mezzi/CategorieAttrezziDialog";
import {
  STATO_SCADENZA_BADGE, TIPI_VEICOLO, classeDi, costoAnnuoMezzo, descriviScadenza, formatContatore, formatData,
  formatQuantita, giorniTra, giornoItaliano, mezzoHaRegistroViaggi, oggiIso, statoMezzo, statoPeggiore, tipoMezzoLabel, tipoSegnalazioneLabel,
  type MezzoClasse, type MezzoConAssegnazione, type MezzoDisponibilita, type MezzoScadenza, type MezzoTipo,
} from "@/types/mezzi";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const TUTTI = "__tutti__";
const SENZA = "__senza__";
const PALLINO: Record<string, string> = {
  scaduto: "bg-red-500",
  in_scadenza: "bg-amber-400",
  valido: "bg-emerald-500",
};
/** Oltre questi giorni senza una lettura del QR, l'attrezzo si segnala come «non visto». */
const GIORNI_NON_VISTO = 60;

const classeMezzo = (m: Pick<MezzoConAssegnazione, "classe" | "tipo">): MezzoClasse => m.classe ?? classeDi(m.tipo);

/** Come raggruppare: elenco, per tipo o categoria, oppure per posto. */
type Raggruppa = "tipo" | "dove" | "elenco";
type FiltroRiquadro = "cantieri" | "documenti" | "fermi" | "non_visti";
const ICONA_POSTO: Record<TipoPosto, LucideIcon> = { cantiere: HardHat, luogo: MapPin, mezzo: Truck, persona: UserRound, magazzino: Warehouse };
/** Dentro un gruppo le righe: una sotto l'altra se il gruppo è piccolo, a griglia se è grande. */
const RIGHE_COLONNA = "divide-y divide-slate-100";
const RIGHE_GRIGLIA = "grid sm:grid-cols-2 xl:grid-cols-3 [&>li]:border-b [&>li]:border-slate-100 sm:[&>li]:border-r";
/** I titoli dei gruppi per tipo, al plurale (nel modulo il tipo è al singolare). */
const TITOLO_TIPO: Partial<Record<MezzoTipo, string>> = {
  furgone: "Furgoni", autocarro: "Autocarri e camion", autovettura: "Auto",
  macchina_movimento_terra: "Escavatori e movimento terra", sollevamento: "Gru, piattaforme e sollevatori",
  rimorchio: "Rimorchi", altro: "Altri mezzi",
};
const conta = (classe: MezzoClasse, n: number) =>
  classe === "attrezzatura" ? (n === 1 ? "1 attrezzatura" : `${n} attrezzature`) : (n === 1 ? "1 mezzo" : `${n} mezzi`);
const daSistemareTesto = (n: number) => (n > 0 ? `${n} da sistemare` : null);
const suiCantieriTesto = (n: number) => (n > 0 ? `${n} sui cantieri` : null);

const euroTondi = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

const TONO_RIQUADRO = { blue: "text-slate-900", green: "text-emerald-700", red: "text-red-600", amber: "text-amber-700", slate: "text-slate-900" };
/** Un numero della striscia in cima: conta e, premuto, filtra l'elenco (22/12/2026: più basso della scheda comune). */
function Riquadro({ label, value, hint, tone, active, onClick }: {
  label: string; value: ReactNode; hint?: string; tone: keyof typeof TONO_RIQUADRO; active: boolean; onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={active} title={hint} onClick={onClick}
      className={cn("flex min-w-0 items-center gap-2 px-3 py-1.5 text-left transition-colors", active ? "bg-orange-50" : "bg-card hover:bg-slate-50")}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-slate-700">{label}</span>
        {hint && <span className="block truncate text-[11px] text-slate-500">{hint}</span>}
      </span>
      <span className={cn("shrink-0 text-lg font-bold tabular-nums", TONO_RIQUADRO[tone])}>{value}</span>
    </button>
  );
}

/**
 * `incorporata`: dentro Manodopera e Mezzi il titolo lo dà la pagina che la
 * contiene; qui restano la frase e il bottone.
 */
export default function MezziList({ incorporata = false }: { incorporata?: boolean } = {}) {
  const tr = useT();
  const navigate = useNavigate();
  const perms = usePermissions();
  const puoModificare = (perms.canEditMezzi || perms.isAdmin) && !perms.solaLettura;
  const companyId = useEffectiveCompanyId();
  const { effectiveCompany, company } = useAuth();
  const nomeAzienda = (effectiveCompany ?? company)?.name ?? "";

  const [searchParams, setSearchParams] = useSearchParams();
  const vista: MezzoClasse = searchParams.get("vista") === "attrezzature" ? "attrezzatura" : "mezzo";
  const isMobile = useIsMobile();
  const visteRaggruppa: Raggruppa[] = ["elenco", "tipo", "dove"];
  const perRichiesto = searchParams.get("per") as Raggruppa | null;
  const per: Raggruppa = perRichiesto && visteRaggruppa.includes(perRichiesto) ? perRichiesto : "elenco";
  const [filtroRiquadro, setFiltroRiquadro] = useState<FiltroRiquadro | null>(null);
  const alterna = (f: FiltroRiquadro) => setFiltroRiquadro((x) => (x === f ? null : f));
  const codiceNuovo = searchParams.get("nuovo");

  const { data: mezzi = [], isLoading, error, refetch } = useMezzi();
  const { data: scadenze = [] } = useMezziScadenze();
  const { data: segnalazioni = [] } = useSegnalazioniAperte();
  const { data: costiParco } = useCostiParco();
  const { data: categorie = [] } = useMezziCategorie();
  const { data: disponibilita } = useMezziDisponibilita();
  const { data: ultimeViste } = useUltimeViste();
  const { data: copertine } = useCopertineMezzi(mezzi.map((m) => m.foto_path ?? "").filter(Boolean));
  const { data: documentiRegistrati } = useDocumentiRegistrati();
  const { data: montaggi } = useMontaggiInCorso();

  const [cerca, setCerca] = useState("");
  const [filtri, setFiltri] = useState<Record<MezzoClasse, string>>({ mezzo: TUTTI, attrezzatura: TUTTI });
  const [nuovo, setNuovo] = useState<{ codice: string | null } | null>(() => (codiceNuovo ? { codice: codiceNuovo } : null));
  // Il bottone «Colonne» lo disegna la tabella, ma sta nella barra dei filtri: una riga in meno.
  const [postoColonne, setPostoColonne] = useState<HTMLDivElement | null>(null);
  const [etichette, setEtichette] = useState(false);
  const [gestisciCategorie, setGestisciCategorie] = useState(false);

  const filtro = filtri[vista];
  const setFiltro = (v: string) => setFiltri((f) => ({ ...f, [vista]: v }));

  const cambiaVista = (v: MezzoClasse) => {
    const next = new URLSearchParams(searchParams);
    if (v === "attrezzatura") next.set("vista", "attrezzature");
    else next.delete("vista");
    next.delete("nuovo");
    setSearchParams(next, { replace: true });
    setFiltroRiquadro(null);
  };
  const cambiaPer = (v: Raggruppa) => {
    const next = new URLSearchParams(searchParams);
    if (v === "elenco") next.delete("per");
    else next.set("per", v);
    setSearchParams(next, { replace: true });
  };

  const classePerId = useMemo(() => new Map(mezzi.map((m) => [m.id, classeMezzo(m)])), [mezzi]);
  const diQuesti = useMemo(() => mezzi.filter((m) => classeMezzo(m) === vista), [mezzi, vista]);
  const quanti = useMemo(() => {
    const c = { mezzo: 0, attrezzatura: 0 };
    for (const m of mezzi) c[classeMezzo(m)] += 1;
    return c;
  }, [mezzi]);

  const daControllareTutti = useMemo(
    () =>
      scadenze
        .filter((s) => s.stato === "scaduto" || s.stato === "in_scadenza")
        .sort((a, b) =>
          a.stato !== b.stato
            ? a.stato === "scaduto" ? -1 : 1
            : (a.data_scadenza ?? "9999").localeCompare(b.data_scadenza ?? "9999"),
        ),
    [scadenze],
  );
  const daControllare = daControllareTutti.filter((s) => classePerId.get(s.mezzo_id) === vista);

  const perMezzo = useMemo(() => {
    const m = new Map<string, MezzoScadenza[]>();
    for (const s of scadenze) (m.get(s.mezzo_id) ?? m.set(s.mezzo_id, []).get(s.mezzo_id)!).push(s);
    return m;
  }, [scadenze]);

  const nomeMezzo = useMemo(() => new Map(mezzi.map((m) => [m.id, m.targa ? `${m.nome} · ${m.targa}` : m.nome])), [mezzi]);
  const guastiTutti = useMemo(
    () => segnalazioni.filter((s) => s.tipo !== "km" && nomeMezzo.has(s.mezzo_id)),
    [segnalazioni, nomeMezzo],
  );
  const guasti = guastiTutti.filter((g) => classePerId.get(g.mezzo_id) === vista);
  const guastiPerMezzo = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of segnalazioni) if (g.tipo !== "km") m.set(g.mezzo_id, (m.get(g.mezzo_id) ?? 0) + 1);
    return m;
  }, [segnalazioni]);

  // Cosa manca nei documenti di ogni mezzo (finché non si sa, niente: meglio di un falso allarme).
  const mancanzePer = useMemo(() => new Map<string, DocumentoRichiesto[]>(
    documentiRegistrati ? mezzi.map((m) => [m.id, mancanzeMezzo(m, documentiRegistrati.get(m.id))]) : [],
  ), [mezzi, documentiRegistrati]);
  const scadenzaDaGuardare = (id: string) => (perMezzo.get(id) ?? []).some((x) => x.stato === "scaduto" || x.stato === "in_scadenza");
  const daSistemare = (m: MezzoConAssegnazione) => scadenzaDaGuardare(m.id) || (mancanzePer.get(m.id)?.length ?? 0) > 0;
  const fermo = (m: MezzoConAssegnazione) => m.stato !== "in_servizio" || (guastiPerMezzo.get(m.id) ?? 0) > 0;
  // Sul cantiere = su una commessa (i ponteggi in un posto scritto a mano no, come nel conteggio delle commesse).
  const sulCantiere = (m: MezzoConAssegnazione) =>
    !!m.assegnato_order_id || (m.gestione === "quantita" && (disponibilita?.get(m.id)?.cantieri ?? 0) > 0);
  // Da telefono il filtro per tipo non c'è e il riquadro «Sui cantieri» nemmeno: un filtro scelto a
  // schermo largo (telefono girato) non resta attivo e invisibile.
  const filtroTipo = isMobile ? TUTTI : filtro;
  const riquadro = isMobile && filtroRiquadro === "cantieri" ? null : filtroRiquadro;
  const oggi = oggiIso();
  const nonVisto = (m: MezzoConAssegnazione) => {
    const vista = ultimeViste?.get(m.id);
    return classeMezzo(m) === "attrezzatura" && !!vista && giorniTra(giornoItaliano(vista), oggi) > GIORNI_NON_VISTO;
  };

  // Il pallino rosso sulla scheda dell'altro elenco: qualcosa da vedere anche lì.
  const problemi = useMemo(() => {
    const c = { mezzo: 0, attrezzatura: 0 };
    for (const s of daControllareTutti) { const k = classePerId.get(s.mezzo_id); if (k) c[k] += 1; }
    for (const g of guastiTutti) { const k = classePerId.get(g.mezzo_id); if (k) c[k] += 1; }
    return c;
  }, [daControllareTutti, guastiTutti, classePerId]);

  const categorieAttrezzi = useMemo(() => categorie.filter((c) => c.classe === "attrezzatura"), [categorie]);
  const nomeCategoria = useMemo(() => new Map(categorieAttrezzi.map((c) => [c.id, c.nome])), [categorieAttrezzi]);
  const conteggiCategorie = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of mezzi) if (a.categoria_id) m.set(a.categoria_id, (m.get(a.categoria_id) ?? 0) + 1);
    return m;
  }, [mezzi]);

  const q = cerca.trim().toLowerCase();
  const filtrati = diQuesti.filter((m) => {
    if (riquadro === "cantieri" && !sulCantiere(m)) return false;
    if (riquadro === "documenti" && !daSistemare(m)) return false;
    if (riquadro === "fermi" && !fermo(m)) return false;
    if (riquadro === "non_visti" && !nonVisto(m)) return false;
    if (filtroTipo !== TUTTI) {
      if (vista === "mezzo" && m.tipo !== filtroTipo) return false;
      if (vista === "attrezzatura" && (filtroTipo === SENZA ? !!m.categoria_id && nomeCategoria.has(m.categoria_id) : m.categoria_id !== filtroTipo)) return false;
    }
    if (!q) return true;
    return [m.nome, m.targa, m.marca, m.modello, m.matricola, m.codice, m.assegnato_persona, m.assegnato_commessa,
      m.categoria_id ? nomeCategoria.get(m.categoria_id) : null]
      .some((v) => v?.toLowerCase().includes(q));
  });

  // Gruppi: i mezzi per tipo, le attrezzature per categoria (nell'ordine scelto dall'azienda).
  const gruppi: Array<{ chiave: string; titolo: string; righe: MezzoConAssegnazione[] }> = vista === "mezzo"
    ? TIPI_VEICOLO
      .map((t) => ({ chiave: t.value as string, titolo: TITOLO_TIPO[t.value] ?? t.label, righe: filtrati.filter((m) => m.tipo === t.value) }))
      .filter((g) => g.righe.length > 0)
    : [
      ...categorieAttrezzi
        .map((c) => ({ chiave: c.id, titolo: c.nome, righe: filtrati.filter((m) => m.categoria_id === c.id) }))
        .filter((g) => g.righe.length > 0),
      ...[{ chiave: SENZA, titolo: "Senza categoria", righe: filtrati.filter((m) => !m.categoria_id || !nomeCategoria.has(m.categoria_id)) }]
        .filter((g) => g.righe.length > 0),
    ];
  const libero = vista === "mezzo" ? IN_SEDE : IN_MAGAZZINO;
  const posti = per === "dove" ? raggruppaPerPosto(filtrati, { montaggi, libero }) : [];

  // I numeri dei riquadri, su tutto l'elenco (non su quello filtrato).
  const numeri = {
    cantieri: diQuesti.filter(sulCantiere).length,
    commesse: new Set([
      ...diQuesti.map((m) => m.assegnato_order_id).filter((x): x is string => !!x),
      ...(montaggi ?? []).filter((x) => x.orderId && classePerId.get(x.mezzoId) === vista).map((x) => x.orderId as string),
    ]).size,
    documenti: diQuesti.filter(daSistemare).length,
    fermi: diQuesti.filter(fermo).length,
    nonVisti: diQuesti.filter(nonVisto).length,
    letti: diQuesti.some((m) => ultimeViste?.has(m.id)),
  };

  // Il parco in due numeri: quanto vale (acquisti segnati) e quanto costa in un anno (stima).
  const parco = useMemo(() => {
    if (!diQuesti.length) return null;
    const oggi = oggiIso();
    let valore = 0;
    let costoAnno = 0;
    for (const m of diQuesti) {
      valore += Number(m.valore_acquisto ?? 0);
      costoAnno += costoAnnuoMezzo(
        m,
        (costiParco?.documenti ?? []).filter((d) => d.mezzo_id === m.id),
        (costiParco?.manutenzioni ?? []).filter((x) => x.mezzo_id === m.id),
        oggi,
      ).totale;
    }
    return { valore, costoAnno };
  }, [diQuesti, costiParco]);

  const nomeNuovo = vista === "attrezzatura" ? "Nuova attrezzatura" : "Nuovo mezzo";
  const apriNuovo = () => setNuovo({ codice: null });
  const chiudiNuovo = (aperto: boolean) => {
    if (aperto) return;
    setNuovo(null);
    if (codiceNuovo) {
      const next = new URLSearchParams(searchParams);
      next.delete("nuovo");
      setSearchParams(next, { replace: true });
    }
  };

  const vedePedaggi = vista === "mezzo" && (perms.isAdmin || (perms.canViewCosts && perms.canViewOrders));
  const mancaPedaggi = useMeseSenzaFile(vedePedaggi);
  const avvisoPedaggi = mancaPedaggi ? tr("Manca il file di {mese}", { mese: new Date(`${mancaPedaggi}-15T12:00:00Z`).toLocaleDateString(intlCampo(), { month: "long" }) }) : undefined;

  const azioni = (
    <div className={cn("flex items-center gap-1.5", incorporata ? "ml-auto max-sm:hidden" : "max-sm:w-full")}>
      <ScansionaMezzoButton onLibero={(codice) => setNuovo({ codice })} className={cn(BOTTONE_SECONDARIO, "max-sm:h-9")} />
      {vista === "attrezzatura" && (
        <Button
          size="sm"
          variant="outline"
          className={cn(BOTTONE_SECONDARIO, "max-sm:h-9 max-sm:w-9 max-sm:p-0")}
          onClick={() => navigate("/azienda/mezzi/inventario")}
          aria-label={tr("Inventario")}
          title={tr("Inventario con lo scanner")}
        >
          <ClipboardCheck className="h-4 w-4 text-orange-600 dark:text-orange-300" /><span className="max-sm:hidden">{tr("Inventario")}</span>
        </Button>
      )}
      {vedePedaggi && (
        <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => navigate(`/azienda/mezzi/pedaggi${mancaPedaggi ? `?mese=${mancaPedaggi}` : ""}`)} title={avvisoPedaggi}>
          <Receipt className="h-4 w-4 text-orange-600" />{tr("Pedaggi Telepass")}
          {mancaPedaggi && <span className="size-2 rounded-full bg-amber-500" role="img" aria-label={avvisoPedaggi} />}
        </Button>
      )}
      {puoModificare && diQuesti.length > 0 && (
        <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => setEtichette(true)}>
          <QrCode className="h-4 w-4 text-orange-600 dark:text-orange-300" />{tr("Etichette QR")}
        </Button>
      )}
      {puoModificare && (
        <Button
          size="sm"
          onClick={apriNuovo}
          className={cn(BOTTONE_NUOVO, "max-sm:h-9 max-sm:flex-1")}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />{nomeNuovo}
        </Button>
      )}
    </div>
  );

  // Telefono (pagina dentro Manodopera e Mezzi): scansione e «+» tondi sulla riga Mezzi ·
  // Attrezzature, al posto della barra arancio a tutta larghezza (decisione del founder, 23/11/2026).
  const azioniTelefono = incorporata && (
    <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:hidden">
      <ScansionaMezzoButton onLibero={(codice) => setNuovo({ codice })} />
      {vista === "attrezzatura" && (
        <Button size="icon" variant="outline" className="h-9 w-9 rounded-full" onClick={() => navigate("/azienda/mezzi/inventario")} aria-label={tr("Inventario")}>
          <ClipboardCheck className="h-4 w-4 text-orange-600 dark:text-orange-300" />
        </Button>
      )}
      {vedePedaggi && (
        <Button size="icon" variant="outline" className="h-9 w-9 rounded-full" onClick={() => navigate("/azienda/mezzi/pedaggi")} aria-label={tr("Pedaggi Telepass")}>
          <Receipt className="h-4 w-4 text-orange-600" />
        </Button>
      )}
      {puoModificare && (
        <Button size="icon" onClick={apriNuovo} aria-label={nomeNuovo}
          className="h-9 w-9 rounded-full bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm">
          <Plus className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );

  // Come raggruppare: da computer sta nella barra dei filtri, da telefono sulla riga degli elenchi.
  const sceltaVista = diQuesti.length > 0 && (
        <div role="group" aria-label={tr("Vista")} className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm max-sm:ml-0 max-sm:gap-1.5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none">
          {visteRaggruppa.map((v) => {
            const nome = v === "tipo" ? (vista === "attrezzatura" ? "Per categoria" : "Per tipo") : v === "dove" ? "Dove sono" : "Elenco";
            return (
              <button
                key={v}
                type="button"
                aria-pressed={per === v}
                aria-label={nome}
                onClick={() => cambiaPer(v)}
                className={cn(
                  "tap-compact rounded-md px-2.5 py-1 text-xs font-medium transition-colors max-sm:h-9 max-sm:text-sm max-sm:rounded-full max-sm:border max-sm:px-3.5 max-sm:py-0",
                  per === v ? "bg-orange-50 text-orange-700 max-sm:border-orange-200" : "text-slate-600 hover:text-slate-900 max-sm:border-border max-sm:bg-background",
                )}
              >
                {/* Da telefono una parola sola: sta nella riga degli elenchi. */}
                <span className="sm:hidden">{v === "tipo" ? tr("Per tipo") : v === "dove" ? tr("Dove sono") : tr("Elenco")}</span>
                <span className="max-sm:hidden">{nome}</span>
              </button>
            );
          })}
        </div>
  );

  const nDaControllare = daControllare.length + guasti.length;

  return (
    <div className="space-y-3">
      {incorporata ? (
        // La frase resta per i lettori di schermo: in vista era una riga di testo sopra i comandi (25/11/2026).
        <p className="sr-only">
          {vista === "attrezzatura"
            ? tr("Attrezzi e ponteggi: dove sono, chi li ha, manutenzioni e verifiche. Con l'etichetta QR si trovano dal telefono.")
            : tr("Assicurazioni, revisioni e tagliandi di furgoni e mezzi d'opera, con l'avviso prima che scadano.")}
        </p>
      ) : (
        <div className="flex flex-col gap-3 testata-pagina rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-orange-50/40 px-3 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5 dark:border-border">
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)] sm:h-10 sm:w-10">
              <Truck className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold leading-tight tracking-tight text-slate-900 sm:text-2xl dark:text-foreground">{tr("Mezzi e attrezzature")}</h1>
              <p className="mt-0.5 hidden text-sm text-slate-500 sm:block dark:text-muted-foreground">
                {tr("Furgoni, mezzi e attrezzi: assicurazioni, revisioni e tagliandi, con l'avviso prima che scadano.")}
              </p>
            </div>
          </div>
          {azioni}
        </div>
      )}

      {/* Due elenchi, mezzi e attrezzature; accanto come raggrupparli (06/10/2026). */}
      <div className="flex flex-wrap items-center gap-2">
      <div className="grid flex-1 grid-cols-2 gap-1 rounded-xl border bg-muted/60 p-1 sm:inline-grid sm:flex-none max-sm:flex max-sm:flex-none max-sm:gap-1.5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0" role="tablist" aria-label={tr("Mezzi o attrezzature")}>
        {(["mezzo", "attrezzatura"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={vista === c}
            onClick={() => cambiaVista(c)}
            className={cn(
              "relative flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors max-sm:rounded-full max-sm:border max-sm:px-3.5",
              vista === c ? "bg-background text-foreground shadow-sm max-sm:border-orange-200 max-sm:bg-orange-50 max-sm:text-orange-700 max-sm:shadow-none dark:max-sm:border-orange-500/30 dark:max-sm:bg-orange-500/10 dark:max-sm:text-orange-300" : "text-muted-foreground hover:text-foreground max-sm:border-border max-sm:bg-background",
            )}
          >
            {c === "mezzo" ? <Truck className="h-4 w-4 max-sm:hidden" aria-hidden="true" /> : <Wrench className="h-4 w-4 max-sm:hidden" aria-hidden="true" />}
            {c === "mezzo" ? tr("Mezzi") : tr("Attrezzature")}
            <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground max-sm:hidden">{quanti[c]}</span>
            {vista !== c && problemi[c] > 0 && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500" aria-label={tr("{valore} da controllare", { valore: String(problemi[c] ?? "") })} />
            )}
          </button>
        ))}
      </div>
      {azioniTelefono}
      {isMobile && sceltaVista}
      {incorporata && azioni}
      </div>

      {/* I riquadri contano e filtrano, come nei subappaltatori; da telefono i due che chiedono di fare qualcosa. */}
      {diQuesti.length > 0 && (isMobile ? (
          // Telefono: una riga sola (come Attività e Calendario), non due riquadri.
          <p className="flex flex-wrap items-center gap-x-1 px-1 text-[13px] text-muted-foreground">
            {(vista === "mezzo"
              ? [
                  { chiave: "documenti" as const, testo: `${numeri.documenti} ${numeri.documenti === 1 ? "documento" : "documenti"} da sistemare`, n: numeri.documenti, tono: "text-red-700 dark:text-red-300" },
                  { chiave: "fermi" as const, testo: `${numeri.fermi} ${numeri.fermi === 1 ? "fermo" : "fermi"}`, n: numeri.fermi, tono: "text-amber-700 dark:text-amber-300" },
                ]
              : [
                  { chiave: "fermi" as const, testo: `${numeri.fermi} ${numeri.fermi === 1 ? "ferma" : "ferme"}`, n: numeri.fermi, tono: "text-amber-700 dark:text-amber-300" },
                  { chiave: "non_visti" as const, testo: `${numeri.nonVisti} non ${numeri.nonVisti === 1 ? "vista" : "viste"}`, n: numeri.nonVisti, tono: "text-amber-700 dark:text-amber-300" },
                ]).map((v, i) => (
              <Fragment key={v.chiave}>
                {i > 0 && <span aria-hidden="true">·</span>}
                <button type="button" aria-pressed={filtroRiquadro === v.chiave} onClick={() => alterna(v.chiave)}
                  className={cn("underline-offset-2 hover:underline", v.n > 0 && `font-semibold ${v.tono}`, filtroRiquadro === v.chiave && "underline")}>
                  {v.testo}
                </button>
              </Fragment>
            ))}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-sm lg:grid-cols-4">
            <Riquadro
              label={vista === "mezzo" ? tr("Mezzi") : tr("Attrezzature")}
              value={diQuesti.length}
              hint={[
                parco && parco.costoAnno > 0 ? `circa ${euroTondi(parco.costoAnno)} l'anno` : null,
                parco && parco.valore > 0 ? `valore ${euroTondi(parco.valore)}` : null,
              ].filter(Boolean).join(" · ") || undefined}
              tone="blue"
              active={filtroRiquadro === null}
              onClick={() => setFiltroRiquadro(null)}
            />
            <Riquadro
              label={tr("Sui cantieri")}
              value={numeri.cantieri}
              hint={numeri.commesse > 0 ? (numeri.commesse === 1 ? tr("su 1 commessa") : tr("su {commesse} commesse", { commesse: String(numeri.commesse ?? "") })) : tr("nessuno al lavoro")}
              tone="green"
              active={filtroRiquadro === "cantieri"}
              onClick={() => alterna("cantieri")}
            />
            {vista === "mezzo" ? (
              <Riquadro
                label={tr("Documenti da sistemare")}
                value={numeri.documenti}
                hint={numeri.documenti > 0 ? tr("scaduti, in scadenza o mancanti") : tr("tutti in regola")}
                tone={numeri.documenti > 0 ? "red" : "green"}
                active={filtroRiquadro === "documenti"}
                onClick={() => alterna("documenti")}
              />
            ) : (
              <Riquadro
                label={tr("Non viste")}
                value={numeri.nonVisti}
                hint={numeri.letti ? tr("da più di {GIORNI_NON_VISTO} giorni", { GIORNI_NON_VISTO: String(GIORNI_NON_VISTO ?? "") }) : tr("si contano con le etichette QR")}
                tone={numeri.nonVisti > 0 ? "amber" : "slate"}
                active={filtroRiquadro === "non_visti"}
                onClick={() => alterna("non_visti")}
              />
            )}
            <Riquadro
              label={vista === "mezzo" ? tr("Fermi") : tr("Ferme")}
              value={numeri.fermi}
              hint={numeri.fermi > 0 ? tr("in officina, fuori servizio o con un guasto") : (vista === "mezzo" ? tr("tutti in servizio") : tr("tutte in servizio"))}
              tone={numeri.fermi > 0 ? "amber" : "green"}
              active={filtroRiquadro === "fermi"}
              onClick={() => alterna("fermi")}
            />
          </div>
        ))}

      {/* Con pochi elementi si vedono tutti: ricerca e filtro servono da sei in su. */}
      {diQuesti.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {diQuesti.length > 5 && <>
          <div className={cn(RICERCA_BARRA, "max-sm:basis-full")}>
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
              placeholder={vista === "attrezzatura" ? tr("Cerca nome, codice, persona") : tr("Cerca nome, targa, persona")}
              className="h-8 pl-8 text-xs"
              aria-label={vista === "attrezzatura" ? tr("Cerca attrezzature") : tr("Cerca mezzi")}
            />
          </div>
          {/* Da telefono il filtro per tipo lo fanno già i gruppi: una riga in meno. Il bottone delle
              categorie resta da tablet in su (sotto i 768px il filtro non c'è, il bottone sì). */}
          <div className="flex gap-2 empty:hidden max-sm:hidden">
            {!isMobile && (
              <Select value={filtro} onValueChange={setFiltro}>
                <SelectTrigger className={TENDINA_STATO_BARRA} aria-label={vista === "attrezzatura" ? tr("Filtra per categoria") : tr("Filtra per tipo")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {vista === "attrezzatura" ? (
                    <>
                      <SelectItem value={TUTTI}>{tr("Tutte le categorie")}</SelectItem>
                      {categorieAttrezzi.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                      <SelectItem value={SENZA}>{tr("Senza categoria")}</SelectItem>
                    </>
                  ) : (
                    <>
                      <SelectItem value={TUTTI}>{tr("Tutti i tipi")}</SelectItem>
                      {TIPI_VEICOLO.map((t) => <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>)}
                    </>
                  )}
                </SelectContent>
              </Select>
            )}
            {vista === "attrezzatura" && puoModificare && (
              <Button variant="outline" size="icon" className="shrink-0 max-sm:hidden" onClick={() => setGestisciCategorie(true)} aria-label={tr("Gestisci le categorie")} title={tr("Gestisci le categorie")}>
                <Settings2 className="h-4 w-4" />
              </Button>
            )}
          </div>
          </>}
          {/* Avvisi: due bottoni nella barra, non due fasce sopra l'elenco (22/12/2026). */}
          {nDaControllare > 0 && (
            <Popover key={vista}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:h-9")}>
                  <AlertTriangle className="text-amber-600" aria-hidden="true" />
                  {tr("Da controllare")}
                  <span className="font-semibold tabular-nums text-amber-700">{nDaControllare}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="max-h-[60vh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto p-2">
                <ul className="divide-y divide-border">
                  {guasti.map((g) => (
                    <li key={`guasto-${g.id}`}>
                      <Link
                        to={`/azienda/mezzi/${g.mezzo_id}`}
                        className="flex items-center gap-3 rounded-lg px-1 py-2 hover:bg-muted"
                      >
                        <Wrench className="h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">{nomeMezzo.get(g.mezzo_id)}</span>
                          <span className="block truncate text-xs text-slate-600">
                            {tr(tipoSegnalazioneLabel(g.tipo))}, {formatData(giornoItaliano(g.created_at))}{g.descrizione ? `: ${g.descrizione}` : ""}
                          </span>
                        </span>
                        <Badge variant="outline" className="shrink-0 border-red-200 bg-red-50 text-[11px] text-red-700">
                          {g.stato === "in_lavorazione" ? tr("In lavorazione") : tr("Da vedere")}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                  {daControllare.map((s) => (
                    <li key={`${s.origine}-${s.riferimento_id}`}>
                      <Link
                        to={`/azienda/mezzi/${s.mezzo_id}`}
                        className="flex items-center gap-3 rounded-lg px-1 py-2 hover:bg-muted"
                      >
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${PALLINO[s.stato]}`} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {s.mezzo_nome}{s.targa ? ` · ${s.targa}` : ""}
                          </span>
                          <span className="block truncate text-xs text-slate-600">{descriviScadenza(s)}</span>
                        </span>
                        <Badge variant="outline" className={`shrink-0 text-[11px] ${STATO_SCADENZA_BADGE[s.stato].cls}`}>
                          {tr(STATO_SCADENZA_BADGE[s.stato].label)}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
                    </PopoverContent>
            </Popover>
          )}
          {/* I mezzi senza voce di listino: senza, nei rendiconti nascono a prezzo zero (28/11/2026). */}
          {vista === "mezzo" && companyId && (
            <MezziSenzaVoceListino companyId={companyId}
              puoModificare={!!perms.canEditOrders && !!perms.canViewOrderAmounts && !perms.solaLettura} />
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {!isMobile && sceltaVista}
            <div ref={setPostoColonne} className="empty:hidden" />
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          {tr("Non riesco a caricare i mezzi.")}{" "}
          <button type="button" className="font-semibold underline" onClick={() => refetch()}>{tr("Riprova")}</button>
        </div>
      ) : diQuesti.length === 0 ? (
        // Telefono: una riga e basta. Anche da tablet niente secondo bottone:
        // il «Nuovo» c'è già in alto.
        <div className="rounded-2xl border border-dashed bg-card px-6 py-14 text-center max-sm:px-3 max-sm:py-5">
          {vista === "attrezzatura"
            ? <Wrench className="mx-auto h-10 w-10 text-muted-foreground/50 max-sm:hidden" aria-hidden="true" />
            : <Truck className="mx-auto h-10 w-10 text-muted-foreground/50 max-sm:hidden" aria-hidden="true" />}
          <h2 className="mt-3 text-base font-semibold max-sm:mt-0 max-sm:text-sm max-sm:font-normal max-sm:text-muted-foreground">
            {vista === "attrezzatura" ? tr("Nessuna attrezzatura ancora") : tr("Nessun mezzo ancora")}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground max-sm:hidden">
            {vista === "attrezzatura"
              ? tr("Aggiungi trapani, demolitori, betoniere e i ponteggi a metri quadri: poi stampi le etichette QR e dal cantiere si segna dove li lasciate.")
              : tr("Aggiungi furgoni e mezzi d'opera: poi carichi assicurazione, revisione e tagliandi, e ti avvisiamo prima delle scadenze.")}
          </p>
        </div>
      ) : filtrati.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {riquadro ? tr("Nessuno in questo riquadro.") : tr("Niente corrisponde alla ricerca.")}
          {riquadro && (
            <button type="button" className="ml-1 font-medium text-orange-700 underline underline-offset-2 dark:text-orange-300" onClick={() => setFiltroRiquadro(null)}>
              {tr("Mostra tutti")}
            </button>
          )}
        </p>
      ) : per === "elenco" ? (
        <ElencoMezzi
          righe={filtrati}
          classe={vista}
          libero={libero}
          perMezzo={perMezzo}
          guastiPerMezzo={guastiPerMezzo}
          mancanzePer={mancanzePer}
          disponibilita={disponibilita}
          nomeCategoria={nomeCategoria}
          ultimeViste={ultimeViste}
          postoColonne={postoColonne}
        />
      ) : per === "dove" ? (
        // Dove sono: i cantieri (i più pieni prima), i posti scritti a mano, a bordo dei mezzi, con le persone, in sede.
        <div className={TABELLONE_GRUPPI}>
          {posti.map((g, i) => {
            const mezziQui = g.righe.map((r) => r.mezzo);
            return (
              <SezioneApribile
                key={g.chiave}
                className={larghezzaGruppo(g.righe.length)}
                titolo={g.etichetta}
                icona={ICONA_POSTO[g.tipo]}
                conteggio={conta(vista, mezziQui.length)}
                avviso={daSistemareTesto(mezziQui.filter((m) => daSistemare(m) || fermo(m)).length)}
                dettaglio={g.orderId ? (
                  <Link to={`/azienda/ordini/${g.orderId}`} className="font-medium text-orange-700 hover:underline dark:text-orange-300">{tr("Apri la commessa")}</Link>
                ) : undefined}
                aperta={apriGruppo(i, filtrati.length)}
              >
                <ul className={gruppoPiccolo(g.righe.length) ? RIGHE_COLONNA : RIGHE_GRIGLIA}>
                  {g.righe.map(({ mezzo: m, quantita }) => (
                    <RigaMezzo
                      key={m.id}
                      mezzo={m}
                      copertina={m.foto_path ? copertine?.get(m.foto_path) : undefined}
                      scadenze={perMezzo.get(m.id) ?? []}
                      nGuasti={guastiPerMezzo.get(m.id) ?? 0}
                      disponibilita={disponibilita?.get(m.id)}
                      ultimaVista={ultimeViste?.get(m.id)}
                      mancanze={mancanzePer.get(m.id)}
                      mostra="tipo"
                      nomeCategoria={m.categoria_id ? nomeCategoria.get(m.categoria_id) : undefined}
                      quantitaQui={quantita != null ? { quantita, montata: g.tipo !== "magazzino" } : undefined}
                      libero={libero}
                    />
                  ))}
                </ul>
              </SezioneApribile>
            );
          })}
        </div>
      ) : (
        // Per tipo (o categoria): i gruppi piccoli affiancati, i grandi a tutta riga.
        <div className={TABELLONE_GRUPPI}>
          {gruppi.map((g, i) => (
            <SezioneApribile
              key={g.chiave}
              className={larghezzaGruppo(g.righe.length)}
              titolo={g.titolo}
              iconaNodo={<IconaMezzo tipo={vista === "mezzo" ? g.chiave : "attrezzatura"} className="h-4 w-4 shrink-0 text-slate-500 dark:text-muted-foreground" />}
              conteggio={conta(vista, g.righe.length)}
              buono={suiCantieriTesto(g.righe.filter(sulCantiere).length)}
              avviso={daSistemareTesto(g.righe.filter((m) => daSistemare(m) || fermo(m)).length)}
              aperta={apriGruppo(i, filtrati.length)}
            >
              <ul className={gruppoPiccolo(g.righe.length) ? RIGHE_COLONNA : RIGHE_GRIGLIA}>
                {g.righe.map((m) => (
                  <RigaMezzo
                    key={m.id}
                    mezzo={m}
                    copertina={m.foto_path ? copertine?.get(m.foto_path) : undefined}
                    scadenze={perMezzo.get(m.id) ?? []}
                    nGuasti={guastiPerMezzo.get(m.id) ?? 0}
                    disponibilita={disponibilita?.get(m.id)}
                    ultimaVista={ultimeViste?.get(m.id)}
                    mancanze={mancanzePer.get(m.id)}
                    mostra="posto"
                    libero={libero}
                  />
                ))}
              </ul>
            </SezioneApribile>
          ))}
        </div>
      )}

      <MezzoFormDialog
        open={!!nuovo}
        onOpenChange={chiudiNuovo}
        classe={vista}
        codiceIniziale={nuovo?.codice ?? null}
        onSalvato={(id) => navigate(`/azienda/mezzi/${id}`)}
      />
      {companyId && (
        <EtichetteQrDialog
          open={etichette}
          onOpenChange={setEtichette}
          voci={filtrati.map((m) => ({
            id: m.id,
            codice: m.codice ?? null,
            nome: m.nome,
            sotto: m.targa ?? (m.categoria_id ? nomeCategoria.get(m.categoria_id) : null) ?? null,
          }))}
          classe={vista}
          companyId={companyId}
          azienda={nomeAzienda}
        />
      )}
      <CategorieAttrezziDialog open={gestisciCategorie} onOpenChange={setGestisciCategorie} conteggi={conteggiCategorie} />
    </div>
  );
}

/** Cosa manca, in parole: «Manca: bollo», «Mancano: assicurazione, revisione». */
const testoMancanze = (m: DocumentoRichiesto[]) =>
  `${m.length === 1 ? "Manca" : "Mancano"}: ${m.map((d) => d.etichetta).join(", ")}`;

/** La scadenza da guardare per prima: la peggiore, e tra queste la più vicina; se è tutto valido, la prossima. */
function scadenzaDaMostrare(scadenze: MezzoScadenza[]): MezzoScadenza | undefined {
  const peggiore = statoPeggiore(scadenze.map((s) => s.stato));
  return scadenze
    .filter((s) => s.stato === peggiore)
    .sort((a, b) => (a.data_scadenza ?? "9999").localeCompare(b.data_scadenza ?? "9999"))[0];
}

/** Dove si trova, in parole, anche per le attrezzature a quantità (i ponteggi). */
function dovePerElenco(m: MezzoConAssegnazione, d: MezzoDisponibilita | undefined, libero: string, t: ReturnType<typeof useT>): string {
  if (m.gestione === "quantita") {
    if (!d || d.in_uso <= 0) return libero;
    return d.cantieri > 0
      ? t(d.cantieri === 1 ? "{quantita} montati su 1 cantiere" : "{quantita} montati su {n} cantieri", { quantita: formatQuantita(d.in_uso, m.unita_misura), n: d.cantieri })
      : t("{quantita} montati", { quantita: formatQuantita(d.in_uso, m.unita_misura) });
  }
  const posto = doveSiTrova(m, libero);
  return posto.etichetta;
}

function RigaMezzo({
  mezzo: m, copertina, scadenze, nGuasti, disponibilita, ultimaVista, mancanze, mostra, nomeCategoria, quantitaQui, libero,
}: {
  mezzo: MezzoConAssegnazione;
  copertina: string | undefined;
  scadenze: MezzoScadenza[];
  nGuasti: number;
  disponibilita: MezzoDisponibilita | undefined;
  ultimaVista: string | undefined;
  /** I documenti che mancano (undefined finché non si sa). */
  mancanze: DocumentoRichiesto[] | undefined;
  /** Nella seconda riga: dove si trova (nella vista per tipo) o di che tipo è (nella vista «Dove sono»). */
  mostra: "posto" | "tipo";
  nomeCategoria?: string;
  /** Nella vista «Dove sono», per le attrezzature a quantità: quanto ce n'è in questo posto. */
  quantitaQui?: { quantita: number; montata: boolean };
  libero: string;
}) {
  const t = useT();
  const peggiore = statoPeggiore(scadenze.map((s) => s.stato));
  const urgente = peggiore && peggiore !== "valido" ? scadenzaDaMostrare(scadenze) : undefined;
  const stato = statoMezzo(m.stato);
  const aQuantita = m.gestione === "quantita";
  const attrezzo = (m.classe ?? classeDi(m.tipo)) === "attrezzatura";
  const contatore = m.contatore != null ? formatContatore(m.contatore, m.contatore_unita) : null;

  let dettaglio: string;
  if (aQuantita && quantitaQui) {
    dettaglio = quantitaQui.montata
      ? t("{quantita} montati", { quantita: formatQuantita(quantitaQui.quantita, m.unita_misura) })
      : t("{quantita} in magazzino su {totale}", { quantita: formatQuantita(quantitaQui.quantita, m.unita_misura), totale: formatQuantita(m.quantita_totale, m.unita_misura) });
  } else if (aQuantita) {
    const d = disponibilita;
    dettaglio = d
      ? [
          formatQuantita(d.quantita_totale, m.unita_misura),
          d.in_uso > 0 ? dovePerElenco(m, d, "", t) : null,
          t("{quantita} in magazzino", { quantita: formatQuantita(d.disponibile, m.unita_misura) }),
        ].filter(Boolean).join(" · ")
      : formatQuantita(m.quantita_totale, m.unita_misura);
  } else if (mostra === "tipo") {
    // Il posto è il titolo del gruppo: qui il tipo, e chi lo ha se è sul cantiere con qualcuno.
    dettaglio = [
      attrezzo ? nomeCategoria ?? null : t(tipoMezzoLabel(m.tipo)),
      m.assegnato_order_id && m.assegnato_persona ? t("con {persona}", { persona: m.assegnato_persona }) : null,
      contatore,
    ].filter(Boolean).join(" · ");
  } else {
    // Il tipo è il titolo del gruppo: qui dove si trova.
    dettaglio = [dovePerElenco(m, disponibilita, libero, t), m.gestione !== "quantita" && m.assegnato_order_id ? m.assegnato_persona : null, contatore].filter(Boolean).join(" · ");
  }

  // «Non visto da…» solo per gli attrezzi che sono già stati letti almeno una volta:
  // chi non usa le etichette non si ritrova l'elenco pieno di avvisi.
  const giorniNonVisto = attrezzo && ultimaVista ? giorniTra(giornoItaliano(ultimaVista), oggiIso()) : 0;
  const percentuale = aQuantita && !quantitaQui && disponibilita && disponibilita.quantita_totale > 0
    ? Math.min(100, Math.round((disponibilita.in_uso / disponibilita.quantita_totale) * 100))
    : null;
  const mancano = mancanze ?? [];
  // Il pallino dice lo stato peggiore: guasto o scaduto in rosso, in scadenza o documenti mancanti in giallo.
  const pallino = nGuasti > 0 || peggiore === "scaduto" ? "scaduto"
    : peggiore === "in_scadenza" || mancano.length > 0 ? "in_scadenza"
    : peggiore;
  const pallinoTesto = nGuasti > 0 ? t("Segnalazioni da vedere")
    : peggiore && peggiore !== "valido" ? t(STATO_SCADENZA_BADGE[peggiore].label)
    : mancano.length > 0 ? t("Documenti mancanti")
    : peggiore ? t(STATO_SCADENZA_BADGE[peggiore].label) : "";

  return (
    <li className="flex min-w-0 items-center bg-white dark:bg-card">
      <Link
        to={`/azienda/mezzi/${m.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 transition-colors hover:bg-orange-50/40 max-sm:px-3 max-sm:py-2.5 dark:hover:bg-orange-500/10"
      >
        {copertina ? (
          <img src={copertina} alt="" loading="lazy" className="h-10 w-12 shrink-0 rounded-lg border object-cover" />
        ) : (
          // Sul telefono l'icona del tipo ripete il titolo del gruppo e toglieva spazio al nome.
          <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 max-sm:hidden dark:bg-muted dark:text-muted-foreground">
            <IconaMezzo tipo={m.tipo} className="h-5 w-5" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold">{m.nome}</span>
            {m.targa && <span className="shrink-0 rounded border px-1 font-mono text-[11px] text-slate-600 dark:text-muted-foreground">{m.targa}</span>}
            {attrezzo && m.codice && <span className="shrink-0 rounded border px-1 font-mono text-[11px] text-slate-500 max-sm:hidden dark:text-muted-foreground">{m.codice}</span>}
            {m.stato !== "in_servizio" && (
              <Badge variant="outline" className={`shrink-0 px-1.5 py-0 text-[10px] ${stato.cls}`}>{t(stato.label)}</Badge>
            )}
          </span>
          {dettaglio && <span className="block truncate text-xs text-muted-foreground">{dettaglio}</span>}
          {percentuale != null && (
            <span className="mt-1 block h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-500/10" aria-hidden="true">
              <span className="block h-full rounded-full bg-orange-400" style={{ width: `${percentuale}%` }} />
            </span>
          )}
          {nGuasti > 0 && (
            <span className="mt-0.5 block truncate text-xs font-medium text-red-700 dark:text-red-300">
              {nGuasti === 1 ? t("1 segnalazione dal campo da vedere") : t("{nGuasti} segnalazioni dal campo da vedere", { nGuasti: String(nGuasti ?? "") })}
            </span>
          )}
          {urgente && (
            // Sul telefono un solo avviso per riga, il più grave: il resto è nella scheda.
            <span className={`mt-0.5 block truncate text-xs font-medium ${peggiore === "scaduto" ? "text-red-700" : "text-amber-700"} ${nGuasti > 0 ? "max-sm:hidden" : ""}`}>
              {descriviScadenza(urgente)}
            </span>
          )}
          {mancano.length > 0 && (
            <span className={`mt-0.5 block truncate text-xs font-medium text-amber-700 ${nGuasti > 0 || urgente ? "max-sm:hidden" : ""}`} title={testoMancanze(mancano)}>{testoMancanze(mancano)}</span>
          )}
          {giorniNonVisto > GIORNI_NON_VISTO && (
            <span className="mt-0.5 block truncate text-xs font-medium text-amber-700 dark:text-amber-300">{t("Non visto da {giorniNonVisto} giorni", { giorniNonVisto: String(giorniNonVisto ?? "") })}</span>
          )}
        </span>
        {pallino && (
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${PALLINO[pallino]}`}
            title={pallinoTesto}
            aria-label={pallinoTesto}
          />
        )}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground max-sm:hidden" aria-hidden="true" />
      </Link>
      {/* Lo storico percorsi sul telefono si apre dalla scheda del mezzo (scheda Viaggi). */}
      {mezzoHaRegistroViaggi(m) && <Link className="mr-2 grid size-9 shrink-0 max-sm:hidden place-items-center rounded-md text-slate-600 hover:bg-muted hover:text-primary dark:text-muted-foreground"
        to={`/azienda/mezzi/${m.id}?tab=viaggi&vista=mappa`} aria-label={t("Storico percorsi di {nome}", { nome: String(m.nome ?? "") })} title={t("Storico percorsi")}>
        <Route className="size-4" />
      </Link>}
    </li>
  );
}

/**
 * L'elenco a tabella: una riga per mezzo con dove si
 * trova, lo stato, la scadenza da guardare e i documenti che mancano.
 */
function ElencoMezzi({
  righe, classe, libero, perMezzo, guastiPerMezzo, mancanzePer, disponibilita, nomeCategoria, ultimeViste, postoColonne,
}: {
  righe: MezzoConAssegnazione[];
  classe: MezzoClasse;
  libero: string;
  perMezzo: Map<string, MezzoScadenza[]>;
  guastiPerMezzo: Map<string, number>;
  mancanzePer: Map<string, DocumentoRichiesto[]>;
  disponibilita: Map<string, MezzoDisponibilita> | undefined;
  nomeCategoria: Map<string, string>;
  ultimeViste: Map<string, string> | undefined;
  postoColonne: HTMLElement | null;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [tabella, setTabella] = useState<HTMLDivElement | null>(null);
  const attrezzi = classe === "attrezzatura";
  const oggi = oggiIso();
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026). Mezzi e attrezzature
  // hanno ognuno la sua scelta, perché le colonne non sono le stesse.
  const colonneMezzi = useTabellaAScelta<MezzoConAssegnazione>(attrezzi ? "attrezzature" : "mezzi", [
    { chiave: "nome", titolo: attrezzi ? t("Attrezzatura") : t("Mezzo"), prima: true, valore: (m) => m.nome },
    { chiave: "targa", titolo: attrezzi ? t("Codice") : t("Targa"), valore: (m) => (attrezzi ? m.codice : m.targa) || null },
    { chiave: "tipo", titolo: attrezzi ? t("Categoria") : t("Tipo"),
      valore: (m) => (attrezzi ? (m.categoria_id ? nomeCategoria.get(m.categoria_id) ?? null : null) : t(tipoMezzoLabel(m.tipo))) },
    { chiave: "dove", titolo: t("Dove"), valore: (m) => dovePerElenco(m, disponibilita?.get(m.id), libero, t) },
    { chiave: "assegnato", titolo: t("Assegnato a"), valore: (m) => m.assegnato_persona || null },
    { chiave: "stato", titolo: t("Stato"), valore: (m) => t(statoMezzo(m.stato).label) },
    { chiave: "scadenza", titolo: t("Scadenza da guardare"), valore: (m) => scadenzaDaMostrare(perMezzo.get(m.id) ?? [])?.data_scadenza ?? null },
    { chiave: "documenti", titolo: attrezzi ? t("Ultima lettura QR") : t("Documenti"),
      valore: (m) => (attrezzi ? ultimeViste?.get(m.id) ?? null : mancanzePer.get(m.id)?.length ?? null) },
    { chiave: "contatore", titolo: attrezzi ? t("Quantità / ore") : t("Km / ore"), destra: true,
      valore: (m) => (m.gestione === "quantita" ? m.quantita_totale ?? null : m.contatore ?? null) },
    { chiave: "marca", titolo: t("Marca"), valore: (m) => m.marca || null },
    { chiave: "modello", titolo: t("Modello"), valore: (m) => m.modello || null },
    ...(attrezzi ? [{ chiave: "matricola", titolo: t("Matricola"), valore: (m: MezzoConAssegnazione) => m.matricola || null }] : []),
  ]);
  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border bg-white shadow-sm">
      {postoColonne && createPortal(<SceltaColonne colonne={colonneMezzi.scelta} compatto />, postoColonne)}
      <BarraScorrimentoOrizzontale contenitore={tabella} className="mx-3" />
      <Table wrapperRef={setTabella} className="whitespace-nowrap [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3">
        <TableHeader>
          <TableRow>{colonneMezzi.teste("h-9 px-3 align-middle font-medium text-muted-foreground")}</TableRow>
        </TableHeader>
        <TableBody>
          {colonneMezzi.ordina(righe).map((m) => {
            const scadenza = scadenzaDaMostrare(perMezzo.get(m.id) ?? []);
            const guasti = guastiPerMezzo.get(m.id) ?? 0;
            const mancano = mancanzePer.get(m.id);
            const stato = statoMezzo(m.stato);
            const richiesti = documentiRichiesti(m).length > 0;
            const lettura = ultimeViste?.get(m.id);
            const giorniLettura = lettura ? giorniTra(giornoItaliano(lettura), oggi) : null;
            return (
              <TableRow key={m.id} className="cursor-pointer" onClick={() => navigate(`/azienda/mezzi/${m.id}`)}>
                {colonneMezzi.celle({
                  nome: (
                <TableCell className="max-w-[240px]">
                  <div className="flex items-center gap-1.5">
                  <Link to={`/azienda/mezzi/${m.id}`} onClick={(e) => e.stopPropagation()} className="tap-compact min-w-0 truncate font-medium text-slate-900 hover:text-orange-700">
                    {m.nome}
                  </Link>
                  {mezzoHaRegistroViaggi(m) && <Link to={`/azienda/mezzi/${m.id}?tab=viaggi&vista=mappa`} onClick={e => e.stopPropagation()}
                    aria-label={t("Storico percorsi di {nome}", { nome: String(m.nome ?? "") })} title={t("Storico percorsi")}
                    className="tap-compact grid size-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-muted hover:text-primary">
                    <Route className="size-3.5" />
                  </Link>}
                  </div>
                </TableCell>
                  ),
                  targa: (
                <TableCell className="font-mono text-xs">{(attrezzi ? m.codice : m.targa) || "—"}</TableCell>
                  ),
                  tipo: (
                <TableCell className="text-sm text-slate-600 dark:text-muted-foreground">
                  {classe === "attrezzatura" ? (m.categoria_id ? nomeCategoria.get(m.categoria_id) : null) ?? "—" : t(tipoMezzoLabel(m.tipo))}
                </TableCell>
                  ),
                  dove: (
                <TableCell className="max-w-[220px] truncate text-sm text-slate-600 dark:text-muted-foreground">{dovePerElenco(m, disponibilita?.get(m.id), libero, t)}</TableCell>
                  ),
                  assegnato: (
                <TableCell>{m.assegnato_persona || "—"}</TableCell>
                  ),
                  stato: (
                <TableCell className="whitespace-nowrap text-sm">
                  {m.stato !== "in_servizio"
                    ? <Badge variant="outline" className={`px-1.5 py-0 text-[11px] ${stato.cls}`}>{t(stato.label)}</Badge>
                    : <span className="text-emerald-700 dark:text-emerald-300">{t("In servizio")}</span>}
                  {guasti > 0 && <span className="ml-1.5 text-xs font-medium text-red-700 dark:text-red-300">{guasti === 1 ? t("1 guasto") : t("{guasti} guasti", { guasti: String(guasti ?? "") })}</span>}
                </TableCell>
                  ),
                  scadenza: (
                <TableCell className="max-w-[340px] text-sm">
                  {scadenza ? (
                    <span className={cn("flex min-w-0 items-center gap-1.5", scadenza.stato === "scaduto" ? "text-red-700 dark:text-red-300" : scadenza.stato === "in_scadenza" ? "text-amber-700 dark:text-amber-300" : "text-slate-600 dark:text-muted-foreground")}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${PALLINO[scadenza.stato]}`} aria-hidden="true" />
                      <span className="truncate">{descriviScadenza(scadenza)}</span>
                    </span>
                  ) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                  ),
                  documenti: (
                <TableCell className="max-w-[220px] text-sm">
                  {attrezzi ? (
                    lettura
                      ? <span className={giorniLettura != null && giorniLettura > GIORNI_NON_VISTO ? "font-medium text-amber-700 dark:text-amber-300" : "text-slate-600 dark:text-muted-foreground"}>{formatData(giornoItaliano(lettura))}</span>
                      : <span className="text-muted-foreground">—</span>
                  ) : mancano && mancano.length > 0
                    ? <span className="block truncate font-medium text-amber-700 dark:text-amber-300" title={testoMancanze(mancano)}>{testoMancanze(mancano)}</span>
                    : richiesti && mancano ? <span className="text-emerald-700 dark:text-emerald-300" title={t("Ci sono tutti i documenti richiesti")}>{t("Completi")}</span>
                    : <span className="text-muted-foreground">—</span>}
                </TableCell>
                  ),
                  contatore: (
                <TableCell className="whitespace-nowrap text-right text-sm tabular-nums text-slate-600 dark:text-muted-foreground">
                  {m.gestione === "quantita"
                    ? formatQuantita(m.quantita_totale, m.unita_misura)
                    : m.contatore != null ? formatContatore(m.contatore, m.contatore_unita) : "—"}
                </TableCell>
                  ),
                  marca: (
                <TableCell>{m.marca || "—"}</TableCell>
                  ),
                  modello: (
                <TableCell>{m.modello || "—"}</TableCell>
                  ),
                  matricola: (
                <TableCell>{m.matricola || "—"}</TableCell>
                  ),
                })}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
