import { AnalisiSuRichiesta } from "./CatalogoAnalisi";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode, type RefObject } from "react";
import { ArrowRight, Calculator, CalendarDays, ChevronDown, Download, Layers, Plus, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { downloadQuotePdf } from "@/lib/preventivi/quotePdfDownload";
import {
  analizzaPreventivo, categorieCosto, centesimiCosto, costoCompletoVoce, dettaglioRisorse, euroAnalisi, numeroCosto, prezzoDaCosto, quoteCostiComuni, risorsaVuota, soldi,
  type AnalisiCosti, type PianoTrasferta, type QuotaCostiComuni, type StimaTempiSalvata, type RisorsaCosto, type TipoRisorsaCosto, type VoceAnalisi,
} from "@/lib/preventivi/analisiCosti";
import StimaCostiPanel, { type ContestoStima, type VistaStima } from "./StimaCostiPanel";
import ProposteCostiMultiple, { type RichiestaProposteCosti } from "./ProposteCostiMultiple";
import { ConfrontoConsuntivoCosti } from "./ConfrontoConsuntivoCosti";
import ProvenienzaCosto from "./ProvenienzaCosto";
import CalendarioPreventivo from "./CalendarioPreventivo";
import { aggiornaTrasferta, risorseTrasfertaEsistenti } from "@/lib/preventivi/stimaCostiStorici";
import { formatoDataStima, stimaTempiAggiornata } from "@/lib/preventivi/stimaTempistiche";
import { simulaPrezzoConCostiComuni, type ProiezionePrezzoAnalisi } from "@/lib/preventivi/analisiCostiEditor";
import { datiVocePerProposta } from "@/lib/preventivi/proposteAnalisiCosti";
import { applicaModificheAnalisi, type ModificaAnalisiProposta } from "@/lib/preventivi/anteprimaAnalisiCosti";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const ListinoFornitoreAnalisi = lazy(() => import("./ListinoFornitoreAnalisi"));

/** Segna il costo scritto direttamente nella riga, senza comporre le risorse. */
const FONTE_A_MANO = "Scritto a mano";
const FONTE_RICARICO = "Stima dal ricarico";

type Selezione = { tipo: "voce" | "fase" | "generale" | "totale" | "calendario"; id: string };
type RevisioneAnalisi = { id: string; nome: string; analisi: AnalisiCosti; voci: VoceAnalisi[]; imponibile: number };
type Uscita = "finestra" | "pannello" | null;
type Props = {
  ambitoConsuntivo?: { companyId: string; documentoId: string; tipo: "computo" | "preventivo" };
  title: string; numero: string; revisione: string; azienda?: string;
  open: boolean; onOpenChange: (aperto: boolean) => void; voceIniziale?: string; stimaIniziale?: boolean;
  analisi: AnalisiCosti; voci: VoceAnalisi[]; imponibile: number;
  revisioni?: RevisioneAnalisi[]; erroreRevisioni?: string;
  onSave?: (valore: AnalisiCosti) => Promise<void>; errore?: string; attesa?: boolean;
  onProiettaPrezzo?: (id: string, prezzo: number) => ProiezionePrezzoAnalisi | null;
  decimaliPrezzo?: 2 | 4;
  onPrezzo?: (id: string, prezzo: number) => void;
  onNuovaVoce?: (nome: string, quantita: number, unita: string) => string;
  onScegliAlternativa?: (id: string, alternative: string[]) => void;
  onListino?: (voce: VoceAnalisi) => Promise<RisorsaCosto[]>;
  onScaricaCliente?: () => Promise<void>;
  contestoStima?: ContestoStima;
};

const formato = (n: number | null) => n == null ? "—" : euroAnalisi.format(n);
const euro = (c: number | null) => c == null ? "—" : formato(soldi(c));
const pct = (n: number | null) => n == null ? "—" : n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) + "%";
/** Con queste unità la quantità non misura niente: il costo resta complessivo. */
const A_CORPO = /^(a\s*)?corpo$|^a\.?\s*c\.?$|^forfait$/i;
/** Nelle tabelle basta un decimale: due sembrano una precisione che una stima non ha. */
const pct1 = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) + "%";
const tariffa = (prezzo: number | null) => prezzo === null ? "—"
  : prezzo.toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: true }) + " €";
function nomeVoce(v: VoceAnalisi) {
  const primaRiga = v.descrizione.trim().split("\n")[0].trim();
  const primaFrase = primaRiga.split(/[.,;]\s/)[0].trim();
  return primaFrase.length >= 24 ? primaFrase : primaRiga || "Lavorazione";
}
const stileSelect = "h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm";

export default function AnalisiCostiDialog(props: Props) {
  const tr = useT();
  const { open, onOpenChange, title } = props;
  const [idRevisione, scegliRevisione] = useState("");
  const archivio = props.revisioni?.find(r => r.id === idRevisione);
  // Le modifiche non salvate vivono nel contenuto: prima di chiudere si chiede, da qualunque parte si esca.
  const daSalvareRef = useRef(false);
  const [uscita, chiediUscita] = useState<Uscita>(null);
  const cambiaApertura = (aperta: boolean) => {
    if (!aperta && daSalvareRef.current) { chiediUscita("finestra"); return; }
    chiediUscita(null);
    onOpenChange(aperta);
  };
  const contenuto = archivio ? { ...props, revisione: archivio.nome, voci: archivio.voci, analisi: archivio.analisi,
    imponibile: archivio.imponibile, onSave: undefined, onNuovaVoce: undefined, onListino: undefined, onProiettaPrezzo: undefined,
    onPrezzo: undefined, ambitoConsuntivo: undefined, onScegliAlternativa: undefined, onScaricaCliente: undefined, contestoStima: undefined, voceIniziale: undefined } : props;
  return (
    <Dialog open={open} onOpenChange={cambiaApertura}>
      <DialogContent className="flex h-auto max-h-[min(900px,94dvh)] min-h-[min(520px,94dvh)] w-[min(1280px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b bg-slate-50 px-4 py-2.5 pr-12 sm:flex-row sm:items-baseline sm:gap-3 sm:space-y-0 sm:px-5 sm:pr-12">
          <DialogTitle className="flex shrink-0 items-center gap-2 text-base"><Calculator className="h-4 w-4 text-blue-700" aria-hidden="true" />{tr("Analisi costi")}</DialogTitle>
          <DialogDescription className="min-w-0 truncate">{[props.numero, title, contenuto.revisione].filter(Boolean).join(" · ")}</DialogDescription>
        </DialogHeader>
        {open && <ContenutoAnalisi key={archivio?.id ?? ""} {...contenuto} versioneSelezionata={archivio?.id ?? ""} onRevisione={scegliRevisione}
          daSalvareRef={daSalvareRef} uscita={uscita} onUscita={chiediUscita} />}
      </DialogContent>
    </Dialog>
  );
}

function ContenutoAnalisi(props: Props & {
  versioneSelezionata: string; onRevisione: (id: string) => void;
  daSalvareRef: MutableRefObject<boolean>; uscita: Uscita; onUscita: (uscita: Uscita) => void;
}) {
  const tr = useT();
  const { analisi, voci, imponibile, onSave, onProiettaPrezzo, onPrezzo, onScegliAlternativa, onListino, onScaricaCliente, contestoStima } = props;
  const [selezione, seleziona] = useState<Selezione | null>(props.voceIniziale ? { tipo: "voce", id: props.voceIniziale } : null);
  const [scheda, scegliScheda] = useState<"risorse" | "prezzo" | "stima">(props.voceIniziale && props.stimaIniziale && contestoStima ? "stima" : "risorse");
  const [vistaStima, scegliVistaStima] = useState<VistaStima>(props.stimaIniziale ? "rapida" : "costi");
  const titoloDettaglio = useRef<HTMLHeadingElement>(null);
  const origineDettaglio = useRef<HTMLElement | null>(null);
  const ricercaLavorazioni = useRef<HTMLInputElement>(null);
  const [modifiche, aggiorna] = useState<RisorsaCosto[] | null>(null);
  const [trasfertaModificata, modificaTrasferta] = useState<RisorsaCosto[] | null>(null);
  const [risorsaAperta, apriRisorsa] = useState<string | null>(null);
  const [gruppoModificato, cambiaGruppo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ricerca, cerca] = useState("");
  const [soloMancanti, filtra] = useState(false);
  const [soloDaPianificare, filtraTempi] = useState(false);
  const [selezionate, selezionaVoci] = useState<Set<string>>(() => new Set());
  const [richiesta, setRichiesta] = useState<RichiestaProposteCosti | null>(null);
  const [fornitoreAperto, apriFornitore] = useState<string | null>(null);
  const [metodo, cambiaMetodo] = useState<"ricarico" | "margine">("margine");
  const [obiettivo, cambiaObiettivo] = useState("20");
  const [confermaPrezzo, chiediConferma] = useState<number | null>(null);
  const [nuova, setNuova] = useState(false);
  const menuComuni = useRef<HTMLButtonElement>(null);
  const menuOpzioni = useRef<HTMLButtonElement>(null);
  const campoNuova = useRef<HTMLInputElement>(null);
  const [ricaricoUnico, setRicaricoUnico] = useState("30");
  const [nome, setNome] = useState("");
  const [quantita, setQuantita] = useState("1");
  const [unita, setUnita] = useState("a corpo");

  const calcolo = useMemo(() => analizzaPreventivo(analisi, voci, imponibile), [analisi, voci, imponibile]);
  const quote = useMemo(() => quoteCostiComuni(calcolo), [calcolo]);
  const corrente = selezione?.tipo === "voce" ? calcolo.righe.find(r => r.voce.id === selezione.id) : null;
  const quotaCorrente = corrente && quote.get(corrente.voce.id);
  const costoCorrente = corrente ? costoCompletoVoce(corrente, quotaCorrente) : null;
  const risorse = modifiche ?? (selezione?.tipo === "generale" ? analisi.generali
    : selezione?.tipo === "fase" ? analisi.fasi[selezione.id] ?? []
      : selezione ? analisi.voci[selezione.id] ?? [] : []);
  const costiFase = selezione?.tipo === "fase" ? calcolo.fasi.find(f => f.fase === selezione.id) : undefined;
  const ambitoSalvato = corrente?.dettaglio ?? costiFase ?? calcolo.generali;
  const dettaglio = modifiche ? dettaglioRisorse(risorse, corrente?.voce.quantita ?? null, ambitoSalvato.baseEsterna) : ambitoSalvato;
  const gruppo = gruppoModificato ?? (corrente ? analisi.alternative[corrente.voce.id] ?? "" : "");
  const tempiSalvati = corrente ? analisi.tempistiche?.[corrente.voce.id] : undefined;
  const sporco = modifiche !== null || gruppoModificato !== null || trasfertaModificata !== null;
  const { daSalvareRef, uscita, onUscita } = props;
  useEffect(() => {
    daSalvareRef.current = sporco;
    return () => { daSalvareRef.current = false; };
  }, [sporco, daSalvareRef]);
  const mostraTempistiche = scheda === "stima" && vistaStima === "tempi";
  const pannelloAperto = !!selezione;
  // Col dettaglio aperto lo spazio si dimezza: quantità e stato lasciano il posto a nome, costo e margine.
  const ridotta = pannelloAperto ? "lg:hidden" : "";
  const comandiTabellaBloccati = busy || sporco || !!richiesta || !!props.errore;
  const downloadInAttesa = busy || props.attesa;
  const analisiDaSalvare = sporco || !!props.errore;
  const vociConTempi = voci.filter(v => {
    const t = analisi.tempistiche?.[v.id];
    return v.inclusa && t && stimaTempiAggiornata(t, v);
  });
  const ultimaFine = vociConTempi.map(v => analisi.tempistiche![v.id].fine).sort().at(-1);
  const comuni = [...(trasfertaModificata ?? analisi.generali),
    ...(corrente ? analisi.fasi[corrente.voce.fase] ?? [] : [])];
  const percentuale = numeroCosto(obiettivo);
  const obiettivoValido = percentuale !== null && (metodo !== "margine" || percentuale < 100);
  const simulazione = scheda === "prezzo" && !sporco && corrente && onProiettaPrezzo && costoCorrente !== null
    ? simulaPrezzoConCostiComuni(calcolo, corrente.voce.id, percentuale, metodo,
      p => onProiettaPrezzo(corrente.voce.id, p), corrente.voce.quantita === 1 ? 2 : props.decimaliPrezzo)
    : null;
  const anteprimaTotale = calcolo.costiIncompleti || !voci.some(v => v.inclusa) ? null : prezzoDaCosto(soldi(calcolo.costo), percentuale, metodo);
  const gruppoCorrente = corrente && analisi.alternative[corrente.voce.id];
  const altreAlternative = gruppoCorrente ? voci.filter(v => analisi.alternative[v.id] === gruppoCorrente).map(v => v.id) : [];
  const filtro = ricerca.trim().toLocaleLowerCase("it");
  const analizzate = calcolo.righe.filter(r => r.voce.inclusa && !r.incompleto).length;
  const risultati = calcolo.righe.filter(r => (!soloMancanti || r.incompleto || quote.get(r.voce.id)?.parziale) &&
    (!soloDaPianificare || !analisi.tempistiche?.[r.voce.id] || !stimaTempiAggiornata(analisi.tempistiche[r.voce.id], r.voce)) &&
    [r.voce.codice, r.voce.descrizione, r.voce.descrizioneEstesa, r.voce.fase, analisi.alternative[r.voce.id]].filter(Boolean).join(" ").toLocaleLowerCase("it").includes(filtro));
  const gruppi = new Map<string, typeof risultati>();
  for (const r of risultati) {
    const fase = gruppi.get(r.voce.fase);
    if (fase) fase.push(r);
    else gruppi.set(r.voce.fase, [r]);
  }
  const destinazioni = voci.filter(v => selezionate.has(v.id));

  // Chiudendosi, il menu riporterebbe il fuoco sul suo pulsante: se si è scelto qualcosa va dove si è aperto.
  const sceltaDaMenu = useRef<RefObject<HTMLElement | null> | null>(null);
  function fuocoAllaScelta(e: Event) {
    const meta = sceltaDaMenu.current;
    sceltaDaMenu.current = null;
    if (!meta) return;
    e.preventDefault();
    requestAnimationFrame(() => meta.current?.focus());
  }
  function apri(prossima: Selezione | null, origine?: HTMLElement, vista?: VistaStima) {
    if (origine) origineDettaglio.current = origine;
    if (origine && (origine === menuComuni.current || origine === menuOpzioni.current)) sceltaDaMenu.current = titoloDettaglio;
    seleziona(prossima);
    scegliScheda(vista ? "stima" : prossima?.tipo === "totale" ? "prezzo" : "risorse");
    scegliVistaStima(vista ?? "costi");
    aggiorna(null);
    modificaTrasferta(null);
    apriRisorsa(null);
    cambiaGruppo(null);
    chiediConferma(null);
    requestAnimationFrame(() => (prossima ? titoloDettaglio.current : origineDettaglio.current)?.focus());
  }
  function esci(da: Uscita) {
    onUscita(null);
    if (da === "finestra") props.onOpenChange(false);
    else apri(null);
  }
  async function esegui(azione: () => Promise<void>) {
    setBusy(true);
    try { await azione(); }
    catch (e) { toast.error(e instanceof Error ? e.message : tr("Operazione non riuscita.")); }
    finally { setBusy(false); }
  }
  function selezionaGruppo(righe: typeof risultati, attive: boolean) {
    selezionaVoci(precedenti => {
      const nuove = new Set(precedenti);
      for (const { voce } of righe) {
        if (attive) nuove.add(voce.id);
        else nuove.delete(voce.id);
      }
      return nuove;
    });
  }
  function statoGruppo(righe: typeof risultati) {
    const scelte = righe.filter(r => selezionate.has(r.voce.id)).length;
    return scelte > 0 && scelte < righe.length ? "indeterminate" : scelte > 0;
  }
  function apriProposte(azione: RichiestaProposteCosti["azione"], fase?: string, elenco?: typeof voci) {
    const incluse = elenco ?? (fase === undefined ? destinazioni : voci.filter(r => r.fase === fase));
    if (!onSave || comandiTabellaBloccati || !incluse.length || (azione === "storico" && !contestoStima)) return;
    setRichiesta({ azione, fase, voci: incluse, tutte: voci, imponibile, analisi, contesto: contestoStima, onListino });
    seleziona(null);
    scegliScheda("risorse");
  }
  function chiudiProposte() {
    setRichiesta(null);
    requestAnimationFrame(() => ricercaLavorazioni.current?.focus());
  }
  function salvaProposte(proposte: ModificaAnalisiProposta[]) {
    if (!richiesta || !onSave || busy || !proposte.length) return;
    void esegui(async () => {
      const cambiata = richiesta.analisi !== analisi || richiesta.imponibile !== imponibile ||
        richiesta.contesto?.companyId !== contestoStima?.companyId || richiesta.contesto?.preventivoId !== contestoStima?.preventivoId ||
        JSON.stringify(richiesta.tutte.map(datiVocePerProposta)) !== JSON.stringify(voci.map(datiVocePerProposta));
      if (cambiata) throw new Error(tr("I dati dell’analisi sono cambiati. Chiudi l’anteprima e ricalcola le proposte."));
      await onSave(applicaModificheAnalisi(analisi, proposte));
      chiudiProposte();
      selezionaVoci(new Set());
      const costi = proposte.some(p => p.risorse?.length);
      const date = proposte.some(p => p.tempistiche);
      if (costi && date) toast.success(tr("Costi e date salvati"));
      else if (date) toast.success(tr("Date salvate"));
      else toast.success(proposte.length === 1 ? tr("Costo salvato") : tr("Costi salvati per {n} voci", { n: proposte.length }));
    });
  }
  function salvaCostoInRiga(voce: VoceAnalisi, testo: string) {
    if (!onSave || busy) return;
    const pulito = testo.trim();
    const n = pulito ? numeroCosto(pulito) : null;
    if (pulito && n === null) { toast.error(tr("Scrivi il costo in numeri, per esempio 70 o 12,50.")); return; }
    const aMisura = voce.quantita !== null && voce.quantita > 0;
    const righe: RisorsaCosto[] = n === null ? [] : [{ ...risorsaVuota("altro"), nome: tr("Costo complessivo"), unita: aMisura ? voce.unita.slice(0, 32) : "",
      prezzo: String(n), base: aMisura ? "unitaria" : "totale", fonte: FONTE_A_MANO }];
    void esegui(async () => {
      await onSave({ ...analisi, voci: { ...analisi.voci, [voce.id]: righe } });
      toast.success(tr("Costo salvato"));
    });
  }
  function applicaRicarico() {
    const r = numeroCosto(ricaricoUnico);
    if (!onSave || busy || r === null) { if (r === null) toast.error(tr("Scrivi il ricarico in percentuale, per esempio 30.")); return; }
    const nuove = { ...analisi.voci };
    let quante = 0;
    for (const riga of calcolo.righe) {
      const v = riga.voce;
      if (!v.inclusa || v.vendita === null || v.vendita <= 0 || (analisi.voci[v.id] ?? []).length || costoCompletoVoce(riga, quote.get(v.id)) !== null) continue;
      const costo = soldi(centesimiCosto(v.vendita / (1 + r / 100)));
      // Per unità: se poi cambia la quantità, il costo la segue.
      const perUnita = v.quantita !== null && v.quantita > 0 && !!v.unita.trim() && !A_CORPO.test(v.unita.trim());
      nuove[v.id] = [{ ...risorsaVuota("altro"), nome: tr("Costo complessivo"), ...(perUnita
        ? { unita: v.unita.slice(0, 32), base: "unitaria" as const, prezzo: String(Math.round(costo / v.quantita! * 1e6) / 1e6) }
        : { prezzo: String(costo) }), fonte: `${FONTE_RICARICO} ${r}%` }];
      quante++;
    }
    if (!quante) { toast.info(tr("Nessuna voce senza costo con un prezzo di vendita.")); return; }
    void esegui(async () => {
      await onSave({ ...analisi, voci: nuove });
      toast.success(quante === 1 ? tr("Costo salvato") : tr("Costi salvati per {n} voci", { n: quante }));
    });
  }
  async function scaricaAnalisi() {
    const { pdfAnalisiCosti } = await import("@/lib/preventivi/pdfAnalisiCosti");
    await downloadQuotePdf(pdfAnalisiCosti({ titolo: props.title, numero: props.numero, revisione: props.revisione, azienda: props.azienda }, calcolo, analisi.tempistiche),
      "analisi-costi-" + (props.numero || "bozza").replace(/[^a-zA-Z0-9-]/g, "-") + ".pdf");
  }
  async function salva() {
    if (!selezione || !onSave) return;
    const prossimo = { ...analisi, generali: trasfertaModificata ?? analisi.generali };
    if (selezione.tipo === "generale") prossimo.generali = risorse;
    if (selezione.tipo === "fase") prossimo.fasi = { ...analisi.fasi, [selezione.id]: risorse };
    if (selezione.tipo === "voce") {
      prossimo.voci = { ...analisi.voci, [selezione.id]: risorse };
      prossimo.alternative = { ...analisi.alternative, [selezione.id]: gruppo.trim() };
    }
    await onSave(prossimo);
    aggiorna(null);
    modificaTrasferta(null);
    apriRisorsa(null);
    cambiaGruppo(null);
    toast.success(tr("Analisi salvata"));
  }
  function salvaTempistiche(stima: StimaTempiSalvata) {
    if (!corrente || !onSave || busy) return;
    const id = corrente.voce.id;
    void esegui(async () => {
      await onSave({ ...analisi, tempistiche: { ...analisi.tempistiche, [id]: stima } });
      toast.success(tr("Tempistiche salvate"));
    });
  }
  function valutaStima(righe: RisorsaCosto[], piano: PianoTrasferta, calcolaPrezzo = true) {
    if (!corrente) return null;
    const id = corrente.voce.id;
    const proiezione = analizzaPreventivo({
      ...analisi,
      generali: aggiornaTrasferta(trasfertaModificata ?? analisi.generali, piano, true),
      voci: { ...analisi.voci, [id]: righe },
    }, voci, imponibile);
    const riga = proiezione.righe.find(r => r.voce.id === id);
    const costo = riga ? costoCompletoVoce(riga, quoteCostiComuni(proiezione).get(id)) : null;
    if (costo === null) return null;
    const venditaSuggerita = calcolaPrezzo && onProiettaPrezzo
      ? simulaPrezzoConCostiComuni(proiezione, id, percentuale, metodo, p => onProiettaPrezzo(id, p),
        corrente.voce.quantita === 1 ? 2 : props.decimaliPrezzo)?.netto ?? null
      : null;
    return { costo, margine: corrente.voce.vendita === null ? null : centesimiCosto(corrente.voce.vendita) - costo,
      venditaSuggerita, obiettivo: `${pct(percentuale)} di ${metodo}` };
  }
  function proponiStima(verso: RisorsaCosto[] | null, piano: PianoTrasferta) {
    if (verso) aggiorna(verso);
    if (piano.metodo !== "comuni") {
      modificaTrasferta(aggiornaTrasferta(trasfertaModificata ?? analisi.generali, piano));
    }
    scegliScheda("risorse");
    apriRisorsa(null);
  }
  function aggiungiRisorsa(risorsa: RisorsaCosto) {
    aggiorna([...risorse, risorsa]);
    apriRisorsa(risorsa.id);
    requestAnimationFrame(() => document.getElementById(`analisi-risorsa-${risorsa.id}`)?.scrollIntoView({ block: "nearest" }));
  }

  const incluse = calcolo.righe.filter(r => r.voce.inclusa);
  // Le lavorazioni hanno tutte il costo, ma manca un prezzo fra i costi comuni: va detto quello, non «mancano 20 costi».
  const soloComuniIncompleti = calcolo.costiIncompleti && incluse.every(r => !r.incompleto);
  // Si contano le voci senza un costo loro: una quota comune incompleta le toccherebbe tutte.
  const vociSenzaCosto = incluse.filter(r => r.incompleto).length;
  const costiMancanti = incluse.filter(r => costoCompletoVoce(r, quote.get(r.voce.id)) === null).length;
  const prezziMancanti = incluse.filter(r => r.voce.vendita === null).length;
  const nDaCompletare = calcolo.righe.filter(r => r.incompleto || quote.get(r.voce.id)?.parziale).length;
  const haCosti = calcolo.costo !== 0 || incluse.some(r => r.costo !== null && !r.incompleto);
  const margineDisponibile = !calcolo.incompleto && incluse.length > 0;
  const marginePct = margineDisponibile && imponibile > 0 ? soldi(calcolo.margine) / imponibile * 100 : null;
  const tonoMargine = marginePct == null ? "" : marginePct < 10 ? "text-red-700" : marginePct < 20 ? "text-amber-700" : "text-emerald-700";
  const riepilogo: [string, string, string, string][] = [
    [tr("Vendita netta"), incluse.length && prezziMancanti < incluse.length ? formato(imponibile) : "—", "", ""],
    [tr("Costo stimato"), haCosti ? euro(calcolo.costo) : "—", "", haCosti && costiMancanti > 0 ? tr("parziale") : ""],
    [tr("Margine previsto"), margineDisponibile ? euro(calcolo.margine) : "—", tonoMargine, marginePct == null ? "" : pct1(marginePct)],
  ];
  const daStimare = voci.filter(v => v.inclusa && calcolo.righe.some(r => r.voce.id === v.id && r.incompleto));
  const titoloPannello = corrente ? nomeVoce(corrente.voce) : selezione?.tipo === "fase" ? selezione.id
    : selezione?.tipo === "totale" ? tr("Simula il prezzo del preventivo") : selezione?.tipo === "calendario" ? tr("Calendario del preventivo") : tr("Costi dell’intero preventivo");
  const costoPannello = corrente ? costoCorrente : selezione?.tipo === "fase"
    ? costiFase?.costo ?? 0 : calcolo.generali.costo;
  const descrizioneCompleta = corrente?.voce.descrizioneEstesa?.trim() || corrente?.voce.descrizione.trim() || "";

  return <>
    <div className="flex min-h-0 flex-1 flex-col">
      {props.errore && <p role="alert" className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{props.errore}</p>}
      {props.erroreRevisioni && <p role="status" className="mx-4 mt-3 text-sm text-slate-600">{props.erroreRevisioni}</p>}
      {props.attesa ? <p role="status" className="p-4 text-sm">{tr("Caricamento analisi…")}</p> : richiesta
        ? <ProposteCostiMultiple richiesta={richiesta} busy={busy} applica={salvaProposte} chiudi={chiudiProposte} /> : <>
        <div className={`shrink-0 space-y-2 border-b px-3 py-2.5 sm:px-5 ${pannelloAperto ? "max-lg:hidden" : ""}`}>
          {!!props.revisioni?.length && <label className="flex flex-wrap items-center gap-2 text-xs">
            {tr("Versione dell’analisi")}
            <select className={stileSelect} value={props.versioneSelezionata} disabled={comandiTabellaBloccati} onChange={e => props.onRevisione(e.target.value)}>
              <option value="">{tr("Preventivo corrente")}</option>
              {props.revisioni.map(r => <option key={r.id} value={r.id}>{r.nome}</option>)}
            </select>
          </label>}
          <dl className="grid grid-cols-3 gap-2">
            {riepilogo.map(([nome, valore, tono, extra]) => <div key={nome} className="min-w-0 rounded-lg bg-slate-50 px-2.5 py-1.5 sm:px-3.5">
              <dt className="truncate text-xs text-slate-600">{nome}</dt>
              <dd className={`flex flex-wrap items-baseline gap-x-2 break-words text-sm font-semibold tabular-nums sm:text-lg ${tono}`}>{valore}{extra && <span className="text-xs font-medium opacity-80">{extra}</span>}</dd>
            </div>)}
          </dl>
          {(costiMancanti > 0 || prezziMancanti > 0) && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
            <div className="min-w-[13rem] flex-1 space-y-1.5">
              <p role="status" className="text-xs text-amber-900">{prezziMancanti > 0 ? tr("Da completare: {costi} costi · {prezzi} prezzi di vendita. Il margine sarà disponibile con tutti i dati.", { costi: vociSenzaCosto, prezzi: prezziMancanti })
                : soloComuniIncompleti ? tr("Manca un prezzo nei costi comuni: completalo e vedi il margine.")
                : vociSenzaCosto === 1 ? tr("Manca il costo di 1 lavorazione su {totale}: poi vedi il margine.", { totale: incluse.length })
                  : tr("Mancano i costi di {n} lavorazioni su {totale}: poi vedi il margine.", { n: vociSenzaCosto, totale: incluse.length })}</p>
              <div className="h-1 overflow-hidden rounded-full bg-amber-200/70" aria-hidden="true"><div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.round(analizzate / incluse.length * 100)}%` }} /></div>
            </div>
            {onSave && costiMancanti > 0 && !soloComuniIncompleti && <div className="flex flex-wrap items-center gap-2">
              {contestoStima && daStimare.length > 0 && <Button type="button" size="sm" className="h-9 shrink-0 gap-1.5 sm:h-8" disabled={comandiTabellaBloccati} onClick={() => apriProposte("storico", undefined, daStimare)}>
                <Sparkles className="h-4 w-4" aria-hidden="true" />{tr("Stima i costi mancanti")}
              </Button>}
              <form className="flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); applicaRicarico(); }}>
                <label className="flex items-center gap-1 text-xs text-slate-700">{tr("Ricarico")}
                  <Input aria-label={tr("Ricarico in percentuale")} className="h-9 w-14 bg-white px-2 text-right tabular-nums sm:h-8" inputMode="decimal" maxLength={6} value={ricaricoUnico} disabled={comandiTabellaBloccati} onChange={e => setRicaricoUnico(e.target.value)} />%</label>
                <Button type="submit" size="sm" variant="outline" className="h-9 bg-white sm:h-8" disabled={comandiTabellaBloccati} title={tr("Calcola un costo indicativo dal prezzo di vendita per le voci senza costo")}>{tr("Applica alle voci senza costo")}</Button>
              </form>
            </div>}
          </div>}
          {ultimaFine && <p className="text-xs text-slate-600">
            {tr("Tempistiche salvate per {n} di {totale} lavorazioni incluse · ultima fine stimata {data}", { n: vociConTempi.length, totale: voci.filter(v => v.inclusa).length, data: formatoDataStima(ultimaFine) })}
          </p>}
          {nuova && props.onNuovaVoce && <form className="flex flex-wrap items-end gap-2 rounded-lg border bg-slate-50 p-2.5" onSubmit={e => {
            e.preventDefault(); const q = numeroCosto(quantita);
            if (q === null || q <= 0 || !nome.trim() || !props.onNuovaVoce) return;
            apri({ tipo: "voce", id: props.onNuovaVoce(nome.trim(), q, unita.trim()) });
            setNuova(false); setNome("");
          }}>
              <label className="grid grow gap-1 text-xs">{tr("Lavorazione")}<Input ref={campoNuova} value={nome} maxLength={500} onChange={e => setNome(e.target.value)} required /></label>
              <label className="grid w-20 gap-1 text-xs">{tr("Quantità")}<Input value={quantita} onChange={e => setQuantita(e.target.value)} inputMode="decimal" required /></label>
              <label className="grid w-24 gap-1 text-xs">{tr("Unità")}<Input value={unita} maxLength={32} onChange={e => setUnita(e.target.value)} required /></label>
              <Button type="submit" size="sm">{tr("Componi costo")}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setNuova(false); menuOpzioni.current?.focus(); }}>{tr("Annulla")}</Button>
            </form>}
        </div>
        <div className="relative flex min-h-0 flex-1">
          <section className={`flex min-w-0 flex-1 flex-col ${pannelloAperto ? "max-lg:invisible" : ""}`} aria-label={tr("Lavorazioni analizzate")}>
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-5">
              <Input ref={ricercaLavorazioni} type="search" aria-label={tr("Cerca lavorazione")} placeholder={tr("Cerca lavorazione…")} value={ricerca} onChange={e => cerca(e.target.value)} className="h-9 min-w-32 flex-1 sm:h-8 sm:max-w-xs" />
              {(soloMancanti || nDaCompletare > 0) && <Filtro attivo={soloMancanti} onCambia={filtra}>{tr("Da completare")} {nDaCompletare}</Filtro>}
              {contestoStima && <Filtro attivo={soloDaPianificare} onCambia={filtraTempi}>{tr("Da pianificare")}</Filtro>}
              <span className={`ml-auto text-xs tabular-nums text-slate-600 max-sm:hidden ${pannelloAperto ? "lg:hidden" : ""}`}>{risultati.length === 1 ? tr("1 lavorazione") : tr("{n} lavorazioni", { n: risultati.length })}
                {!calcolo.incompleto && calcolo.ricarico !== null && <> · {tr("Ricarico {pct}", { pct: pct(calcolo.ricarico) })}</>}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button ref={menuComuni} type="button" variant="outline" size="sm" className="h-9 gap-1.5 text-xs sm:h-8" disabled={comandiTabellaBloccati} title={tr("Spese generali, trasferta e altri costi da dividere fra le lavorazioni")}>
                    <Layers className="h-4 w-4" aria-hidden="true" />{tr("Costi comuni")}{calcolo.comuni > 0 && <span className="tabular-nums">{euro(calcolo.comuni)}</span>}<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-80 max-w-[85vw] overflow-y-auto" onCloseAutoFocus={fuocoAllaScelta}>
                  <DropdownMenuItem onSelect={() => apri({ tipo: "generale", id: "" }, menuComuni.current ?? undefined)}>{tr("Intero preventivo")} · {euro(calcolo.generali.costo)}</DropdownMenuItem>
                  {calcolo.fasi.map(f => <DropdownMenuItem key={f.fase} onSelect={() => apri({ tipo: "fase", id: f.fase }, menuComuni.current ?? undefined)}>{f.fase} · {euro(f.costo)}</DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button ref={menuOpzioni} type="button" variant="ghost" size="sm" className="h-9 gap-1.5 text-xs sm:h-8" disabled={comandiTabellaBloccati}>{tr("Altro")}<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-w-[85vw]" onCloseAutoFocus={fuocoAllaScelta}>
                  <DropdownMenuItem onSelect={() => apri({ tipo: "totale", id: "" }, menuOpzioni.current ?? undefined)}><Calculator className="mr-2 h-4 w-4" aria-hidden="true" />{tr("Simula totale")}</DropdownMenuItem>
                  {(contestoStima || ultimaFine) && <DropdownMenuItem onSelect={() => apri({ tipo: "calendario", id: "" }, menuOpzioni.current ?? undefined)}><CalendarDays className="mr-2 h-4 w-4" aria-hidden="true" />{tr("Calendario")}</DropdownMenuItem>}
                  {props.onNuovaVoce && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => { sceltaDaMenu.current = campoNuova; setNuova(true); }}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />{tr("Nuova lavorazione dai costi")}</DropdownMenuItem></>}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {onSave && !!destinazioni.length && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-blue-100 bg-blue-50 px-3 py-2 sm:px-5">
              <span className="text-xs font-semibold text-blue-950">{destinazioni.length === 1 ? tr("1 voce selezionata") : tr("{n} voci selezionate", { n: destinazioni.length })}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button type="button" size="sm" className="h-8" disabled={comandiTabellaBloccati}>
                  {tr("Azioni sulle voci")}<ChevronDown aria-hidden="true" />
                </Button></DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {contestoStima && <DropdownMenuItem onSelect={() => apriProposte("storico")}>{tr("Proponi costi dai consuntivi")}</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => apriProposte("copia")}>{tr("Copia composizione costi")}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button type="button" size="sm" variant="ghost" className="h-8" disabled={comandiTabellaBloccati} onClick={() => selezionaVoci(new Set())}>{tr("Deseleziona")}</Button>
            </div>}
            {!risultati.length && <p className="p-4 text-sm text-slate-600">{tr("Nessuna lavorazione da mostrare.")}</p>}
            {!!risultati.length && <div className="min-h-0 overflow-auto">
              <table className={`w-full text-left text-sm max-sm:block ${pannelloAperto ? "" : "sm:min-w-[640px]"}`}>
                <thead className="sticky top-0 z-[1] bg-slate-50 text-xs text-slate-600 max-sm:block"><tr className="max-sm:block">
                  <th scope="col" className="py-2 pl-3 font-medium max-sm:block sm:pl-5">
                    <span className="flex items-center gap-2">{onSave && <Checkbox aria-label={tr("Seleziona tutte le voci visibili")} checked={statoGruppo(risultati)}
                      disabled={comandiTabellaBloccati} onCheckedChange={attivo => selezionaGruppo(risultati, attivo === true)} />}{tr("Lavorazione")}</span>
                  </th>
                  <th scope="col" className={`px-2 py-2 text-right font-medium max-sm:hidden ${ridotta}`}>{tr("Quantità")}</th>
                  <th scope="col" className="px-2 py-2 font-medium max-sm:hidden">{tr("Costo completo")}</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium max-sm:hidden">{tr("Vendita netta")}</th>
                  <th scope="col" className="px-2 py-2 pr-4 text-right font-medium max-sm:hidden">{tr("Margine")}</th>
                  <th scope="col" className={`px-2 py-2 font-medium max-sm:hidden ${ridotta}`}>{tr("Stato")}</th>
                </tr></thead>
                <tbody className="divide-y max-sm:block">{[...gruppi].map(([fase, righe]) => <Fragment key={fase}>
                  {fase && <tr className="bg-slate-100/80 max-sm:block"><td colSpan={6} className="px-3 py-1 max-sm:block sm:px-5">
                    <div className="flex items-center gap-2">
                      {onSave && <Checkbox aria-label={tr("Seleziona fase {fase}", { fase })} checked={statoGruppo(righe)} disabled={comandiTabellaBloccati}
                        onCheckedChange={attivo => selezionaGruppo(righe, attivo === true)} />}
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800">{fase} <span className="ml-1 font-normal text-slate-500">{righe.length}</span></span>
                      {onSave && contestoStima && <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-1.5 text-xs text-blue-800"
                        aria-label={tr("Stima fase {fase}", { fase })} disabled={comandiTabellaBloccati} onClick={() => apriProposte("storico", fase)}>
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />{tr("Stima fase")}
                      </Button>}
                      <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 px-1.5 text-xs" aria-label={tr("Costi della fase {fase}", { fase })}
                        disabled={comandiTabellaBloccati} onClick={e => apri({ tipo: "fase", id: fase }, e.currentTarget)}>{tr("Costi fase")}</Button>
                    </div>
                  </td></tr>}
                {righe.map(r => {
                  const quota = quote.get(r.voce.id);
                  const attiva = corrente?.voce.id === r.voce.id;
                  const tempistiche = analisi.tempistiche?.[r.voce.id];
                  const pieno = costoCompletoVoce(r, quota);
                  const margine = pieno === null || r.voce.vendita == null ? null : centesimiCosto(r.voce.vendita) - pieno;
                  const proprie = analisi.voci[r.voce.id] ?? [];
                  const daRicarico = proprie.length === 1 && proprie[0].fonte.startsWith(FONTE_RICARICO);
                  return <tr key={r.voce.id} className={`max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:px-3 max-sm:py-2 ${attiva ? "bg-blue-50" : "hover:bg-slate-50"}`}>
                    <td className="py-1.5 max-sm:col-span-2 max-sm:pt-0 sm:w-[42%] sm:min-w-[11rem] sm:pl-5 sm:pr-2">
                      <div className="flex min-w-0 items-start gap-2">
                      {onSave && <Checkbox aria-label={tr("Seleziona {voce}", { voce: nomeVoce(r.voce) })} className="mt-0.5" checked={selezionate.has(r.voce.id)}
                        disabled={comandiTabellaBloccati} onCheckedChange={attivo => selezionaGruppo([r], attivo === true)} />}
                      <div className="min-w-0 flex-1">
                      <button type="button" className="block w-full text-left font-medium text-blue-800 hover:underline disabled:opacity-60"
                        title={r.voce.descrizione} aria-expanded={attiva} disabled={comandiTabellaBloccati}
                        onClick={e => apri({ tipo: "voce", id: r.voce.id }, e.currentTarget)}>
                        <span className="line-clamp-2 break-words">
                          {r.voce.codice && <><span className="mr-1 inline-block rounded bg-slate-100 px-1.5 text-[10px] font-semibold tracking-wide text-slate-700">{r.voce.codice}</span>{" "}</>}
                          {nomeVoce(r.voce)}
                        </span>
                      </button>
                      {analisi.alternative[r.voce.id] && <p className="truncate text-xs text-slate-600">{analisi.alternative[r.voce.id]}</p>}
                      {tempistiche && contestoStima && <button type="button"
                        className="inline-flex max-w-full items-center gap-1 rounded text-xs text-slate-600 hover:text-blue-800 hover:underline"
                        disabled={comandiTabellaBloccati} aria-label={tr("Tempistiche di {voce}", { voce: nomeVoce(r.voce) })}
                        onClick={e => apri({ tipo: "voce", id: r.voce.id }, e.currentTarget, "tempi")}>
                        <CalendarDays className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">
                          {stimaTempiAggiornata(tempistiche, r.voce) ? tr("Fine {data}", { data: formatoDataStima(tempistiche.fine) }) : tr("Tempistiche da ricalcolare")}
                        </span>
                      </button>}
                      {!r.voce.inclusa && <p className="truncate text-xs text-slate-600 sm:hidden">{tr("Fuori dal totale")}</p>}
                      </div>
                      {contestoStima && !pannelloAperto && <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 max-sm:min-h-8 max-sm:px-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 focus-visible:ring-2"
                        aria-label={tr("Stima per {voce}", { voce: nomeVoce(r.voce) })} disabled={comandiTabellaBloccati}
                        onClick={e => apri({ tipo: "voce", id: r.voce.id }, e.currentTarget, "rapida")}>
                        <Sparkles className="h-3 w-3" aria-hidden="true" />{tr("Stima")}
                      </button>}
                      </div>
                    </td>
                    <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums max-sm:hidden ${ridotta}`}>{r.voce.quantita?.toLocaleString(intlCampo()) ?? "—"} {r.voce.unita}</td>
                    <td className="whitespace-nowrap py-1.5 tabular-nums max-sm:col-span-2 max-sm:flex max-sm:min-h-10 max-sm:items-center max-sm:justify-between max-sm:pb-0 sm:px-2"><span className="text-xs text-slate-600 sm:hidden">{tr("Costo")}</span>{(() => {
                      const aMano = proprie.length === 1 && proprie[0].fonte === FONTE_A_MANO ? proprie[0] : null;
                      if (!onSave || !(aMano || daRicarico || (!proprie.length && pieno === null))) return euro(pieno);
                      const aMisura = aMano ? aMano.base === "unitaria" : daRicarico && proprie[0].base === "unitaria" ? true : r.voce.quantita !== null && r.voce.quantita > 0;
                      const totaleRicarico = daRicarico ? numeroCosto(proprie[0].prezzo) : null;
                      const iniziale = aMano ? aMano.prezzo.replace(".", ",")
                        : totaleRicarico === null ? "" : String(Math.round(totaleRicarico / (aMisura && proprie[0].base !== "unitaria" ? r.voce.quantita! : 1) * 100) / 100).replace(".", ",");
                      return <span className="flex items-center gap-1.5">
                        <CostoInRiga key={iniziale} iniziale={iniziale} disabled={comandiTabellaBloccati}
                          etichetta={tr("Costo di {voce}", { voce: nomeVoce(r.voce) })} segnaposto={aMisura && r.voce.unita ? `€/${r.voce.unita}` : "€"} onSalva={t => salvaCostoInRiga(r.voce, t)} />
                        {pieno !== null && aMisura && r.voce.quantita !== 1 && <><span className="text-xs text-slate-600">€/{r.voce.unita || tr("unità")}</span><span className="text-xs text-slate-600 max-sm:order-first">= {euro(pieno)}</span></>}
                      </span>;
                    })()}</td>
                    <td className="whitespace-nowrap py-1.5 tabular-nums max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-1.5 max-sm:pb-0 max-sm:pt-1 sm:px-2 sm:text-right"><span className="text-xs text-slate-600 sm:hidden">{tr("Vendita")}</span>{formato(r.voce.vendita)}</td>
                    <td className={`whitespace-nowrap py-1.5 tabular-nums max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-1.5 max-sm:pb-0 max-sm:pt-1 sm:px-2 sm:pr-4 sm:text-right ${(margine ?? 0) < 0 ? "font-semibold text-red-700" : ""}`}><span className="text-xs font-normal text-slate-600 sm:hidden">{tr("Margine")}</span><span>{euro(margine)}{margine !== null && r.voce.vendita ? <span className="ml-1.5 text-xs text-slate-600 max-sm:hidden">{pct1(soldi(margine) / r.voce.vendita * 100)}</span> : null}</span></td>
                    <td className={`whitespace-nowrap px-2 py-1.5 max-sm:hidden ${ridotta}`}><Badge variant="outline" className={!r.voce.inclusa ? "border-slate-200 bg-slate-50 text-slate-600" : r.incompleto || quota?.parziale ? "border-amber-200 bg-amber-50 text-amber-900" : daRicarico ? "border-blue-200 bg-blue-50 text-blue-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}>
                      {!r.voce.inclusa ? tr("Fuori dal totale") : r.incompleto ? tr("Da completare") : quota?.parziale ? tr("Costi parziali") : daRicarico ? tr("Stimata dal ricarico") : tr("Analizzata")}
                    </Badge></td>
                  </tr>;
                })}</Fragment>)}</tbody>
                <tfoot className="sticky bottom-0 border-t-2 bg-slate-50 text-sm font-semibold max-sm:hidden"><tr>
                  <td className="py-2 pl-5 pr-2">{tr("Totale preventivo")}</td>
                  <td className={ridotta} />
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{riepilogo[1][1]}{riepilogo[1][3] && <span className="ml-1.5 text-xs font-normal text-slate-600">{riepilogo[1][3]}</span>}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{riepilogo[0][1]}</td>
                  <td className={`whitespace-nowrap py-2 pl-2 pr-4 text-right tabular-nums ${tonoMargine}`}>{riepilogo[2][1]}{riepilogo[2][3] && <span className="ml-1.5 text-xs font-normal">{riepilogo[2][3]}</span>}</td>
                  <td className={ridotta} />
                </tr></tfoot>
              </table>
            </div>}
          </section>
          {selezione && <section aria-label={tr("Dettaglio costi")} className="flex min-h-0 min-w-0 flex-col border-t bg-white max-lg:absolute max-lg:inset-0 max-lg:z-10 lg:w-[44%] lg:max-w-[34rem] lg:border-l lg:border-t-0 xl:w-[46%] xl:max-w-[37rem]">
            <header className="shrink-0 border-b bg-slate-50 px-3 py-2.5 sm:px-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {corrente && (corrente.voce.codice || corrente.voce.fase) && <p className="mb-0.5 truncate text-xs text-slate-600">
                    {[corrente.voce.codice, corrente.voce.fase].filter(Boolean).join(" · ")}
                  </p>}
                  <h3 tabIndex={-1} ref={titoloDettaglio} className="line-clamp-2 break-words text-sm font-semibold">{titoloPannello}</h3>
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={tr("Chiudi dettaglio")} disabled={busy} onClick={() => sporco ? onUscita("pannello") : apri(null)}><X className="h-4 w-4" /></Button>
              </div>
              {corrente && <div className="mt-2 flex flex-wrap gap-1.5" aria-label={tr("Sezioni della lavorazione")}>
                <Button type="button" size="sm" variant={scheda === "risorse" ? "secondary" : "ghost"} className="h-7" aria-pressed={scheda === "risorse"} onClick={() => { scegliScheda("risorse"); chiediConferma(null); }}>{tr("Risorse")}</Button>
                {contestoStima && <Button type="button" size="sm" variant={scheda === "stima" ? "secondary" : "ghost"} className="h-7"
                  aria-pressed={scheda === "stima"} onClick={() => { scegliScheda("stima"); chiediConferma(null); }}>{tr("Da commesse simili")}</Button>}
                <Button type="button" size="sm" variant={scheda === "prezzo" ? "secondary" : "ghost"} className="h-7" aria-pressed={scheda === "prezzo"} onClick={() => scegliScheda("prezzo")}>{tr("Simula prezzo")}</Button>
              </div>}
            </header>
            <div className={scheda === "stima" ? "min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 sm:px-4"} key={`${selezione.tipo}:${selezione.id}:${scheda}`}>
              {selezione.tipo === "calendario" ? <CalendarioPreventivo voci={voci} tempistiche={analisi.tempistiche}
                onApri={contestoStima ? id => apri({ tipo: "voce", id }, undefined, "tempi") : undefined} />
              : scheda === "risorse" ? <>
                {descrizioneCompleta && descrizioneCompleta !== titoloPannello && <details className="rounded-lg border bg-white px-2.5 py-2 text-xs">
                  <summary className="cursor-pointer font-medium text-slate-700">{tr("Descrizione completa")}</summary>
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-slate-600">{descrizioneCompleta}</p>
                </details>}
                <dl className="grid grid-cols-2 gap-2 rounded-lg border bg-slate-50 p-2.5 text-sm">
                  {/* Le quote si leggono solo quando ci sono: a zero ripeterebbero lo stesso importo. */}
                  {corrente && (modifiche || quotaCorrente?.parziale || !!quotaCorrente?.fase || !!quotaCorrente?.preventivo) && <DatoCosto nome={tr("Costi propri")} valore={euro(modifiche ? dettaglio.costo : corrente.costo)} />}
                  {!!quotaCorrente?.fase && <DatoCosto nome={tr("Quota di fase")} valore={euro(quotaCorrente.fase)} />}
                  {!!quotaCorrente?.preventivo && <DatoCosto nome={tr("Quota del preventivo")} valore={euro(quotaCorrente.preventivo)} />}
                  <DatoCosto nome={corrente ? tr("Costo completo") : tr("Costo comune")} valore={euro(costoPannello)} />
                </dl>
                {trasfertaModificata && <p role="status" className="rounded-md bg-blue-50 px-2.5 py-2 text-xs text-blue-900">
                  {tr("Trasferta dell’intero preventivo da salvare")} · {euro(dettaglioRisorse(trasfertaModificata.filter(r => r.stima?.origine === "trasferta"), null).costo)}
                </p>}
                {tempiSalvati && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-100 bg-blue-50 px-2.5 py-2 text-xs text-blue-900">
                  <span>{tr("Tempistiche salvate · {inizio} – {fine}", { inizio: formatoDataStima(tempiSalvati.inizio), fine: formatoDataStima(tempiSalvati.fine) })}
                    {corrente && !stimaTempiAggiornata(tempiSalvati, corrente.voce) && <> · {tr("Da ricalcolare")}</>}</span>
                  {contestoStima && <Button type="button" size="sm" variant="outline" className="h-7"
                    onClick={() => { scegliVistaStima("tempi"); scegliScheda("stima"); }}>{tr("Apri tempistiche")}</Button>}
                </div>}
                {quotaCorrente?.parziale && <p className="text-xs text-amber-800">{tr("Completa i costi da cui dipendono le quote comuni.")}</p>}
                {onSave && <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={busy || risorse.length >= 120}
                    onClick={() => aggiungiRisorsa(risorsaVuota())}><Plus className="mr-1 h-4 w-4" />{tr("Aggiungi risorsa")}</Button>
                  {corrente && contestoStima && <Button type="button" variant="outline" size="sm" disabled={busy || risorse.length >= 120}
                    aria-expanded={fornitoreAperto === corrente.voce.id}
                    onClick={() => apriFornitore(fornitoreAperto === corrente.voce.id ? null : corrente.voce.id)}>{tr("Dal listino fornitore")}</Button>}
                  {corrente && !risorse.length && <>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => aggiungiRisorsa({ ...risorsaVuota("altro"), nome: "Costo a corpo", unita: "corpo" })}>{tr("Inserisci costo a corpo")}</Button>
                    {onListino && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void esegui(async () => aggiorna(await onListino(corrente.voce)))}>{tr("Usa costo dal listino")}</Button>}
                  </>}
                </div>}
                {onSave && corrente && !risorse.length && !busy && <AnalisiSuRichiesta key={corrente.voce.id}
                  unita={corrente.voce.unita ?? ""} quantita={corrente.voce.quantita ?? 0}
                  codice={corrente.voce.codice} onUsa={(_, righe) => aggiorna(righe)} />}
                {onSave && corrente && contestoStima && fornitoreAperto === corrente.voce.id && <Suspense fallback={<p role="status" className="text-xs">{tr("Apro i fornitori…")}</p>}>
                  <ListinoFornitoreAnalisi companyId={contestoStima.companyId} onAggiungi={risorsa => {
                    if (busy || risorse.length >= 120) return;
                    aggiungiRisorsa(risorsa);
                    apriFornitore(null);
                  }} />
                </Suspense>}
                {!!risorse.length && <ul className="divide-y overflow-hidden rounded-lg border" aria-label={tr("Risorse della lavorazione")}>
                  {dettaglio.righe.map(({ risorsa: r, importo, prezzo }, index) => <li key={r.id}>
                    <button type="button" className="flex w-full items-center gap-2 px-2.5 py-2 text-left hover:bg-slate-50 aria-expanded:bg-blue-50"
                      aria-expanded={risorsaAperta === r.id} aria-controls={`analisi-risorsa-${r.id}`} disabled={busy}
                      onClick={() => apriRisorsa(risorsaAperta === r.id ? null : r.id)}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.nome.trim() || tr("Nuova risorsa")}</span>
                        <span className="block break-words text-xs text-slate-600">{formulaRisorsa(r, prezzo, tr)}</span>
                      </span>
                      <span className={`shrink-0 text-xs font-semibold tabular-nums sm:text-sm ${importo === null ? "text-amber-800" : ""}`}>
                        {importo === null || !r.nome.trim() ? tr("Da completare") : euro(importo)}
                      </span>
                      <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 ${risorsaAperta === r.id ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                    <div id={`analisi-risorsa-${r.id}`} hidden={risorsaAperta !== r.id}>
                      {risorsaAperta === r.id && <RigaRisorsa r={r} indice={index + 1} leggi={!onSave || busy} unitaria={selezione.tipo === "voce"}
                        onChange={patch => aggiorna(risorse.map(x => {
                          const prossima = x.id === r.id ? { ...x, ...patch } : x;
                          return r.stima?.origine === "trasferta" && prossima.stima?.piano
                            ? { ...prossima, stima: { ...prossima.stima, piano: undefined } } : prossima;
                        }))}
                        onRemove={() => { aggiorna(risorse.filter(x => x.id !== r.id)); apriRisorsa(null); }} />}
                    </div>
                  </li>)}
                </ul>}
                {corrente && onScegliAlternativa && <div className="flex flex-wrap items-end gap-2 border-t pt-3">
                  <label className="grid grow gap-1 text-xs">{tr("Gruppo di alternative")}<Input value={gruppo} maxLength={120} placeholder={tr("Es. Soluzione pavimentazione")}
                    disabled={!onSave || busy} onChange={e => cambiaGruppo(e.target.value)} /></label>
                  {altreAlternative.length > 1 && <Button type="button" size="sm" variant="outline" disabled={sporco || busy}
                    onClick={() => onScegliAlternativa(corrente.voce.id, altreAlternative)}>{tr("Scegli questa soluzione")}</Button>}
                </div>}
              </> : scheda === "stima" && corrente && contestoStima ?
                <StimaCostiPanel voce={corrente.voce} contesto={contestoStima} risorse={risorse} busy={busy}
                  aggregati={{
                    comuni: risorseTrasfertaEsistenti(comuni),
                    importo: dettaglioRisorse(comuni.filter(r => r.tipo === "logistica" && r.stima?.origine !== "trasferta"), null).costo,
                    piano: comuni.find(r => r.stima?.piano)?.stima?.piano,
                  }}
                  tempistiche={tempiSalvati} scheda={vistaStima} onScheda={scegliVistaStima}
                  onRisorse={() => scegliScheda("risorse")}
                  onSalvaTempi={onSave ? salvaTempistiche : undefined} costiInBozza={sporco}
                  valuta={valutaStima} onProponi={onSave ? proponiStima : undefined}
                /> : <section className="space-y-3" aria-label={tr("Simulazione del prezzo")}>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid grow gap-1 text-xs">{tr("Metodo")}<select className={stileSelect} value={metodo} onChange={e => { cambiaMetodo(e.target.value === "margine" ? "margine" : "ricarico"); chiediConferma(null); }}>
                    <option value="margine">{tr("Margine sulla vendita")}</option><option value="ricarico">{tr("Ricarico sul costo")}</option>
                  </select></label>
                  <label className="grid w-24 gap-1 text-xs">{tr("Percentuale")}<Input value={obiettivo} inputMode="decimal" aria-invalid={!obiettivoValido} onChange={e => { cambiaObiettivo(e.target.value); chiediConferma(null); }} /></label>
                </div>
                {!obiettivoValido && <p role="status" className="text-xs text-amber-800">{metodo === "margine" ? tr("Inserisci un margine da 0% a meno del 100%.") : tr("Inserisci un ricarico pari o superiore a zero.")}</p>}
                {selezione.tipo === "totale" && <>
                  <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-slate-50 p-3 text-sm">
                    <DatoCosto nome={tr("Vendita netta attuale")} valore={formato(imponibile)} />
                    <DatoCosto nome={tr("Vendita netta obiettivo")} valore={formato(anteprimaTotale)} />
                    <DatoCosto nome={tr("Costo completo")} valore={euro(calcolo.costo)} />
                    <DatoCosto nome={tr("Margine all’obiettivo")} valore={anteprimaTotale === null ? "—" : euro(centesimiCosto(anteprimaTotale) - calcolo.costo)} />
                  </dl>
                  {calcolo.costiIncompleti && <p className="text-xs text-amber-800">{tr("Completa i costi delle lavorazioni incluse per calcolare l’obiettivo.")}</p>}
                </>}
                {corrente && <>
                  {corrente.voce.inclusa ? <p className="text-xs text-slate-600">{tr("Le quote dei costi comuni seguono il ricavo netto di ogni voce e si aggiornano con il prezzo simulato.")}</p>
                    : <p className="text-xs text-slate-600">{tr("Voce fuori dal totale. I costi comuni sono ripartiti tra le lavorazioni incluse.")}</p>}
                  <ConfrontoPrezzo attuale={corrente.voce} costoAttuale={costoCorrente} quotaAttuale={quotaCorrente} simulazione={simulazione} />
                  {sporco && <p className="text-xs text-amber-800">{tr("Salva le risorse modificate per aggiornare la simulazione.")}</p>}
                  {!sporco && costoCorrente === null && <p className="text-xs text-amber-800">{tr("Completa i costi della voce e le quote comuni per trovare il prezzo.")}</p>}
                  {!sporco && obiettivoValido && costoCorrente !== null && onProiettaPrezzo && !simulazione && <p className="text-xs text-amber-800">{tr("La voce non ha un prezzo unitario simulabile con questo obiettivo.")}</p>}
                  {simulazione && <p className="text-xs text-slate-600">{tr("Vendita netta del preventivo {importo}", { importo: formato(imponibile) })} → <strong>{formato(simulazione.imponibile)}</strong></p>}
                </>}
              </section>}
            </div>
            {corrente && simulazione && onPrezzo && !sporco && <div className="shrink-0 border-t px-3 py-2 sm:px-4">
              {confermaPrezzo === simulazione.prezzo ? <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p>{tr("Confermi {importo} netti?", { importo: formato(simulazione.netto) })}</p>
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant="ghost" onClick={() => chiediConferma(null)}>{tr("Annulla")}</Button>
                  <Button type="button" size="sm" disabled={busy} onClick={() => { onPrezzo(corrente.voce.id, simulazione.prezzo); chiediConferma(null); }}>{tr("Conferma prezzo")}</Button>
                </div>
              </div> : <div className="flex justify-end">
                <Button type="button" size="sm" disabled={busy} onClick={() => chiediConferma(simulazione.prezzo)}>{tr("Applica al preventivo")}</Button>
              </div>}
            </div>}
            {uscita && sporco && <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 sm:px-4">
              <p>{tr("Hai modifiche non salvate.")}</p>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { onUscita(null); titoloDettaglio.current?.focus(); }}>{tr("Continua a modificare")}</Button>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => esci(uscita)}>{tr("Esci senza salvare")}</Button>
                <Button type="button" size="sm" autoFocus disabled={busy} onClick={() => void esegui(async () => { await salva(); esci(uscita); })}>{tr("Salva ed esci")}</Button>
              </div>
            </div>}
            {sporco && !uscita && !mostraTempistiche && <div className="flex shrink-0 justify-end gap-2 border-t bg-white px-3 py-2 sm:px-4">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { aggiorna(null); modificaTrasferta(null); cambiaGruppo(null); apriRisorsa(null); }}>{tr("Annulla modifiche")}</Button>
              <Button type="button" size="sm" disabled={busy} onClick={() => void esegui(salva)}>{tr("Salva analisi")}</Button>
            </div>}
          </section>}
        </div>
      </>}
    </div>
    {!richiesta && <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t bg-white px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-5">
      <div className="min-w-0 flex-1">{props.ambitoConsuntivo && !props.attesa && <ConfrontoConsuntivoCosti ambito={props.ambitoConsuntivo} previsto={calcolo.costiIncompleti || !incluse.length ? null : soldi(calcolo.costo)} puoVedereCosti={true} />}</div>
      {onScaricaCliente ? <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant="outline" disabled={downloadInAttesa}>
            <Download aria-hidden="true" />{tr("Scarica PDF")}<ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={analisiDaSalvare} onSelect={() => void esegui(scaricaAnalisi)}>{tr("Analisi costi interna")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void esegui(onScaricaCliente)}>{tr("Offerta cliente")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu> : <Button type="button" size="sm" variant="outline" disabled={downloadInAttesa || analisiDaSalvare}
        onClick={() => void esegui(scaricaAnalisi)}><Download className="mr-1 h-4 w-4" aria-hidden="true" />{tr("Scarica analisi costi (PDF)")}</Button>}
    </footer>}
  </>;
}

function Filtro({ attivo, onCambia, children }: { attivo: boolean; onCambia: (attivo: boolean) => void; children: ReactNode }) {
  return <button type="button" aria-pressed={attivo} onClick={() => onCambia(!attivo)}
    className={`h-9 shrink-0 rounded-full border px-3 text-xs font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 ${attivo ? "border-blue-600 bg-blue-50 text-blue-800" : "bg-white text-slate-700 hover:bg-slate-50"}`}>{children}</button>;
}

function CostoInRiga({ iniziale, etichetta, segnaposto, disabled, onSalva }: { iniziale: string; etichetta: string; segnaposto: string; disabled?: boolean; onSalva: (testo: string) => void }) {
  const [testo, setTesto] = useState(iniziale);
  const conferma = () => { if (testo.trim() !== iniziale.trim()) onSalva(testo); };
  return <Input aria-label={etichetta} className="h-9 w-24 px-2 text-right tabular-nums sm:h-8" inputMode="decimal" maxLength={20} placeholder={segnaposto} value={testo} disabled={disabled}
    onChange={e => setTesto(e.target.value)} onBlur={conferma} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />;
}

function DatoCosto({ nome, valore }: { nome: string; valore: string }) {
  return <div>
    <dt className="text-xs text-slate-600">{nome}</dt>
    <dd className="font-semibold tabular-nums">{valore}</dd>
  </div>;
}

function formulaRisorsa(r: RisorsaCosto, prezzo: number | null, tr: ReturnType<typeof useT>) {
  if (r.base === "percentuale") return prezzo === null ? tr("Percentuale sui costi diretti") : tr("{pct} dei costi diretti", { pct: pct(prezzo) });

  const numero = (valore: string) => numeroCosto(valore)?.toLocaleString(intlCampo(), { maximumFractionDigits: 4 }) ?? "—";
  const unita = r.unita.trim() || (r.tipo === "manodopera" ? "h" : "");
  const quantita = [numero(r.quantita), unita].filter(Boolean).join(" ");
  const costo = tariffa(prezzo);
  const parti = r.tipo === "manodopera"
    ? [tr(numeroCosto(r.fattore) === 1 ? "{n} persona" : "{n} persone", { n: numero(r.fattore) }), quantita, prezzo === null ? costo : costo + "/" + unita]
    : [quantita, numeroCosto(r.fattore) === 1 ? "" : numero(r.fattore), costo];
  return parti.filter(Boolean).join(" × ") + (r.base === "unitaria" ? ` · ${tr("per unità di lavoro")}` : "");
}

function ConfrontoPrezzo({ attuale, costoAttuale, quotaAttuale, simulazione }: {
  attuale: VoceAnalisi;
  costoAttuale: number | null;
  quotaAttuale: QuotaCostiComuni | undefined | null;
  simulazione: ReturnType<typeof simulaPrezzoConCostiComuni>;
}) {
  const tr = useT();
  const sconto = (voce: VoceAnalisi | undefined) => voce?.venditaLorda == null || voce.vendita == null ? "—"
    : euro(centesimiCosto(voce.venditaLorda) - centesimiCosto(voce.vendita));
  const margine = (netto: number | null | undefined, costo: number | null) => netto == null || costo === null ? null : centesimiCosto(netto) - costo;
  const margineAttuale = margine(attuale.vendita, costoAttuale);
  const margineProposto = margine(simulazione?.netto, simulazione?.costo ?? null);
  const differenzaMargine = margineAttuale === null || margineProposto === null ? 0 : margineProposto - margineAttuale;
  const righe = [
    [tr("Prezzo unitario"), tariffa(attuale.prezzo), tariffa(simulazione?.prezzo ?? null)],
    [tr("Vendita lorda"), formato(attuale.venditaLorda ?? null), formato(simulazione?.voce.venditaLorda ?? null)],
    [tr("Sconti e rettifiche"), sconto(attuale), sconto(simulazione?.voce)],
    [tr("Quota di fase"), euro(quotaAttuale?.parziale ? null : quotaAttuale?.fase ?? 0), euro(simulazione ? simulazione.quota?.fase ?? 0 : null)],
    [tr("Quota del preventivo"), euro(quotaAttuale?.parziale ? null : quotaAttuale?.preventivo ?? 0), euro(simulazione ? simulazione.quota?.preventivo ?? 0 : null)],
    [tr("Costo completo"), euro(costoAttuale), euro(simulazione?.costo ?? null)],
  ];
  return <>
    <section aria-label={tr("Confronto del margine")}>
      <div className="grid grid-cols-2 gap-2">
        <SchedaMargine netti={attuale.vendita} margine={margineAttuale} />
        <SchedaMargine netti={simulazione?.netto ?? null} margine={margineProposto} proposta />
      </div>
      {differenzaMargine !== 0 && <p className="mt-2 text-xs text-slate-700">
        {tr("Variazione del margine")} <strong className={differenzaMargine > 0 ? "text-emerald-800" : "text-red-800"}>
          {differenzaMargine > 0 && "+"}{euro(differenzaMargine)}
        </strong>
      </p>}
    </section>
    <div className="overflow-hidden rounded-lg border">
      <table className="w-full text-xs tabular-nums sm:text-sm" aria-label={tr("Dettaglio del calcolo")}>
        <thead className="bg-slate-50 text-slate-600">
          <tr><th scope="col" className="px-2 py-1.5 text-left font-medium">{tr("Voce")}</th><th scope="col" className="px-2 py-1.5 text-right font-medium">{tr("Attuale")}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">{tr("Proposta")}</th></tr>
        </thead>
        <tbody className="divide-y">{righe.map(([nome, prima, dopo]) => <tr key={nome}>
          <th scope="row" className="px-2 py-1.5 text-left font-medium">{nome}</th>
          <td className="px-2 py-1.5 text-right">{prima}</td>
          <td className="px-2 py-1.5 text-right">{dopo}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {simulazione && simulazione.netto !== simulazione.obiettivo && <p className="text-xs text-slate-600">
      {tr("Obiettivo netto {obiettivo} · Netto applicabile {netto} con la precisione del prezzo unitario.", { obiettivo: formato(simulazione.obiettivo), netto: formato(simulazione.netto) })}
    </p>}
  </>;
}

function SchedaMargine({ netti, margine, proposta = false }: { netti: number | null; margine: number | null; proposta?: boolean }) {
  const tr = useT();
  const percentuale = margine !== null && netti !== null && netti > 0 ? pct(soldi(margine) / netti * 100) : null;
  const perdita = margine !== null && margine < 0;
  return <div className={`min-w-0 rounded-xl border px-2.5 py-2.5 sm:px-3 ${proposta ? "border-blue-200 bg-blue-50/80" : "bg-slate-50"}`}>
    <h4 className={`flex items-center gap-1.5 text-xs font-semibold ${proposta ? "text-blue-800" : "text-slate-700"}`}>
      {proposta && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}{proposta ? tr("Proposta") : tr("Attuale")}
    </h4>
    <dl className="mt-2 space-y-2 tabular-nums">
      <div>
        <dt className="text-xs text-slate-600">{tr("Vendita netta")}</dt>
        <dd className="break-words text-base font-semibold">{formato(netti)}</dd>
      </div>
      <div className="border-t border-slate-200/80 pt-1.5">
        <dt className="text-xs text-slate-600">{tr("Margine effettivo")}</dt>
        <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm font-semibold">
          <span className={perdita ? "text-red-800" : undefined}>{euro(margine)}</span>
          {percentuale && <span className={`rounded px-1.5 py-0.5 text-xs leading-4 ${perdita ? "bg-red-100 text-red-800" : "bg-white text-slate-700"}`}>{percentuale}</span>}
          {perdita && <span className="w-full text-xs font-medium text-red-800">{tr("In perdita")}</span>}
        </dd>
      </div>
    </dl>
  </div>;
}

function RigaRisorsa({ r, indice, leggi, unitaria, onChange, onRemove }: {
  r: RisorsaCosto; indice: number; leggi: boolean; unitaria: boolean;
  onChange: (patch: Partial<RisorsaCosto>) => void; onRemove: () => void;
}) {
  const tr = useT();
  const campo = (label: string, key: "nome" | "fonte" | "quantita" | "fattore" | "prezzo" | "unita", numerico = false) =>
    <label className="grid min-w-0 gap-1 text-xs">{label}<Input className="h-9" aria-label={key === "nome" ? tr("Risorsa {n}", { n: indice }) : tr("{campo} risorsa {n}", { campo: label, n: indice })}
      value={r[key]} maxLength={numerico ? 32 : key === "unita" ? 32 : 500} inputMode={numerico ? "decimal" : "text"}
      disabled={leggi} onChange={e => onChange({ [key]: e.target.value })} /></label>;
  return <div className="border-t bg-slate-50/80 p-2.5">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      {campo(tr("Risorsa"), "nome")}
      {!leggi && <Button type="button" variant="ghost" size="icon" className="mt-auto h-9 w-9 text-red-700 hover:text-red-800" aria-label={tr("Togli risorsa {n}", { n: indice })} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>}
    </div>
    <div className="mt-2 grid grid-cols-2 gap-2">
      <label className="grid gap-1 text-xs">{tr("Tipo")}<select className={stileSelect} aria-label={tr("Tipo risorsa {n}", { n: indice })} value={r.tipo} disabled={leggi}
        onChange={e => onChange({ tipo: e.target.value as TipoRisorsaCosto })}>{Object.entries(categorieCosto).map(([key, nome]) => <option key={key} value={key}>{tr(nome)}</option>)}</select></label>
      <label className="grid gap-1 text-xs">{tr("Base")}<select className={stileSelect} aria-label={tr("Base risorsa {n}", { n: indice })} value={r.base} disabled={leggi}
        onChange={e => onChange({ base: e.target.value as RisorsaCosto["base"] })}>
        <option value="totale">{tr("Totale")}</option>{unitaria && <option value="unitaria">{tr("Per unità di lavoro")}</option>}<option value="percentuale">{tr("% dei costi diretti")}</option>
      </select></label>
    </div>
    <div className="mt-2 grid grid-cols-2 gap-2">
      {r.base !== "percentuale" && <>
        {campo(r.tipo === "manodopera" ? tr("Ore per persona") : tr("Quantità"), "quantita", true)}
        {campo(r.tipo === "manodopera" ? tr("Persone") : r.tipo === "nolo" ? tr("Durata") : tr("Fattore"), "fattore", true)}
        {campo(tr("Unità"), "unita")}
      </>}
      {campo(r.base === "percentuale" ? tr("Percentuale") : tr("Costo unitario €"), "prezzo", true)}
    </div>
    <div className="mt-2">{campo(tr("Fonte costo"), "fonte")}</div>
    <div className="mt-2"><ProvenienzaCosto risorsa={r} /></div>
  </div>;
}
