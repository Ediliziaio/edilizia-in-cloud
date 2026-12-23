/**
 * La prenotazione della demo su Google (dal 18/11/2026): la conta public/analytics-loader.js, che ascolta il
 * calendario incorporato. Le pagine non chiamano più gtag da sole. Qui si esegue il file vero, con un browser finto.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_ANALYTICS_CONFIG } from "@/lib/analytics-config";

const sorgente = readFileSync("public/analytics-loader.js", "utf8");
const ORIGINE = "https://www.ediliziaincloud.com";

function sito(percorso: string, calendario = "/prenota/demo-edilizia-in-cloud?embed=1") {
  const ascolti: Record<string, (e: unknown) => void> = {};
  const riquadro = { src: ORIGINE + calendario, contentWindow: {} };
  const finestra = {
    location: { protocol: "https:", hostname: "www.ediliziaincloud.com", origin: ORIGINE, pathname: percorso, search: "", href: ORIGINE + percorso },
    dataLayer: [] as unknown[],
    addEventListener: (nome: string, f: (e: unknown) => void) => { ascolti[nome] = f; },
    EICAnalytics: undefined as undefined | { configure: (c: unknown) => unknown; updateConsent: (c: unknown) => unknown },
  };
  const documento = {
    cookie: "", referrer: "", head: { appendChild: () => {} },
    getElementsByTagName: () => [] as unknown[],
    createElement: () => ({}),
    querySelectorAll: () => [riquadro],
  };
  new Function("window", "document", sorgente)(finestra, documento);
  finestra.EICAnalytics?.configure({
    ...SITE_ANALYTICS_CONFIG,
    allowedPathPrefixes: [...SITE_ANALYTICS_CONFIG.allowedExactPaths, ...SITE_ANALYTICS_CONFIG.allowedPathPrefixes],
  });
  return {
    consenso: (analytics: boolean) => finestra.EICAnalytics?.updateConsent({ analytics, marketing: false }),
    prenota: (cambi: Record<string, unknown> = {}) => ascolti.message({
      source: riquadro.contentWindow, origin: ORIGINE,
      data: { source: "eic-prenota", event: "prenotato", detail: { date: "2026-09-22", time: "09:30", nome: "Mario Rossi" } },
      ...cambi,
    }),
    inviati: () => finestra.dataLayer.map((x) => Array.from(x as ArrayLike<unknown>)).filter((x) => x[0] === "event"),
  };
}

describe("la prenotazione della demo arriva a Google", () => {
  for (const pagina of ["/offerta-2-mesi-gratis", "/calendario-demo"]) {
    it(`da ${pagina}: una volta sola, senza i dati di chi prenota`, () => {
      const s = sito(pagina);
      s.consenso(true);
      s.prenota();
      s.prenota();
      expect(s.inviati()).toHaveLength(1);
      expect(s.inviati()[0].slice(0, 2)).toEqual(["event", "appointment_booked"]);
      expect(s.inviati()[0][2]).toMatchObject({ contact_method: "calendar", page_location: ORIGINE + pagina });
      expect(JSON.stringify(s.inviati())).not.toMatch(/Mario|09:30|2026-09-22/);
    });
  }

  it("senza consenso non parte niente", () => {
    const s = sito("/offerta-2-mesi-gratis");
    s.prenota();
    s.consenso(false);
    s.prenota();
    expect(s.inviati()).toEqual([]);
  });

  it("un messaggio che non viene dal calendario della demo non conta", () => {
    const s = sito("/offerta-2-mesi-gratis");
    s.consenso(true);
    s.prenota({ source: {} });
    s.prenota({ origin: "https://altrosito.it" });
    s.prenota({ data: { source: "eic-prenota", event: "altezza", height: 700 } });
    expect(s.inviati()).toEqual([]);
    const altro = sito("/offerta-2-mesi-gratis", "/prenota/un-altro-calendario?embed=1");
    altro.consenso(true);
    altro.prenota();
    expect(altro.inviati()).toEqual([]);
  });
});
