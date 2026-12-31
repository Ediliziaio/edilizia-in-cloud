import {
  movimentoValido,
  promptTour,
} from "../../../shared/planimetrie/direzioneTour.ts";
import {
  leggiRegia,
  promptFotografia,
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

export async function daFotografia(
  input: Record<string, unknown>,
  prova: boolean,
) {
  const s = input.foto;
  if (
    input.conferma !== true || typeof s !== "string" || s.length > 3050000 ||
    !s.startsWith("data:image/png;base64,iVBORw0KGgo") ||
    !["16:9", "9:16"].includes(String(input.formato)) ||
    typeof input.formato !== "string"
  ) throw Error("Fotografia");
  const bytes = Uint8Array.from(atob(s.slice(22)), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const w = view.getUint32(16), h = view.getUint32(20);
  if (
    Math.min(w, h) < 360 || Math.max(w, h) > 2400 ||
    Math.abs(w / h - (input.formato === "16:9" ? 16 / 9 : 9 / 16)) > .003
  ) throw Error("Dimensioni");
  if (prova) {
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (x) => x.toString(16).padStart(2, "0"),
    ).join("");
    if (
      hash !==
        "a78ec99817d598ede0eefb9a942d051dfac185af4299432fd58fde26f29c7650"
    ) throw Error("Immagine di prova diversa");
  }
  return {
    model: "bytedance/seedance-2.6",
    duration: 5,
    resolution: prova ? "720p" : "1080p",
    aspect_ratio: input.formato,
    generate_audio: false,
    prompt: !prova && movimentoValido(input.ripresa)
      ? promptTour(input.ripresa, input.vita === true)
      : promptFotografia,
    frame_images: [{
      type: "image_url",
      image_url: { url: s },
      frame_type: "first_frame",
    }],
  };
}
