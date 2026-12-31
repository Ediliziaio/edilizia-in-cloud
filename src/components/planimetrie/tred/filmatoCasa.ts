import type { LuceRenderLocale } from "../../../../shared/planimetrie/renderLocale";
import { schedaStanza } from "./schedaStanza";
import { leggiAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { fotografia, geometria } from "../../../../shared/planimetrie/regiaSeedance";
import { vistaInternaArredata } from "@/lib/planimetrie/tred";
import {
  cameraVideo,
  durataCasa,
  istruzioniVideo,
  type ScenaCasa,
  type FormatoCasa,
} from "@/lib/planimetrie/regiaCasa";
import { codificaCinema } from "./codificaCinema";
import {
  carrello,
  ingressoCinema,
  dimensioniCinema,
  sequenzaCinema,
  type Cinema,
  type RipresaCasa,
  type Taglio,
} from "@/lib/planimetrie/cinemaCasa";
import {
  inquadraturaEsterna,
  orbita,
  passoLibero,
  localeAllaPosizione,
} from "@/lib/planimetrie/tred/telecamera";
import { scenaEdificio, type Telecamera3D } from "@/lib/planimetrie/tred";
import { riprendiStanza, catturaVistaProgetto } from "./fotogramma";

export async function filmatoCasa(
  selezione: ScenaCasa[],
  vista: "fatto" | "progetto",
  formato: Taglio,
  video: boolean,
  signal: AbortSignal,
  avanza: (n: number, percentuale: number) => void,
  hd = false,
  schede = false,
  luce?: LuceRenderLocale,
  dissolvenza = false,
  animaInterni = false,
  cinema?: Cinema,
) {
  if (!selezione.length || selezione.length > 5) throw Error("Scegli da una a cinque scene.");
  const scene: RipresaCasa[] = cinema ? sequenzaCinema(selezione, cinema) : selezione;
  const prompt = video ? "" : istruzioniVideo(scene, formato === "1:1" ? "16:9" : formato);
  const { larghezza, altezza, fps } = dimensioniCinema(
    cinema?.qualita ?? (video && !hd ? "rapida" : "hd"),
    formato,
  );
  const zip = video ? null : new (await import("jszip")).default();
  const durata =
    cinema?.programma === "immobiliare" ? 60 : cinema?.programma === "social" ? 30 : durataCasa(scene.length);
  const scadenza = (i: number) => Math.round((i * fps * durata) / scene.length);
  const live = cinema?.live;
  const mp4 =
    video && !live && cinema?.mp4 && typeof VideoEncoder !== "undefined"
      ? await (await import("./mp4Casa")).mp4Casa(larghezza, altezza, fps, durata)
      : null;
  const codifica =
    video && !live
      ? (mp4 ?? (await codificaCinema(larghezza, altezza, fps, !!cinema && fps >= 24, durata)))
      : null;
  try {
    const sfuma = !live && dissolvenza && video && scene.length > 1;
    function superficie() {
      const tela = document.createElement("canvas");
      tela.width = larghezza;
      tela.height = altezza;
      return tela.getContext("2d");
    }
    // Memoria costante indipendente dalla durata. Si conserva soltanto l'ultimo fotogramma.
    const precedente = sfuma ? superficie() : null;
    const ctx = video && (schede || precedente || cinema?.marchio) ? superficie() : null;
    if ((schede || precedente) && video && !ctx) throw Error("Memoria grafica insufficiente.");
    const confronto = cinema?.programma === "confronto";
    for (let i = 0; i < scene.length; i++) {
      if (live && i !== live.indice) continue;
      const s = scene[i];
      signal.throwIfAborted();
      avanza(i + 1, 0);
      const fase = s.fase ?? vista;
      const richiesta = ripresa(s, fase, larghezza, altezza);
      const ingresso =
        cinema?.cammina && !confronto && !s.esterno
          ? ingressoCinema(scene[i - 1], s, fase, formato)
          : undefined;
      if (ingresso) richiesta.telecamera = ingresso.camera;
      if (confronto && fase === "progetto") {
        // Mantiene la stessa lente se la posa del rilievo è libera anche dopo i lavori.
        const prima = ripresa(scene[i - 1], "fatto", larghezza, altezza).telecamera;
        const origine = prima.posizione;
        if (
          localeAllaPosizione(s.pianta, origine) === s.locale &&
          passoLibero(s.pianta, fase, origine, origine) &&
          carrello(s, fase, prima).some((n) => n !== 0)
        )
          richiesta.telecamera = prima;
      }
      if (cinema?.urbano) richiesta.aspetto.alberi = true;
      if (cinema?.tramonto) richiesta.aspetto.ora = 18.5;
      const edificio =
        s.esterno && cinema
          ? scenaEdificio(cinema.piani, { vista, soffitto: true, elementi: true })
          : undefined;
      if (edificio) {
        richiesta.aspetto.dentro = false;
        const volo = inquadraturaEsterna("volo", edificio.limiti, larghezza / altezza);
        const [x, y, z] = volo.guarda;
        const distanza = larghezza > altezza ? 0.73 : 0.88;
        richiesta.telecamera = {
          ...volo,
          posizione: [
            x + (volo.posizione[0] - x) * distanza,
            y + (volo.posizione[1] - y) * 0.38,
            z + (volo.posizione[2] - z) * distanza,
          ],
        };
      }
      richiesta.aspetto.effetti = hd && video && Math.max(larghezza, altezza) <= 1920;
      if (luce) richiesta.aspetto.luce = luce;

      if (zip) {
        zip.file(
          `Image${i + 1}.png`,
          await catturaVistaProgetto({
            ...richiesta,
            telecamera: cameraVideo(richiesta.telecamera, s.movimento, 0, s.tratto, larghezza / altezza),
          }),
        );
        signal.throwIfAborted();
        avanza(i + 1, 100);
        continue;
      }
      await riprendiStanza(
        {
          ...richiesta,
          scena: edificio,
          portaLibera: ingresso?.porta,
          animaInterni: animaInterni && !live?.riferimentoAI,
          cinema: !!cinema,
          urbano: cinema?.urbano,
          decora: cinema?.decora,
        },
        async (origine, disegna) => {
          // Per le riprese consecutive dello stesso ambiente cambiano solo camera e movimento.
          const inizio = i;
          do {
            const t = scene[i];
            const scheda = ctx && schede && !t.esterno && schedaStanza(t, larghezza, altezza);
            const quanti = scadenza(i + 1) - scadenza(i);
            const { telecamera } = i === inizio ? richiesta : ripresa(t, vista, larghezza, altezza);
            const delta =
              ingresso?.delta ??
              (cinema && !live?.riferimentoAI && !edificio && !confronto ? carrello(t, fase, telecamera) : undefined);
            const frame = (j: number) => {
              signal.throwIfAborted();
              const u = j / (quanti - 1),
                k = u * u * (3 - 2 * u);
              const camera: Telecamera3D = edificio
                ? orbita(telecamera, (k - 0.5) * 0.085)
                : cameraVideo(
                    telecamera,
                    t.movimento,
                    confronto ? ((i % 2) + u) / 2 : u,
                    t.tratto,
                    larghezza / altezza,
                  );
              if (delta)
                camera.posizione = [
                  telecamera.posizione[0] + k * delta[0],
                  telecamera.posizione[1],
                  telecamera.posizione[2] + k * delta[2],
                ];
              disegna(camera, live?.riferimentoAI ? 1 : u);
              if (ctx) {
                ctx.drawImage(origine, 0, 0);
                if (precedente && i > 0 && j < fps * 0.4) {
                  const u = (j + 1) / (Math.ceil(fps * 0.4) + 1);
                  ctx.globalAlpha = 1 - u * u * (3 - 2 * u);
                  ctx.drawImage(precedente.canvas, 0, 0);
                  ctx.globalAlpha = 1;
                }
                if (precedente && j === quanti - 1) precedente.drawImage(ctx.canvas, 0, 0);
                if (scheda) {
                  // Non sovrapporre le scritte di due ambienti durante il cambio di scena.
                  if (precedente) {
                    const ingresso = i === 0 ? 1 : (j - fps * 0.16) / (fps * 0.25);
                    const uscita = i === scene.length - 1 ? 1 : (quanti - 1 - j) / (fps * 0.2);
                    ctx.globalAlpha = Math.max(0, Math.min(1, ingresso, uscita));
                  }
                  ctx.drawImage(scheda, 0, Math.round(altezza * 0.035));
                  ctx.globalAlpha = 1;
                }
              }
              if (ctx && cinema?.programma === "cliente" && !t.esterno) {
                const finitura = t.pianta.locali.find((l) => l.id === t.locale)?.finiture?.pavimento;
                const testo = [
                  finitura && "Pavimento · " + finitura.replaceAll("_", " "),
                  cinema.importo !== undefined &&
                    "Totale indicato · " +
                      cinema.importo.toLocaleString("it-IT", { style: "currency", currency: "EUR" }),
                ]
                  .filter(Boolean)
                  .join("     ");
                if (testo) {
                  const scala = Math.min(larghezza, altezza) / 360;
                  ctx.fillStyle = "#132b27dc";
                  ctx.fillRect(0, altezza - scala * 35, larghezza, scala * 35);
                  ctx.fillStyle = "#fff";
                  ctx.font = "600 " + 12 * scala + "px system-ui";
                  ctx.fillText(testo, 14 * scala, altezza - 14 * scala, larghezza - 28 * scala);
                }
              }
              if (ctx && cinema?.marchio) {
                const scala = Math.min(larghezza, altezza) / 360;
                ctx.save();
                ctx.font = "600 " + 13 * scala + "px system-ui";
                ctx.textAlign = "right";
                ctx.fillStyle = "#132b27cc";
                const w = Math.min(larghezza * 0.64, ctx.measureText(cinema.marchio).width + 24 * scala);
                ctx.fillRect(larghezza - w - 12 * scala, altezza - 78 * scala, w, 28 * scala);
                ctx.fillStyle = "white";
                ctx.fillText(cinema.marchio, larghezza - 24 * scala, altezza - 59 * scala, w - 24 * scala);
                ctx.restore();
              }
              return ctx?.canvas ?? origine;
            };
            if (live) {
              await live.avvia((t) => frame(Math.round(t * (quanti - 1))));
              break;
            }
            for (let j = 0; j < quanti; j++) {
              await codifica!.aggiungi(frame(j), j === 0);
              avanza(i + 1, Math.round(((j + 1) * 100) / quanti));
            }
            if (
              ingresso ||
              edificio ||
              confronto ||
              scene[i + 1]?.pianta !== s.pianta ||
              scene[i + 1]?.locale !== s.locale
            )
              break;
            i++;
            avanza(i + 1, 0);
          } while (i < scene.length);
        },
      );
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
    return { blob: live ? new Blob() : await codifica!.completa(), estensione: mp4 ? "mp4" : "webm" };
  } finally {
    codifica?.libera();
  }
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
  ctx.drawImage(scheda, 0, Math.round(canvas.height * 0.035));
  return new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? png)));
}
