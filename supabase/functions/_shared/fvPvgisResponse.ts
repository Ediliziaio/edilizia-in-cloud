export function parsePvgis(json: Record<string, unknown>) {
  const outputs = (json.outputs as Record<string, unknown>) ?? {};
  const totals = (outputs.totals as Record<string, unknown>) ?? {};
  const fixed = (totals.fixed as Record<string, unknown>) ?? {};
  const monthly = ((outputs.monthly as Record<string, unknown> | undefined)?.fixed as Array<Record<string, unknown>> | undefined) ?? [];

  const positivo = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!positivo(fixed.E_y) || !positivo(fixed["H(i)_y"]) ||
      !Array.isArray(monthly) || monthly.length !== 12 ||
      monthly.some(m => typeof m?.E_m !== "number" || !Number.isFinite(m.E_m) || m.E_m < 0)) {
    throw new Error("Risposta PVGIS incompleta");
  }
  const inputs = (json.inputs as Record<string, unknown>) ?? {};
  const meteo = (inputs.meteo_data as Record<string, unknown>) ?? {};
  const location = (inputs.location as Record<string, unknown>) ?? {};

  return {
    fonte: "pvgis",
    produzione_annua_kwh: fixed.E_y as number,
    produzione_mensile_kwh: monthly.map((m) => m.E_m as number),
    perdite_totali_pct: fixed.l_total as number ?? 14,
    elevation: location.elevation as number ?? null,
    raddatabase: meteo.radiation_db as string ?? "PVGIS-SARAH3",
    // ore_sole_annue_equivalenti = irraggiamento LORDO sul piano (H(i)_y, kWh/m²/anno =
    // ore di picco equivalenti). DEVE essere lordo: il motore finanziario applica a valle
    // PR×perdite, esattamente come per Google Solar API (maxSunshineHoursPerYear, anch'esso
    // lordo). Usare E_y/kwp (netto, già al netto delle perdite) qui causava un doppio
    // conteggio delle perdite di sistema (~-24% di produzione sul percorso PVGIS).
    ore_sole_annue_equivalenti: Math.round(fixed["H(i)_y"] as number),
  };
}
