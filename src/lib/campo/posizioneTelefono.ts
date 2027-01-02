/**
 * La posizione del telefono e, quando non arriva, il perché.
 *
 * Nell'app installata si chiede al sistema (plugin di Capacitor) e non alla pagina: su iPhone la pagina fa una
 * seconda domanda di permesso, intestata «localhost», e non distingue il permesso negato dalla localizzazione spenta.
 */
import { Geolocation } from "@capacitor/geolocation";
import { isNative } from "@/lib/mobile/platform";

export type MotivoSenzaPosizione = "permesso_negato" | "localizzazione_spenta" | "tempo_scaduto" | "non_disponibile";

/** Come si scrive nella nota della timbratura, per l'ufficio. */
export const MOTIVO_IN_NOTA: Record<MotivoSenzaPosizione | "informativa" | "in_ricerca", string> = {
  permesso_negato: "permesso negato sul telefono",
  localizzazione_spenta: "localizzazione del telefono spenta",
  tempo_scaduto: "il telefono non l'ha trovata in tempo",
  non_disponibile: "non disponibile",
  informativa: "informativa non ancora letta",
  in_ricerca: "ancora in ricerca",
};

export interface Coordinate { lat: number; lng: number; accuracy: number }
export type Lettura = { ok: true; posizione: Coordinate } | { ok: false; motivo: MotivoSenzaPosizione };

const OPZIONI = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 };

/** Codici del plugin: 3 e 8 permesso; 7, 9, 16 e 17 localizzazione spenta; 10 tempo scaduto. */
export function motivoDaCodice(codice: unknown): MotivoSenzaPosizione {
  if (codice === 1) return "permesso_negato";
  if (codice === 3) return "tempo_scaduto";
  const numero = typeof codice === "string" ? Number(/^OS-PLUG-GLOC-(\d{4})$/.exec(codice)?.[1]) : NaN;
  if (numero === 3 || numero === 8) return "permesso_negato";
  if ([7, 9, 16, 17].includes(numero)) return "localizzazione_spenta";
  if (numero === 10) return "tempo_scaduto";
  return "non_disponibile";
}

export async function leggiPosizioneTelefono(): Promise<Lettura> {
  try {
    const { coords } = isNative
      ? await Geolocation.getCurrentPosition(OPZIONI)
      : await new Promise<GeolocationPosition>((ok, no) => {
        if (!navigator.geolocation) no(new Error("Posizione non supportata"));
        else navigator.geolocation.getCurrentPosition(ok, no, OPZIONI);
      });
    return { ok: true, posizione: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy } };
  } catch (e) {
    return { ok: false, motivo: motivoDaCodice((e as { code?: unknown } | null)?.code) };
  }
}
