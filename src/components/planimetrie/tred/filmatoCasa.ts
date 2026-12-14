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
) {
  const prompt = istruzioniVideo(scene, formato);
  const [lato, corto] = video && !hd ? [640, 360] : [1280, 720];
  const [larghezza, altezza] =
    formato === "16:9" ? [lato, corto] : [corto, lato];
  const zip = video ? null : new (await import("jszip")).default();
  const frame: ArrayBuffer[] = [];
  const fps = hd ? 24 : fpsCasa;
  const quanti = (fps * durataCasa(scene.length)) / scene.length;
  for (let i = 0; i < scene.length; i++) {
    const s = scene[i];
    signal.throwIfAborted();
    avanza(i + 1, 0);
    const richiesta = ripresa(s, vista, larghezza, altezza);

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
    await riprendiStanza(richiesta, async (origine, disegna) => {
      // Per le riprese consecutive dello stesso ambiente cambiano solo camera e movimento.
      const inizio = i;
      do {
        const t = scene[i];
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
          );
          const webp = await new Promise<Blob>((ok, ko) =>
            origine.toBlob(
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
) {
  const telecamera = vistaInternaArredata(s.pianta, s.locale, {
    vista,
    aspetto: larghezza / altezza,
    verticale: altezza > larghezza,
    arredoId: s.arredoId,
  });
  return {
    pianta: s.pianta,
    localeId: s.locale,
    vista,
    telecamera,
    larghezza,
    altezza,
  };
}

export function anteprimaScena(
  s: ScenaCasa,
  vista: "fatto" | "progetto",
  formato: FormatoCasa,
  tempo: number | null = 0,
) {
  const richiesta = ripresa(
    s,
    vista,
    formato === "9:16" ? 360 : 640,
    formato === "9:16" ? 640 : 360,
  );
  return catturaVistaProgetto({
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
}
