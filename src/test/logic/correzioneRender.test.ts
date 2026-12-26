/** Che cosa dice la riga di un render a chi aspetta, e quando la correzione è inclusa. */
import { describe, expect, it } from "vitest";
import { esitoSessioneRender, improntaScelte, type RigaSessioneRender } from "@/modules/render/lib/correzioneRender";
import type { WizardState } from "@/modules/render/lib/configMapper";
import {
  correzioneInclusa,
  renderDaCorreggere,
  ripristinoRenderPrecedente,
} from "../../../supabase/functions/generate-render/correzione";

const VECCHIO = "https://x.supabase.co/storage/v1/object/public/render-results/az/s1/render_1.png";
const NUOVO = "https://x.supabase.co/storage/v1/object/public/render-results/az/s1/render_2.png";
const ADESSO = Date.parse("2026-12-24T10:05:00Z");
const prima = { processing_started_at: "2026-12-24T10:00:00+00:00", processing_completed_at: "2026-12-24T10:01:00+00:00" };
const riga = (extra: RigaSessioneRender = {}): RigaSessioneRender => ({
  status: "completed", result_urls: [VECCHIO], error_message: null, ...prima, ...extra,
});

describe("attesa di una correzione", () => {
  it("il render di prima, ancora nella riga, non è quello nuovo", () => {
    expect(esitoSessioneRender(riga(), prima, ADESSO)).toEqual({ stato: "attesa" });
    // Lo stesso istante scritto in un altro modo resta lo stesso istante.
    expect(esitoSessioneRender(riga({ processing_completed_at: "2026-12-24T10:01:00Z" }), prima, ADESSO)).toEqual({ stato: "attesa" });
    expect(esitoSessioneRender(riga({ status: "processing", processing_started_at: "2026-12-24T10:04:50Z" }), prima, ADESSO)).toEqual({ stato: "attesa" });
  });

  it("è pronto quando cambia l'ora di fine", () => {
    const finita = riga({ result_urls: [NUOVO], processing_started_at: "2026-12-24T10:03:00Z", processing_completed_at: "2026-12-24T10:04:00Z" });
    expect(esitoSessioneRender(finita, prima, ADESSO)).toEqual({ stato: "pronto", url: NUOVO });
  });

  it("partita e tornata al render di prima: non è riuscita", () => {
    const tornata = riga({ processing_started_at: "2026-12-24T10:03:00Z", error_message: "Provider non disponibile" });
    expect(esitoSessioneRender(tornata, prima, ADESSO)).toEqual({ stato: "fallito", errore: "Provider non disponibile" });
  });

  it("un errore rimasto da prima non vale per la correzione che non è ancora partita", () => {
    expect(esitoSessioneRender(riga({ status: "failed", error_message: "vecchio" }), prima, ADESSO)).toEqual({ stato: "attesa" });
    expect(esitoSessioneRender(riga({ status: "failed", error_message: "nuovo", processing_started_at: "2026-12-24T10:03:00Z" }), prima, ADESSO))
      .toEqual({ stato: "fallito", errore: "nuovo" });
  });

  it("se dal canale in diretta mancano le ore non si decide: ci pensa la lettura successiva", () => {
    expect(esitoSessioneRender({ status: "completed", result_urls: [NUOVO] }, prima, ADESSO)).toEqual({ stato: "attesa" });
  });
});

describe("attesa di una generazione normale", () => {
  it("come prima: pronto, fallito, fermo oltre 170 secondi", () => {
    expect(esitoSessioneRender(riga(), null, ADESSO)).toEqual({ stato: "pronto", url: VECCHIO });
    expect(esitoSessioneRender(riga({ status: "failed", result_urls: null, error_message: "no" }), null, ADESSO)).toEqual({ stato: "fallito", errore: "no" });
    expect(esitoSessioneRender(riga({ status: "processing", result_urls: null, processing_started_at: "2026-12-24T10:00:00Z" }), null, ADESSO)).toEqual({ stato: "interrotto", secondi: 300 });
    expect(esitoSessioneRender(riga({ status: "pending", result_urls: null }), null, ADESSO)).toEqual({ stato: "attesa" });
    expect(esitoSessioneRender(null, null, ADESSO)).toEqual({ stato: "attesa" });
  });
});

describe("impronta delle scelte", () => {
  const scelte = { tipo: "F2A", profilo: "pvc", coloreInfisso: "ral9016", cass: false } as WizardState;
  it("cambia col colore o con le aperture, non con la qualità o con l'ordine", () => {
    const base = improntaScelte(scelte, ["a", "b"], null);
    expect(improntaScelte({ ...scelte, qualita_render: "alta" }, ["b", "a"], null)).toBe(base);
    expect(improntaScelte({ ...scelte, coloreInfisso: "ral7016" }, ["a", "b"], null)).not.toBe(base);
    expect(improntaScelte(scelte, ["a"], null)).not.toBe(base);
  });
});

describe("la regola del server", () => {
  const sessione = { status: "completed", result_urls: [VECCHIO], processing_completed_at: "2026-12-24T10:01:00Z", meta: {} };

  it("serve un render da correggere; lo stato non conta", () => {
    expect(renderDaCorreggere(true, sessione)).toBe("az/s1/render_1.png");
    expect(renderDaCorreggere(true, { ...sessione, status: "failed" })).toBe("az/s1/render_1.png");
    expect(renderDaCorreggere(true, { ...sessione, status: "pending", result_urls: null })).toBeNull();
    expect(renderDaCorreggere(false, sessione)).toBeNull();
    expect(renderDaCorreggere(undefined, sessione)).toBeNull();
  });

  it("inclusa solo la prima, entro 10 minuti", () => {
    expect(correzioneInclusa(sessione, ADESSO)).toBe(true);
    expect(correzioneInclusa(sessione, Date.parse("2026-12-24T10:10:59Z"))).toBe(true);
    expect(correzioneInclusa(sessione, Date.parse("2026-12-24T10:11:00Z"))).toBe(false);
    expect(correzioneInclusa({ ...sessione, meta: { refinements_used: 1 } }, ADESSO)).toBe(false);
    expect(correzioneInclusa({ ...sessione, processing_completed_at: null }, ADESSO)).toBe(false);
  });

  it("il ripristino rimette stato, ora di fine e conto delle correzioni", () => {
    expect(ripristinoRenderPrecedente({ ...sessione, meta: { refinements_used: 1 }, idempotency_key: "k" })).toEqual({
      status: "completed", processing_completed_at: "2026-12-24T10:01:00Z", idempotency_key: "k", meta: { refinements_used: 1 },
    });
  });
});
