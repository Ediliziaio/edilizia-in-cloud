import { ingressoCinema, type Taglio } from "@/lib/planimetrie/cinemaCasa";
import type { ScenaCasa } from "@/lib/planimetrie/regiaCasa";
import type { Telecamera3D } from "@/lib/planimetrie/tred";
import { leggiAspetto } from "@/lib/planimetrie/tred/aspettoOpzioni";
import { riprendiStanza } from "./fotogramma";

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
