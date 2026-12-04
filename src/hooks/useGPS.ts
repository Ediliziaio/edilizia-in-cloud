import { useState, useCallback } from "react";
import { fetchHrSitePosition } from "@/lib/authorization/api";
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

  const requestPosition = useCallback((): Promise<void> => {
    if (!companyId) return Promise.resolve();
    if (!navigator.geolocation) {
      setResult((r) => ({ ...r, status: "error" }));
      return Promise.resolve();
    }

    setResult((r) => ({ ...r, status: "loading" }));

    return new Promise<void>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const accuracy = pos.coords.accuracy;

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
          setResult({ lat, lng, accuracy, address,
            in_sede: hint?.in_sede ?? false, sede_verificata: hint !== null,
            sede_nome: hint?.sede?.nome, sede_id: hint?.sede?.id, status: "success" });
          resolve();
        },
        (err) => {
          // GPS denied or error: don't block the UI — resolve anyway
          setResult((r) => ({
            ...r,
            status: err.code === 1 ? "denied" : "error",
          }));
          resolve();
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });
  }, [companyId]);

  return { ...result, requestPosition };
}
