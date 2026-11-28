import { eAmbienteInterno, scalaModelloDaVerificare, type Planimetria } from "../../../shared/planimetrie/modello.ts";
import { percorsiImpianti, type PartenzaMancante } from "../../../shared/planimetrie/impianti.ts";
import { areaPoligono, perimetroPoligono } from "../../../shared/planimetrie/geometria.ts";
import { escapeCsvCell } from "@/lib/csvExport";
import { importiLavorazioni, studioVariante, type AmbitoComputoImpianti, type RigaStudio } from "./studioImmobiliare";

export interface ScelteComputoPlanimetria {
  varianteId: string;
  versione: number;
  includiPrezzi: boolean;
  modoImpianti?: AmbitoComputoImpianti;
  titolo?: string;
}

const partenze: Record<PartenzaMancante, string> = {
  vmc: "unità di ventilazione", presa_aria_esterna:"presa aria esterna", espulsione_aria:"espulsione aria",
  inverter: "inverter", unita_canalizzata: "unità interna canalizzata", terminale_fumi: "terminale di evacuazione fumi",
  recapito_condensa: "recapito dello scarico condensa",
  quadro_elettrico: "quadro elettrico", collettore: "collettore acqua", generatore: "generatore di calore",
  colonna_scarico: "colonna di scarico", unita_esterna: "unità esterna clima",
};

export function preparaComputoPlanimetria(documento: Planimetria, scelte: ScelteComputoPlanimetria) {
  const { varianteId, versione, includiPrezzi, modoImpianti = "integrazione" } = scelte;
  const proposta = documento.livelli.flatMap(l => l.proposte).find(p => p.id === varianteId);
  if (!proposta) throw new Error("Scegli una proposta di progetto per il computo.");
  const studio = studioVariante(documento, varianteId, modoImpianti);
  const avvisi = new Set<string>();
  const superfici = documento.livelli.flatMap(livello => {
    const p = livello.proposte.find(v => v.id === varianteId);
    return (p?.locali ?? []).map(locale => ({
      piano: livello.nome, nome: locale.nome, interno: eAmbienteInterno(locale), area: areaPoligono(locale.contorno) / 10_000,
      perimetro: perimetroPoligono(locale.contorno) / 100, indicativa: scalaModelloDaVerificare(livello) || locale.origine === "stimata",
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
    const reti = percorsiImpianti(stato);
    for (const partenza of reti.mancano) {
      const unita = reti.mancanoPerUnita.filter(v => v.partenza === partenza).map(v => v.unita);
      avvisi.add(`${livello.nome} · Rete da completare: ${partenze[partenza]} da individuare${unita.length ? " (" + unita.join(", ") + ")" : ""}. Le tratte senza collegamento restano da quantificare.`);
    }
  }
  const gruppi = new Map<string, RigaStudio[]>();
  for (const originale of studio.righe) {
    const { prezzo, ...senzaPrezzo } = originale;
    const r = includiPrezzi && prezzo ? originale : senzaPrezzo;
    const nome = /^\d\d /.test(r.gruppo) ? r.gruppo : r.fase;
    const gruppo = gruppi.get(nome);
    if (gruppo) gruppo.push(r);
    else gruppi.set(nome, [r]);
  }
  const capitoli = [...gruppi].sort(([a], [b]) => /^\d\d /.test(a) && /^\d\d /.test(b) ? a.localeCompare(b) : 0)
    .map(([nome, righe]) => ({ nome, righe }));
  const righe = capitoli.flatMap(c => c.righe);
  const quotabili = righe.filter(r => !r.aParte);
  const totali = importiLavorazioni(quotabili);
  return {
    titolo: scelte.titolo || documento.titolo || "Planimetria", variante: proposta.nome, versione, modoImpianti, includiPrezzi,
    capitoli, superfici, avvisi: [...avvisi], voci: righe.length, daMisurare: righe.filter(r => r.quantita === null).length,
    daQuotare: totali.daQuotare, totale: totali.importo, totaleOpzioni: importiLavorazioni(righe.filter(r => r.aParte)).importo,
    vociQuotate: quotabili.filter(r => r.quantita !== null && r.prezzo).length,
  };
}

export type ComputoPlanimetriaExport = ReturnType<typeof preparaComputoPlanimetria>;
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

export async function pdfComputoPlanimetria(c: ComputoPlanimetriaExport): Promise<Uint8Array> {
  const [motore, font] = await Promise.all([import("pdfmake/build/pdfmake.min.js"), import("pdfmake/build/vfs_fonts.js")]);
  motore.default.addVirtualFileSystem(font.default);
  const accento = "#183754", tenue = "#46596A";
  const secondaria = (text: string) => ({ text, fontSize: 8, color: tenue, margin: [0, 2, 0, 0] });
  const destra = (text: string) => ({ text, alignment: "right" });
  const intestazione = (text: string) => ({ text, bold: true, color: "white", fillColor: accento, fontSize: 8 });
  const content: object[] = [
    { text: "Computo metrico", fontSize: 23, bold: true, color: accento },
    { text: c.titolo, fontSize: 14, bold: true, margin: [0, 4, 0, 2] },
    { text: `${c.variante}   ·   Versione ${c.versione}   ·   ${ambitoReti(c)}`, color: tenue },
    { text: `${c.voci} lavorazioni   ·   ${c.daMisurare} da quantificare` + (c.includiPrezzi ? `   ·   ${c.vociQuotate} voci valorizzate` : ""), margin: [0, 10, 0, 5], bold: true },
    ...c.avvisi.map(avviso => ({ text: avviso, color: "#78431A", fontSize: 9, margin: [0, 2, 0, 1] })),
  ];
  if (!c.voci) content.push({ text: "Nessuna lavorazione identificata nella proposta.", margin: [0, 8, 0, 5] });
  for (const capitolo of c.capitoli) {
    const colonne = [capitolo.nome, "U.M.", "Quantità", ...(c.includiPrezzi ? ["Prezzo unit.", "Importo"] : [])];
    const body: object[][] = [colonne.map(intestazione)];
    for (const r of capitolo.righe) {
      const dettagli = [contestoRiga(r), r.criterio];
      if (r.quantitaIndicativa !== undefined) dettagli.push(`Lettura grafica indicativa: ${num(r.quantitaIndicativa)} ${r.unita}.`);
      if (c.includiPrezzi && r.prezzo) dettagli.push([r.prezzo.fonte, r.prezzo.tariffa, r.prezzo.data].filter(Boolean).join(" · "));
      const importo = importoRiga(r);
      body.push([{ stack: [{ text: r.descrizione, bold: true }, ...dettagli.filter(Boolean).map(secondaria)] },
        { text: r.unita }, destra(r.quantita === null ? "Da quantificare" : (r.stimata ? "≈ " : "") + num(r.quantita)),
        ...(c.includiPrezzi ? [destra(r.prezzo ? euro(r.prezzo.importo) : "—"), destra(importo === null ? "—" : euro(importo))] : []),
      ]);
    }
    content.push({ table: { headerRows: 1, dontBreakRows: true, keepWithHeaderRows: 1,
      widths: c.includiPrezzi ? ["*", 23, 62, 60, 64] : ["*", 30, 85], body }, layout: "lightHorizontalLines", margin: [0, 11, 0, 0] });
  }
  if (c.includiPrezzi) {
    content.push({ text: c.totale === null ? "Importo da determinare" : `Importo delle voci valorizzate: ${euro(c.totale)}`, bold: true, fontSize: 13, color: accento, margin: [0, 16, 0, 3] });
    content.push(secondaria(`Solo prezzi assegnati nella proposta. Voci senza prezzo: ${c.daQuotare}. Le letture indicative e le voci da quantificare sono escluse dall’importo.`));
    if (c.totaleOpzioni !== null) content.push(secondaria(`Opzioni conteggiate a parte: ${euro(c.totaleOpzioni)}.`));
  }
  if (c.superfici.length) {
    const righeSuperfici = c.superfici.map(s => [{ text: s.nome }, { text: [s.piano, s.interno ? "Interno" : "Esterno"].join(" · ") },
      destra(num(s.area)), destra(num(s.perimetro)), { text: s.indicativa ? "Indicativa" : "Da progetto" }]);
    content.push({
      text: "Superfici di riferimento", bold: true, fontSize: 15, color: accento, margin: [0, 16, 0, 3],
    }, secondaria("Superficie e perimetro dei locali rappresentati. Queste misure descrivono il progetto e sono escluse dagli importi delle lavorazioni."),
    { table: { headerRows: 1, dontBreakRows: true, keepWithHeaderRows: 1, widths: ["*", "*", 58, 62, 64],
        body: [["Ambiente", "Piano e ambito", "Area m²", "Perimetro m", "Misura"].map(intestazione), ...righeSuperfici] },
      layout: "lightHorizontalLines", margin: [0, 5, 0, 0] });
  }
  return motore.default.createPdf({
    pageSize: "A4", pageMargins: [37, 35, 37, 48], info: { title: `Computo metrico · ${c.titolo} · ${c.variante}` },
    defaultStyle: { font: "Roboto", fontSize: 9, color: "#1B2834" }, content,
    footer: (pagina: number, pagine: number) => ({ columns: [{ text: `Computo metrico · Versione ${c.versione}` }, destra(`${pagina} / ${pagine}`)], margin: [37, 16, 37, 0], fontSize: 8, color: tenue }),
  } as never).getBuffer();
}

export async function scaricaComputoPlanimetria(documento: Planimetria, scelte: ScelteComputoPlanimetria, formato: "pdf" | "csv") {
  const c = preparaComputoPlanimetria(documento, scelte);
  const file = formato === "pdf" ? new Blob([new Uint8Array(await pdfComputoPlanimetria(c)).buffer], { type: "application/pdf" })
    : new Blob([csvComputoPlanimetria(c)], { type: "text/csv;charset=utf-8" });
  const slug = c.titolo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 85);
  const { scaricaBlob } = await import("@/components/orders/generali/vendita/scarica");
  scaricaBlob(file, `${slug || "Planimetria"}-computo-${scelte.varianteId}-v${scelte.versione}.${formato}`);
}
