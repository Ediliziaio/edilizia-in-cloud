/**
 * Nel certificato di pagamento la trattenuta segue la percentuale (29/11/2026): prima i due campi
 * erano indipendenti e scrivendo «0,5%» la ritenuta restava 0,00 €.
 */
import { describe, expect, it } from "vitest";
import { conRitenutaRifatta } from "@/lib/orders/salCertificato";

const bozza = {
  lavori_contrattuali: "163200", varianti: "0", ritenuta_pct: "0", ritenuta: "0",
  recupero_anticipazione: "0", altre_detrazioni: "0", acconti_precedenti: "104550", rinviato: "0", nota: "",
};

describe("ritenuta del certificato", () => {
  it("scrivendo la percentuale, la trattenuta si calcola sul lavoro a tutto oggi", () => {
    expect(conRitenutaRifatta(bozza, "ritenuta_pct", "0,5").ritenuta).toBe("816");
    expect(conRitenutaRifatta(bozza, "ritenuta_pct", "5").ritenuta).toBe("8160");
  });

  it("cambiando i lavori o le varianti la trattenuta si rifà con la stessa percentuale", () => {
    const conPct = conRitenutaRifatta(bozza, "ritenuta_pct", "0,5");
    expect(conRitenutaRifatta(conPct, "varianti", "10000").ritenuta).toBe("866");
    expect(conRitenutaRifatta(conPct, "lavori_contrattuali", "100000").ritenuta).toBe("500");
  });

  it("l'importo scritto a mano resta quello, e una percentuale impossibile non tocca niente", () => {
    expect(conRitenutaRifatta(bozza, "ritenuta", "1234,50").ritenuta).toBe("1234,50");
    expect(conRitenutaRifatta(bozza, "ritenuta_pct", "120").ritenuta).toBe("0");
  });
});
