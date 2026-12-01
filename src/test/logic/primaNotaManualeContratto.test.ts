import { afterEach, expect, it, vi } from "vitest";
import { leggiEsitoRegistrazioneManuale } from "@/lib/primaNota/possibiliDuplicati";
import { conservaRichiesta, leggiRichiestaInSospeso, pulisciAltriAttori, validaRichiesta } from "@/lib/primaNota/richiestaManualeInSospeso";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });
const richiesta = { companyId: "company", id: "ea6eb1a6-e025-4b9e-97eb-ff0ba58ec92e", dati: {
  direction: "uscita" as const, amount: 40, entry_date: "2026-12-01", category: "altro", description: "Dati sintetici",
  attachment_url: "prima-nota-attachments/company/prova.pdf", attachment_name: "prova.pdf",
}, impronta: "hash", conferma: false };
const candidato = { id: "pn1", description: "Riga", amount: 40, entry_date: "2026-12-01", is_auto: true,
  auto_source: "bank_alignment", bank_transaction_id: "tx1", updated_at: "2026-12-01T10:00:00Z", versione_hash: "hash-riga" };
it("valida anteprima e versione della riga senza fidarsi di JSON incompleto", () => {
  expect(leggiEsitoRegistrazioneManuale({ esito: "anteprima", candidati: [candidato], impronta: "hash", replayed: false }))
    .toMatchObject({ candidati: [{ versione_hash: "hash-riga" }] });
});
it.each([
  { esito: "creata" }, { esito: "gia_registrata", id: "pn", invoice_id: null, replayed: "true" },
  { esito: "anteprima", candidati: [{ ...candidato, versione_hash: null }], impronta: "hash", replayed: false },
  { esito: "da_verificare", candidati: [candidato, candidato], impronta: "hash", replayed: false },
  { esito: "anteprima", candidati: Array.from({ length: 51 }, (_, n) => ({ ...candidato, id: String(n) })), impronta: "hash", replayed: false },
])("rifiuta il contratto malformato senza dichiarare fallita la scrittura", value => {
  expect(() => leggiEsitoRegistrazioneManuale(value)).toThrow();
});
it("conserva solo il DTO e il path allegato, senza File/blob o credenziali extra", () => {
  const pulita = validaRichiesta({ ...richiesta, token: "non-conservare", dati: { ...richiesta.dati, file: { type: "File" }, secret: "non-conservare" } }, "company");
  conservaRichiesta("attore", pulita);
  expect(leggiRichiestaInSospeso("attore", "company")?.richiesta).toEqual(richiesta);
  const raw = sessionStorage.getItem(Object.keys(sessionStorage)[0])!;
  expect(raw).not.toContain("non-conservare"); expect(raw).not.toContain('"file"');
});
it("non sovrascrive una richiesta incerta con un nuovo UUID o un importo modificato", () => {
  conservaRichiesta("attore", richiesta);
  expect(() => conservaRichiesta("attore", { ...richiesta, id: crypto.randomUUID() })).toThrow();
  expect(() => conservaRichiesta("attore", { ...richiesta, dati: { ...richiesta.dati, amount: 41 } })).toThrow();
  expect(leggiRichiestaInSospeso("attore", "company")?.richiesta).toEqual(richiesta);
});
it("il record di altra azienda corrotto non blocca la lettura del proprio scope", () => {
  conservaRichiesta("attore", { ...richiesta, companyId: "altra" });
  sessionStorage.setItem(Object.keys(sessionStorage)[0], "corrotto");
  expect(leggiRichiestaInSospeso("attore", "company")).toBeNull();
  expect(() => leggiRichiestaInSospeso("attore", "altra")).toThrow();
});
it("logout/cambio attore elimina le richieste precedenti senza cancellare quelle dell’attore corrente", () => {
  conservaRichiesta("primo", richiesta); conservaRichiesta("secondo", richiesta);
  pulisciAltriAttori("secondo");
  expect(leggiRichiestaInSospeso("primo", "company")).toBeNull();
  expect(leggiRichiestaInSospeso("secondo", "company")).not.toBeNull();
  pulisciAltriAttori(null); expect(sessionStorage.length).toBe(0);
});
