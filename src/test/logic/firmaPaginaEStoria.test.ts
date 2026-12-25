import { describe, expect, it } from "vitest";
import { coloreValido, esitoLink, giorniAllaScadenza, inchiostroSu, messaggioCodice, quantoManca } from "@/lib/fea/paginaFirma";
import { EVENTI_FIRMA, giorniDa, primaChiDeveFirmare, storiaCompatta, testoSollecito } from "@/lib/fea/storiaFirma";
import { erroreEmail, erroreTelefono } from "@/lib/fea/richiediFirmaValidation";
import { readdirSync, readFileSync } from "node:fs";

const adesso = new Date(2026, 11, 25, 23, 30);
const locale = (g: number, ora = 1) => new Date(2026, 11, g, ora).toISOString();

describe("pagina del cliente che firma", () => {
  it("dice quanto manca a giorni di calendario, non a ventiquattr'ore", () => {
    expect(giorniAllaScadenza(locale(26), adesso)).toBe(1);
    expect([0, 1, 5].map(quantoManca)).toEqual(["scade oggi", "scade domani", "mancano 5 giorni"]);
    expect(quantoManca(-1)).toBeNull();
    expect(giorniAllaScadenza("boh")).toBeNull();
  });

  it("ogni errore del link ha la sua spiegazione; «Riprova» solo quando serve", () => {
    expect(esitoLink("Link di firma non trovato o scaduto").tipo).toBe("non_trovato");
    expect(esitoLink("Link di firma scaduto").tipo).toBe("scaduto");
    expect(esitoLink("Questo documento è stato rifiutato e non è più firmabile.").tipo).toBe("rifiutato");
    expect(esitoLink("Controlla la connessione e riprova tra qualche istante.")).toMatchObject({ tipo: "altro", riprova: true });
    expect(esitoLink("Link di firma scaduto").riprova).toBe(false);
  });

  it("il codice sbagliato dice quanti tentativi restano; gli altri messaggi del server restano com'erano", () => {
    expect(messaggioCodice("Codice OTP non corretto", 3)).toContain("3 tentativi");
    expect(messaggioCodice("Codice OTP non corretto", 0)).toContain("nuovo codice");
    expect(messaggioCodice("Errore di prova", undefined)).toBe("Errore di prova");
  });

  it("il testo sul colore dell'azienda si legge sempre", () => {
    expect(coloreValido("rosso")).toBeNull();
    expect(inchiostroSu("#ffffff")).not.toBe(inchiostroSu("#000000"));
  });
});

describe("archivio e dettaglio delle firme", () => {
  it("in cima chi deve ancora firmare, prima chi scade prima; gli altri restano in ordine", () => {
    const riga = (id: string, aperta: boolean, scade: string | null) => ({ id, aperta, expires_at: scade });
    const righe = [riga("a", false, null), riga("b", true, locale(30)), riga("c", false, null), riga("d", true, locale(27)), riga("e", true, null)];
    expect(primaChiDeveFirmare(righe, (r) => r.aperta).map((r) => r.id)).toEqual(["d", "b", "e", "a", "c"]);
  });

  it("conta i giorni di attesa e raggruppa gli eventi ripetuti di fila", () => {
    expect(giorniDa(locale(25, 0), adesso)).toBe(0);
    expect(giorniDa(locale(24, 23), adesso)).toBe(1);
    const e = (id: string, evento: string) => ({ id, evento, created_at: id });
    expect(storiaCompatta([e("1", "link_aperto"), e("2", "link_aperto"), e("3", "otp_inviato"), e("4", "link_aperto")]).map((r) => [r.evento, r.volte, r.created_at]))
      .toEqual([["link_aperto", 2, "2"], ["otp_inviato", 1, "3"], ["link_aperto", 1, "4"]]);
  });

  it("ogni evento ammesso dal registro ha la sua frase", () => {
    const cartella = "supabase/migrations/";
    const vincoli = readdirSync(cartella).sort().map((f) => readFileSync(cartella + f, "utf8")).filter((s) => /fea_audit_log_evento_check/i.test(s) && s.includes("firma_completata"));
    const eventi = [...vincoli.at(-1)!.split(/fea_audit_log_evento_check/i).at(-1)!.split(";")[0].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(eventi.length).toBeGreaterThan(15);
    for (const evento of eventi) expect(EVENTI_FIRMA[evento], evento).toBeTruthy();
  });

  it("il sollecito porta il link dentro", () => {
    const testo = testoSollecito({ nome: "Monica", documento: "PRV-1", link: "https://esempio.test/firma-fea/x", scadenza: locale(27, 12) });
    expect(testo).toContain("https://esempio.test/firma-fea/x");
    expect(testo).toContain("27 dicembre 2026");
  });
});

it("email e telefono sbagliati si dicono prima dell'invio", () => {
  for (const v of ["", "mario@", "mario@casa"]) expect(erroreEmail(v)).toBeTruthy();
  expect(erroreEmail(" mario@casa.it ")).toBeNull();
  for (const v of ["12", "chiamami", "333 12"]) expect(erroreTelefono(v)).toBeTruthy();
  for (const v of ["", "333 123 4567", "+39 333.1234567", "(035) 123456"]) expect(erroreTelefono(v)).toBeNull();
});
