import type { LuceRenderLocale } from "../../../../shared/planimetrie/renderLocale";
import { schedaStanza } from "./schedaStanza";
import { leggiAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import {
  fotografia,
  geometria,
} from "../../../../shared/planimetrie/regiaSeedance";
import { vistaInternaArredata } from "@/lib/planimetrie/tred";
import {
  cameraVideo,
  durataCasa,
  istruzioniVideo,
  type ScenaCasa,
  type FormatoCasa,
} from "@/lib/planimetrie/regiaCasa";
import { creaWebm, estraiVp8, fpsCasa } from "@/lib/planimetrie/webmCasa";
import { riprendiStanza, catturaVistaProgetto } from "./fotogramma";

export async function filmatoCasa(
  scene: ScenaCasa[],
  vista: "fatto" | "progetto",
  formato: FormatoCasa,
  video: boolean,
  signal: AbortSignal,
  avanza: (n: number, percentuale: number) => void,
  hd = false,
  schede = false,
  luce?: LuceRenderLocale,
  dissolvenza = false,
  animaInterni = false,
) {
  const prompt = istruzioniVideo(scene, formato);
  const [lato, corto] = video && !hd ? [640, 360] : [1280, 720];
  const [larghezza, altezza] =
    formato === "16:9" ? [lato, corto] : [corto, lato];
  const zip = video ? null : new (await import("jszip")).default();
  const frame: ArrayBuffer[] = [];
  const sfuma = dissolvenza && video && scene.length > 1;
  function superficie() {
    const tela = document.createElement("canvas");
    tela.width = larghezza;
    tela.height = altezza;
    return tela.getContext("2d");
  }
  // Memoria costante indipendente dalla durata. Si conserva soltanto l'ultimo fotogramma.
  const precedente = sfuma ? superficie() : null;
  const ctx = video && (schede || precedente) ? superficie() : null;
  const fps = hd ? 24 : fpsCasa;
  const quanti = (fps * durataCasa(scene.length)) / scene.length;
  for (let i = 0; i < scene.length; i++) {
    const s = scene[i];
    signal.throwIfAborted();
    avanza(i + 1, 0);
    const richiesta = ripresa(s, vista, larghezza, altezza);
    richiesta.aspetto.effetti = hd && video;
    if (luce) richiesta.aspetto.luce = luce;

    if (zip) {
      zip.file(
        `Image${i + 1}.png`,
        await catturaVistaProgetto({
          ...richiesta,
          telecamera: cameraVideo(
            richiesta.telecamera,
            s.movimento,
            0,
            s.tratto,
            larghezza / altezza,
          ),
        }),
      );
      signal.throwIfAborted();
      avanza(i + 1, 100);
      continue;
    }
    await riprendiStanza({ ...richiesta, animaInterni }, async (origine, disegna) => {
      // Per le riprese consecutive dello stesso ambiente cambiano solo camera e movimento.
      const inizio = i;
      do {
        const t = scene[i];
        const scheda = ctx && schedaStanza(t, larghezza, altezza);
        const { telecamera } =
          i === inizio ? richiesta : ripresa(t, vista, larghezza, altezza);
        for (let j = 0; j < quanti; j++) {
          signal.throwIfAborted();
          disegna(
            cameraVideo(
              telecamera,
              t.movimento,
              j / (quanti - 1),
              t.tratto,
              larghezza / altezza,
            ),
            j / (quanti - 1),
          );
          if (ctx) {
            ctx.drawImage(origine, 0, 0);
            if (precedente && i > 0 && j < fps * .4) {
              const u = (j + 1) / (Math.ceil(fps * .4) + 1);
              ctx.globalAlpha = 1 - u * u * (3 - 2 * u);
              ctx.drawImage(precedente.canvas, 0, 0);
              ctx.globalAlpha = 1;
            }
            if (precedente && j === quanti - 1) precedente.drawImage(ctx.canvas, 0, 0);
            if (scheda) {
              // Non sovrapporre le scritte di due ambienti durante il cambio di scena.
              if (precedente) {
                const ingresso = i === 0 ? 1 : (j - fps * .16) / (fps * .25);
                const uscita = i === scene.length - 1 ? 1 : (quanti - 1 - j) / (fps * .2);
                ctx.globalAlpha = Math.max(0, Math.min(1, ingresso, uscita));
              }
              ctx.drawImage(scheda, 0, Math.round(altezza * .035));
              ctx.globalAlpha = 1;
            }
          }
          const uscita = ctx?.canvas ?? origine;
          const webp = await new Promise<Blob>((ok, ko) =>
            uscita.toBlob(
              (b) => (b ? ok(b) : ko(Error("Fotogramma non disponibile."))),
              "image/webp",
              0.87,
            ),
          );
          frame.push(estraiVp8(await webp.arrayBuffer()));
          avanza(i + 1, Math.round(((j + 1) * 100) / quanti));
        }
        if (
          scene[i + 1]?.pianta !== s.pianta ||
          scene[i + 1]?.locale !== s.locale
        )
          break;
        i++;
        avanza(i + 1, 0);
      } while (i < scene.length);
    });
  }
  signal.throwIfAborted();
  if (zip) {
    zip.file("istruzioni.txt", prompt);
    zip.file(
      "prompt-fotorealismo.txt",
      [
        "Rebuild this architectural guide as a real interior photograph. Keep its exact lens, camera height, perspective, crop and vanishing points.",
        geometria,
        fotografia,
        "For subsequent angles use the first approved photograph as the material and lighting reference.",
      ].join("\n"),
    );
    return {
      blob: await zip.generateAsync({ type: "blob" }),
      estensione: "zip",
    };
  }
  return { blob: creaWebm(frame, larghezza, altezza, fps), estensione: "webm" };
}

function ripresa(
  s: ScenaCasa,
  vista: "fatto" | "progetto",
  larghezza: number,
  altezza: number,
  disegno = false,
) {
  const telecamera = vistaInternaArredata(s.pianta, s.locale, {
    vista,
    aspetto: larghezza / altezza,
    verticale: altezza > larghezza,
    fov: altezza > larghezza && !s.arredoId && !s.tratto && !disegno ? 82 : undefined,
    panoramica: !s.tratto && !disegno,
    arredoId: s.arredoId,
  });
  return {
    aspetto: { ...leggiAspetto(), realistico: true, dentro: true, effetti: false },
    pianta: s.pianta,
    localeId: s.locale,
    vista,
    telecamera,
    larghezza,
    altezza,
  };
}

export async function anteprimaScena(
  s: ScenaCasa,
  vista: "fatto" | "progetto",
  formato: FormatoCasa,
  tempo: number | null = 0,
  schede = false,
  hd = false,
  luce?: LuceRenderLocale,
) {
  const richiesta = ripresa(
    s,
    vista,
    formato === "9:16" ? 360 : 640,
    formato === "9:16" ? 640 : 360,
    tempo === null,
  );
  richiesta.aspetto.effetti = hd;
  if (luce) richiesta.aspetto.luce = luce;
  const png = await catturaVistaProgetto({
    ...richiesta,
    telecamera:
      tempo === null
        ? richiesta.telecamera
        : cameraVideo(
            richiesta.telecamera,
            s.movimento,
            tempo,
            s.tratto,
            richiesta.larghezza / richiesta.altezza,
          ),
  });
  if (!schede || tempo === null) return png;
  const scheda = schedaStanza(s, richiesta.larghezza, richiesta.altezza);
  if (!scheda) return png;
  const canvas = document.createElement("canvas");
  canvas.width = richiesta.larghezza;
  canvas.height = richiesta.altezza;
  const ctx = canvas.getContext("2d");
  if (!ctx) return png;
  const immagine = await createImageBitmap(png);
  ctx.drawImage(immagine, 0, 0);
  immagine.close();
  ctx.drawImage(scheda, 0, Math.round(canvas.height * .035));
  return new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b ?? png)));
}
