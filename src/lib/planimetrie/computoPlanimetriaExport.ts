import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { origineMisura, eAmbienteInterno, scalaModelloDaVerificare, type Planimetria } from "../../../shared/planimetrie/modello.ts";
import { percorsiImpianti, type PartenzaMancante } from "../../../shared/planimetrie/impianti.ts";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento.ts";
import { areaPoligono, perimetroPoligono } from "../../../shared/planimetrie/geometria.ts";
import { escapeCsvCell } from "@/lib/csvExport";
import { importiLavorazioni, studioVariante, type AmbitoComputoImpianti, type RigaStudio } from "./studioImmobiliare";
import { conPrezziProposti, FONTE_INDICATIVA, type FontiPrezzi } from "./prezziProposti";

export interface ScelteComputoPlanimetria {
  varianteId: string;
  versione: number;
  includiPrezzi: boolean;
  modoImpianti?: AmbitoComputoImpianti;
  titolo?: string;
  /** Con le fonti le voci senza prezzo nascono quotate come nell'editor, ognuna con la sua fonte. */
  fontiPrezzi?: FontiPrezzi;
}

const partenze: Record<PartenzaMancante, string> = {
  vmc: "unità di ventilazione", presa_aria_esterna:"presa aria esterna", espulsione_aria:"espulsione aria",
  inverter: "inverter", unita_canalizzata: "unità interna canalizzata", terminale_fumi: "terminale di evacuazione fumi",
  recapito_condensa: "recapito dello scarico condensa",
  quadro_elettrico: "quadro elettrico", collettore: "collettore acqua", generatore: "generatore di calore",
  colonna_scarico: "colonna di scarico", unita_esterna: "unità esterna clima",
};

interface RiferimentoStampa {
  livelloId: string;
  fatto: boolean;
  id: string;
  nome: string;
  tipo: string;
}

/** Nomi editoriali separati dai riferimenti originali, che restano invariati nel CSV. */
function riferimentiPerStampa(documento: Planimetria, varianteId: string): RiferimentoStampa[] {
  return documento.livelli.flatMap(livello => [
    { stato: livello.fatto, fatto: true },
    ...livello.proposte.filter(p => p.id === varianteId).map(stato => ({ stato, fatto: false })),
  ].flatMap(({ stato, fatto }) => {
    const base = { livelloId: livello.id, fatto };
    const nomi = nomiAmbienti(stato.locali);
    return [
      ...stato.locali.map(l => ({ ...base, id: l.id, tipo: "locale", nome: nomi.get(l.id)! })),
      ...stato.muri.map((m, i) => ({ ...base, id: m.id, tipo: "muro", nome: `${m.tipo === "tramezzo" ? "Tramezzo" : m.tipo === "esterno" ? "Parete esterna" : "Parete"} ${i + 1}` })),
      ...stato.aperture.map((a, i) => ({ ...base, id: a.id, tipo: "apertura", nome: `${a.tipo.charAt(0).toUpperCase() + a.tipo.slice(1)} ${i + 1}` })),
      ...stato.elementi.map((e, i) => ({ ...base, id: e.id, tipo: "elemento", nome: `${(e.etichetta || e.tipo).replace(/_/g, " ")} ${i + 1}` })),
      ...(stato.superficiFiniture ?? []).map(f => ({ ...base, id: f.id, tipo: "superficie", nome: f.nome })),
    ];
  }));
}

export function preparaComputoPlanimetria(documento: Planimetria, scelte: ScelteComputoPlanimetria) {
  const { varianteId, versione, includiPrezzi, modoImpianti = "integrazione" } = scelte;
  const proposta = documento.livelli.flatMap(l => l.proposte).find(p => p.id === varianteId);
  if (!proposta) throw new Error("Scegli una proposta di progetto per il computo.");
  const studio = studioVariante(documento, varianteId, modoImpianti);
  const avvisi = new Set<string>();
  const superfici = documento.livelli.flatMap(livello => {
    const p = livello.proposte.find(v => v.id === varianteId);
    const nomi = nomiAmbienti(p?.locali ?? []);
    return (p?.locali ?? []).map(locale => ({
      piano: livello.nome, nome: nomi.get(locale.id)!, interno: eAmbienteInterno(locale), area: areaPoligono(locale.contorno) / 10_000,
      perimetro: perimetroPoligono(locale.contorno) / 100, indicativa: scalaModelloDaVerificare(livello) || origineMisura(locale, "contorno") === "stimata",
    }));
  });
  for (const nota of documento.letturaDocumento?.avvisiIniziali ?? []) {
    if (/demolizi|tramezz.*esistent|portanz|portant/i.test(nota)) avvisi.add(nota);
  }
  if (studio.scalaIncerta) avvisi.add("Scala o contorni da verificare. Le letture grafiche sono indicative e restano escluse dagli importi.");
  for (const s of studio.sovrapposti) avvisi.add(`Contorni sovrapposti da verificare · ${s}.`);
  for (const nome of [...studio.bagniDaRivedere, ...studio.cucineDaRivedere]) avvisi.add(`Spostamenti da verificare nei locali del piano ${nome}.`);
  for (const livello of documento.livelli) {
    const stato = livello.proposte.find(p => p.id === varianteId);
    if (!stato) continue;
    if (stato.muri.some(m=>origineMisura(m,"spessore")==="stimata" || origineMisura(m,"altezza")==="stimata") ||
        stato.locali.some(l=>origineMisura(l,"altezza")==="stimata")) {
      avvisi.add(livello.nome + " · Verifica altezze e spessori stimati prima di usare le quantità che dipendono da queste misure.");
    }
    const reti = percorsiImpianti(stato);
    for (const partenza of reti.mancano) {
      const unita = reti.mancanoPerUnita.filter(v => v.partenza === partenza).map(v => v.unita);
      avvisi.add(`${livello.nome} · Rete da completare: ${partenze[partenza]} da individuare${unita.length ? " (" + unita.join(", ") + ")" : ""}. Le tratte senza collegamento restano da quantificare.`);
    }
  }
  const gruppi = new Map<string, RigaStudio[]>();
  for (const originale of includiPrezzi && scelte.fontiPrezzi ? conPrezziProposti(studio.righe, scelte.fontiPrezzi) : studio.righe) {
    const { prezzo, ...senzaPrezzo } = originale;
    const r = includiPrezzi && prezzo?.unita === originale.unita ? originale : senzaPrezzo;
    const nome = /^\d\d /.test(r.gruppo) ? r.gruppo : r.fase;
    const gruppo = gruppi.get(nome);
    if (gruppo) gruppo.push(r);
    else gruppi.set(nome, [r]);
  }
  const capitoli = [...gruppi].sort(([a], [b]) => /^\d\d /.test(a) && /^\d\d /.test(b) ? a.localeCompare(b) : 0)
    .map(([nome, righe]) => ({ nome, righe }));
  const righe = capitoli.flatMap(c => c.righe);
  const quotabili = righe.filter(r => !r.aParte);
  if (righe.some(r => r.prezzo?.fonte === FONTE_INDICATIVA)) avvisi.add("I prezzi indicativi sono ordini di grandezza (fornitura e posa, 2026). Confermali prima di un preventivo.");
  const totali = importiLavorazioni(quotabili);
  return {
    preliminare: !controlloPrimaDellUso(documento, "computo").ok,
    titolo: scelte.titolo || documento.titolo || "Planimetria", variante: proposta.nome, versione, modoImpianti, includiPrezzi,
    capitoli, superfici, riferimentiStampa: riferimentiPerStampa(documento, varianteId), avvisi: [...avvisi], voci: righe.length, daMisurare: righe.filter(r => r.quantita === null).length,
    daQuotare: totali.daQuotare, totale: totali.importo, totaleOpzioni: importiLavorazioni(righe.filter(r => r.aParte)).importo,
    vociQuotate: quotabili.filter(r => r.quantita !== null && r.prezzo).length,
  };
}

export type ComputoPlanimetriaExport = Omit<ReturnType<typeof preparaComputoPlanimetria>, "riferimentiStampa" | "preliminare"> & { riferimentiStampa?: RiferimentoStampa[]; preliminare?: boolean };
const num = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const importoRiga = (r: RigaStudio) => r.quantita === null || !r.prezzo ? null : Math.round(r.quantita * r.prezzo.importo * 100) / 100;
const ambitoReti = (c: ComputoPlanimetriaExport) => c.modoImpianti === "integrazione" ? "Integrazione delle reti" : "Rifacimento delle reti rappresentate";
const contestoRiga = (r: RigaStudio) => [
  r.piano, !/^\d\d /.test(r.gruppo) && r.gruppo !== "Parti comuni" && r.gruppo,
  r.riferimento?.tipo === "muro" || r.riferimento?.tipo === "apertura" ? r.riferimento.id : null,
  r.aParte && "Opzione a parte",
].filter(Boolean).join(" · ");

export function csvComputoPlanimetria(c: ComputoPlanimetriaExport) {
  const righe: Array<Array<string | number | undefined | null>> = [[
    "Progetto", "Proposta", "Versione", "Ambito reti", "Capitolo", "Lavorazione", "Piano e riferimento", "U.M.", "Quantità", "Stato quantità",
    "Lettura indicativa", "Criterio di misura", ...(c.includiPrezzi ? ["Prezzo unitario €", "Importo €", "Fonte prezzo", "Tariffa", "A parte"] : []),
  ]];
  for (const capitolo of c.capitoli) for (const r of capitolo.righe) righe.push([
    c.titolo, c.variante, c.versione, ambitoReti(c), capitolo.nome, r.descrizione, contestoRiga(r), r.unita, r.quantita,
    r.quantita === null ? "Da quantificare" : r.misuraConfermata ? "Confermata manualmente" : r.stimata ? "Stimata" : "Da progetto", r.quantitaIndicativa, r.criterio,
    ...(c.includiPrezzi ? [r.prezzo?.importo, importoRiga(r), r.prezzo?.fonte, r.prezzo?.tariffa, r.aParte ? "Sì" : "No"] : []),
  ]);
  for (const s of c.superfici) {
    for (const [misura, unita, numero] of [["Superficie", "m²", s.area], ["Perimetro", "m", s.perimetro]] as const) {
      const valore = Math.round(numero * 100) / 100;
      righe.push([c.titolo, c.variante, c.versione, ambitoReti(c), "Misure di riferimento", s.nome + " · " + misura, s.piano,
        unita, s.indicativa ? null : valore, s.indicativa ? "Indicativa" : "Da progetto", s.indicativa ? valore : null,
        (s.interno ? "Interno" : "Esterno") + ". Misura del contorno esclusa dagli importi."]);
    }
  }
  for (const avviso of c.avvisi) righe.push([c.titolo, c.variante, c.versione, ambitoReti(c), "Verifiche", avviso]);
  const cella = (v: string | number | null | undefined) => typeof v === "number" ? String(v).replace(".", ",") : escapeCsvCell(v);
  return "\ufeff" + righe.map(r => r.map(cella).join(";")).join("\r\n");
}

/** Documento nativo: computo leggibile, criteri estesi e registro delle chiavi originali. */
export function definizionePdfComputoPlanimetria(c: ComputoPlanimetriaExport) {
  const navy = "#183A53", teal = "#147D82", pale = "#F3F6F7", testo = "#192C3A", tenue = "#526571";
  const destra = (text: string) => ({ text, alignment: "right" });
  const secondaria = (text: string) => ({ text, fontSize: 9, color: tenue, margin: [0, 3, 0, 0] });
  const titolo = (text: string) => ({ text, fontSize: 17, bold: true, color: navy, margin: [0, 19, 0, 9], headlineLevel: 1 });
  const intestazione = (text: string) => ({ text, bold: true, color: "white", fillColor: navy, fontSize: 9 });
  const layout = {
    hLineWidth: () => 0, vLineWidth: () => 0,
    paddingLeft: () => 7, paddingRight: () => 7, paddingTop: () => 8, paddingBottom: () => 8,
    fillColor: (i: number) => i === 0 ? navy : i % 2 === 1 ? pale : "#FFFFFF",
  };
  const tabella = (widths: Array<string | number>, body: object[][]) => ({
    table: { headerRows: 1, dontBreakRows: true, keepWithHeaderRows: 1, widths, body }, layout,
  });
  const righe = c.capitoli.flatMap(cap => cap.righe);
  const codici = new Map(righe.map((r, i) => [r, String(i + 1).padStart(3, "0")]));
  const riferimenti = (r: RigaStudio) => (c.riferimentiStampa ?? []).filter(v => v.livelloId === r.livelloId && v.fatto === !!r.riferimento?.fatto);
  const nomeRiferimento = (r: RigaStudio) => {
    const rif = r.riferimento;
    if (!rif) return "";
    return riferimenti(r).find(v => v.tipo === rif.tipo && v.id === rif.id)?.nome
      || (rif.tipo === "muro" ? "Parete di progetto" : rif.tipo === "apertura" ? "Apertura di progetto" : "Ambiente di progetto");
  };
  const contesto = (r: RigaStudio) => [...new Set([
    r.piano, !/^\d\d /.test(r.gruppo) && r.gruppo !== "Parti comuni" ? r.gruppo : "", nomeRiferimento(r),
  ].filter(Boolean))].join(" · ");
  const criterio = (r: RigaStudio) => {
    let text = r.criterio;
    // Solo token di identificativi: non sostituire cifre di una misura o porzioni di parole.
    for (const v of [...riferimenti(r)].sort((a, b) => b.id.length - a.id.length)) {
      if (!/[a-z]/i.test(v.id) || v.id === v.nome) continue;
      const escaped = v.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      text = text.replace(new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, "g"), () => v.nome);
    }
    return text;
  };
  const statoQuantita = (r: RigaStudio) => r.quantita === null ? "Quantità da quantificare" : r.misuraConfermata ? "Misura confermata manualmente" : r.stimata ? "Quantità stimata" : "Quantità da progetto";
  const importoCapitolo = (rows: RigaStudio[], opzioni = false) => importiLavorazioni(rows.filter(r => !!r.aParte === opzioni)).importo;
  const valoreImporto = (n: number | null) => n === null ? "Da determinare" : euro(n);
  const content: object[] = [
    { text: "DOCUMENTI DI PROGETTO / COMPUTO", fontSize: 9, bold: true, color: teal, characterSpacing: 1.1 },
    { text: "Computo metrico", fontSize: 29, bold: true, color: navy, margin: [0, 8, 0, 9] },
    { text: c.titolo, fontSize: 18, bold: true, color: testo, margin: [0, 0, 0, 6] },
    { text: `${c.variante} · Versione ${c.versione}`, fontSize: 11, color: tenue },
    { text: ambitoReti(c), fontSize: 10, color: teal, margin: [0, 4, 0, 17] },
    { table: { widths: ["*", "*", "*"], body: [[
      { stack: [{ text: String(c.voci), fontSize: 22, bold: true, color: navy }, secondaria("Lavorazioni previste")] },
      { stack: [{ text: String(c.daMisurare), fontSize: 22, bold: true, color: navy }, secondaria("Quantità da definire")] },
      { stack: [{ text: c.includiPrezzi ? String(c.vociQuotate) : String(c.capitoli.length), fontSize: 22, bold: true, color: navy }, secondaria(c.includiPrezzi ? "Voci valorizzate" : "Categorie di lavoro")] },
    ]] }, layout: { ...layout, fillColor: () => pale }, margin: [0, 0, 0, 9] },
    secondaria("Il computo raccoglie le lavorazioni della proposta. Quantità mancanti, letture indicative e opzioni sono distinte dalle voci valorizzate. I criteri di misura sono riportati nel capitolato; i riferimenti originali sono conservati nel registro tecnico finale."),
  ];
  if (c.avvisi.length) content.push(titolo("Verifiche prima dei lavori"), ...c.avvisi.map(avviso => ({ text: avviso, fontSize: 10, color: "#795323", margin: [0, 0, 0, 6] })));
  content.push({ ...titolo("Riepilogo per categoria"), pageBreak: "before" });
  if (!c.voci) content.push({ text: "Nessuna lavorazione identificata nella proposta.", margin: [0, 3, 0, 8] });
  else content.push(tabella(c.includiPrezzi ? ["*", 39, 63, 80] : ["*", 50, 85], [
    ["Categoria", "Voci", "Da misurare", ...(c.includiPrezzi ? ["Importo lavori"] : [])].map(intestazione),
    ...c.capitoli.map(cap => [{ text: cap.nome, bold: true }, destra(String(cap.righe.length)), destra(String(cap.righe.filter(r => r.quantita === null).length)),
      ...(c.includiPrezzi ? [destra(valoreImporto(importoCapitolo(cap.righe)))] : [])]),
  ]));
  if (c.includiPrezzi) content.push({ stack: [
    { text: `Importo delle voci valorizzate: ${valoreImporto(c.totale)}`, fontSize: 14, bold: true, color: navy },
    secondaria(`${c.daQuotare} voci dei lavori senza prezzo. Gli importi rappresentano esclusivamente le voci con quantità e prezzo disponibili; non costituiscono il costo completo delle lavorazioni da definire.`),
    ...(righe.some(r => r.aParte) ? [secondaria(`Opzioni a parte: ${valoreImporto(c.totaleOpzioni)}. Escluse dall'importo dei lavori.`)] : []),
  ], margin: [0, 13, 0, 2] });
  for (const [indice, cap] of c.capitoli.entries()) {
    content.push({ ...titolo(cap.nome), pageBreak: indice === 0 ? "before" : undefined });
    const body: object[][] = [["Lavorazione", "U.M.", "Quantità", ...(c.includiPrezzi ? ["Prezzo unit.", "Importo"] : [])].map(intestazione)];
    for (const r of cap.righe) {
      const dettagli = [contesto(r), ...(r.misuraConfermata || (r.stimata && r.quantita !== null) ? [statoQuantita(r)] : []), ...(r.aParte ? ["OPZIONE A PARTE - esclusa dal totale lavori"] : [])];
      if (r.quantitaIndicativa !== undefined) dettagli.push(`Lettura indicativa: ${num(r.quantitaIndicativa)} ${r.unita}; esclusa dagli importi.`);
      body.push([{ stack: [{ text: `VOCE ${codici.get(r)}`, fontSize: 8, color: teal, bold: true, margin: [0, 0, 0, 4] }, { text: r.descrizione, bold: true }, ...dettagli.map(secondaria)] },
        { text: r.unita }, destra(r.quantita === null ? "Da quantificare" : (r.stimata && !r.misuraConfermata ? "≈ " : "") + num(r.quantita)),
        ...(c.includiPrezzi ? [destra(r.prezzo ? euro(r.prezzo.importo) : "Da quotare"), destra(importoRiga(r) === null ? "Da determinare" : euro(importoRiga(r)!))] : []),
      ]);
    }
    content.push(tabella(c.includiPrezzi ? ["*", 25, 66, 62, 65] : ["*", 35, 90], body));
    if (c.includiPrezzi) content.push({ text: `Subtotale lavori · ${valoreImporto(importoCapitolo(cap.righe))}` + (cap.righe.some(r => r.aParte) ? `   |   Opzioni a parte · ${valoreImporto(importoCapitolo(cap.righe, true))}` : ""), color: navy, bold: true, fontSize: 10, alignment: "right", margin: [0, 8, 0, 3] });
  }
  if (c.superfici.length) content.push({ ...titolo("Superfici di riferimento"), pageBreak: "before" },
    { ...secondaria("Superficie e perimetro dei locali rappresentati. Queste misure descrivono il progetto e sono escluse dagli importi delle lavorazioni."), margin: [0, 0, 0, 9] },
    tabella(["*", 110, 61, 69, 70], [["Ambiente", "Piano e ambito", "Area m²", "Perimetro m", "Misura"].map(intestazione),
      ...c.superfici.map(s => [{ text: s.nome, bold: true }, { text: `${s.piano} · ${s.interno ? "Interno" : "Esterno"}` }, destra(num(s.area)), destra(num(s.perimetro)), { text: s.indicativa ? "Indicativa" : "Da progetto" }]),
    ]));
  content.push({ ...titolo("Capitolato e criteri di misura"), pageBreak: "before" },
    { text: "Le indicazioni seguenti riprendono i criteri delle singole voci e le fonti prezzo disponibili. Materiali, prestazioni e modalità esecutive non specificati richiedono una definizione nel progetto prima dell'affidamento.", color: tenue, margin: [0, 0, 0, 11] });
  for (const cap of c.capitoli) {
    content.push({ text: cap.nome, fontSize: 13, bold: true, color: teal, margin: [0, 12, 0, 8], headlineLevel: 2 });
    for (const r of cap.righe) content.push({ stack: [
      { text: `${codici.get(r)} · ${r.descrizione}`, bold: true, color: navy },
      secondaria(contesto(r)), { text: criterio(r), margin: [0, 5, 0, 0] },
      secondaria(`${statoQuantita(r)}${r.aParte ? ". Opzione a parte." : "."}`),
      ...(c.includiPrezzi && r.prezzo ? [secondaria(`Prezzo unitario: ${euro(r.prezzo.importo)}/${r.unita}. Fonte: ${r.prezzo.fonte || "non indicata"}${r.prezzo.tariffa ? ` · Tariffa ${r.prezzo.tariffa}` : ""}${r.prezzo.data ? ` · Data ${r.prezzo.data}` : ""}.`)] : []),
    ], unbreakable: true, margin: [0, 0, 0, 13] });
  }
  if (righe.length) {
    const registro: object[][] = [["Voce", "Identificativo lavorazione", "Oggetto nel modello"].map(intestazione)];
    for (const r of righe) {
      registro.push([{ text: codici.get(r)!, bold: true, color: teal }, { stack: [
        { text: r.id }, { text: `${r.piano} · Piano: ${r.livelloId}`, color: tenue, margin: [0, 3, 0, 0] },
        ...(r.chiave ? [{ text: `Misura: ${r.chiave}`, color: tenue, margin: [0, 3, 0, 0] }] : []),
      ] }, r.riferimento ? { stack: [
        { text: `${r.riferimento.tipo}: ${r.riferimento.id}` },
        { text: r.riferimento.fatto ? "Stato di fatto" : "Proposta", color: tenue, margin: [0, 3, 0, 0] },
      ] } : { text: "Riferimento alla lavorazione" }]);
      if (criterio(r) !== r.criterio) registro.push([{ text: `Criterio originale · voce ${codici.get(r)}: ${r.criterio}`, colSpan: 3, color: tenue }, {}, {}]);
    }
    content.push({ ...titolo("Appendice / Registro dei riferimenti"), pageBreak: "before" },
      { text: "Identificativi originali per il riscontro con il modello e il CSV. Descrizioni e criteri leggibili sono nel capitolato; qui si conservano anche i criteri originali che contengono riferimenti sostituiti.", color: tenue, margin: [0, 0, 0, 10] },
      { ...tabella([29, "*", "*"], registro), fontSize: 9, layout: { ...layout, paddingTop: () => 5, paddingBottom: () => 5 } });
  }

  return {
    pageSize: "A4", pageMargins: [40, 45, 40, 49], info: { title: `Computo metrico · ${c.titolo} · ${c.variante}` },
    defaultStyle: { font: "Roboto", fontSize: 10, lineHeight: 1.16, color: testo }, content,
    header: (pagina: number) => pagina === 1 ? {} : { text: "COMPUTO METRICO / " + c.titolo, fontSize: 8, color: tenue, margin: [40, 20, 40, 0] },
    footer: (pagina: number, pagine: number) => ({ columns: [{ text: `Computo metrico · Versione ${c.versione}`, width: "*" },
      { text: c.preliminare ? "BOZZA PRELIMINARE" : "", width: 150, alignment: "center", bold: true, color: teal },
      { ...destra(`${pagina} / ${pagine}`), width: 50 }], margin: [40, 17, 40, 0], fontSize: 8, color: tenue }),
    pageBreakBefore: (node: { headlineLevel?: number }, container: { getFollowingNodesOnPage: () => unknown[] }) => !!node.headlineLevel && !container.getFollowingNodesOnPage().length,
  };
}

export async function pdfComputoPlanimetria(c: ComputoPlanimetriaExport): Promise<Uint8Array> {
  const [motore, font] = await Promise.all([import("pdfmake/build/pdfmake.min.js"), import("pdfmake/build/vfs_fonts.js")]);
  motore.default.addVirtualFileSystem(font.default);
  return motore.default.createPdf(definizionePdfComputoPlanimetria(c) as never).getBuffer();
}

export async function scaricaComputoPlanimetria(documento: Planimetria, scelte: ScelteComputoPlanimetria, formato: "pdf" | "csv" | "xlsx") {
  const c = preparaComputoPlanimetria(documento, scelte);
  const file = formato === "pdf" ? new Blob([new Uint8Array(await pdfComputoPlanimetria(c)).buffer], { type: "application/pdf" })
    : formato === "xlsx" ? new Blob([(await (await import("./computoExcel")).computoExcel(c)).buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
    : new Blob([csvComputoPlanimetria(c)], { type: "text/csv;charset=utf-8" });
  const slug = c.titolo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 85);
  const { scaricaBlob } = await import("@/components/orders/generali/vendita/scarica");
  scaricaBlob(file, `${slug || "Planimetria"}-computo-${scelte.varianteId}-v${scelte.versione}.${formato}`);
}
