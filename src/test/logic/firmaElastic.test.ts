import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { diagnosticaRecord } from "../../../supabase/functions/_shared/diagnosiDnsEmail";
import { firmaDaElastic } from "../../../supabase/functions/_shared/firmaElastic";

const CHIAVE = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A" + "Ab1+/".repeat(70) + "IDAQAB";
const VALORE = `k=rsa;t=s;p=${CHIAVE}`;
const D = "email.azienda.com";

describe("firmaDaElastic", () => {
  it("usa il valore del dominio restituito dal provider", () => {
    expect(firmaDaElastic({ DKIMRecord: { Selector: "api", RecordValue: VALORE, PublicKey: CHIAVE } }, D))
      .toEqual({ host: `api._domainkey.${D}`, value: VALORE });
  });
  it("riunisce i pezzi tra virgolette", () => {
    const spezzato = `"${VALORE.slice(0, 255)}" "${VALORE.slice(255)}"`;
    expect(firmaDaElastic({ DKIMRecord: { RecordValue: spezzato } }, D)?.value).toBe(VALORE);
  });
  it("ricostruisce il valore dalla sola chiave pubblica", () => {
    expect(firmaDaElastic({ DKIMRecord: { Selector: "api._domainkey", PublicKey: CHIAVE } }, D))
      .toEqual({ host: `api._domainkey.${D}`, value: VALORE });
  });
  it("senza una chiave vera non inventa niente", () => {
    for (const r of [null, {}, { DKIMRecord: null }, { DKIMRecord: { RecordValue: "string", PublicKey: "string" } }, { DKIMRecord: { RecordValue: "k=rsa;p=MIIB" } }]) {
      expect(firmaDaElastic(r, D)).toBeNull();
    }
  });
  it("la chiave fissa uguale per tutti non torna nella pagina del dominio", () => {
    for (const f of ["manage-email-domain", "email-platform-setup"]) {
      expect(readFileSync(`supabase/functions/${f}/index.ts`, "utf8")).not.toMatch(/p=MI[A-Za-z0-9+/]{40}/);
    }
  });
});

describe("diagnosi della firma", () => {
  const rec = { type: "TXT", host: `api._domainkey.${D}`, value: VALORE };
  const con = (v: string) => diagnosticaRecord(rec, D, async () => [v]);
  it("spezzata in due va bene, troncata o vecchia no", async () => {
    expect((await con(`"${VALORE.slice(0, 255)}" "${VALORE.slice(255)}"`)).stato).toBe("ok");
    expect((await con(`"${VALORE.slice(0, 255)}"`)).stato).toBe("valore_diverso");
    expect((await con('"k=rsa;t=s;p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCb"')).stato).toBe("valore_diverso");
  });
});
