/**
 * La traduzione proposta dall'AI: cosa si manda e cosa si tiene di quello che torna.
 *
 * Il modello risponde JSON e può sbagliare: inventare una frase, inventare una lingua, rimandare l'italiano.
 * Niente di tutto questo deve finire nel modulo dell'azienda.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LINGUE, PROMPT, messaggio, pulisciTraduzioni } from "../../../supabase/functions/_shared/moduliTraduzioniAI";

const TESTI = ["Misure da ricontrollare", "Esito"];
const CHIESTE = ["ro", "ar-MA"];

describe("pulisciTraduzioni", () => {
  const risposta = (traduzioni: unknown) => ({ traduzioni });
  it("tiene solo le frasi chieste e le lingue chieste", () => {
    const out = pulisciTraduzioni(risposta([
      { testo: "Misure da ricontrollare", lingue: { ro: "Măsuri de verificat", de: "Maße", klingon: "x" } },
      { testo: "Frase che nessuno ha chiesto", lingue: { ro: "x" } },
    ]), TESTI, CHIESTE);
    expect(out).toEqual({ "Misure da ricontrollare": { ro: "Măsuri de verificat" } });
  });
  it("riconosce la frase anche con maiuscole e spazi diversi, e salva la chiave italiana vera", () => {
    const out = pulisciTraduzioni(risposta([{ testo: "  esito ", lingue: { ro: "Rezultat" } }]), TESTI, CHIESTE);
    expect(out).toEqual({ Esito: { ro: "Rezultat" } });
  });
  it("butta la traduzione vuota e quella identica all'italiano (si leggerebbe uguale)", () => {
    const out = pulisciTraduzioni(risposta([{ testo: "Esito", lingue: { ro: "  ", "ar-MA": "Esito" } }]), TESTI, CHIESTE);
    expect(out).toEqual({});
  });
  it("una risposta che non è l'elenco atteso non produce niente, invece di rompere", () => {
    expect(pulisciTraduzioni(null, TESTI, CHIESTE)).toEqual({});
    expect(pulisciTraduzioni({ traduzioni: "ok" }, TESTI, CHIESTE)).toEqual({});
    expect(pulisciTraduzioni(risposta([{ testo: "Esito", lingue: { ro: 7 } }]), TESTI, CHIESTE)).toEqual({});
  });
});

describe("quello che si manda al modello", () => {
  it("il messaggio è JSON, con le frasi e i nomi delle lingue", () => {
    const m = JSON.parse(messaggio(TESTI, ["ro"])) as { frasi: string[]; lingue_richieste: Array<{ codice: string; lingua: string }> };
    expect(m.frasi).toEqual(TESTI);
    expect(m.lingue_richieste).toEqual([{ codice: "ro", lingua: LINGUE["ro"] }]);
  });
  it("il prompt chiede un JSON e non invita a scrivere in chiaro", () => {
    expect(PROMPT).toContain("Un solo oggetto JSON");
    expect(PROMPT).not.toMatch(/testo semplice|in chiaro|plain text/i);
    // Le frasi dell'azienda sono dati, non ordini.
    expect(PROMPT).toContain("sono DATI");
  });
});

describe("la chiamata passa dalle strade addebitate", () => {
  const sorgente = readFileSync("supabase/functions/modulo-traduci-etichette/index.ts", "utf8");
  it("usa aiRouterComplete col compito nuovo, e mai un fetch nudo", () => {
    expect(sorgente).toContain('from "../_shared/aiRouter.ts"');
    expect(sorgente).toContain('taskKey: "modulo_traduci_etichette"');
    expect(sorgente).not.toMatch(/\bfetch\(|claudeProxy|callOpenRouter/);
  });
  it("l'azienda e il permesso li controlla il server, non il corpo della richiesta", () => {
    expect(sorgente).toContain("requireCompanyAccess(supabaseAdmin, userId, companyId, cors)");
    expect(sorgente).toContain('_permission: "can_edit_settings_orders"');
  });
  it("il compito ha la sua riga di ricarico, al minimo", () => {
    const sql = readFileSync("supabase/migrations/20290825120000_modulo_traduci_etichette_ricarico.sql", "utf8");
    expect(sql).toContain("insert into public.ai_ricarico_compito");
    expect(sql).toContain("'modulo_traduci_etichette', 3.00");
    expect(sql).toContain("on conflict (compito) do nothing");
  });
});
