/**
 * Passo «Documento» del preventivo con computo (29/10/2026, sul modello di
 * Hausme): in un riquadro solo si sceglie il documento e, con un tocco, quali
 * sezioni, colonne e capitoli escono (22/12/2026: erano tre riquadri con 18
 * interruttori); sotto la detrazione fiscale e le condizioni; in fondo l'invio per la
 * firma elettronica, come negli altri preventivi. Tutto quello che si accende
 * o si spegne si vede subito nell'anteprima.
 */
import { lazy, Suspense, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Briefcase, FileSignature, Loader2, Lock, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ComputoEtichetta, ComputoFormatoSchede, ComputoGruppo, ComputoScelta } from "./ComputoPdfControls";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ComputoCronoprogramma from "./ComputoCronoprogramma";
import { calcolaVoce, type BozzaComputo } from "@/lib/computo/editorNativo";
import { applicaVarianteComputo } from "@/lib/computo/variantiPdf";
import { AVVERTENZA_DETRAZIONE, TETTI_ECOBONUS, TIPI_DETRAZIONE, calcolaDetrazione } from "@/lib/computo/detrazioneComputo";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { bozzaDelDocumento, computoSenzaPrezzi, pianoDelDocumento } from "@/lib/computo/documentoComputo";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { blocchiContratto, trattiStampati } from "@/lib/computo/testoContratto";
import { contrattoUniforme } from "@/lib/computo/contrattoEditor";

const ComputoContrattoEditor = lazy(() => import("./ComputoContrattoEditor"));

type Sezione = keyof BozzaComputo["sezioniPdf"];
/** «Note», «pagamenti» e «contratto» dipendevano tutte da `mostraCondizioni`: dalle bozze vecchie si legge ancora. */
const LEGATE_ALLE_CONDIZIONI: readonly Sezione[] = ["note", "pagamenti", "contrattuali"];
interface Parte { k: Sezione | "cliente"; titolo: string; accesa: boolean; vuota?: boolean; impedita?: string; compila?: () => void }

/** I testi del preventivo, uno alla volta nello stesso riquadro. */
const TESTI = [["condizioni", "Note", 12000, "Note"], ["inclusioni", "Lavorazioni incluse", 6000, "Incluso"], ["esclusioni", "Esclusioni e limiti", 6000, "Escluso"], ["tempi", "Tempi di esecuzione", 3000, "Tempi di esecuzione"]] as const;
/** Di che cosa parla il contratto: i suoi titoli, o le prime parole. */
const sommarioContratto = (testo: string) => {
  const blocchi = blocchiContratto(testo);
  const titoli = blocchi.flatMap(b => b.tipo === "titolo" && b.livello > 1 ? [b.testo.replace(/^\d+[.)]\s*/, "")] : []);
  return titoli.length ? titoli.join(" · ") : blocchi.map(b => trattiStampati(b).map(x => x.t).join("")).join(" ").replace(/\s+/g, " ").trim().slice(0, 220);
};

export default function ComputoDocumento({ leggiCampiContratto, campiPersonali, creaCommessa, sezioniDelModello, premessaDelModello, bozza, onChange, onSostituisci, spesaCliente, ivaInclusa = true, controlli, onVaiA, companyId, disabilitato, condizioniDelModello, invioFirma, puoRiscrivereCondizioni = true }: {
  bozza: BozzaComputo;
  onChange: (patch: Partial<BozzaComputo>) => void;
  /** Cambio di formato: tocca più campi insieme (`applicaVarianteComputo`). */
  onSostituisci: (bozza: BozzaComputo) => void;
  /** Quanto paga il cliente (IVA compresa se c'è), sul documento: base della detrazione. */
  spesaCliente: number;
  /** La spesa del cliente comprende l'IVA (è impostata). */
  ivaInclusa?: boolean;
  /** Il riquadro «Da completare prima del download», già pronto. */
  controlli: ReactNode;
  onVaiA: (passo: number) => void;
  companyId?: string;
  disabilitato?: boolean;
  /** Le condizioni contrattuali del modello dell'azienda, per ripristinarle. */
  condizioniDelModello?: string;
  /** L'invio per firma elettronica (InviaFirmaCard), quando il preventivo si salva nel gestionale. */
  invioFirma?: ReactNode;
  /** Senza il permesso «Riscrivere le condizioni su un documento» le condizioni contrattuali si leggono e basta. */
  puoRiscrivereCondizioni?: boolean;
  /** Prepara righe e rate e apre la commessa nuova precompilata. */
  creaCommessa?: () => Promise<void>;
  /** Le sezioni che il modello dell'azienda ammette: quelle spente lì non escono, qualunque cosa dica la bozza. */
  sezioniDelModello?: Partial<Record<Sezione, boolean>>;
  premessaDelModello?: string;
  /** Che cosa scriverà il PDF al posto dei campi del contratto. */
  leggiCampiContratto?: (chiavi: string[]) => Record<string, string>;
  /** I campi personalizzati del modello dell'azienda. */
  campiPersonali?: { chiave: string; etichetta: string }[];
}) {
  const tr = useT();
  const [creando, setCreando] = useState(false);
  const [testo, setTesto] = useState<(typeof TESTI)[number][0]>("condizioni");
  const [contrattoAperto, setContrattoAperto] = useState(false);
  const sez = bozza.sezioniPdf;
  const condizioniSpente = bozza.mostraCondizioni === false;
  const accesa = (k: Sezione) => sez[k] !== false && !(condizioniSpente && LEGATE_ALLE_CONDIZIONI.includes(k)) && !(k === "cronoprogramma" && bozza.mostraCronoprogrammaPdf === false);
  const cambiaSezione = (k: Sezione, v: boolean) => {
    // Una bozza vecchia le ha spente tutte e tre insieme: si separano alla prima modifica, senza riaccenderne nessuna.
    const separa = condizioniSpente && LEGATE_ALLE_CONDIZIONI.includes(k);
    onChange({
      sezioniPdf: { ...sez, ...(separa ? { note: false, pagamenti: false, contrattuali: false } : {}), [k]: v },
      ...(separa ? { mostraCondizioni: true } : {}), ...(k === "cronoprogramma" ? { mostraCronoprogrammaPdf: v } : {}),
    });
  };
  const capitoli = new Map<string, number>();
  for (const v of bozza.voci) { const n = v.capitolo.trim() || "Opere edili"; capitoli.set(n, (capitoli.get(n) ?? 0) + (v.opzionale ? 0 : calcolaVoce(v).importo ?? 0)); }
  const esclusi = new Set(bozza.capitoliEsclusiPdf);
  const importoEscluso = [...capitoli].filter(([n]) => esclusi.has(n)).reduce((t, [, v]) => t + v, 0);
  const detrazione = calcolaDetrazione(bozza.detrazione, spesaCliente, ivaInclusa);
  const d = bozza.detrazione;
  const formato = bozza.formatoPdf ?? "cliente";
  const senzaPrezzi = formato === "senza-prezzi", riepilogo = formato === "riepilogo", elencoPrezzi = formato === "elenco-prezzi";
  const editoriale = formato === "cliente" || riepilogo;
  const importi = !senzaPrezzi && bozza.mostraImportiPdf !== false;
  const piano = pianoDelDocumento(bozzaDelDocumento(bozza));
  const impedita = (k: Sezione, prevista: boolean) => !prevista ? tr("Non prevista nel formato selezionato.") : sezioniDelModello?.[k] === false ? tr("Spenta nel modello dell'azienda") : undefined;
  /** Porta alla riga qui sotto dove quella parte si compila. */
  const vaiAllaRiga = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    // Scorre solo il contenitore della pagina: scrollIntoView spostava anche la cornice dell'app.
    let c = el.parentElement;
    while (c && !(c.scrollHeight > c.clientHeight && /auto|scroll/.test(getComputedStyle(c).overflowY))) c = c.parentElement;
    const alto = el.getBoundingClientRect().top;
    if (c && c !== document.body && c !== document.documentElement) c.scrollTop += alto - c.getBoundingClientRect().top - c.clientHeight / 3;
    else window.scrollBy({ top: alto - window.innerHeight / 3 });
    el.focus({ preventScroll: true });
  };
  const bonus = d.tipo.replace(/-(prima-casa|altre)$/, "");
  const altraCasa = d.tipo.endsWith("-altre");
  const cambiaBonus = (nome: string, altra: boolean) => onChange({ detrazione: { ...d, percentuale: "",
    tipo: (nome === "nessuna" || nome === "personalizzata" ? nome : `${nome}-${altra ? "altre" : "prima-casa"}`) as BozzaComputo["detrazione"]["tipo"] } });
  const testoScelto = TESTI.find(([k]) => k === testo)!;
  const contratto = bozza.condizioniContrattuali;

  // Nell'ordine in cui escono nel PDF.
  const parti: Parte[] = [
    { k: "copertina", titolo: tr("Copertina"), accesa: accesa("copertina"), impedita: impedita("copertina", editoriale) },
    { k: "cliente", titolo: tr("Dati del cliente"), accesa: bozza.mostraDatiCliente !== false, vuota: !bozza.committente.trim(), compila: () => onVaiA(0) },
    { k: "premessa", titolo: tr("Premessa"), accesa: accesa("premessa"), vuota: !premessaDelModello?.trim(), impedita: impedita("premessa", editoriale) },
    { k: "indice", titolo: tr("Piano dei lavori"), accesa: accesa("indice"), vuota: bozza.voci.length < 4, impedita: impedita("indice", editoriale) },
    { k: "lavorazioni", titolo: tr("Lavorazioni"), accesa: elencoPrezzi || !riepilogo && accesa("lavorazioni"), vuota: !bozza.voci.length, compila: () => onVaiA(2),
      impedita: elencoPrezzi ? tr("Sempre presenti in questo documento") : impedita("lavorazioni", !riepilogo) },
    { k: "riepilogo", titolo: tr("Riepilogo economico"), accesa: accesa("riepilogo"), vuota: !bozza.voci.length, impedita: impedita("riepilogo", !elencoPrezzi && (importi || riepilogo)) },
    { k: "detrazione", titolo: tr("Detrazione fiscale"), accesa: accesa("detrazione"), vuota: d.tipo === "nessuna" || !!detrazione?.errore, compila: () => vaiAllaRiga("computo-detrazione"),
      impedita: impedita("detrazione", editoriale && !computoSenzaPrezzi(bozza)) },
    { k: "cronoprogramma", titolo: tr("Cronoprogramma"), accesa: accesa("cronoprogramma"), vuota: !bozza.cronoprogramma.fasi.length, compila: () => vaiAllaRiga("computo-tempi"), impedita: impedita("cronoprogramma", !elencoPrezzi) },
    { k: "note", titolo: tr("Note"), accesa: accesa("note"), vuota: ![bozza.condizioni, bozza.inclusioni, bozza.esclusioni, bozza.tempi].some(t => t.trim()), compila: () => vaiAllaRiga("computo-note"), impedita: impedita("note", !elencoPrezzi) },
    { k: "pagamenti", titolo: tr("Piano dei pagamenti"), accesa: accesa("pagamenti"), vuota: !!piano.pianoErrore || !piano.pianoPdf.length && !bozza.pagamenti.trim(), compila: () => onVaiA(3), impedita: impedita("pagamenti", !elencoPrezzi) },
    { k: "contrattuali", titolo: tr("Condizioni contrattuali"), accesa: accesa("contrattuali"), vuota: !bozza.condizioniContrattuali.trim(), compila: () => setContrattoAperto(true), impedita: impedita("contrattuali", !elencoPrezzi) },
    { k: "firme", titolo: editoriale ? tr("Accettazione e firme") : tr("Firma del tecnico"), accesa: accesa("firme"), impedita: impedita("firme", !elencoPrezzi) },
  ];
  /** Bloccata vuol dire spenta, tranne le lavorazioni dell'elenco prezzi che escono sempre. */
  const inPagina = (p: Parte) => p.accesa && (!p.impedita || elencoPrezzi && p.k === "lavorazioni");
  const daCompilare = parti.filter(p => inPagina(p) && p.vuota && p.compila);
  const colonne: [string, keyof BozzaComputo, boolean, boolean][] = [
    [tr("Prezzi unitari"), "mostraPrezziUnitariPdf", !senzaPrezzi && !riepilogo && bozza.mostraPrezziUnitariPdf !== false, senzaPrezzi || riepilogo],
    [tr("Importi e totale"), "mostraImportiPdf", importi, senzaPrezzi],
    [tr("Dettaglio delle misure"), "mostraMisurePdf", !riepilogo && bozza.mostraMisurePdf, riepilogo],
    [tr("Codici tariffa"), "mostraCodiciPdf", !riepilogo && bozza.mostraCodiciPdf !== false, riepilogo],
    [tr("Fonti e riferimenti dei prezzi"), "mostraFontiPdf", bozza.mostraFontiPdf !== false, false],
  ];

  return <div className="space-y-4">
    {controlli}

    <div className="divide-y rounded-lg border bg-white">
      <ComputoGruppo titolo={tr("Documento")}>
        <ComputoFormatoSchede value={bozza.formatoPdf} disabled={disabilitato} onChange={value => onSostituisci(applicaVarianteComputo(bozza, value))} />
      </ComputoGruppo>
      <ComputoGruppo titolo={tr("Sezioni")} conta={tr("{n} su {tot}", { n: parti.filter(p => inPagina(p) && !p.vuota).length, tot: parti.length })}>
        <div className="flex flex-wrap gap-1.5">{parti.map(p => <ComputoEtichetta key={p.k} label={p.titolo} nome={p.k === "cliente" ? p.titolo : tr("Sezione {titolo}", { titolo: p.titolo })}
          accesa={inPagina(p)} vuota={p.vuota} bloccata={!!p.impedita} disabled={disabilitato} title={p.impedita ?? (p.accesa && p.vuota ? tr("Ancora vuota: non esce") : undefined)}
          onChange={v => p.k === "cliente" ? onChange({ mostraDatiCliente: v }) : cambiaSezione(p.k, v)} />)}</div>
        {!!daCompilare.length && <p className="mt-2 text-xs leading-5 text-muted-foreground">{tr("Ancora vuote, non escono:")} {daCompilare.map((p, i) => <span key={p.k}>{i > 0 && " · "}
          <button type="button" aria-label={tr("Compila: {titolo}", { titolo: p.titolo })} className="rounded-sm font-medium text-foreground underline decoration-slate-300 underline-offset-2 hover:text-orange-700 hover:decoration-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400" onClick={p.compila}>{p.titolo}</button></span>)}</p>}
      </ComputoGruppo>
      <ComputoGruppo titolo={tr("Colonne")}>
        <div className="flex flex-wrap gap-1.5">{colonne.map(([nome, campo, attiva, bloccata]) => <ComputoEtichetta key={campo} label={nome} accesa={attiva} bloccata={bloccata} disabled={disabilitato}
          title={bloccata ? tr("Non prevista nel formato selezionato.") : undefined} onChange={v => onChange({ [campo]: v })} />)}</div>
      </ComputoGruppo>
      {capitoli.size > 0 && <ComputoGruppo titolo={tr("Capitoli")} conta={tr("{n} su {tot}", { n: [...capitoli.keys()].filter(n => !esclusi.has(n)).length, tot: capitoli.size })}>
        <div className="-m-1 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto p-1">{[...capitoli].map(([nome, importo]) => <ComputoEtichetta key={nome} label={nome} nome={tr("Capitolo {nome} nel documento", { nome })} title={nome} dettaglio={`${formatEuro(importo)} €`}
          accesa={!esclusi.has(nome)} disabled={disabilitato} onChange={v => onChange({ capitoliEsclusiPdf: v ? bozza.capitoliEsclusiPdf.filter(n => n !== nome) : [...bozza.capitoliEsclusiPdf, nome] })} />)}</div>
        {importoEscluso > 0 && <p className="mt-2 text-xs text-amber-800">{tr("Il PDF non mostra {importoEscluso} € di capitoli spenti: il totale del documento li esclude.", { importoEscluso: formatEuro(importoEscluso) })}</p>}
      </ComputoGruppo>}
    </div>
    {bozza.piantaOrigine && <section aria-label={tr("Planimetria e progetto nel PDF")} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3">
      <div className="min-w-0">
        <Label htmlFor="computo-progetto-nel-pdf" className="text-sm font-semibold">{tr("Progetto nel PDF")}</Label>
        <p className="mt-1 text-xs text-muted-foreground">{tr("{titolo} · versione {versione}", { titolo: String(bozza.piantaOrigine.titolo ?? ""), versione: String(bozza.piantaOrigine.versione ?? "") })}</p>
        {bozza.progettoNelPdf === "fascicolo" && <p className="break-words text-xs text-muted-foreground">{tr("Tavole, stanze, serramenti, impianti, materiali e render disponibili.")}</p>}
        {bozza.allegati.some(a => a.includi) && <p className="text-xs text-muted-foreground">{tr("Le foto e i file selezionati nel passo Progetto si aggiungono a parte.")}</p>}
      </div>
      <select id="computo-progetto-nel-pdf" className="h-9 max-w-full rounded-md border bg-background px-2 text-sm" value={bozza.progettoNelPdf}
        disabled={disabilitato} onChange={e => onChange({ progettoNelPdf: e.target.value as BozzaComputo["progettoNelPdf"] })}>
        <option value="nessuno">{tr("Solo computo")}</option>
        <option value="tavola">{tr("Aggiungi la tavola")}</option>
        <option value="fascicolo">{tr("Aggiungi il fascicolo di progetto")}</option>
      </select>
    </section>}

    {(bozza.mostraDatiCliente === false || senzaPrezzi || bozza.mostraImportiPdf === false) && (bozza.allegati ?? []).some(a => a.includi) && <p role="note" className="text-xs text-muted-foreground">{tr("Gli allegati mantengono il contenuto originale, inclusi eventuali prezzi o dati personali.")}</p>}

    <div className="divide-y rounded-lg border bg-white">
      <ComputoGruppo id="computo-detrazione" titolo={tr("Detrazione")} conta={detrazione && !detrazione.errore ? `${detrazione.percentuale}%` : undefined}>
        <div className="flex flex-wrap gap-2">
          <ComputoScelta label={tr("Agevolazione")} value={bonus} disabled={disabilitato} onChange={v => cambiaBonus(v, altraCasa)}
            opzioni={[["nessuna", tr("Nessuna")], ["ristrutturazione", tr("Ristrutturazione")], ["ecobonus", "Ecobonus"], ["sismabonus", "Sismabonus"], ["personalizzata", tr("Altra")]]} />
          {d.tipo !== "nessuna" && d.tipo !== "personalizzata" && <ComputoScelta label={tr("Tipo di abitazione")} value={altraCasa ? "altre" : "prima-casa"} disabled={disabilitato} onChange={v => cambiaBonus(bonus, v === "altre")}
            opzioni={[["prima-casa", tr("Casa principale")], ["altre", tr("Altre case")]]} />}
        </div>
        {d.tipo !== "nessuna" && <div className="mt-3 space-y-3">
          {detrazione && !detrazione.errore && <dl aria-label={tr("Conto della detrazione")} className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5 sm:grid-cols-4">
            {([[tr("Spesa detraibile"), detrazione.base], [tr("Recupera"), detrazione.detraibile], [tr("Ogni anno, per {n} anni", { n: detrazione.anni }), detrazione.rata], [tr("Costo effettivo"), detrazione.netto]] as const).map(([k, v], n) =>
              <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className={`text-sm font-semibold tabular-nums ${n === 3 ? "text-orange-700" : ""}`}>{formatEuro(v)} €</dd></div>)}
          </dl>}
          {detrazione?.errore && <p role="alert" className="text-sm text-amber-800">{detrazione.errore}</p>}
          {!!detrazione?.avvisi.length && <ul className="space-y-0.5 text-xs text-amber-800">{detrazione.avvisi.map(a => <li key={a}>{a}</li>)}</ul>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[6rem_6rem_minmax(0,1fr)]">
            <div className="space-y-1"><Label htmlFor="detrazione-perc" className="text-xs">{tr("Percentuale")}</Label>
              <Input id="detrazione-perc" className="h-9 tabular-nums" inputMode="decimal" maxLength={10} placeholder={String(TIPI_DETRAZIONE[d.tipo].percentuale ?? "")} value={d.percentuale} onChange={e => onChange({ detrazione: { ...d, percentuale: e.target.value } })} /></div>
            <div className="space-y-1"><Label htmlFor="detrazione-anni" className="text-xs">{tr("Anni")}</Label>
              <Input id="detrazione-anni" className="h-9 tabular-nums" inputMode="numeric" value={String(d.anni)} onChange={e => { const n = Number.parseInt(e.target.value, 10); onChange({ detrazione: { ...d, anni: Number.isFinite(n) && n > 0 ? Math.min(20, n) : 10 } }); }} /></div>
            <div className="col-span-2 space-y-1 sm:col-span-1"><Label htmlFor="detrazione-nota" className="text-xs">{tr("Nota sulla detrazione")}</Label>
              <Input id="detrazione-nota" className="h-9" maxLength={1000} placeholder={tr("Facoltativa")} title={tr("Es. intervento su abitazione principale, pagamento con bonifico parlante")} value={d.nota} onChange={e => onChange({ detrazione: { ...d, nota: e.target.value } })} /></div>
          </div>
          {bonus === "ecobonus" && <div className="space-y-1"><Label htmlFor="detrazione-tetto" className="text-xs">{tr("Tipo di intervento (tetto della detrazione)")}</Label>
            <Select value={TETTI_ECOBONUS.some(([v]) => v === d.tetto) ? d.tetto : d.tetto ? "altro" : ""} onValueChange={v => onChange({ detrazione: { ...d, tetto: v === "altro" ? d.tetto || "0" : v } })}>
              <SelectTrigger id="detrazione-tetto" className="h-9"><SelectValue placeholder={tr("Scegli l'intervento")} /></SelectTrigger>
              <SelectContent>{TETTI_ECOBONUS.map(([v, nome]) => <SelectItem key={v} value={v}>{tr("{nome} · fino a {valore} €", { nome: String(nome ?? ""), valore: Number(v).toLocaleString(intlCampo()) })}</SelectItem>)}<SelectItem value="altro">{tr("Altro tetto (lo scrivo)")}</SelectItem></SelectContent>
            </Select>
            {!!d.tetto && !TETTI_ECOBONUS.some(([v]) => v === d.tetto) && <Input aria-label={tr("Tetto della detrazione in euro")} className="h-9 tabular-nums" inputMode="decimal" value={d.tetto} onChange={e => onChange({ detrazione: { ...d, tetto: e.target.value } })} />}
          </div>}
          <p className="text-[11px] leading-4 text-muted-foreground">{AVVERTENZA_DETRAZIONE}</p>
          {!accesa("detrazione") && <p className="text-xs text-amber-800">{tr("La sezione è spenta: non esce nel PDF.")}</p>}
        </div>}
      </ComputoGruppo>

      <ComputoGruppo id="computo-tempi" titolo={tr("Tempi")} conta={bozza.cronoprogramma.fasi.length === 1 ? tr("1 fase") : bozza.cronoprogramma.fasi.length ? tr("{n} fasi", { n: bozza.cronoprogramma.fasi.length }) : undefined}>
        <ComputoCronoprogramma bozza={{ ...bozza, mostraCronoprogrammaPdf: accesa("cronoprogramma") }} companyId={companyId} disabilitato={disabilitato}
          onChange={patch => onChange({ ...patch, ...(patch.mostraCronoprogrammaPdf === undefined ? {} : { sezioniPdf: { ...sez, cronoprogramma: patch.mostraCronoprogrammaPdf } }) })} />
        {!!bozza.cronoprogramma.fasi.length && !accesa("cronoprogramma") && <p className="mt-2 text-xs text-amber-800">{tr("La sezione è spenta: non esce nel PDF.")}</p>}
      </ComputoGruppo>

      <ComputoGruppo id="computo-note" titolo={tr("Note")}>
        <div role="tablist" aria-label={tr("Testi del preventivo")} className="flex flex-wrap gap-x-3 border-b sm:gap-x-5">{TESTI.map(([k, , , nome]) => <button key={k} type="button" role="tab" id={`testo-${k}`} aria-selected={testo === k} aria-controls="native-testo" onClick={() => setTesto(k)}
          className={`-mb-px h-9 border-b-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 ${testo === k ? "border-orange-500 font-semibold text-foreground" : "border-transparent text-slate-600 hover:text-foreground"}`}>
          {tr(nome)}{!!bozza[k].trim() && <><span aria-hidden="true" className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-orange-500 align-middle" /><span className="sr-only"> {tr("(scritto)")}</span></>}</button>)}</div>
        <Textarea id="native-testo" aria-label={tr(testoScelto[1])} className="mt-2" maxLength={testoScelto[2]} rows={3} placeholder={tr("Facoltativo: se resta vuoto, nel PDF non esce.")} value={bozza[testo]} onChange={e => onChange({ [testo]: e.target.value })} />
        {TESTI.some(([k]) => bozza[k].trim()) && !accesa("note") && <p className="mt-2 text-xs text-amber-800">{tr("La sezione è spenta: non esce nel PDF.")}</p>}
      </ComputoGruppo>

      <ComputoGruppo titolo={tr("Contratto")} conta={bozza.contrattoOrigine ? `v${bozza.contrattoOrigine.versione}` : undefined}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-60"><p className="text-sm">{contratto.trim() ? bozza.contrattoOrigine?.nome || tr("Testo del preventivo") : tr("Da impostare")}</p>
            {!!contratto.trim() && <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">{sommarioContratto(contratto)}</p>}</div>
          <Button type="button" variant="outline" size="sm" className="h-10 sm:h-9" onClick={() => setContrattoAperto(true)}><FileSignature className="mr-1.5 h-4 w-4" />{!puoRiscrivereCondizioni ? tr("Leggi") : contratto.trim() ? tr("Leggi e modifica") : tr("Scrivi")}</Button>
        </div>
        {!!contratto.trim() && !accesa("contrattuali") && <p className="mt-2 text-xs text-amber-800">{tr("La sezione è spenta: non esce nel PDF.")}</p>}
      </ComputoGruppo>
    </div>
    <Dialog open={contrattoAperto} onOpenChange={setContrattoAperto}>
      <DialogContent className="flex max-h-none flex-col gap-3 overflow-hidden p-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] sm:h-[92dvh] sm:max-w-5xl sm:p-5">
        <DialogHeader><DialogTitle>{tr("Condizioni contrattuali")}</DialogTitle>
          <DialogDescription>{tr("Valgono solo per questo preventivo: il modello dell'azienda non cambia.")}</DialogDescription></DialogHeader>
        {!puoRiscrivereCondizioni && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3 w-3 shrink-0" />{tr("Sono quelle dell'azienda. Per cambiarle su questo preventivo serve il permesso «Riscrivere le condizioni su un documento».")}</p>}
        <Suspense fallback={<div className="flex flex-1 items-center justify-center rounded-lg border bg-slate-100"><Loader2 className="h-5 w-5 animate-spin text-slate-500" /></div>}>
          <ComputoContrattoEditor testo={contratto} onChange={condizioniContrattuali => onChange({ condizioniContrattuali })} soloLettura={!puoRiscrivereCondizioni || disabilitato} leggiValori={leggiCampiContratto} campiPersonali={campiPersonali} />
        </Suspense>
        <div className="flex flex-wrap justify-end gap-2">
          {puoRiscrivereCondizioni && !!condizioniDelModello?.trim() && contrattoUniforme(condizioniDelModello) !== contrattoUniforme(contratto) && <Button type="button" variant="ghost" disabled={disabilitato} onClick={() => onChange({ condizioniContrattuali: condizioniDelModello })}><RotateCcw className="mr-1.5 h-4 w-4" />{tr("Riprendi quelle del modello")}</Button>}
          <Button type="button" onClick={() => setContrattoAperto(false)}>{tr("Fatto")}</Button></div>
      </DialogContent>
    </Dialog>

    {invioFirma}
    {creaCommessa && <section aria-label={tr("Commessa")} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-3">
      <div className="min-w-0"><h3 className="text-sm font-semibold">{tr("Dal preventivo alla commessa")}</h3>
        <p className="text-xs text-muted-foreground">{tr("Con il preventivo firmato trasferisci cliente, voci e rate. Puoi anche registrare la firma su carta.")}</p></div>
      <Button type="button" className="min-h-11" size="sm" variant="outline" disabled={creando || disabilitato || !bozza.voci.length} onClick={async () => {
        setCreando(true);
        try { await creaCommessa(); } catch (e) { toast.error((e as Error).message); } finally { setCreando(false); }
      }}>{creando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Briefcase className="mr-1 h-4 w-4" />}{tr("Crea la commessa")}</Button>
    </section>}
  </div>;
}
