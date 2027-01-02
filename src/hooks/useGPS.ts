import { useState, useCallback } from "react";
import { fetchHrSitePosition } from "@/lib/authorization/api";
import { leggiPosizioneTelefono, type MotivoSenzaPosizione } from "@/lib/campo/posizioneTelefono";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

export interface GPSResult {
  lat: number;
  lng: number;
  accuracy: number;
  address?: string;
  in_sede: boolean;
  sede_verificata?: boolean;
  sede_nome?: string;
  sede_id?: string;
  /** Le coordinate ci sono già; indirizzo e sede stanno ancora arrivando. */
  dettagli_in_arrivo?: boolean;
  /** Perché la posizione non c'è: solo con status «denied» o «error». */
  motivo?: MotivoSenzaPosizione;
  status: "loading" | "success" | "error" | "denied" | "idle";
}

export function useGPS(companyId: string | null) {
  const [result, setResult] = useState<GPSResult>({
    lat: 0,
    lng: 0,
    accuracy: 0,
    in_sede: false,
    status: "idle",
  });

  /** Restituisce la posizione appena letta (null se non c'è): lo stato dell'hook si aggiorna solo al disegno dopo. */
  const requestPosition = useCallback((): Promise<GPSResult | null> => {
    if (!companyId) return Promise.resolve(null);
    setResult((r) => ({ ...r, status: "loading", motivo: undefined }));

    return (async (): Promise<GPSResult | null> => {
      const lettura = await leggiPosizioneTelefono();
      if (lettura.ok === false) {
        // GPS negato o assente: non blocca niente, si dice solo il perché.
        const { motivo } = lettura;
        const negato = motivo === "permesso_negato";
        setResult((r) => ({ ...r, status: negato ? "denied" : "error", motivo }));
        return negato ? { lat: 0, lng: 0, accuracy: 0, in_sede: false, status: "denied", motivo } : null;
      }
      const { lat, lng, accuracy } = lettura.posizione;

      // Le coordinate valgono subito: chi timbra mentre si cerca l'indirizzo (fino a 5 secondi) le perdeva.
      setResult({ lat, lng, accuracy, in_sede: false, dettagli_in_arrivo: true, status: "success" });

      // A failed hint must not discard device GPS or block a rapportino.
      // Clock persistence still verifies the position independently.
      const hintRequest = fetchHrSitePosition(companyId, lat, lng).catch((): null => null);

      // Try reverse geocoding
      let address: string | undefined;
      try {
        const resp = await fetchWithTimeout(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
          {
            headers: { "Accept-Language": "it" },
            timeoutMs: 5_000,
            context: "gps.reverse-geocode",
          },
        );
        if (resp.ok) {
          const data = await resp.json();
          const a = data.address;
          if (a) {
            address = [a.road, a.house_number, a.city || a.town || a.village]
              .filter(Boolean)
              .join(" ");
          }
        }
      } catch {
        // geocoding is best-effort
      }

      const hint = await hintRequest;
      const letta: GPSResult = { lat, lng, accuracy, address,
        in_sede: hint?.in_sede ?? false, sede_verificata: hint !== null,
        sede_nome: hint?.sede?.nome, sede_id: hint?.sede?.id, status: "success" };
      setResult(letta);
      return letta;
    })();
  }, [companyId]);

  return { ...result, requestPosition };
}
