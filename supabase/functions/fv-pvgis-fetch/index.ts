import { parsePvgis } from "../_shared/fvPvgisResponse.ts";
/**
 * Edge Function: fv-pvgis-fetch (§10)
 *
 * Fallback gratuito a Google Solar API.
 * Chiama PVGIS JRC con cache 365 giorni.
 *
 * Body: { lat, lng, kwp, tilt?, azimuth_solar?, loss_pct? }
 * Output: { fonte: 'pvgis', produzione_annua_kwh, produzione_mensile[], elevation, raddatabase }
 *
 * Conversione azimut: PVGIS aspect 0=S, -90=E, +90=O (range -180..+180).
 * Solar API/Maps 0=N, 90=E, 180=S, 270=O.
 *   pvgis_azimuth = solar_api_azimuth - 180
 */

import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";

interface Payload {
  lat: number;
  lng: number;
  kwp: number;
  tilt?: number;       // default 30°
  azimuth_solar?: number; // default 180 (sud) — formato Solar API
  loss_pct?: number;   // default 14 (perdite di sistema PVGIS)
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsHeaders);

  // deno-lint-ignore no-explicit-any
  let supabaseAdmin: any = null;

  try {
    const auth = await requireAuth(req, corsHeaders);
    supabaseAdmin = auth.supabaseAdmin;

    const p = (await req.json()) as Payload;
    if (
      typeof p.lat !== "number" || typeof p.lng !== "number" ||
      p.lat < 35 || p.lat > 48 || p.lng < 6 || p.lng > 19
    ) {
      return errorResponse("Coordinate fuori range Italia", 400, corsHeaders);
    }
    if (typeof p.kwp !== "number" || p.kwp <= 0) {
      return errorResponse("kwp deve essere > 0", 400, corsHeaders);
    }

    const tilt = p.tilt ?? 30;
    const azimuthSolar = p.azimuth_solar ?? 180;
    const loss = p.loss_pct ?? 14;
    // Conversione: PVGIS aspect: 0 = sud, -90 = est, +90 = ovest
    const pvgisAzimuth = azimuthSolar - 180;

    if (![tilt, azimuthSolar, loss, p.kwp].every(Number.isFinite) ||
        tilt < 0 || tilt > 90 || azimuthSolar < 0 || azimuthSolar > 360 || loss < 0 || loss >= 100) {
      return errorResponse("Parametri PVGIS non validi", 400, corsHeaders);
    }
    const useMock = Deno.env.get("FV_USE_MOCK_PVGIS") === "true";
    const cacheKey = `pvgis:5.3:${useMock ? "mock" : "sarah3"}:loss${loss}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}:tilt${tilt}:az${pvgisAzimuth}:p${p.kwp}`;

    // Cache check
    const { data: cached } = await supabaseAdmin
      .from("fv_pvgis_cache")
      .select("response, expires_at")
      .eq("cache_key", cacheKey)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (cached) {
      return jsonResponse(cached.response, 200, corsHeaders);
    }

    if (useMock) {
      const mock = buildMockPvgis(p.lat, p.lng, p.kwp, tilt, azimuthSolar);
      // upsert su cache_key (UNIQUE): rinnova la riga scaduta invece di violare
      // silenziosamente il vincolo con insert → ri-hit PVGIS ad ogni richiesta.
      await supabaseAdmin.from("fv_pvgis_cache").upsert({
        cache_key: cacheKey,
        response: mock,
        expires_at: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
      }, { onConflict: "cache_key" });
      return jsonResponse(mock, 200, corsHeaders);
    }

    // Chiamata PVGIS
    const url =
      `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc` +
      `?lat=${p.lat}&lon=${p.lng}` +
      `&peakpower=${p.kwp}&loss=${loss}&angle=${tilt}&aspect=${pvgisAzimuth}` +
      `&outputformat=json&raddatabase=PVGIS-SARAH3`;

    let result: ReturnType<typeof parsePvgis>;
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      result = parsePvgis(await resp.json());
    } catch (error) {
      console.error("[fv-pvgis-fetch] PVGIS", error);
      return errorResponse("PVGIS non disponibile. Riprova o inserisci i dati manualmente.", 502, corsHeaders);
    }

    // upsert su cache_key (UNIQUE): rinnova la riga scaduta (vedi nota sopra).
    await supabaseAdmin.from("fv_pvgis_cache").upsert({
      cache_key: cacheKey,
      response: result,
      expires_at: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
    }, { onConflict: "cache_key" });

    return jsonResponse(result, 200, corsHeaders);
  } catch (err) {
    if (err instanceof Response) return err;
    const msg = err instanceof Error ? err.message : String(err);
    // Dettaglio interno loggato SOLO server-side: al client un messaggio generico.
    console.error("[fv-pvgis-fetch] ERROR:", msg);
    return errorResponse("Errore interno", 500, corsHeaders);
  }
});

function buildMockPvgis(lat: number, _lng: number, kwp: number, tilt: number, _azimuth: number): Record<string, unknown> {
  // Ore di picco equivalenti LORDE (irraggiamento sul piano), coerenti con H(i)_y di PVGIS
  // e con maxSunshineHoursPerYear di Solar API: il motore finanziario applica PR×perdite a valle.
  const oreSole = lat >= 44 ? 1450 : lat >= 41 ? 1700 : lat >= 38 ? 1900 : 1950;
  const fattoreTilt = tilt >= 25 && tilt <= 35 ? 1.0 : 0.95;
  // produzione di riferimento (netta) = lordo × derate di sistema (PR×perdite ≈ 0.7565)
  const produzione_annua = Math.round(kwp * oreSole * 0.7565 * fattoreTilt);

  // Distribuzione mensile centro-Italia approssimata
  const distMese = [0.04, 0.055, 0.085, 0.10, 0.115, 0.125, 0.13, 0.115, 0.10, 0.075, 0.045, 0.035];
  const monthly = distMese.map((p) => Math.round(produzione_annua * p));

  return {
    fonte: "pvgis",
    produzione_annua_kwh: produzione_annua,
    produzione_mensile_kwh: monthly,
    perdite_totali_pct: 14,
    elevation: 100,
    raddatabase: "PVGIS-SARAH3 (mock)",
    ore_sole_annue_equivalenti: oreSole,
    _mock: true,
  };
}
