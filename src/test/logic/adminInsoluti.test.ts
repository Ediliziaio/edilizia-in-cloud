import { describe, expect, it } from "vitest";
import { fasciaImporto, formatInsolutiEuro, giornoSospensione, nomeSollecito, paymentStatusLabel, paymentFailureLabel, plannedRecoveryAction } from "@/lib/adminInsoluti";
describe("Importi e stati insoluti", () => {
  it("preserva i centesimi e distingue un importo mancante da zero", () => {
    expect(formatInsolutiEuro(12749)).toContain("127,49");
    expect(formatInsolutiEuro(0)).toContain("0,00");
    expect(formatInsolutiEuro(null)).toBe("Non disponibile");
  });
  it("descrive stato e causa senza perdere il motivo specifico", () => {
    expect(paymentStatusLabel("past_due")).toBe("Pagamento in ritardo");
    expect(paymentFailureLabel("insufficient_funds | card_declined | Your card has insufficient funds.")).toBe("Fondi insufficienti sulla carta");
    expect(paymentStatusLabel("nuovo_stato")).toBe("Stato da verificare");
  });
  it("presenta la sospensione come prevista e gestisce azioni assenti", () => {
    expect(plannedRecoveryAction("sospensione automatica alla prossima notte")).toBe("Sospensione prevista dalle regole di recupero");
    expect(plannedRecoveryAction(null)).toBe("Azione da verificare");
  });
  it("raggruppa per importo in euro, non in centesimi", () => {
    expect(fasciaImporto(12700)).toBe("Da 100 a 500 €");
    expect(fasciaImporto(500)).toBe("Sotto i 100 €");
    expect(fasciaImporto(54700)).toBe("Da 500 € in su");
    expect(fasciaImporto(null)).toBe("Importo non disponibile");
  });
  it("dice quando scatta la sospensione e che email è partita", () => {
    expect(giornoSospensione("2026-12-20T09:00:00")?.toDateString()).toBe(new Date(2027, 0, 3).toDateString());
    expect(giornoSospensione(null)).toBeNull();
    expect(nomeSollecito("dunning_day7")).toBe("Ultimo avviso");
    expect(nomeSollecito("dunning_admin_escalation_w2")).toBe("Avviso a te");
    expect(nomeSollecito("boh")).toBe("Altra email");
  });
});
