/**
 * Il disegno dei modelli d'intervento dei serramenti (finestre, persiane, portoni garage…), 07/10/2026.
 * Misurato sui nove modelli resi davvero: pagine mezze vuote (il percorso, 45% di foglio bianco, col testo a 7,5 e 8,5 punti),
 * una pagina con una riga sola (i portoni garage), le carte del percorso sempre blu notte anche nei modelli verdi o marroni.
 * Renderer vero, offline: si legge il PDF come lo legge il cliente.
 */
import { describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createFullSerramentiTemplate } from "@/lib/moduli-vendita/fullSerramentiModules";
import { FULL_SERRAMENTI_MODULES } from "@/lib/moduli-vendita/fullSerramentiModules";
import { buildMockPdfData } from "@/lib/serramenti/mockPdfData";
import { SR_PDF_PAGES_META } from "@/types/serramenti";
import { SerramentoPDF } from "@/components/serramenti/SerramentoPDF";
import type { SerramentiTemplateModuleId } from "@/lib/moduli-vendita/serramentiTemplateModules";

vi.setConfig({ testTimeout: 300_000 });
vi.mock("@/lib/storage/immaginiModelloPdf", () => ({ CAMPI_IMMAGINE_SERRAMENTI: [], firmaImmagine: async (v: unknown) => v, firmaImmaginiModello: async (v: unknown) => v }));
vi.mock("@/lib/pdf/votiOnline", () => ({ votiOnlineAzienda: async (): Promise<null> => null }));
vi.mock("@/lib/serramenti/pdfImageUtils", () => ({ toDataUrl: async (url: string | null): Promise<string | null> => {
  if (!url || url.startsWith("data:")) return url;
  if (url.startsWith(window.location.origin + "/")) url = new URL(url).pathname;
  if (!url.startsWith("/")) throw new Error(`Remote image forbidden: ${url}`);
  const bytes = await readFile(path.resolve("public", url.slice(1)));
  return `data:image/${url.endsWith(".png") ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
} }));

type DatiMock = Awaited<ReturnType<typeof buildMockPdfData>>;
interface Voce { y: number; corpo: number; testo: string }
interface PaginaLetta { immagini:number; numero: number; voci: Voce[]; testo: string; /** I colori di riempimento usati, in esadecimale minuscolo (con ripetizioni: ogni uso conta). */ fill: string[] }

/** Le pagine del PDF: ogni voce di testo col suo corpo (in punti) e la sua quota dal basso; i colori di riempimento usati. */
async function leggi(dati: DatiMock): Promise<PaginaLetta[]> {
  const bytes = await renderToBuffer(SerramentoPDF(dati) as Parameters<typeof renderToBuffer>[0]);
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  const pagine: PaginaLetta[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const pagina = await pdf.getPage(i);
    const oggetti = (await pagina.getTextContent()).items.filter((x) => "str" in x) as Array<{ str: string; transform: number[] }>;
    const voci = oggetti
      .filter((o) => o.str.trim())
      .map((o) => ({ y: Math.round(o.transform[5]), corpo: Math.round(Math.hypot(o.transform[0], o.transform[1]) * 10) / 10, testo: o.str }));
    const ops = await pagina.getOperatorList();
    const fill: string[] = [];
    ops.fnArray.forEach((f, k) => {
      if (f !== OPS.setFillRGBColor) return;
      const arg = (ops.argsArray[k] as unknown[] | null)?.[0];
      if (typeof arg === "string") fill.push(arg.toLowerCase());
    });
    pagine.push({ immagini:ops.fnArray.filter(f=>f===OPS.paintImageXObject).length, numero: i, voci, testo: oggetti.map((o) => o.str).join(" ").replace(/\s+/g, " "), fill });
  }
  return pagine;
}

const piatto = (t: string) => t.replace(/\s+/g, "").toLowerCase();
const AZIENDA = "Impresa esempio";

interface Opzioni {
  modulo?: SerramentiTemplateModuleId;
  /** Un modello d'azienda (con le foto di serie nelle pagine), non un modello d'intervento. */
  azienda?: boolean;
  percorso?: { fasi: number; passi?: number; lunghi?: boolean };
  righe?: number;
}

async function datiDi(o: Opzioni = {}): Promise<DatiMock> {
  const modulo = o.modulo ?? "finestre";
  const base = createFullSerramentiTemplate({ company_id: "qa", ragione_sociale: AZIENDA }, modulo);
  const template: Record<string, unknown> = {
    ...base,
    pdf_pages_order: SR_PDF_PAGES_META.map((p) => ({ id: p.id, visible: true })),
    ...(o.azienda ? { id: "tpl-azienda", pdf_blocchi: {} } : {}),
  };
  if (o.percorso) {
    const { fasi, passi = 3, lunghi = false } = o.percorso;
    template.percorso_cliente = {
      attivo: true, titolo: "Dalle scelte alla consegna", sottotitolo: "Le fasi del tuo intervento.",
      fasi: Array.from({ length: fasi }, (_, i) => ({
        nome: lunghi ? `Organizzazione del cantiere ${i + 1}` : `Fase ${i + 1}`, icona: "chiamata",
        step: Array.from({ length: passi }, (_, k) => (lunghi ? `Verifica dettagliata delle condizioni del vano e dei supporti numero ${k + 1}` : `Passaggio ${k + 1}`)),
      })),
    };
  }
  const dati = await buildMockPdfData({ moduleId: o.azienda ? undefined : modulo, template: template as never, companyName: AZIENDA, companyLogoUrl: null });
  if (o.righe) {
    const prima = dati.detail.serramenti[0];
    dati.detail.serramenti = Array.from({ length: o.righe }, (_, i) => ({ ...prima, id: `r${i}`, position: i, ambiente: `Vano ${i + 1}` }));
  }
  return dati;
}

/** L'occhiello è spaziato lettera per lettera: si cerca senza spazi. */
const paginaDelPercorso = (pagine: PaginaLetta[]) => pagine.find((p) => piatto(p.testo).includes("iltuopercorso") && piatto(p.testo).includes("passaggi"));
describe("Il percorso verticale dei serramenti", () => {
  it.each([true,false])("mantiene leggibili le quattro fasi e le foto, modello aziendale %s", async azienda => {
    const p = paginaDelPercorso(await leggi(await datiDi({azienda})))!;
    const passaggi = p.voci.filter(v=>v.testo.includes("·") && v.corpo===10.5);
    expect(passaggi.length).toBeGreaterThanOrEqual(12);
    expect(p.immagini).toBeGreaterThanOrEqual(4);
    expect(Math.max(...p.voci.map(v=>v.corpo))).toBeLessThan(35);
    const numeri = p.voci.filter(v=>/^0[1-4]$/.test(v.testo) && v.corpo===26);
    expect(numeri.map(v=>v.testo)).toEqual(["01","02","03","04"]);
    expect(numeri[0].y-numeri[3].y).toBeGreaterThan(320);
    expect(numeri[3].y).toBeGreaterThan(135);
    expect(p.fill.filter(c=>c!=="#ffffff").length).toBeGreaterThan(4);
  });
  it("senza fotografie conserva tutte le attività e la numerazione", async ()=>{
    const dati = await datiDi();
    dati.fotoPianoLavori=null;
    const p=paginaDelPercorso(await leggi(dati))!;
    expect(p.immagini).toBe(0);
    expect(p.testo).toContain("Documenti e cura");
    expect(p.testo).not.toContain("Fotografie illustrative");
  });
  it.each([5,6])("contiene %i fasi brevi sullo stesso foglio",async fasi=>{
    const p=paginaDelPercorso(await leggi(await datiDi({percorso:{fasi}})))!;
    expect(piatto(p.testo)).toContain("fase"+fasi);
    expect(p.testo.match(/Passaggio 3/g)).toHaveLength(fasi);
  });
  it("spezza i percorsi lunghi senza perdere attività",async()=>{
    const pagine=await leggi(await datiDi({percorso:{fasi:6,passi:5,lunghi:true}}));
    expect(pagine.map(p=>p.testo).join(" ").match(/Verifica dettagliata/g)).toHaveLength(30);
  });
});

describe("modelli d'intervento: la proposta sta su una pagina", () => {
  it("nei portoni garage l'ultimo punto di «Perché …» non finisce solo sul foglio dopo (la pagina sbordava di 4 punti)", async () => {
    const pagine = await leggi(await datiDi({ modulo: "portoni-garage" }));
    const proposta = pagine.find((p) => piatto(p.testo).includes("propostadiintervento"));
    expect(proposta, "la pagina della proposta").toBeTruthy();
    expect(proposta!.testo).toContain("Consegna con prova di apertura e sblocco manuale");
  });

  it("in nessuno dei nove modelli una pagina del corpo resta con una riga sola", async () => {
    for (const modulo of FULL_SERRAMENTI_MODULES) {
      const pagine = await leggi(await datiDi({ modulo, righe: 6 }));
      // La copertina è la prima; le altre hanno almeno qualche riga di testo oltre alla testata e al piè di pagina.
      const povere = pagine.slice(1).filter((p) => p.voci.filter((v) => v.y > 95 && v.y < 731).length < 4).map((p) => p.numero);
      expect(povere, `${modulo}: pagine quasi vuote`).toEqual([]);
    }
  });
});

describe("modelli d'intervento: le didascalie delle foto sono da 8 punti", () => {
  it("«Immagine illustrativa…» sotto le foto dei capitoli non scende sotto gli 8 punti", async () => {
    const pagine = await leggi(await datiDi());
    const didascalie = pagine.flatMap((p) => p.voci).filter((v) => /^Immagine illustrativa/.test(v.testo));
    expect(didascalie.length, "didascalie trovate").toBeGreaterThan(0);
    for (const d of didascalie) expect(d.corpo).toBeGreaterThanOrEqual(8);
  });
});
