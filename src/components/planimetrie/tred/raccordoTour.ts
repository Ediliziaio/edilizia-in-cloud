import { carrello, ingressoCinema, type Taglio } from "@/lib/planimetrie/cinemaCasa";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import type { Telecamera3D } from "@/lib/planimetrie/tred";
import { leggiAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { riprendiStanza, type RichiestaFotogramma } from "./fotogramma";

type Percorso = NonNullable<ReturnType<typeof ingressoCinema>>;
export function posaSoglia({ camera, delta }: Percorso, t: number): Telecamera3D {
  const u = Math.max(0, Math.min(1, t));
  // Velocità e accelerazione nulle ai due estremi, orizzonte stabile.
  const k = u ** 3 * (10 + u * (-15 + 6 * u));
  return {
    ...camera,
    posizione: [camera.posizione[0] + delta[0] * k, camera.posizione[1], camera.posizione[2] + delta[2] * k],
    guarda: [camera.guarda[0] + delta[0] * k, camera.guarda[1], camera.guarda[2] + delta[2] * k],
  };
}
export function raccordoTour(
  da: ScenaCasa | undefined,
  a: ScenaCasa,
  vista: "fatto" | "progetto",
  formato: Taglio,
  ora: "sera" | "giorno" | "tramonto",
) {
  const ingresso = ingressoCinema(da, a, vista, formato);
  if (!ingresso) return;
  return async (signal: AbortSignal, scrivi: (frame: HTMLCanvasElement) => Promise<void>) => {
    const larghezza = formato === "16:9" ? 1280 : 720,
      altezza = formato === "9:16" ? 1280 : 720;
    await riprendiStanza(
      {
        pianta: a.pianta,
        localeId: a.locale,
        telecamera: ingresso.camera,
        vista,
        larghezza,
        altezza,
        portaLibera: ingresso.porta,
        cinema: true,
        aspetto: {
          ...leggiAspetto(),
          dentro: true,
          realistico: true,
          effetti: false,
          ora: ora === "giorno" ? 10 : ora === "sera" ? 20 : 18.5,
          luce: ora === "sera" ? "sera" : "giorno",
        },
      },
      async (tela, disegna) => {
        for (let j = 0; j < 48; j++) {
          signal.throwIfAborted();
          disegna(posaSoglia(ingresso, j / 47));
          await scrivi(tela);
        }
      },
    );
  };
}

// La corsa è calcolata dalla posa del render verso lo spazio libero e percorsa a ritroso.
// Il fotogramma finale coincide con la prospettiva del render approvato.
export function ripresaLocale(
  s: ScenaCasa,
  r: RichiestaFotogramma,
  vista: "fatto" | "progetto",
  vita: boolean,
) {
  const t = r.telecamera,
    delta = carrello(s, vista, t);
  return async (signal: AbortSignal, scrivi: (frame: HTMLCanvasElement, j: number) => Promise<void>) => {
    signal.throwIfAborted();
    await riprendiStanza(
      { ...r, larghezza: 1296, altezza: 864, cinema: true, animaInterni: vita },
      async (tela, disegna) => {
        for (let j = 0; j < 86; j++) {
          signal.throwIfAborted();
          const u = Math.min(1, j / 78),
            k = 1 - u * u * (3 - 2 * u);
          disegna(
            {
              ...t,
              posizione: [
                t.posizione[0] + delta[0] * k * 0.78,
                t.posizione[1],
                t.posizione[2] + delta[2] * k * 0.78,
              ],
              guarda: [t.guarda[0] + 0.22 * k, t.guarda[1] + 0.13 * k, t.guarda[2] - 0.16 * k],
            },
            u,
          );
          await scrivi(tela, j);
        }
      },
    );
  };
}
