import { describe, expect, it } from "vitest";
import { guastiConnessioni, nomeStato, servizio, spiegaErrore, type IntegrazioneLetta } from "@/lib/admin/connessioniProblemi";

const integrazione = (dati: Partial<IntegrazioneLetta>): IntegrazioneLetta => ({
  integrazione: "stripe", errori_7g: 0, controlli_7g: 14, ultimo_controllo: "2026-12-25T10:00:00Z", stato_attuale: "healthy", ultimo_errore: null, controllo_fermo: false, ...dati,
});

describe("che cosa non va nelle connessioni", () => {
  it("se tutto funziona non elenca niente", () => {
    expect(guastiConnessioni({ integrazioni: [integrazione({}), integrazione({ stato_attuale: "ok" })], caselle: [], webhook: [] })).toEqual([]);
  });

  it("un servizio fermo sta prima di uno che funziona a tratti, e dice a chi serve e che cosa fare", () => {
    const [primo, secondo] = guastiConnessioni({
      integrazioni: [integrazione({ integrazione: "google_maps", stato_attuale: "degraded" }), integrazione({ integrazione: "telnyx", stato_attuale: "down", ultimo_errore: "HTTP 401" })],
      caselle: [], webhook: [],
    });
    expect(primo).toMatchObject({ grave: true, titolo: "Telnyx (telefono e SMS): non funziona", chi: "Chi telefona o manda SMS dall’app" });
    expect(primo.rimedio).toContain("chiave");
    expect(primo.tecnico).toContain("HTTP 401");
    expect(secondo).toMatchObject({ grave: false, titolo: "Google Maps: funziona a tratti" });
  });

  it("un controllo fermo non viene spacciato per un servizio sano", () => {
    const guasti = guastiConnessioni({ integrazioni: [integrazione({ controllo_fermo: true })], caselle: [], webhook: [] });
    expect(guasti).toHaveLength(1);
    expect(guasti[0].titolo).toBe("Stripe non viene controllato");
  });

  it("casella ferma e webhook in pausa dicono di chi sono e da quando", () => {
    const guasti = guastiConnessioni({
      integrazioni: [],
      caselle: [
        { id: "1", casella: "a@prova.invalid", provider: "google", persona: "Sara", azienda: "Tre Torri", ultimo_scambio: "2026-12-19T10:00:00Z", ultimo_errore: "invalid_grant", giorni_ferma: 6 },
        { id: "2", casella: "b@prova.invalid", provider: "imap", persona: null, azienda: null, ultimo_scambio: null, ultimo_errore: null, giorni_ferma: null },
      ],
      webhook: [{ id: "w", nome: "Contabilità", ambito: "azienda", azienda: "Tre Torri", attivo: false, in_pausa_dal: "2026-12-22T10:00:00Z", fallimenti_consecutivi: 20 }],
    });
    expect(guasti.map((g) => [g.chi, g.quando?.testo])).toEqual([["Sara, Tre Torri", "Ferma dal"], ["Tre Torri", "In pausa dal"]]);
  });

  it("un errore che non riconosce resta tecnico, non lo inventa", () => {
    expect(spiegaErrore("qualcosa di strano")).toBeNull();
    expect(spiegaErrore(null)).toBeNull();
    expect(nomeStato("mai visto")).toBe("stato non noto");
    expect(servizio("nuovo_servizio").nome).toBe("Nuovo servizio");
  });
});
