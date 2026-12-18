import { describe, expect, it } from "vitest";
import { statoConFirma } from "@/lib/preventivi/statoUnificato";

const firma = (status: string, sent_at: string | null = "2026-12-01") => ({ status, sent_at });

describe("Elenco e pagina dicono lo stesso stato", () => {
  it("comanda il documento mandato al cliente", () => {
    expect(statoConFirma("bozza", firma("inviata"))).toBe("in_corso");
    expect(statoConFirma("bozza", firma("scaduto"))).toBe("perso");
    expect(statoConFirma("in_corso", firma("accettata"))).toBe("vinto");
    expect(statoConFirma("in_corso", firma("bozza"))).toBe("bozza");
  });
  it("senza documento, mai mandato o chiuso a mano vale il progetto", () => {
    expect(statoConFirma("in_corso", null)).toBe("in_corso");
    expect(statoConFirma("in_corso", firma("bozza", null))).toBe("in_corso");
    expect(statoConFirma("vinto", firma("scaduta"))).toBe("vinto");
    expect(statoConFirma("perso", firma("inviata"))).toBe("perso");
  });
});
