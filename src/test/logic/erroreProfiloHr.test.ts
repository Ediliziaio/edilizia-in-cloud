import { describe, it, expect } from "vitest";
import { messaggioErroreProfilo } from "@/lib/hr/erroreProfilo";

describe("messaggioErroreProfilo", () => {
  it("dice qual è il campo doppio quando il client ha già tradotto il messaggio", () => {
    // Forma reale: traduciErrorePostgrest riscrive `message` e lascia l'inglese in `details`.
    const errore = {
      code: "23505",
      message: "Esiste già un elemento con questi dati. Controlla e riprova.",
      details: 'duplicate key value violates unique constraint "idx_hr_profili_badge_id"',
    };
    expect(messaggioErroreProfilo(errore)).toContain("Badge ID");
  });

  it("riconosce il vincolo anche sull'errore grezzo, senza traduzione", () => {
    const errore = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "idx_hr_profili_badge_id"',
    };
    expect(messaggioErroreProfilo(errore)).toContain("Badge ID");
  });

  it("per gli altri errori lascia parlare la traduzione generale", () => {
    const messaggio = messaggioErroreProfilo({ message: "Failed to fetch" });
    expect(messaggio).not.toContain("Badge ID");
    expect(messaggio).toContain("Connessione");
  });

  it("mostra il motivo scritto dal database quando la scheda la può cambiare solo un amministratore", () => {
    const motivo = "Nome, cognome e codice fiscale della tua scheda li cambia un amministratore.";
    expect(messaggioErroreProfilo({ code: "P0001", message: motivo, details: null, hint: null })).toBe(motivo);
  });
});
