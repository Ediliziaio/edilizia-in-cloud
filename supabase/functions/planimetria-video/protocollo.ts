import {
  leggiRegia,
  promptPilota,
} from "../../../shared/planimetrie/regiaSeedance.ts";
export const pilota = "d2000000-0000-4000-a000-000000000002";
export const api = "https://openrouter.ai/api/v1/videos";

export function collegamento(valore: unknown) {
  if (typeof valore !== "string" || valore.length > 4000) {
    throw Error("URL mancante");
  }
  const url = new URL(valore);
  if (
    url.origin !== "https://openrouter.ai" ||
    !url.pathname.startsWith("/api/v1/videos/") ||
    url.username || url.password || url.hash
  ) throw Error("Origine non ammessa");
  return url.href;
}

function fotogramma(s: unknown) {
  if (
    typeof s !== "string" || s.length > 1500000 ||
    !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(s)
  ) throw Error("Immagine non valida");
  const bytes = atob(s.slice(22));
  const dim = new DataView(
    Uint8Array.from(bytes.slice(16, 24), (c) => c.charCodeAt(0)).buffer,
  );
  return { url: s, dimensioni: dim.getUint32(0) + "x" + dim.getUint32(4) };
}

export function richiesta(input: Record<string, unknown>) {
  const verticale = input.formato === "9:16";
  if (
    input.conferma !== true || (!verticale && input.formato !== "16:9") ||
    !Array.isArray(input.viste) || input.viste.length !== 2 ||
    typeof input.movimento !== "string"
  ) throw Error("Parametri");
  const viste = input.viste.map(fotogramma);
  if (
    viste[0].url === viste[1].url ||
    viste.some((v) => v.dimensioni !== (verticale ? "360x640" : "640x360"))
  ) throw Error("Viste");
  const m = input.movimento;
  if (m !== "destra" && m !== "sinistra" && m !== "zoom") {
    throw Error("Movimento");
  }
  const prompt = promptPilota(m, leggiRegia(input.regia));
  return {
    model: "bytedance/seedance-2.0",
    duration: 5,
    resolution: "720p",
    aspect_ratio: input.formato,
    generate_audio: false,
    prompt,
    frame_images: viste.map((v, i) => ({
      type: "image_url",
      image_url: { url: v.url },
      frame_type: i ? "last_frame" : "first_frame",
    })),
  };
}
