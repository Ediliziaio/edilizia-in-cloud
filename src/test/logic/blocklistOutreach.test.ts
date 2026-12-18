import { describe, expect, it } from "vitest";
import { chiusuraEsclusione, esclusioneIndirizzo } from "../../../supabase/functions/_shared/outreach-dispatch-logic";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { avvisoRimozione, leggiIndirizzi, righeDaBloccare } from "@/components/admin/outreach/blocklistOutreach";

const PIATTAFORMA = "00000000-0000-0000-0000-000000000001";

describe("blocklist dell'outreach", () => {
  it("legge gli indirizzi incollati: separatori misti, <…>, mailto:, maiuscole, doppioni", () => {
    const { validi, scartati } = leggiIndirizzi("Mario <Mario@Ditta.it>, mailto:info@ditta.it; mario@ditta.it\nnon-email");
    expect(validi).toEqual(["mario@ditta.it", "info@ditta.it"]);
    expect(scartati).toEqual(["mario", "non-email"]);
  });

  it("«solo outreach» scrive la riga dell'azienda di piattaforma, quella che il motore legge", () => {
    const righe = righeDaBloccare(["a@b.it"], "manual", "outreach", PIATTAFORMA, "2026-12-17T10:00:00Z");
    expect(righe).toHaveLength(1);
    expect(righe[0].company_id).toBe(PIATTAFORMA);
  });

  it("«ovunque» scrive ANCHE la riga di piattaforma: l'arruolamento SQL guarda ancora solo quella", () => {
    const righe = righeDaBloccare(["a@b.it", "c@d.it"], "legal", "ovunque", PIATTAFORMA, "2026-12-17T10:00:00Z");
    expect(righe.map((r) => r.company_id)).toEqual([PIATTAFORMA, PIATTAFORMA, null, null]);
    expect(righe.every((r) => r.reason === "legal")).toBe(true);
  });

  it("l'invio dell'outreach guarda le righe di piattaforma e quelle globali", () => {
    const motore = readFileSync(resolve(process.cwd(), "supabase/functions/outreach-dispatch/index.ts"), "utf8");
    // Piattaforma + globali: un blocco «per tutte le aziende» ferma anche l'outreach.
    expect(motore).toContain('.select("email_normalized,reason").or(`company_id.eq.${PLATFORM_COMPANY},company_id.is.null`)');
  });

  it("togliere un disiscritto avvisa che è ricontattare chi ha detto di smettere", () => {
    expect(avvisoRimozione("unsubscribe", false)).toContain("ha chiesto di non ricevere più email");
    expect(avvisoRimozione("hard_bounce", true)).toContain("da tutte le aziende");
  });

  it("un dominio escluso ferma l'invio di un'iscrizione già in corso", () => {
    const esclusi = new Set(["impresa.it"]);
    expect(esclusioneIndirizzo("mario@impresa.it", new Map(), new Set(), esclusi)).toBe("dominio_escluso");
    expect(esclusioneIndirizzo("mario@altra.it", new Map(), new Set(), esclusi)).toBeNull();
    // la volontà della persona vince sul dominio
    expect(esclusioneIndirizzo("mario@impresa.it", new Map([["mario@impresa.it", ["unsubscribe"]]]), new Set(), esclusi)).toBe("disiscritto");
    expect(chiusuraEsclusione("dominio_escluso")).toEqual({ status: "opted_out", stop_reason: "dominio escluso", last_error: "lista nera: dominio escluso" });
  });

  it("l'invio legge i domini esclusi, e non segna la scheda come disiscritta", () => {
    const motore = readFileSync(resolve(process.cwd(), "supabase/functions/outreach-dispatch/index.ts"), "utf8");
    expect(motore).toContain('.from("outreach_suppression")');
    expect(motore).toContain('esclusioneIndirizzo(indirizzo(q), motivi, senzaPosta, dominiEsclusi)');
    expect(motore).toContain('motivo !== "dominio_escluso"');
  });
});
