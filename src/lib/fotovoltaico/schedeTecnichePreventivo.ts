/**
 * Schede tecniche nel PDF del preventivo fotovoltaico.
 *
 * Il PDF del FV è la stampa nativa del browser di un HTML (fedeltà 1:1 con
 * l'anteprima). La stampa nativa non sa unire PDF esterni, quindi le schede
 * tecniche AUTORIZZATE dei prodotti usati vengono rese pagina-per-pagina come
 * immagini ad alta risoluzione (pdfjs) e inserite come PAGINE A4 INTERE
 * nell'HTML, alla fine del documento. Nessun ridimensionamento:
 * ogni scheda occupa una pagina intera (object-fit: contain, rapporto invariato).
 *
 * Lavora sull'HTML già salvato: non serve rigenerare il preventivo lato edge.
 */
import {leggiKitFv,unisciSchede} from "../../../supabase/functions/_shared/fvKitSchede";
import { caricaPdfJsBrowser } from "@/lib/pdfjsBrowser";
import { supabase } from "@/integrations/supabase/client";
import { selezionaSchedeProdottoFv } from "../../../supabase/functions/_shared/fvDocumentiProdotto";

// Tabella nuova: non ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Ogni pagina di un PDF (dall'URL) → dataURL JPEG ad alta risoluzione. */
async function pdfUrlToImmagini(url: string, scale = 2): Promise<string[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Scheda non raggiungibile (${res.status})`);
  const buf = await res.arrayBuffer();
  const pdfjsLib = await caricaPdfJsBrowser();
  const caricamento = pdfjsLib.getDocument({ data: buf });
  const out: string[] = [];
  try {
    const pdf = await caricamento.promise;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Impossibile preparare le pagine della scheda tecnica.");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        out.push(canvas.toDataURL("image/jpeg", 0.9));
      } finally { canvas.width = 0; canvas.height = 0; }
    }
    if (!out.length) throw new Error("La scheda tecnica non contiene pagine.");
    return out;
  } finally { await caricamento.destroy(); }
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Le pagine HTML (A4 intere) delle schede tecniche AUTORIZZATE dei prodotti
 * usati nel preventivo. Stringa vuota se non ce ne sono. Una scheda autorizzata illeggibile
 * ferma lo scaricamento: il cliente non deve ricevere un allegato incompleto.
 */
export async function leggiSchedeTecnichePreventivo(articoloIds: Array<string | null | undefined>, companyId: string, kitId?:string|null): Promise<ReturnType<typeof selezionaSchedeProdottoFv>> {
  const ids = Array.from(new Set(articoloIds.filter((x): x is string => !!x)));
  const kit=(await leggiKitFv(db,companyId,kitId)).flatMap(v=>v.schede);
  if (!ids.length) return unisciSchede(kit);

  if (!companyId) throw new Error("Azienda del preventivo non disponibile.");
  const [nuove, legacy] = await Promise.all([
    db.from("articoli_native_documenti")
      .select("nome, url, ordine, articolo_id, autorizzata")
      .eq("company_id", companyId).in("articolo_id", ids)
      .order("ordine", { ascending: true }).order("created_at", { ascending: true }),
    db.from("articoli_native")
      .select("id, scheda_tecnica_url").eq("company_id", companyId).in("id", ids),
  ]);
  if (nuove.error || legacy.error) throw new Error("Impossibile verificare gli allegati tecnici dei prodotti. Riprova prima di scaricare.");
  return unisciSchede(kit,selezionaSchedeProdottoFv(ids, nuove.data ?? [], legacy.data ?? []));
}

export async function costruisciPagineSchedeTecniche(articoloIds: Array<string | null | undefined>, companyId: string, kitId?:string|null): Promise<string> {
  const schede = await leggiSchedeTecnichePreventivo(articoloIds, companyId,kitId);
  return pagineDaSchede(schede);
}
export async function pagineDaSchede(schede:{url:string;nome:string}[]){
  if (schede.length === 0) return "";

  const pagine: string[] = [];
  for (const s of schede) {
    try {
      const immagini = await pdfUrlToImmagini(s.url);
      for (const [indice, img] of immagini.entries()) {
        pagine.push(
          `<div class="page" data-fv-scheda="${escapeAttr(s.nome)}" data-fv-inizio="${indice}" style="display:flex;align-items:center;justify-content:center;padding:0;">` +
            `<img src="${img}" style="max-width:100%;max-height:100%;object-fit:contain;display:block;" alt="${escapeAttr(s.nome)}"/>` +
            `</div>`,
        );
      }
    } catch (e) {
      // Il motivo vero resta nel registro: il messaggio dà la colpa al file anche quando il file è sano.
      console.error("[schede tecniche] pagine non pronte", s.url, e);
      throw new Error(`Scheda tecnica «${s.nome}» non disponibile. Riprova oppure verifica il PDF e l’opzione Allega nel prodotto.`, { cause: e });
    }
  }
  return pagine.join("");
}

export function rinumeraPagineFv(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const pagine = Array.from(doc.querySelectorAll<HTMLElement>(".page"));
  if (!pagine.length) return html;
  pagine.forEach((pagina, i) => {
    let numero = pagina.querySelector<HTMLElement>(".pnum");
    if (!numero) {
      numero = doc.createElement("div");
      numero.className = "pnum fv-allegato-pnum";
      numero.style.cssText = "position:absolute;bottom:3mm;left:0;right:0;text-align:center;font:8pt Arial,sans-serif;color:#1e3a5f;background:white;padding:1mm 0;";
      pagina.style.paddingBottom = "8mm";
      pagina.style.boxSizing = "border-box";
      pagina.append(numero);
    }
    numero.textContent = `${i + 1} / ${pagine.length}`;
  });
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

export function inserisciPagineSchede(html: string, pagineSchede: string): string {
  if (!pagineSchede) return html;
  const finale = inserisciSchede(html, pagineSchede);
  return rinumeraPagineFv(finale);
}

function inserisciSchede(html: string, pagineSchede: string): string {
  const bodyEnd = html.lastIndexOf("</body>");
  if (bodyEnd !== -1) return html.slice(0, bodyEnd) + pagineSchede + html.slice(bodyEnd);
  return html + pagineSchede;
}

export function indiceDocumentoFv(doc: Document) {
  const voci: { pagina: number; nome: string }[] = [];
  let fornitura = false;
  doc.querySelectorAll<HTMLElement>(".page").forEach((el, i) => {
    if (!fornitura && el.querySelector(".forn-tabella")) {
      voci.push({ pagina: i + 1, nome: "Prodotti e descrizioni" });
      fornitura = true;
    }
    if (el.dataset.fvInizio === "0") {
      voci.push({ pagina: i + 1, nome: el.dataset.fvScheda || "Scheda tecnica" });
    }
  });
  return voci;
}
