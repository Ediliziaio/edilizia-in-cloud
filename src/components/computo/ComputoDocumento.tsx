/**
 * Passo «Documento» del preventivo con computo: si sceglie il documento e, in
 * un elenco solo nell'ordine del PDF, che cosa esce. Ogni parte si accende e si
 * compila nella sua riga (22/12/2026: prima gli interruttori stavano in alto e
 * detrazione, cronoprogramma e condizioni in altri riquadri più in basso). La
 * riga dice anche quando una parte accesa non uscirà, e perché. In fondo
 * l'invio per la firma elettronica, come negli altri preventivi.
 */
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Briefcase, ChevronDown, Loader2, Lock, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ComputoFormatoSchede, ComputoOpzione } from "./ComputoPdfControls";
import ComputoCronoprogramma from "./ComputoCronoprogramma";
import { calcolaVoce, type BozzaComputo } from "@/lib/computo/editorNativo";
import { applicaVarianteComputo } from "@/lib/computo/variantiPdf";
import { AVVERTENZA_DETRAZIONE, TETTI_ECOBONUS, TIPI_DETRAZIONE, calcolaDetrazione } from "@/lib/computo/detrazioneComputo";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { computoSenzaPrezzi, pianoDelDocumento, bozzaDelDocumento } from "@/lib/computo/documentoComputo";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export type SezioneDocumento = keyof BozzaComputo["sezioniPdf"];
type Parte = SezioneDocumento | "cliente" | "progetto";
/** «Note», «pagamenti» e «contratto» dipendevano tutte da `mostraCondizioni`: dalle bozze vecchie si legge ancora. */
const LEGATE_ALLE_CONDIZIONI: readonly Parte[] = ["note", "pagamenti", "contrattuali"];

interface Riga {
  parte: Parte; titolo: string; stato: string; accesa: boolean;
  /** Perché non si può accendere: il formato non la prevede o il modello dell'azienda la esclude. */
  impedita?: string;
  /** Accesa, ma senza contenuto: nel PDF non esce. */
  vuota?: boolean;
  avviso?: boolean;
  /** Si compila in un altro passo. */
  passo?: number;
  dettaglio?: ReactNode;
  senzaInterruttore?: boolean;
}

export default function ComputoDocumento({ creaCommessa, bozza, onChange, onSostituisci, spesaCliente, ivaInclusa = true, controlli, onVaiA, companyId, disabilitato, condizioniDelModello, invioFirma, puoRiscrivereCondizioni = true, sezioniDelModello, premessaDelModello, apri, onAperta }: {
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
  sezioniDelModello?: Partial<Record<SezioneDocumento, boolean>>;
  premessaDelModello?: string;
  /** La riga già aperta quando si arriva da un altro passo («crealo» nel passo Economia). */
  apri?: SezioneDocumento;
  onAperta?: () => void;
}) {
  const tr = useT();
  const [creando, setCreando] = useState(false);
  const [aperta, setAperta] = useState<Parte | null>(apri ?? null);
  useEffect(() => { onAperta?.(); }, [onAperta]);
  const sez = bozza.sezioniPdf;
  const condizioniSpente = bozza.mostraCondizioni === false;
  const accesa = (k: SezioneDocumento) => sez[k] !== false && !(condizioniSpente && LEGATE_ALLE_CONDIZIONI.includes(k)) && !(k === "cronoprogramma" && bozza.mostraCronoprogrammaPdf === false);
  const cambiaSezione = (k: SezioneDocumento, v: boolean) => {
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
  const elencoPrezzi = formato === "elenco-prezzi", riepilogo = formato === "riepilogo", formatoSenzaPrezzi = formato === "senza-prezzi";
  const editoriale = formato === "cliente" || riepilogo;
  const senzaPrezzi = computoSenzaPrezzi(bozza);
  const importi = !formatoSenzaPrezzi && bozza.mostraImportiPdf !== false, unitari = !formatoSenzaPrezzi && !riepilogo && bozza.mostraPrezziUnitariPdf !== false;
  const piano = pianoDelDocumento(bozzaDelDocumento(bozza));
  const fasi = bozza.cronoprogramma.fasi.length;
  const allegatiInclusi = (bozza.allegati ?? []).filter(a => a.includi).length;
  const nonPrevista = tr("Non prevista nel formato selezionato.");
  const impedita = (k: SezioneDocumento, prevista: boolean) => !prevista ? nonPrevista : sezioniDelModello?.[k] === false ? tr("Spenta nel modello dell'azienda") : undefined;
  const vaiA = (passo: number, testo: string) => <Button type="button" variant="link" size="sm" className="h-8 px-0 text-xs" onClick={() => onVaiA(passo)}>{testo}<ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Button>;

  const righe: Riga[] = [
    { parte: "copertina", titolo: tr("Copertina"), stato: tr("Titolo, cliente e logo a pagina intera"), accesa: accesa("copertina"), impedita: impedita("copertina", editoriale) },
    { parte: "cliente", titolo: tr("Dati del cliente"), stato: bozza.committente.trim() || tr("Da compilare"), accesa: bozza.mostraDatiCliente !== false, vuota: !bozza.committente.trim(), passo: 0 },
    { parte: "premessa", titolo: tr("Premessa"), stato: premessaDelModello?.trim() ? tr("Il testo del modello dell'azienda") : tr("Nessun testo nel modello"), accesa: accesa("premessa"), vuota: !premessaDelModello?.trim(), impedita: impedita("premessa", editoriale) },
    { parte: "indice", titolo: tr("Piano dei lavori"), stato: bozza.voci.length < 4 ? tr("Esce da 4 lavorazioni in su") : tr("L'elenco dei capitoli con le pagine"), accesa: accesa("indice"), vuota: bozza.voci.length < 4, impedita: impedita("indice", editoriale) },
    { parte: "lavorazioni", titolo: tr("Lavorazioni"), accesa: elencoPrezzi || !riepilogo && accesa("lavorazioni"), vuota: !bozza.voci.length,
      impedita: elencoPrezzi ? tr("Sempre presenti in questo documento") : impedita("lavorazioni", !riepilogo), avviso: esclusi.size > 0,
      stato: [bozza.voci.length === 1 ? tr("1 voce") : tr("{n} voci", { n: bozza.voci.length }),
        riepilogo ? "" : unitari && importi ? tr("prezzi e importi") : unitari ? tr("solo prezzi unitari") : importi ? tr("solo importi") : tr("senza prezzi"),
        [...capitoli.keys()].some(n => esclusi.has(n)) ? tr("capitoli esclusi: {n}", { n: [...capitoli.keys()].filter(n => esclusi.has(n)).length }) : ""].filter(Boolean).join(" · "),
      dettaglio: <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
        <section aria-label={tr("Colonne e dettagli")} className="[&>label]:min-h-10 [&>label]:py-1">
          <h4 className="text-xs font-semibold text-muted-foreground">{tr("Colonne e dettagli")}</h4>
          <ComputoOpzione label={tr("Prezzi unitari")} disabled={formatoSenzaPrezzi || riepilogo} checked={unitari} onChange={value => onChange({ mostraPrezziUnitariPdf: value })} />
          <ComputoOpzione label={tr("Importi e totale")} disabled={formatoSenzaPrezzi} checked={importi} onChange={value => onChange({ mostraImportiPdf: value })} />
          <ComputoOpzione label={tr("Dettaglio delle misure")} disabled={riepilogo} checked={!riepilogo && bozza.mostraMisurePdf} onChange={value => onChange({ mostraMisurePdf: value })} />
          <ComputoOpzione label={tr("Codici tariffa")} disabled={riepilogo} checked={!riepilogo && bozza.mostraCodiciPdf !== false} onChange={value => onChange({ mostraCodiciPdf: value })} />
          <ComputoOpzione label={tr("Fonti e riferimenti dei prezzi")} checked={bozza.mostraFontiPdf !== false} onChange={value => onChange({ mostraFontiPdf: value })} />
        </section>
        <section aria-label={tr("Capitoli nel documento")}>
          <h4 className="text-xs font-semibold text-muted-foreground">{tr("Capitoli nel documento")} <span className="font-normal">{tr("{n}/{size} inclusi", { n: [...capitoli.keys()].filter(n => !esclusi.has(n)).length, size: String(capitoli.size ?? "") })}</span></h4>
          {!capitoli.size ? <p className="mt-2 text-xs text-muted-foreground">{tr("I capitoli compariranno qui.")}</p> : <ul className="mt-2 max-h-72 divide-y overflow-y-auto">{[...capitoli].map(([nome, importo]) => <li key={nome} className="flex items-center justify-between gap-3 py-1.5">
            <span title={nome} className={`min-w-0 text-xs ${esclusi.has(nome) ? "text-muted-foreground line-through" : ""}`}>{nome}</span>
            <span className="flex shrink-0 items-center gap-3"><span className="text-xs tabular-nums text-muted-foreground">{formatEuro(importo)} €</span>
              <Switch aria-label={tr("Capitolo {nome} nel documento", { nome: String(nome ?? "") })} checked={!esclusi.has(nome)} disabled={disabilitato} onCheckedChange={v => onChange({ capitoliEsclusiPdf: v ? bozza.capitoliEsclusiPdf.filter(n => n !== nome) : [...bozza.capitoliEsclusiPdf, nome] })} /></span>
          </li>)}</ul>}
          {importoEscluso > 0 && <p className="mt-1 text-xs text-amber-800">{tr("Il PDF non mostra {importoEscluso} € di capitoli spenti: il totale del documento li esclude.", { importoEscluso: formatEuro(importoEscluso) })}</p>}
          {vaiA(2, tr("Modifica le lavorazioni"))}
        </section>
      </div> },
    { parte: "riepilogo", titolo: tr("Riepilogo economico"), stato: spesaCliente ? `${formatEuro(spesaCliente)} €` : tr("Da compilare"), accesa: accesa("riepilogo"), vuota: !bozza.voci.length, passo: 3,
      impedita: impedita("riepilogo", !elencoPrezzi && (importi || riepilogo)) },
    { parte: "detrazione", titolo: tr("Detrazione fiscale"), accesa: accesa("detrazione"), vuota: d.tipo === "nessuna" || !!detrazione?.errore, avviso: !!detrazione?.errore,
      stato: d.tipo === "nessuna" ? tr("Nessuna detrazione") : detrazione?.errore ? tr("Da completare") : [TIPI_DETRAZIONE[d.tipo].nome, detrazione ? `${formatEuro(detrazione.detraibile)} €` : ""].filter(Boolean).join(" · "),
      impedita: impedita("detrazione", editoriale && !senzaPrezzi),
      dettaglio: <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_6rem_6rem]">
        <div className="space-y-1"><Label htmlFor="detrazione-tipo" className="text-xs">{tr("Agevolazione")}</Label>
          <Select value={d.tipo} onValueChange={tipo => onChange({ detrazione: { ...d, tipo: tipo as BozzaComputo["detrazione"]["tipo"], percentuale: "" } })}>
            <SelectTrigger id="detrazione-tipo" className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="nessuna">{tr("Nessuna detrazione")}</SelectItem>
              {(Object.keys(TIPI_DETRAZIONE) as (keyof typeof TIPI_DETRAZIONE)[]).map(k => <SelectItem key={k} value={k}>{TIPI_DETRAZIONE[k].nome}{TIPI_DETRAZIONE[k].percentuale ? ` · ${TIPI_DETRAZIONE[k].percentuale}%` : ""}</SelectItem>)}</SelectContent>
          </Select></div>
        {d.tipo !== "nessuna" && <>
          <div className="space-y-1"><Label htmlFor="detrazione-perc" className="text-xs">{tr("Percentuale")}</Label>
            <Input id="detrazione-perc" className="h-9 tabular-nums" inputMode="decimal" maxLength={10} placeholder={String(TIPI_DETRAZIONE[d.tipo].percentuale ?? "")} value={d.percentuale} onChange={e => onChange({ detrazione: { ...d, percentuale: e.target.value } })} /></div>
          <div className="space-y-1"><Label htmlFor="detrazione-anni" className="text-xs">{tr("Anni")}</Label>
            <Input id="detrazione-anni" className="h-9 tabular-nums" inputMode="numeric" value={String(d.anni)} onChange={e => { const n = Number.parseInt(e.target.value, 10); onChange({ detrazione: { ...d, anni: Number.isFinite(n) && n > 0 ? Math.min(20, n) : 10 } }); }} /></div>
        </>}
      </div>
      {d.tipo.startsWith("ecobonus") && <div className="space-y-1"><Label htmlFor="detrazione-tetto" className="text-xs">{tr("Tipo di intervento (tetto della detrazione)")}</Label>
        <Select value={TETTI_ECOBONUS.some(([v]) => v === d.tetto) ? d.tetto : d.tetto ? "altro" : ""} onValueChange={v => onChange({ detrazione: { ...d, tetto: v === "altro" ? d.tetto || "0" : v } })}>
          <SelectTrigger id="detrazione-tetto" className="h-9"><SelectValue placeholder={tr("Scegli l'intervento")} /></SelectTrigger>
          <SelectContent>{TETTI_ECOBONUS.map(([v, nome]) => <SelectItem key={v} value={v}>{tr("{nome} · fino a {valore} €", { nome: String(nome ?? ""), valore: Number(v).toLocaleString(intlCampo()) })}</SelectItem>)}<SelectItem value="altro">{tr("Altro tetto (lo scrivo)")}</SelectItem></SelectContent>
        </Select>
        {!!d.tetto && !TETTI_ECOBONUS.some(([v]) => v === d.tetto) && <Input aria-label={tr("Tetto della detrazione in euro")} className="h-9 tabular-nums" inputMode="decimal" value={d.tetto} onChange={e => onChange({ detrazione: { ...d, tetto: e.target.value } })} />}
      </div>}
      {detrazione?.errore && <p role="alert" className="text-sm text-amber-800">{detrazione.errore}</p>}
      {!!detrazione?.avvisi.length && <ul className="space-y-0.5 text-xs text-amber-800">{detrazione.avvisi.map(a => <li key={a}>{a}</li>)}</ul>}
      {detrazione && !detrazione.errore && <dl className="grid gap-2 sm:grid-cols-4">
        {([["Spesa detraibile", detrazione.base], ["Detrazione", detrazione.detraibile], [`Rata annua (${detrazione.anni} anni)`, detrazione.rata], ["Costo effettivo", detrazione.netto]] as const).map(([k, v]) =>
          <div key={k} className={`rounded-md border p-2 ${k === "Costo effettivo" ? "border-orange-200 bg-orange-50" : "bg-slate-50"}`}><dt className="text-[11px] text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{formatEuro(v)} €</dd></div>)}
      </dl>}
      {d.tipo !== "nessuna" && <>
        <Input aria-label={tr("Nota sulla detrazione")} className="h-9" maxLength={1000} placeholder={tr("Es. intervento su abitazione principale, pagamento con bonifico parlante")} value={d.nota} onChange={e => onChange({ detrazione: { ...d, nota: e.target.value } })} />
        <p className="text-[11px] text-muted-foreground">{AVVERTENZA_DETRAZIONE}</p>
      </>}
      </div> },
    { parte: "cronoprogramma", titolo: tr("Cronoprogramma"), stato: fasi ? tr("{n} fasi", { n: fasi }) : tr("Da preparare"), accesa: accesa("cronoprogramma"), vuota: !fasi, impedita: impedita("cronoprogramma", !elencoPrezzi),
      dettaglio: <ComputoCronoprogramma bozza={bozza} companyId={companyId} onChange={patch => onChange({ ...patch, ...(patch.mostraCronoprogrammaPdf && !fasi ? { sezioniPdf: { ...sez, cronoprogramma: true } } : {}) })} /> },
    { parte: "note", titolo: tr("Note, inclusioni ed esclusioni"), accesa: accesa("note"), impedita: impedita("note", !elencoPrezzi),
      ...(([bozza.condizioni, bozza.inclusioni, bozza.esclusioni, bozza.tempi].some(t => t.trim())) ? { stato: tr("Testo del preventivo") } : { stato: tr("Da scrivere"), vuota: true }),
      dettaglio: <div className="space-y-3">
      <div className="space-y-1"><Label htmlFor="native-condizioni" className="text-xs">{tr("Note e condizioni del preventivo")}</Label><Textarea id="native-condizioni" maxLength={12000} rows={3} value={bozza.condizioni} onChange={e => onChange({ condizioni: e.target.value })} /></div>
      <div className="grid gap-3 sm:grid-cols-3">
        {([["Lavorazioni incluse", "inclusioni", 6000], ["Esclusioni e limiti", "esclusioni", 6000], ["Tempi di esecuzione", "tempi", 3000]] as const).map(([label, key, max]) =>
          <div key={key} className="space-y-1"><Label htmlFor={`native-${key}`} className="text-xs">{label}</Label><Textarea id={`native-${key}`} rows={3} maxLength={max} value={bozza[key]} onChange={e => onChange({ [key]: e.target.value })} /></div>)}
      </div>
      </div> },
    { parte: "pagamenti", titolo: tr("Piano dei pagamenti"), accesa: accesa("pagamenti"), passo: 3, impedita: impedita("pagamenti", !elencoPrezzi),
      vuota: !!piano.pianoErrore || !piano.pianoPdf.length && !bozza.pagamenti.trim(), avviso: !!piano.pianoErrore,
      stato: piano.pianoErrore ? tr("Da completare") : piano.pianoPdf.length ? tr("{n} rate", { n: piano.pianoPdf.length }) : bozza.pagamenti.trim() ? tr("Testo del preventivo") : tr("Da impostare") },
    { parte: "contrattuali", titolo: tr("Condizioni contrattuali"), accesa: accesa("contrattuali"), vuota: !bozza.condizioniContrattuali.trim(), impedita: impedita("contrattuali", !elencoPrezzi),
      stato: bozza.contrattoOrigine ? `${bozza.contrattoOrigine.nome} · v${bozza.contrattoOrigine.versione}` : bozza.condizioniContrattuali.trim() ? tr("Testo del preventivo") : tr("Da impostare"),
      dettaglio: <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor="native-contrattuali" className="text-xs">{tr("Condizioni contrattuali")}</Label>
          {puoRiscrivereCondizioni && !!condizioniDelModello?.trim() && condizioniDelModello !== bozza.condizioniContrattuali && <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onChange({ condizioniContrattuali: condizioniDelModello })}><RotateCcw className="mr-1 h-3.5 w-3.5" />{tr("Riprendi quelle del modello")}</Button>}</div>
        {!puoRiscrivereCondizioni && <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Lock className="h-3 w-3 shrink-0" />{tr("Sono quelle dell'azienda. Per cambiarle su questo preventivo serve il permesso «Riscrivere le condizioni su un documento».")}</p>}
        <Textarea id="native-contrattuali" rows={8} maxLength={100000} readOnly={!puoRiscrivereCondizioni} placeholder={"Si impostano in Impostazioni → Modelli preventivi → Preventivo / computo metrico.\n# Condizioni contrattuali\n## 1. Oggetto\n- …"} value={bozza.condizioniContrattuali} onChange={e => onChange({ condizioniContrattuali: e.target.value })} />
      </div> },
    { parte: "firme", titolo: editoriale ? tr("Accettazione e firme") : tr("Firma del tecnico"), stato: editoriale ? tr("La pagina da firmare") : tr("In fondo al computo"), accesa: accesa("firme"), impedita: impedita("firme", !elencoPrezzi) },
  ];
  if (bozza.piantaOrigine || allegatiInclusi) righe.push({
    parte: "progetto", titolo: tr("Progetto e allegati"), accesa: true, senzaInterruttore: true, vuota: !allegatiInclusi && bozza.progettoNelPdf === "nessuno",
    stato: [bozza.progettoNelPdf === "tavola" ? tr("con la tavola") : bozza.progettoNelPdf === "fascicolo" ? tr("con il fascicolo di progetto") : "", allegatiInclusi ? tr("allegati: {n}", { n: allegatiInclusi }) : ""].filter(Boolean).join(" · ") || tr("Solo computo"),
    ...(bozza.piantaOrigine ? { dettaglio: <div className="space-y-2">
      <Label htmlFor="computo-progetto-nel-pdf" className="text-xs">{tr("Progetto nel PDF")}</Label>
      <p className="text-xs text-muted-foreground">{tr("{titolo} · versione {versione}", { titolo: String(bozza.piantaOrigine.titolo ?? ""), versione: String(bozza.piantaOrigine.versione ?? "") })}</p>
      <select id="computo-progetto-nel-pdf" className="h-9 max-w-full rounded-md border bg-background px-2 text-sm" value={bozza.progettoNelPdf}
        disabled={disabilitato} onChange={e => onChange({ progettoNelPdf: e.target.value as BozzaComputo["progettoNelPdf"] })}>
        <option value="nessuno">{tr("Solo computo")}</option>
        <option value="tavola">{tr("Aggiungi la tavola")}</option>
        <option value="fascicolo">{tr("Aggiungi il fascicolo di progetto")}</option>
      </select>
      {bozza.progettoNelPdf === "fascicolo" && <p className="break-words text-xs text-muted-foreground">{tr("Tavole, stanze, serramenti, impianti, materiali e render disponibili.")}</p>}
      {allegatiInclusi > 0 && <p className="text-xs text-muted-foreground">{tr("Le foto e i file selezionati nel passo Progetto si aggiungono a parte.")}</p>}
      {vaiA(1, tr("Scegli gli allegati"))}
    </div> } : { passo: 1 }),
  });
  const esce = (r: Riga) => r.accesa && !r.vuota && (!r.impedita || r.parte === "lavorazioni" && elencoPrezzi);

  return <div className="space-y-4">
    {controlli}

    <section className="space-y-2" aria-label={tr("Formato del documento")}>
      <h2 className="text-base font-semibold">{tr("Che documento prepari?")}</h2>
      <ComputoFormatoSchede value={bozza.formatoPdf} disabled={disabilitato} onChange={value => onSostituisci(applicaVarianteComputo(bozza, value))} />
    </section>

    <section aria-label={tr("Sezioni del documento")} className="overflow-hidden rounded-lg border bg-white">
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 border-b bg-slate-50/70 px-3 py-2 text-sm font-semibold">{tr("Cosa esce nel PDF")}
        <span className="text-xs font-normal tabular-nums text-muted-foreground">{tr("{n} parti su {tot}", { n: righe.filter(esce).length, tot: righe.length })}</span></h3>
      <ul className="divide-y">{righe.map(r => {
        const visibile = esce(r), espansa = aperta === r.parte && !!r.dettaglio;
        const testo = <><span className={cn("text-sm", visibile ? "font-medium text-foreground" : "text-muted-foreground")}>{r.titolo}</span>
          <span className={cn("min-w-0 truncate text-xs max-sm:w-full", r.avviso && !r.impedita ? "text-amber-800" : "text-muted-foreground")}>{r.impedita ?? r.stato}{r.accesa && r.vuota && !r.impedita ? ` · ${tr("non esce")}` : ""}</span></>;
        const classi = "flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-2 py-1.5 text-left sm:flex-nowrap";
        return <li key={r.parte}>
          <div className={cn("flex items-center gap-3 px-3", espansa && "bg-orange-50/50")}>
            {r.dettaglio || r.passo != null
              ? <button type="button" className={cn(classi, "group rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400")}
                aria-expanded={r.dettaglio ? espansa : undefined} aria-label={tr("Modifica: {titolo}", { titolo: r.titolo })} title={r.passo != null ? tr("Vai dove si modifica") : undefined}
                onClick={() => r.dettaglio ? setAperta(espansa ? null : r.parte) : onVaiA(r.passo!)}>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 sm:flex-nowrap">{testo}</span>
                {r.dettaglio ? <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:text-orange-600", espansa && "rotate-180")} />
                  : <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-orange-600" />}
              </button>
              : <div className={classi}>{testo}</div>}
            {!r.senzaInterruttore && <Switch aria-label={r.parte === "cliente" ? r.titolo : tr("Sezione {titolo}", { titolo: r.titolo })} checked={r.accesa && (!r.impedita || r.parte === "lavorazioni" && elencoPrezzi)} disabled={disabilitato || !!r.impedita}
              onCheckedChange={v => r.parte === "cliente" ? onChange({ mostraDatiCliente: v }) : cambiaSezione(r.parte as SezioneDocumento, v)} />}
          </div>
          {espansa && <div className="border-t bg-slate-50/60 p-3">{r.dettaglio}</div>}
        </li>;
      })}</ul>
    </section>
    {(bozza.mostraDatiCliente === false || formatoSenzaPrezzi || bozza.mostraImportiPdf === false) && allegatiInclusi > 0 && <p role="note" className="text-xs text-muted-foreground">{tr("Gli allegati mantengono il contenuto originale, inclusi eventuali prezzi o dati personali.")}</p>}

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
