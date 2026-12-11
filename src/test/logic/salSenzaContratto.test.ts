/**
 * SAL del subappaltatore senza contratto scritto (10/12/2026).
 *
 * Fratelli Lazzaro (Impresa Vulcano) lavorava su una commessa senza contratto di subappalto, e il SAL
 * non si poteva registrare. Ora il database crea (o ritrova) un contratto «senza documento» e il SAL va lì.
 * Questi controlli tengono ferme le scelte che rendono la cosa sicura.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrazione = readFileSync("supabase/migrations/20290901390000_sal_subappalto_senza_contratto.sql", "utf8");
const pagina = readFileSync("src/pages/azienda/SubappaltatoreDetail.tsx", "utf8");

describe("SAL senza contratto", () => {
  it("la funzione gira coi diritti di chi chiama ed è chiusa ad anon", () => {
    expect(migrazione).toMatch(/subappalto_lavori_senza_contratto[\s\S]*SECURITY INVOKER/);
    expect(migrazione).not.toMatch(/SECURITY DEFINER/);
    expect(migrazione).toMatch(/REVOKE ALL ON FUNCTION public\.subappalto_lavori_senza_contratto\(uuid, uuid, numeric\) FROM PUBLIC, anon/);
  });

  it("riusa il contratto attivo della ditta su quella commessa, e due clic non ne fanno due", () => {
    expect(migrazione).toMatch(/pg_advisory_xact_lock/);
    expect(migrazione).toMatch(/c\.stato = 'attivo'[\s\S]*IF v_id IS NOT NULL THEN RETURN v_id/);
  });

  it("il contratto creato non ha importo (nessun tetto ai SAL) ed è segnato senza documento", () => {
    expect(migrazione).toMatch(/'Lavori senza contratto scritto',\s*0, 0,/);
    expect(migrazione).toMatch(/senza_documento boolean NOT NULL DEFAULT false/);
  });

  it("la scheda della ditta chiama la funzione e apre subito il SAL sul contratto restituito", () => {
    expect(pagina).toMatch(/rpc\('subappalto_lavori_senza_contratto'/);
    expect(pagina).toMatch(/setContrattoSelId\(contrattoId\)[\s\S]{0,700}setSalDialog\(true\)/);
  });
});
