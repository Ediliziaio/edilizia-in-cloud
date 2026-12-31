import type { ImportiCliente } from "./importiClienteCommessa";
import { baseTrattenuta, margineDopoTrattenuta, notaTrattenuta, type TrattenutaConto } from "./ritenutaCommessa";
import { graficoRisultato } from "./graficoRisultato";
import type { ColonnePrevisione, PrevisioneAFinire } from "./previsioneAFinire";
import { verificaRipartoFasi } from "./verificheMargine";
import type { DossierEconomico, ParteNonDisponibile } from "@/lib/orders/dossierEconomico";
import { CATEGORIE, STATO_USCITA, documentoUscita, statoRata } from "@/lib/orders/quadroPagamenti";
import { cashFlowMensileQuadro } from "@/lib/orders/cashFlowQuadro";

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const eur = (v: number | null | undefined) =>
  v == null
    ? "—"
    : v.toLocaleString("it-IT", {
        style: "currency",
        currency: "EUR",
        useGrouping: "always",
      } as Intl.NumberFormatOptions);
const pct = (v: number | null | undefined) =>
  v == null ? "—" : `${v.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`;
const data = (iso: string | null | undefined) =>
  iso ? esc(iso.slice(0, 10).split("-").reverse().join("/")) : "—";
const su = (v: number | null, base: number) =>
  v == null || base <= 0 ? null : Math.round((v / base) * 10000) / 100;

const NON_DISPONIBILE: Record<ParteNonDisponibile, string> = {
  manodopera: "pagamenti della manodopera",
  provvigioni: "pagamenti delle provvigioni",
  datePagamenti: "date dei pagamenti ai subappaltatori",
};

export interface AziendaDocumento {
  ragione_sociale: string;
  logo_url?: string | null;
  colore?: string | null;
}

interface Stampa {
  importiCliente?: ImportiCliente;
  stimaOperativa?: number | null;
  impegnoAcquisti?: number | null;
  mostraMargini: boolean;
  mostraIncassi: boolean;
  /** Chi stampa non ha «Venduto e importi»: contratto e venduto delle fasi non arrivano, e valgono «—», non zero. */
  importiRiservati?: boolean;
  baseSal?: number | null;
  /** `baseSal` è il contratto fatturato per intero di una commessa chiusa senza SAL. */
  baseContratto?: boolean;
  /** Trattenuta della banca sui bonifici per i bonus: costo senza fattura, sotto i margini. */
  trattenuta?: TrattenutaConto | null;
  origineBudget?: string;
  esclusi?: number;
  verificaPersonale?: string;
  strutturaPerCategoria?: ReadonlyMap<string, number>;
  /** La previsione a fine lavori che si vede nella scheda. `null` se non è stata calcolata; assente se chi stampa non vede i margini. */
  previsione?: PrevisioneAFinire | null;
}

const stile = `
@page{size:A4 portrait;margin:11mm 11mm 14mm;
 @bottom-left{content:"Conto economico    /    Uso interno";font:8pt Arial;color:#526784}
 @bottom-right{content:counter(page) "   /   " counter(pages);font:8pt Arial;color:#526784}}
*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{margin:0;color:#142942;font:9pt/1.35 Arial,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:188mm;margin:auto}
header,.hero,.cifre{display:flex;align-items:center;justify-content:space-between;gap:4mm;break-inside:avoid}
header{border-top:1.2mm solid var(--blu);padding:3mm 0;border-bottom:1px solid #d5dfeb}
header>div{min-width:0;overflow-wrap:anywhere}header>div:last-child{text-align:right;max-width:40%}
header img{max-width:34mm;max-height:10mm;display:block;margin-left:auto}
h1,h2,p{margin:0}h1{font-size:15pt;line-height:1.2;margin:1mm 0}
h2{font-size:11pt;margin:5mm 0 1.8mm;break-after:avoid}
small,p,.muted{color:#51647c;font-size:8pt}
p{margin-top:1.5mm;break-before:avoid}
.tag{color:var(--blu);font-size:8pt;font-weight:bold;text-transform:uppercase;letter-spacing:1px}
.hero,.cifre{margin-top:4mm;background:#f2f6fb;padding:3.5mm;border-radius:2mm}
.hero>div:first-child{width:33%}.hero>div:last-child{flex:1}
.big{font-size:16pt;font-weight:bold;white-space:nowrap;margin:1mm 0}
.bar{display:grid;grid-template-columns:29mm 1fr max-content;gap:2mm;align-items:center;padding:.7mm 0}
.bar b{min-width:26mm;text-align:right}
.track{height:2mm;position:relative;background:#dfe7ef;border-radius:1mm}
.track i{position:absolute;height:100%;border-radius:1mm}
.cifre b{display:block;font-size:12pt}.good{color:#00765e}.bad{color:#b12d23}
table{width:100%;border-collapse:collapse;font:8.6pt/1.25 Arial,sans-serif;font-variant-numeric:tabular-nums}
thead{display:table-header-group;break-after:avoid}
td,th{padding:1.45mm 1.6mm;text-align:right;white-space:nowrap;border-bottom:1px solid #dee5ee}
th{font-size:7.7pt;color:#405976;background:#eaf0f7}
tbody>tr:first-child{break-before:avoid}tbody>tr:nth-last-child(2){break-after:avoid}.riparto td{padding-block:1mm}tr,.somme{break-inside:avoid}tr:nth-child(even){background:#fafbfd}
td:first-child,th:first-child,.txt{white-space:normal;text-align:left;overflow-wrap:anywhere}
td small{display:block;font-size:7.6pt;white-space:normal}
.total td{background:#edf3f9;font-weight:bold}
.somme tr:last-child td{border-bottom:1.5px solid var(--blu)}
.pay td{padding:1.2mm 1.5mm}.pay td:first-child{width:28%}.pay td:nth-child(2){width:21%}
.cash{break-before:page}
thead th{background:#203b59;color:white;padding-block:2mm}
tbody tr:last-child{break-before:avoid}
.hero{border-left:1.2mm solid var(--blu);background:#f4f7fb}
h2{border-left:.8mm solid var(--blu);padding-left:2mm}
.focus{margin:2.5mm 0;display:flex;flex-wrap:wrap;gap:2mm;break-inside:avoid}
.focus span{padding:1.5mm 2mm;background:#f2f5f9;border-radius:1mm;font-size:8pt}
.total td{border-top:.25mm solid #b5c6db}
@media print{
  header{padding:2mm 0}
  .hero,.cifre{margin-top:2mm;padding:2mm}
  .focus{margin:1.5mm 0;gap:1mm}
  .focus span{padding:1mm 1.4mm}
  h2{margin:3mm 0 1mm}
  main td,main .riparto td{padding-block:.8mm}
  main thead th{padding-block:1.15mm}
  .bar{padding-block:.35mm}
  h2,header{break-after:avoid}p{orphans:2;widows:2}.somme{break-before:avoid}}
@media screen{main{padding:5mm;max-width:210mm}.cash{margin-top:9mm}}
`;

const segno = (n: number) => (n < 0 ? "bad" : "good");
const scarto = (n: number | null, ricavoOMargine = false) =>
  n == null
    ? "—"
    : Math.abs(n) < 0.005
      ? "in linea"
      : `<span class="${segno(ricavoOMargine ? n : -n)}">${n > 0 ? "+" : ""}${eur(n)}</span>`;

function tabella(titoli: string[], righe: string[], totali = "", classe = "") {
  return `<table class="${classe}"><thead><tr>${titoli.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
    <tbody>${righe.join("")}</tbody>${totali ? `<tbody class="somme">${totali}</tbody>` : ""}</table>`;
}

/**
 * Ad oggi, a finire e a fine lavori, come nella scheda. Se manca una stima si scrive il limite già
 * certo (≥ sui costi, ≤ sui margini): senza un SAL era l'unico posto dove si vedeva la perdita prevista.
 */
function sezionePrevisione(p: PrevisioneAFinire, tr?: TrattenutaConto | null): string {
  const riga = (nome: string, c: ColonnePrevisione, limite?: number | null, margine = false) =>
    `<tr class="${margine ? "total" : ""}"><td>${nome}</td><td>${eur(c.budget)}</td><td>${eur(c.consuntivo)}</td><td>${eur(c.aFinire)}</td>
 <td class="${margine && (c.finale ?? limite ?? 0) < 0 ? "bad" : ""}"><b>${c.finale == null && limite != null ? `${margine ? "≤" : "≥"} ${eur(limite)}` : eur(c.finale)}</b></td></tr>`;
  const conStruttura = p.struttura.consuntivo != null || p.struttura.finale != null;
  return `<h2>Previsione a fine lavori</h2>${tabella(
    ["Voce", "Budget", "Ad oggi", "A finire", "A fine lavori"],
    [
      riga("Ricavi", p.ricavi),
      riga("Costi diretti", p.costiDiretti, p.costiFinaliNoti),
      riga("Margine diretto previsto", p.margineDiretto, p.margineDirettoMassimo, true),
      ...(conStruttura
        ? [
            riga("Quota struttura", p.struttura),
            riga("Margine previsto dopo struttura", p.margineDopoStruttura, p.margineDopoStrutturaMassimo, true),
          ]
        : []),
      ...(tr
        ? [
            riga("Trattenuta bancaria", tr.colonne),
            riga("Margine previsto dopo trattenuta", margineDopoTrattenuta(baseTrattenuta(p), tr.colonne), null, true),
          ]
        : []),
    ],
  )}${p.vociDaStimare.length ? `<p>Mancano le stime di ${esc(p.vociDaStimare.join(", "))}. I costi finali non possono essere più bassi, il margine non può essere più alto.</p>` : ""}`;
}

export function htmlContoEconomico(d: DossierEconomico, azienda: AziendaDocumento, opzioni: Stampa) {
  const c = d.conto;
  const q = d.quadro;
  const t = d.totaliQuadro;
  const colore = /^#[a-f0-9]{6}$/i.test(azienda.colore ?? "") ? azienda.colore! : "#193b60";
  const oggi = new Date().toLocaleDateString("it-IT");
  const margini = opzioni.mostraMargini && opzioni.baseSal !== null;
  const incassi = opzioni.mostraIncassi;
  const sal = opzioni.baseSal !== undefined;
  const nomeMargine = opzioni.baseContratto ? "Margine finale" : sal ? "Margine su SAL" : "Margine diretto";
  const maturato = opzioni.importiRiservati || opzioni.baseSal === null ? null : c.ricavoMaturato;
  const struttura = margini ? c.struttura.consuntivo : null;
  const netto = margini ? c.margineNettoMaturato : null;
  const risultato = margini ? (netto ?? c.margineMaturato) : c.costiConsuntivo;
  const intestazione = (titolo: string) => `<header>
  <div><div class="tag">${titolo} &nbsp; / &nbsp; ${esc(d.ordine.codice)}</div>
  <h1>${esc(d.ordine.descrizione)}</h1>
  <small>${data(d.ordine.inizio)} – ${data(d.ordine.fine)} &nbsp; · &nbsp; Avanzamento ${pct(d.ordine.avanzamento)}</small></div>
  <div>${azienda.logo_url ? `<img alt="" src="${esc(azienda.logo_url)}">` : ""}
  <b>${esc(azienda.ragione_sociale)}</b><br><small>Documento interno · ${oggi}</small></div></header>`;
  const barre = graficoRisultato({
    ricavi: maturato,
    costi: c.costiConsuntivo,
    margineDiretto: margini ? c.margineMaturato : null,
    struttura,
    margineDopo: netto,
  })
    .map(
      (r) =>
        `<div class="bar"><span>${sal && r.key === "margineDiretto" ? nomeMargine : r.nome}</span><div class="track"><i style="left:${r.sinistra}%;width:${r.larghezza}%;background:${r.colore}"></i></div><b>${eur(r.valore)}</b></div>`,
    )
    .join("");
  const costoPrevistoOggi =
    c.haPreventivo && d.ordine.avanzamento != null
      ? c.righe.reduce((sum, r) => sum + Math.round((r.previstoAOggi ?? 0) * 100), 0) / 100
      : null;
  const budgetRicavi = c.ricaviBudget ?? c.ricavi;
  const completato = d.ordine.avanzamento === 100;
  const totale = (
    nome: string,
    prev: number | null,
    cons: number | null,
    forte = false,
    previstoOggi: number | null = null,
    ricavoOMargine = false,
  ) => `<tr class="${forte ? "total" : ""}"><td>${nome}</td>
 <td>${eur(prev)}</td><td class="muted">${pct(su(prev, budgetRicavi))}</td><td>${previstoOggi == null ? "" : eur(previstoOggi)}</td>
 <td>${eur(cons)}</td><td class="muted">${maturato == null ? "—" : pct(su(cons, maturato))}</td><td>${previstoOggi == null || cons == null ? "" : scarto(cons - previstoOggi, ricavoOMargine)}</td></tr>`;
  const righe = c.righe
    .filter((r) => r.preventivo || r.consuntivo || r.previstoAOggi)
    .map(
      (r) => `<tr><td>${esc(r.label)}</td>
 <td>${eur(r.preventivo)}</td><td class="muted">${pct(r.incidenzaPreventivo)}</td><td>${eur(r.previstoAOggi)}</td>
 <td><b>${eur(r.consuntivo)}</b></td><td class="muted">${maturato == null ? "—" : pct(r.incidenzaConsuntivo)}</td><td>${scarto(r.scostamento ?? (r.preventivo == null && costoPrevistoOggi != null ? r.consuntivo : null))}</td></tr>`,
    );
  const impatti=c.righe.map(r=>({nome:r.label,delta:r.scostamento??(r.preventivo==null&&costoPrevistoOggi!=null?r.consuntivo:0)}))
    .filter(r=>Math.abs(r.delta)>=0.005).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,3);
  const tr = opzioni.trattenuta;
  const nomeTrattenuta = tr ? `Trattenuta bancaria<small>${notaTrattenuta(tr)}</small>` : "";
  const budgetFinale = netto != null ? c.margineNettoPreventivo : c.haPreventivo ? c.marginePreventivo : null;
  const meno = (a: number | null, b: number | null) => (a == null || b == null ? null : Math.round((a - b) * 100) / 100);
  const somme =
    totale(
      "Costi diretti",
      c.haPreventivo ? c.costiPreventivo : null,
      c.costiConsuntivo,
      true,
      costoPrevistoOggi,
    ) +
    (margini
      ? totale("Margine diretto", c.haPreventivo ? c.marginePreventivo : null, c.margineMaturato, true,
          completato && c.haPreventivo ? c.marginePreventivo : null, true) +
        (struttura != null || c.struttura.preventivo != null
          ? totale("Quota struttura", c.struttura.preventivo, struttura, false, completato ? c.struttura.preventivo : null) +
            totale("Margine dopo struttura (stima)", c.margineNettoPreventivo, netto, true,
              completato ? c.margineNettoPreventivo : null, true)
          : "")
      : "") +
    (tr
      ? totale(nomeTrattenuta, tr.colonne.budget, tr.colonne.consuntivo) +
        (margini
          ? totale("Margine dopo trattenuta", meno(budgetFinale, tr.colonne.budget), meno(risultato, tr.colonne.consuntivo), true)
          : "")
      : "");
  const { eccesso: eccessoFasi, dichiarato, daRipartire } = verificaRipartoFasi(c.ricavi, d.fasi.map(f => f.economia.venduto));
  const marginiFasi = margini && !eccessoFasi && c.ricavi > 0;
  const fasi = d.fasi.map(
    ({
      nome,
      percentuale,
      economia: e,
    }) => {
      // Budget parziale o senza nessuna fonte: trattino anche nello scarto. Un previsto che ha
      // una fonte e vale zero resta zero. L'app salva 0 sulle assegnazioni senza budget: da solo non è una fonte.
      const senzaBudget = e.costoIncompleto || (!e.fontePrevisto.lavoro && !e.fontePrevisto.materiali);
      return `<tr><td>${esc(nome)}</td><td>${pct(percentuale)}</td><td>${eur(opzioni.importiRiservati ? null : e.venduto)}</td>
 <td>${eur(senzaBudget ? null : e.costoPrevisto)}</td><td><b>${eur(e.costoConsuntivo)}</b></td>
 <td>${scarto(senzaBudget ? null : e.scostamento)}</td>${marginiFasi ? `<td>${pct(e.margineConsuntivoPct)}</td>` : ""}</tr>`;
    },
  );
  const costoConImpegni = c.costiConsuntivo + (opzioni.impegnoAcquisti ?? 0);
  const fuori =
    Math.round(100 * (costoConImpegni - d.fasi.reduce((s, f) => s + f.economia.costoConsuntivo, 0))) / 100;
  const quote = [...(opzioni.strutturaPerCategoria ?? [])];
  const coerente =
    struttura != null &&
    quote.reduce((somma, [, importo]) => somma + Math.round(importo * 100), 0) === Math.round(struttura * 100);
  const vociStruttura =
    struttura != null && quote.length
      ? coerente
        ? tabella(["Spese generali", "Quota maturata", "Incidenza sulla quota"],
            quote.sort((a,b)=>b[1]-a[1]).map(([nome,n])=>
              `<tr><td>${esc(nome)}</td><td>${eur(n)}</td><td>${pct(su(n,struttura))}</td></tr>`),
            "", "riparto")
        : "Riparto per categoria da verificare."
      : "";
  const note = [
    margini && opzioni.origineBudget,
    margini && opzioni.esclusi
      ? "Riparto parziale · " + opzioni.esclusi + " commesse escluse per date mancanti o incoerenti."
      : "",
    opzioni.verificaPersonale,
  ]
    .filter(Boolean)
    .map(esc)
    .join(" · ");
  const extra = d.cassaSenzaFattura ?? [];
  const pagatiExtra = extra.reduce((s, r) => s + r.importo, 0);
  const mancanti = d.nonDisponibili;
  // Senza le uscite di manodopera o provvigioni il pagato è un minimo e il saldo non si può dire.
  const pagatoParziale = mancanti.includes("manodopera") || mancanti.includes("provvigioni");
  const movimenti =
    incassi && q && !mancanti.length && !q.crediti_misura && !q.incassi_unita
      ? cashFlowMensileQuadro(q.rate, [
          ...q.uscite.flatMap<{ pagato_il: string | null; pagato: number }>(
            (u) => d.dateSub?.get(u.chiave) ?? [u],
          ),
          ...extra.map((r) => ({ pagato_il: r.data, pagato: r.importo })),
        ])
      : [];
  // Se una data manca (o la serie supera il limite) il parziale non è un saldo.
  const quadra =
    t &&
    Math.round(movimenti.reduce((s, m) => s + m.entrate, 0) * 100) === Math.round(t.incassato * 100) &&
    Math.round(movimenti.reduce((s, m) => s + m.uscite, 0) * 100) === Math.round((t.pagato + pagatiExtra) * 100);
  const rate =
    q?.rate.map(
      (r) => `<tr><td>${esc(r.label ?? "Rata")}<small>${esc(r.fattura ?? "Non fatturata")}</small></td>
 <td>${data(r.is_paid ? r.paid_date : r.expected_date)}</td><td>${esc(statoRata(r).label)}</td><td>${eur(r.amount)}</td>
 <td>${eur(r.incassato ?? (r.is_paid ? r.amount : 0))}</td><td>${eur(r.residuo ?? (r.is_paid ? 0 : r.amount))}</td></tr>`,
    ) ?? [];
  const uscite =
    q?.uscite.map((u) => {
      const note = [
        ...new Set(
          [
            u.descrizione === documentoUscita(u) + " - " + u.controparte ? null : u.descrizione,
            u.riferimento,
          ].filter((v) => v && v !== u.controparte),
        ),
      ].join(" · ");
      return `<tr><td><b>${esc(u.controparte ?? "Senza fornitore")}</b><small>${esc(note)}</small></td>
   <td class="txt">${esc(documentoUscita(u))}<small>${esc(CATEGORIE.find((x) => x.value === u.categoria)?.label ?? u.categoria)}</small></td>
   <td>${eur(u.importo)}</td><td>${eur(u.pagato)}</td><td><b>${eur(u.stato === "fattura_da_arrivare" ? null : u.residuo)}</b></td>
   <td class="${u.stato === "scaduto" ? "bad" : ""}">${esc(STATO_USCITA[u.stato].label)}<small>${
     u.stato === "pagato"
       ? data(
           u.pagato_il ??
             d.dateSub
               ?.get(u.chiave)
               ?.map((r) => r.pagato_il)
               .sort()
               .at(-1),
         )
       : data(u.scadenza)
   }</small></td></tr>`;
    }) ?? [];
  const kpi = (nome: string, v: number | null) =>
    `<div><small>${nome}</small><b class="${v != null && v < 0 ? "bad" : ""}">${eur(v)}</b></div>`;
  return `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Conto economico ${esc(d.ordine.codice)}</title>
 <style>:root{--blu:${colore}}${stile}</style></head><body><main>
 ${intestazione("Conto economico")}
 <div class="hero"><div><div class="tag">${margini ? (netto != null ? "Dopo la struttura" : nomeMargine) : "Costi diretti"}</div>
 <div class="big ${margini ? segno(risultato) : ""}">${eur(risultato)}</div>
 <small>${opzioni.importiRiservati ? "Consuntivo" : maturato == null ? "SAL non disponibile" : margini ? `${pct(su(risultato, maturato))} ${opzioni.baseContratto ? "sul contratto fatturato" : sal ? "sul SAL confermato" : "sul maturato"}` : "Consuntivo"}</small></div>
 <div>${barre}</div></div>
 ${impatti.length?`<div class="focus"><span><b>Principali scarti di costo ad oggi</b></span>${impatti.map(r=>`<span>${esc(r.nome)} · ${scarto(r.delta)}</span>`).join("")}</div>`:""}
 ${!opzioni.importiRiservati && opzioni.importiCliente ? (["contratto", "sal"] as const).map(k => {
   const r = opzioni.importiCliente?.[k];
   return r ? `<p><b>${k === "contratto" ? "Contratto" : "Ultimo SAL confermato"}</b> · Imponibile ${eur(r.netto)} · IVA ${eur(r.iva)} · Con IVA ${eur(r.lordo)}${r.media ? " (stima con IVA media del contratto)" : ""}</p>` : "";
 }).join("") : ""}
 ${!opzioni.importiRiservati && opzioni.stimaOperativa != null ? `<p>Margine stimato sul lavoro eseguito · <b>${eur(opzioni.stimaOperativa)}</b> · contratto con varianti approvate × avanzamento meno costi registrati, senza IVA. Esclusi gli ordini aperti.</p>` : ""}
 ${opzioni.impegnoAcquisti === null ? "<p>Impegni non verificati. Il consuntivo può includere ordini aperti.</p>" : opzioni.impegnoAcquisti ? `<p><b>Ordini aperti · ${eur(opzioni.impegnoAcquisti)}</b> a finire, esclusi dai costi sostenuti. Costi e impegni · ${eur(costoConImpegni)}</p>` : ""}
 <h2>Preventivo e consuntivo per voce</h2>
 ${tabella(
   ["Voce", "Budget", "Inc.", "Prev. oggi", "Consuntivo", "Inc.", "Scarto oggi"],
   [totale(opzioni.baseContratto ? "Contratto fatturato" : sal ? "Ricavi su SAL" : "Ricavi maturati", opzioni.importiRiservati ? null : budgetRicavi, maturato, true, completato && !opzioni.importiRiservati ? budgetRicavi : null, true), ...righe],
   somme,
 )}
 <p>Importi al netto IVA. Incidenze sui ricavi iniziali e maturati. Lo scarto confronta il costo sostenuto con il previsto a oggi.
 ${margini && (c.risorseDedicate.preventivo || c.risorseDedicate.consuntivo) ? `Margine prima della squadra interna · ${eur(c.margineContribuzione.maturato)}. Squadra già inclusa nei costi diretti.` : ""}
 ${margini && struttura == null ? "Quota di struttura non disponibile." : ""}</p>
 ${note ? `<p><b>${note}</b></p>` : ""}
 ${opzioni.previsione ? sezionePrevisione(opzioni.previsione, tr) : opzioni.previsione === null ? "<p><b>Previsione a fine lavori non disponibile.</b></p>" : ""}
 ${vociStruttura ? `<h2>Struttura ripartita sui giorni di attività</h2>${vociStruttura}` : ""}
 ${
   fasi.length
     ? `<h2>Fasi di lavorazione</h2>
 ${eccessoFasi ? `<p><b>Venduto delle fasi superiore al contratto di ${eur(eccessoFasi)}.</b> Dichiarato nelle fasi · ${eur(dichiarato)}. Contratto da ripartire · ${eur(daRipartire)}.</p>` : ""}
 ${tabella(["Fase", "Avanz.", eccessoFasi ? "Dichiarato" : "Venduto", "Budget", opzioni.impegnoAcquisti ? "Costi e impegni" : "Sostenuto", "Scarto", ...(marginiFasi ? ["Margine"] : [])], fasi)}
 <p>Scarto rispetto al budget complessivo della fase.${marginiFasi ? " Margine sul venduto della fase." : ""}
 ${fuori ? `Differenza da riconciliare con ${opzioni.impegnoAcquisti ? "costi e impegni" : "il conto per voce"}, incluse voci senza fase · ${eur(fuori)}` : ""}</p>`
     : ""
 }
 ${
   q && t
     ? `<section class="cash">${intestazione("Cassa della commessa · IVA inclusa")}
 <div class="cifre">${incassi ? kpi("Incassato", t.incassato) + kpi("Da incassare", t.daIncassare) : ""}
 ${kpi(pagatoParziale ? "Pagato (parziale)" : "Pagato", t.pagato + pagatiExtra)}${kpi("Da pagare", t.daPagare)}${incassi ? kpi("Saldo di cassa", pagatoParziale ? null : t.cassa - pagatiExtra) : ""}</div>
 ${mancanti.length ? `<p class="bad"><b>Dati non disponibili · ${mancanti.map((p) => NON_DISPONIBILE[p]).join(", ")}.</b> Lettura non riuscita. ${pagatoParziale ? "Il pagato non li comprende e il saldo non è calcolato. " : ""}Riscarica il documento per completarlo.</p>` : ""}
 ${
   movimenti.length && quadra
     ? `<h2>Flussi mensili</h2>${tabella(
         ["Mese", "Incassi", "Uscite", "Saldo cumulato"],
         movimenti.map(
           (m) =>
             `<tr><td>${esc(m.label)}</td><td>${eur(m.entrate)}</td><td>${eur(m.uscite)}</td><td class="${segno(m.saldo)}"><b>${eur(m.saldo)}</b></td></tr>`,
         ),
       )}`
     : incassi && !quadra && !mancanti.length
       ? "<p>Flussi mensili non disponibili. Verificare date e copertura dei movimenti.</p>"
       : ""
 }
 ${
   incassi
     ? `<h2>Incassi dal cliente</h2>
 ${rate.length ? tabella(["Rata e documento", "Data", "Stato", "Importo", "Incassato", "Residuo"], rate) : "<p>Nessuna rata registrata.</p>"}
 ${q.sal_cliente.length ? `<p>SAL cumulativi · ${q.sal_cliente.map((s) => `n. ${esc(s.numero_sal)} del ${data(s.data_emissione)} · ${eur(s.importo_totale)} (${esc(s.stato)})`).join(" / ")}</p>` : ""}
 ${t.incassoScaduto > 0 ? `<p class="bad">Incassi scaduti · ${eur(t.incassoScaduto)}</p>` : ""}`
     : ""
 }
 <h2>Pagamenti della commessa</h2>
 ${uscite.length ? tabella(["Fornitore", "Documento", "Importo", "Pagato", "Residuo", "Stato e data"], uscite, "", "pay") : "<p>Nessuna uscita registrata.</p>"}
 ${t.pagamentoScaduto > 0 ? `<p class="bad">Pagamenti scaduti · ${eur(t.pagamentoScaduto)}</p>` : ""}
 ${t.impegnato ? `<p>Ordini in attesa di fattura · ${eur(t.impegnato)}</p>` : ""}
 ${pagatiExtra ? `<p>Uscite senza fattura già incluse nei pagamenti totali · ${["manodopera", "provvigione"].map((voce) => voce + " " + eur(extra.filter((r) => r.voce === voce).reduce((s, r) => s + r.importo, 0))).join(" · ")}</p>` : ""}
 </section>`
     : ""
 }
 </main></body></html>`;
}
