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
import { BOTTONE_SECONDARIO, type VoceAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { Fragment, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, ChevronRight, ClipboardCheck, Euro, FileWarning, HardHat, LayoutGrid, List, Loader2, MapPin, OctagonAlert, QrCode, Search, Settings2,
  Receipt, Route, Truck, UserRound, Warehouse, Wrench, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useMeseSenzaFile } from "@/hooks/usePedaggi";
import { usePermissions } from "@/hooks/usePermissions";
import { useMezziAuthorization } from "@/hooks/useMezziAuthorization";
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
import { LinguetteFiltro } from "@/components/mezzi/LinguetteFiltro";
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
  in_scadenza: "bg-orange-400",
  valido: "bg-emerald-500",
};
/** Oltre questi giorni senza una lettura del QR, l'attrezzo si segnala come «non visto». */
const GIORNI_NON_VISTO = 60;

const classeMezzo = (m: Pick<MezzoConAssegnazione, "classe" | "tipo">): MezzoClasse => m.classe ?? classeDi(m.tipo);

/** Come raggruppare: elenco, per tipo o categoria, oppure per posto. */
type Raggruppa = "tipo" | "dove" | "elenco";
type FiltroRiquadro = "cantieri" | "documenti" | "fermi" | "non_visti";
const ICONA_VISTA: Record<Raggruppa, LucideIcon> = { elenco: List, tipo: LayoutGrid, dove: MapPin };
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
/** Gli stessi, corti: stanno nelle linguette del filtro. */
const NOME_CORTO: Partial<Record<MezzoTipo, string>> = {
  furgone: "Furgoni", autocarro: "Autocarri", autovettura: "Auto", macchina_movimento_terra: "Escavatori",
  sollevamento: "Gru e piattaforme", rimorchio: "Rimorchi", altro: "Altri mezzi",
};
const conta = (classe: MezzoClasse, n: number) =>
  classe === "attrezzatura" ? (n === 1 ? "1 attrezzatura" : `${n} attrezzature`) : (n === 1 ? "1 mezzo" : `${n} mezzi`);
const daSistemareTesto = (n: number) => (n > 0 ? `${n} da sistemare` : null);
const suiCantieriTesto = (n: number) => (n > 0 ? `${n} sui cantieri` : null);

const euroTondi = (n: number) =>
  n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: true });

/** Scheda di Manodopera e Mezzi: titolo e schede li dà la pagina, i pulsanti salgono in testata. */
export default function MezziList() {
  const tr = useT();
  const navigate = useNavigate();
  const perms = usePermissions();
  const puoModificare = (perms.canEditMezzi || perms.isAdmin) && !perms.solaLettura;
  const azioniMezzi = useMezziAuthorization();
  const companyId = useEffectiveCompanyId();
  const { effectiveCompany, company } = useAuth();
  const nomeAzienda = (effectiveCompany ?? company)?.name ?? "";

  const [searchParams, setSearchParams] = useSearchParams();
  const vista: MezzoClasse = searchParams.get("vista") === "attrezzature" ? "attrezzatura" : "mezzo";
  const isMobile = useIsMobile();
  const telefono = useIsMobile(640);
  const stretto = useIsMobile(1024);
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

  // Il parco in due numeri: quanto vale (acquisti segnati) e quanto costa in un anno (stima), anche riga per riga.
  const costoPer = useMemo(() => {
    const oggi = oggiIso();
    return new Map(diQuesti.map((m) => [m.id, costoAnnuoMezzo(
      m,
      (costiParco?.documenti ?? []).filter((d) => d.mezzo_id === m.id),
      (costiParco?.manutenzioni ?? []).filter((x) => x.mezzo_id === m.id),
      oggi,
    ).totale]));
  }, [diQuesti, costiParco]);
  const parco = useMemo(() => !diQuesti.length ? null : {
    valore: diQuesti.reduce((s, m) => s + Number(m.valore_acquisto ?? 0), 0),
    costoAnno: [...costoPer.values()].reduce((s, c) => s + c, 0),
  }, [diQuesti, costoPer]);
  const vedeCosti = perms.isAdmin || !!perms.canViewCosts;

  // I tipi (o le categorie) che ci sono davvero, col conteggio: si sceglie senza aprire una tendina.
  const icona = (tipo: string) => <IconaMezzo tipo={tipo} className="size-3.5" />;
  const senzaCategoria = diQuesti.filter((m) => !m.categoria_id || !nomeCategoria.has(m.categoria_id)).length;
  const linguette = [
    { id: TUTTI, nome: vista === "mezzo" ? tr("Tutti") : tr("Tutte"), quanti: diQuesti.length },
    ...(vista === "mezzo"
      ? TIPI_VEICOLO.map((x) => ({ id: x.value as string, nome: tr(NOME_CORTO[x.value] ?? x.label), icona: icona(x.value), quanti: diQuesti.filter((m) => m.tipo === x.value).length }))
      : [
        ...categorieAttrezzi.map((c) => ({ id: c.id, nome: c.nome, quanti: diQuesti.filter((m) => m.categoria_id === c.id).length })),
        { id: SENZA, nome: tr("Senza categoria"), quanti: senzaCategoria },
      ]).filter((x) => x.quanti > 0 || x.id === filtro),
  ];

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

  const apriPedaggi = () => navigate(`/azienda/mezzi/pedaggi${mancaPedaggi ? `?mese=${mancaPedaggi}` : ""}`);
  // Da telefono e tablet in testata restano la scansione e «Nuovo»; inventario, pedaggi ed etichette stanno nel menu.
  const altre: VoceAltre[] = !stretto ? [] : [
    ...(vista === "attrezzatura" ? [{ etichetta: tr("Inventario"), icona: ClipboardCheck, onSelect: () => navigate("/azienda/mezzi/inventario") }] : []),
    ...(vedePedaggi ? [{ etichetta: tr("Pedaggi Telepass"), icona: Receipt, onSelect: apriPedaggi }] : []),
    ...(!telefono && puoModificare && diQuesti.length > 0 ? [{ etichetta: tr("Etichette QR"), icona: QrCode, onSelect: () => setEtichette(true) }] : []),
  ];
  const azioni = <>
    <ScansionaMezzoButton onLibero={(codice) => setNuovo({ codice })} className={cn(BOTTONE_SECONDARIO, "max-sm:h-8 max-sm:w-8 max-sm:rounded-md")} />
    {!stretto && vista === "attrezzatura" && (
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => navigate("/azienda/mezzi/inventario")} title={tr("Inventario con lo scanner")}>
        <ClipboardCheck aria-hidden="true" />{tr("Inventario")}
      </Button>
    )}
    {!stretto && vedePedaggi && (
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={apriPedaggi} title={avvisoPedaggi}>
        <Receipt aria-hidden="true" />{tr("Pedaggi Telepass")}
        {mancaPedaggi && <span className="size-2 rounded-full bg-orange-500" role="img" aria-label={avvisoPedaggi} />}
      </Button>
    )}
    {!stretto && puoModificare && diQuesti.length > 0 && (
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setEtichette(true)}>
        <QrCode aria-hidden="true" />{tr("Etichette QR")}
      </Button>
    )}
  </>;

  // Due elenchi, mezzi e attrezzature; un segno su quello chiuso se ha qualcosa da controllare.
  const sceltaElenco = azioniMezzi.crea && (
    <VisteElenco comeSchede label={tr("Mezzi o attrezzature")} valore={vista} onCambia={cambiaVista} className="max-sm:[&>button]:h-8 max-sm:[&>button]:px-3"
      viste={(["mezzo", "attrezzatura"] as const).map((c) => ({
        id: c,
        nome: `${c === "mezzo" ? tr("Mezzi") : tr("Attrezzature")} (${quanti[c]})`,
        avviso: vista !== c && problemi[c] > 0 ? tr("{valore} da controllare", { valore: String(problemi[c]) }) : undefined,
      }))} />
  );
  // Come raggrupparli: nella barra dei filtri, a destra come le viste delle altre pagine.
  const nomeVista = (v: Raggruppa) => v === "tipo" ? (vista === "attrezzatura" && !telefono ? tr("Per categoria") : tr("Per tipo")) : v === "dove" ? tr("Dove sono") : tr("Elenco");
  const sceltaVista = (
    <VisteElenco label={tr("Vista")} valore={per} onCambia={cambiaPer} className="max-sm:ml-auto"
      // Da telefono bastano le icone: le viste stanno sulla riga degli avvisi, non su una loro.
      viste={visteRaggruppa.map((v) => ({ id: v, nome: nomeVista(v), aria: nomeVista(v), icona: telefono ? ICONA_VISTA[v] : undefined }))} />
  );

  const nDaControllare = daControllare.length + guasti.length;

  return (
    <div className="space-y-3">
      <ComandiPagina azioni={azioni} altre={altre} nuovo={puoModificare ? { etichetta: nomeNuovo, breve: tr("Nuovo"), onClick: apriNuovo } : undefined} />
      {/* La frase resta per i lettori di schermo: in vista era una riga di testo sopra i comandi (25/11/2026). */}
      <p className="sr-only">
        {vista === "attrezzatura"
          ? tr("Attrezzi e ponteggi: dove sono, chi li ha, manutenzioni e verifiche. Con l'etichetta QR si trovano dal telefono.")
          : tr("Assicurazioni, revisioni e tagliandi di furgoni e mezzi d'opera, con l'avviso prima che scadano.")}
      </p>

      {/* I numeri contano e filtrano, come nei subappaltatori; da telefono i due che chiedono di fare qualcosa. */}
      {telefono ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {sceltaElenco}
          {diQuesti.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1 px-1 text-[13px] text-muted-foreground">
              {(vista === "mezzo"
                ? [
                    { chiave: "documenti" as const, testo: `${numeri.documenti} ${numeri.documenti === 1 ? "documento" : "documenti"} da sistemare`, n: numeri.documenti, tono: "text-red-700 dark:text-red-300" },
                    { chiave: "fermi" as const, testo: `${numeri.fermi} ${numeri.fermi === 1 ? "fermo" : "fermi"}`, n: numeri.fermi, tono: "text-orange-700 dark:text-orange-300" },
                  ]
                : [
                    { chiave: "fermi" as const, testo: `${numeri.fermi} ${numeri.fermi === 1 ? "ferma" : "ferme"}`, n: numeri.fermi, tono: "text-orange-700 dark:text-orange-300" },
                    { chiave: "non_visti" as const, testo: `${numeri.nonVisti} non ${numeri.nonVisti === 1 ? "vista" : "viste"}`, n: numeri.nonVisti, tono: "text-orange-700 dark:text-orange-300" },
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
          )}
        </div>
      ) : (
        <OperationalSummary label={vista === "mezzo" ? tr("Mezzi") : tr("Attrezzature")} title={vista === "mezzo" ? tr("Mezzi") : tr("Attrezzature")} icon={vista === "mezzo" ? Truck : Wrench} destra={sceltaElenco}>
          <OperationalSummaryMetric
            label={tr("Totale")}
            value={diQuesti.length}
            hint={[
              vedeCosti && parco && parco.costoAnno > 0 ? `circa ${euroTondi(parco.costoAnno)} l'anno` : null,
              parco && parco.valore > 0 ? `valore ${euroTondi(parco.valore)}` : null,
            ].filter(Boolean).join(" · ") || undefined}
            icon={vista === "mezzo" ? Truck : Wrench}
            isLoading={isLoading}
            active={filtroRiquadro === null}
            onClick={() => setFiltroRiquadro(null)}
          />
          <OperationalSummaryMetric
            label={tr("Sui cantieri")}
            value={numeri.cantieri}
            hint={numeri.commesse > 0 ? (numeri.commesse === 1 ? tr("su 1 commessa") : tr("su {commesse} commesse", { commesse: String(numeri.commesse ?? "") })) : tr("nessuno al lavoro")}
            isLoading={isLoading}
            icon={HardHat}
            active={filtroRiquadro === "cantieri"}
            onClick={() => alterna("cantieri")}
          />
          {vista === "mezzo" ? (
            <OperationalSummaryMetric
              label={tr("Documenti da sistemare")}
              value={numeri.documenti}
              hint={numeri.documenti > 0 ? tr("scaduti, in scadenza o mancanti") : tr("tutti in regola")}
              tone="orange"
              isLoading={isLoading}
              icon={FileWarning}
              active={filtroRiquadro === "documenti"}
              onClick={() => alterna("documenti")}
            />
          ) : (
            <OperationalSummaryMetric
              label={tr("Non viste")}
              value={numeri.nonVisti}
              hint={numeri.letti ? tr("da più di {GIORNI_NON_VISTO} giorni", { GIORNI_NON_VISTO: String(GIORNI_NON_VISTO ?? "") }) : tr("si contano con le etichette QR")}
              tone="orange"
              isLoading={isLoading}
              icon={QrCode}
              active={filtroRiquadro === "non_visti"}
              onClick={() => alterna("non_visti")}
            />
          )}
          <OperationalSummaryMetric
            label={vista === "mezzo" ? tr("Fermi") : tr("Ferme")}
            value={numeri.fermi}
            hint={numeri.fermi > 0 ? tr("in officina, fuori servizio o con un guasto") : (vista === "mezzo" ? tr("tutti in servizio") : tr("tutte in servizio"))}
            tone="orange"
            isLoading={isLoading}
            icon={OctagonAlert}
            active={filtroRiquadro === "fermi"}
            onClick={() => alterna("fermi")}
          />
          {vedeCosti && parco && parco.costoAnno > 0 && (
            <OperationalSummaryMetric label={tr("Costo l'anno")} value={euroTondi(parco.costoAnno)} icon={Euro} isLoading={isLoading}
              hint={tr("Stima: assicurazione, bollo, rate e manutenzioni degli ultimi 12 mesi")} className="max-lg:hidden" />
          )}
        </OperationalSummary>
      )}

      {/* Con pochi elementi si vedono tutti: ricerca e filtro servono da sei in su. */}
      {diQuesti.length > 0 && (
        <BarraElenco label={vista === "attrezzatura" ? tr("Cerca attrezzature") : tr("Cerca mezzi")} classeFiltri="max-sm:flex-wrap"
          destra={<><div ref={setPostoColonne} className="empty:hidden" />{!telefono && sceltaVista}</>}
          sotto={!isMobile && diQuesti.length > 5 && linguette.length > 2 && (
            <LinguetteFiltro className="mt-2" label={vista === "attrezzatura" ? tr("Filtra per categoria") : tr("Filtra per tipo")}
              voci={linguette} scelta={filtro} onScegli={setFiltro} />
          )}>
          {diQuesti.length > 5 && <>
          <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
              placeholder={vista === "attrezzatura" ? tr("Cerca nome, codice, persona") : tr("Cerca nome, targa, persona")}
              className="h-8 pl-8 text-xs"
              aria-label={vista === "attrezzatura" ? tr("Cerca attrezzature") : tr("Cerca mezzi")}
            />
          </div>
          {/* Il bottone delle categorie resta da tablet in su; il filtro è nelle linguette qui sotto. */}
          <div className="flex gap-2 empty:hidden max-sm:hidden">
            {vista === "attrezzatura" && puoModificare && azioniMezzi.modifica && (
              <Button variant="outline" size="icon" className="h-8 w-8 shrink-0 max-sm:hidden" onClick={() => setGestisciCategorie(true)} aria-label={tr("Gestisci le categorie")} title={tr("Gestisci le categorie")}>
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
                  <AlertTriangle className="text-orange-600" aria-hidden="true" />
                  {tr("Da controllare")}
                  <span className="font-semibold tabular-nums text-orange-700">{nDaControllare}</span>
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
          {telefono && sceltaVista}
        </BarraElenco>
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
      ) : per === "elenco" && isMobile ? (
        // Da telefono le stesse righe degli altri raggruppamenti, una sotto l'altra: il posto e il tipo insieme.
        <ul className="elenco-telefono" aria-label={tr("Elenco")}>
          {filtrati.map((m) => (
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
          copertine={copertine}
          costoPer={vedeCosti ? costoPer : undefined}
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
          // Tutti quelli dell'elenco, da cercare lì; già spuntati solo quelli di un filtro in corso.
          preselezionati={filtrati.length < diQuesti.length ? filtrati.map((m) => m.id) : []}
          voci={diQuesti.map((m) => ({
            id: m.id,
            codice: m.codice ?? null,
            nome: m.nome,
            sotto: m.targa ?? (m.categoria_id ? nomeCategoria.get(m.categoria_id) : null) ?? null,
            gruppo: vista === "mezzo" ? tr(NOME_CORTO[m.tipo] ?? "Altri mezzi") : (m.categoria_id ? nomeCategoria.get(m.categoria_id) : null) ?? tr("Senza categoria"),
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

/** «Assicurazione · passata il 05/12/2026»: se manca spazio si accorcia il nome, mai la data. */
function ScadenzaCorta({ scadenza }: { scadenza: MezzoScadenza }) {
  const intera = descriviScadenza(scadenza);
  const taglio = intera.lastIndexOf(" · ");
  if (taglio < 0) return <span className="truncate" title={intera}>{intera}</span>;
  return (
    <span className="flex min-w-0" title={intera}>
      <span className="truncate">{intera.slice(0, taglio)}</span>
      <span className="shrink-0 whitespace-pre">{intera.slice(taglio).replace("scadenza passata il", "passata il")}</span>
    </span>
  );
}

/** Una cella sola: l'icona dice se è in cantiere, con una persona, su un furgone o fermo in sede. */
function DoveEChi({ mezzo: m, disponibilita, libero }: { mezzo: MezzoConAssegnazione; disponibilita: MezzoDisponibilita | undefined; libero: string }) {
  const t = useT();
  const aQuantita = m.gestione === "quantita";
  const tipo: TipoPosto = aQuantita ? ((disponibilita?.in_uso ?? 0) > 0 ? "cantiere" : "magazzino") : doveSiTrova(m, libero).tipo;
  const Icona = ICONA_POSTO[tipo];
  const dove = dovePerElenco(m, disponibilita, libero, t);
  const persona = !aQuantita && tipo !== "persona" ? m.assegnato_persona : null;
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", tipo === "magazzino" && "text-muted-foreground")} title={[dove, persona].filter(Boolean).join(" · ")}>
      <Icona className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 truncate">{dove}{persona && <span className="text-muted-foreground"> · {persona}</span>}</span>
    </span>
  );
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
  // Il pallino dice lo stato peggiore: guasto o scaduto in rosso, in scadenza o documenti mancanti in arancio.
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
            <span className={`mt-0.5 block truncate text-xs font-medium ${peggiore === "scaduto" ? "text-red-700" : "text-orange-700"} ${nGuasti > 0 ? "max-sm:hidden" : ""}`}>
              {descriviScadenza(urgente)}
            </span>
          )}
          {mancano.length > 0 && (
            <span className={`mt-0.5 block truncate text-xs font-medium text-orange-700 ${nGuasti > 0 || urgente ? "max-sm:hidden" : ""}`} title={testoMancanze(mancano)}>{testoMancanze(mancano)}</span>
          )}
          {giorniNonVisto > GIORNI_NON_VISTO && (
            <span className="mt-0.5 block truncate text-xs font-medium text-orange-700 dark:text-orange-300">{t("Non visto da {giorniNonVisto} giorni", { giorniNonVisto: String(giorniNonVisto ?? "") })}</span>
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
  righe, classe, libero, perMezzo, guastiPerMezzo, mancanzePer, disponibilita, nomeCategoria, ultimeViste, copertine, costoPer, postoColonne,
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
  copertine: Map<string, string> | undefined;
  /** Quanto costa ognuno in un anno (stima): manca per chi non vede i costi. */
  costoPer: Map<string, number> | undefined;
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
    { chiave: "dove", titolo: t("Dove e chi"), valore: (m) => dovePerElenco(m, disponibilita?.get(m.id), libero, t) },
    { chiave: "stato", titolo: t("Stato"), valore: (m) => t(statoMezzo(m.stato).label) },
    { chiave: "scadenza", titolo: t("Scadenza da guardare"), valore: (m) => scadenzaDaMostrare(perMezzo.get(m.id) ?? [])?.data_scadenza ?? null },
    ...(costoPer ? [{ chiave: "costo", titolo: t("Costo l'anno"), destra: true, spenta: attrezzi, aiuto: t("Stima: assicurazione, bollo, rate e manutenzioni degli ultimi 12 mesi"),
      valore: (m: MezzoConAssegnazione) => costoPer.get(m.id) || null }] : []),
    { chiave: "documenti", titolo: attrezzi ? t("Ultima lettura QR") : t("Documenti"),
      valore: (m) => (attrezzi ? ultimeViste?.get(m.id) ?? null : mancanzePer.get(m.id)?.length ?? null) },
    { chiave: "tipo", titolo: attrezzi ? t("Categoria") : t("Tipo"),
      valore: (m) => (attrezzi ? (m.categoria_id ? nomeCategoria.get(m.categoria_id) ?? null : null) : t(tipoMezzoLabel(m.tipo))) },
    { chiave: "contatore", titolo: attrezzi ? t("Quantità / ore") : t("Km / ore"), destra: true,
      valore: (m) => (m.gestione === "quantita" ? m.quantita_totale ?? null : m.contatore ?? null) },
    // Chi lo ha si legge già in «Dove e chi»: questa serve a chi vuole ordinare per persona.
    { chiave: "assegnato", titolo: t("Assegnato a"), spenta: true, valore: (m) => m.assegnato_persona || null },
    { chiave: "marca", titolo: t("Marca"), valore: (m) => m.marca || null },
    { chiave: "modello", titolo: t("Modello"), valore: (m) => m.modello || null },
    ...(attrezzi ? [{ chiave: "matricola", titolo: t("Matricola"), valore: (m: MezzoConAssegnazione) => m.matricola || null }] : []),
  ]);
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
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
                <TableCell className="max-w-[260px]">
                  <div className="flex items-center gap-2">
                  {m.foto_path && copertine?.get(m.foto_path)
                    ? <img src={copertine.get(m.foto_path)} alt="" loading="lazy" className="size-7 shrink-0 rounded-md border object-cover" />
                    : <span title={attrezzi ? undefined : t(tipoMezzoLabel(m.tipo))} className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-[color:var(--blu)] dark:text-slate-200">
                        <IconaMezzo tipo={m.tipo} className="size-4" />
                      </span>}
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
                <TableCell className="max-w-[260px] text-[13px]"><DoveEChi mezzo={m} disponibilita={disponibilita?.get(m.id)} libero={libero} /></TableCell>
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
                <TableCell className="max-w-[270px] text-[13px]">
                  {scadenza ? (
                    <span className={cn("flex min-w-0 items-center gap-1.5", scadenza.stato === "scaduto" ? "text-red-700 dark:text-red-300" : scadenza.stato === "in_scadenza" ? "text-orange-700 dark:text-orange-300" : "text-slate-600 dark:text-muted-foreground")}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${PALLINO[scadenza.stato]}`} aria-hidden="true" />
                      <ScadenzaCorta scadenza={scadenza} />
                    </span>
                  ) : <span className="text-muted-foreground">{t("Nessuna")}</span>}
                </TableCell>
                  ),
                  costo: (
                <TableCell className="text-right text-[13px] tabular-nums">
                  {costoPer?.get(m.id) ? euroTondi(costoPer.get(m.id)!) : <span className="text-muted-foreground">{t("Da segnare")}</span>}
                </TableCell>
                  ),
                  documenti: (
                <TableCell className="max-w-[200px] text-[13px]">
                  {attrezzi ? (
                    lettura
                      ? <span className={giorniLettura != null && giorniLettura > GIORNI_NON_VISTO ? "font-medium text-orange-700 dark:text-orange-300" : "text-slate-600 dark:text-muted-foreground"}>{formatData(giornoItaliano(lettura))}</span>
                      : <span className="text-muted-foreground">{t("Mai letto")}</span>
                  ) : mancano && mancano.length > 0
                    ? <span className="block truncate font-medium text-orange-700 dark:text-orange-300" title={testoMancanze(mancano)}>{testoMancanze(mancano)}</span>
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
