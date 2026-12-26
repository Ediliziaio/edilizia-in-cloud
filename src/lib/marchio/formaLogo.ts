/**
 * Com'è fatto il logo di un'azienda: quanto è largo e se è chiaro, scuro o con lo sfondo suo.
 * Serve a mostrarlo leggibile ovunque: un logo bianco su una pagina bianca sparisce, uno larghissimo
 * nella barra stretta diventa una riga di pochi pixel.
 */
export interface FormaLogo {
  /** Larghezza diviso altezza. */
  rapporto: number;
  /** «chiaro» = disegno chiaro su fondo trasparente; «scuro» = disegno scuro; «pieno» = ha già il suo sfondo. */
  tono: "chiaro" | "scuro" | "pieno";
}

/** Oltre questa proporzione, in un quadratino da 32 pixel il logo non si legge più: al suo posto va il simbolo. */
export const LARGO_DA = 1.6;

/** Il tono di un logo dai suoi pixel RGBA. */
export function tonoDelLogo(rgba: ArrayLike<number>): FormaLogo["tono"] {
  let pixel = 0, vuoti = 0, chiari = 0, disegno = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    pixel++;
    if (rgba[i + 3] < 128) { vuoti++; continue; }
    disegno++;
    if (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2] > 190) chiari++;
  }
  if (!disegno || vuoti / pixel < 0.05) return "pieno";
  return chiari / disegno > 0.8 ? "chiaro" : "scuro";
}

const misurati = new Map<string, FormaLogo>();
export const formaGiaMisurata = (url: string | null | undefined) => (url ? misurati.get(url) ?? null : null);

/** Misura il logo. `null` se l'immagine non si apre; se il sito che la ospita non lascia leggere i pixel resta «pieno». */
export async function misuraLogo(url: string): Promise<FormaLogo | null> {
  const gia = misurati.get(url);
  if (gia) return gia;
  if (typeof document === "undefined") return null;
  const apri = (cors: boolean) => new Promise<HTMLImageElement | null>((fatto) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => fatto(img);
    img.onerror = () => fatto(null);
    img.src = url;
  });
  const leggibile = await apri(true);
  const img = leggibile ?? await apri(false);
  if (!img?.naturalWidth || !img.naturalHeight) return null;
  const forma: FormaLogo = { rapporto: img.naturalWidth / img.naturalHeight, tono: "pieno" };
  if (leggibile) {
    try {
      const scala = Math.min(1, 96 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scala)), h = Math.max(1, Math.round(img.naturalHeight * scala));
      const tela = document.createElement("canvas");
      tela.width = w; tela.height = h;
      const ctx = tela.getContext("2d", { willReadFrequently: true });
      if (ctx) { ctx.drawImage(img, 0, 0, w, h); forma.tono = tonoDelLogo(ctx.getImageData(0, 0, w, h).data); }
    } catch { /* pixel non leggibili: resta «pieno» */ }
  }
  misurati.set(url, forma);
  return forma;
}

export function inizialiAzienda(nome?: string | null): string {
  return (nome ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "AZ";
}
