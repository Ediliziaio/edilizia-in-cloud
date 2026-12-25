import { describe, expect, it } from "vitest";
import type { Collegamento } from "@/lib/agenzia/commerciale";
import { coperturaCliente, riassuntoCopertura } from "@/lib/agenzia/copertura";

const oggi = new Date(2026, 11, 17, 10);
const conto = (x = {}) => ({ id: "act_1", nome: "Conto lead", valuta: "EUR", stato: "1", spesa_30: 500, ultima_spesa: "2026-12-16", aggiornato: "2026-12-17T03:00:00Z", ...x });
const col = (x: Partial<Collegamento> = {}): Collegamento => ({
  company_id: "az1", azienda: "Tetti Rossi", meta: { stato: "connected", salute: "ok", ultimo_ok: "2026-12-17T03:00:00Z" },
  google: { stato: "connected", account: "Tetti", ultimo_ok: "2026-12-16T22:00:00Z", errore: false },
  account: [conto()], account_non_scelti: 0, pagine: [{ nome: "Tetti Rossi", business: null }], moduli: 2, ultimo_lead_meta: "2026-12-16T09:00:00Z", ...x,
});
const riga = (c: Collegamento, metrica: string) => coperturaCliente(c, oggi).find((r) => r.metrica === metrica)!;

describe("copertura dei dati di un cliente", () => {
  it("tutto collegato e letto di recente: disponibile, nessun intervento", () => {
    expect(riga(col(), "Spesa Meta")).toMatchObject({ stato: "disponibile", intervento: null });
    expect(riga(col(), "Spesa e clic Google Ads").stato).toBe("disponibile");
    expect(riga(col(), "Lead dei moduli nel CRM").nota).toContain("2 moduli attivi");
  });

  it("distingue non collegata, autorizzazione scaduta e dati parziali", () => {
    expect(riga(col({ meta: null }), "Spesa Meta")).toMatchObject({ stato: "non_collegata", chi: "Titolare del cliente" });
    expect(riga(col({ meta: { stato: "token_expired", salute: null, ultimo_ok: "2026-10-01T00:00:00Z" } }), "Spesa Meta")).toMatchObject({ stato: "autorizzazione" });
    expect(riga(col({ account: [] }), "Spesa Meta").stato).toBe("parziale");
    expect(riga(col({ account: [conto({ aggiornato: "2026-12-10T03:00:00Z" })] }), "Spesa Meta")).toMatchObject({ stato: "parziale", chi: "Integrazioni" });
    expect(riga(col({ account: [conto({ aggiornato: null })] }), "Spesa Meta").nota).toBe("Nessun dato negli ultimi 30 giorni");
    expect(riga(col({ account: [conto({ stato: "3" })] }), "Spesa Meta").nota).toContain("pagamento non riuscito");
  });

  it("senza moduli attivi i lead di Facebook non entrano nel CRM", () => {
    expect(riga(col({ moduli: 0 }), "Lead dei moduli nel CRM")).toMatchObject({ stato: "parziale", chi: "Agenzia" });
  });

  it("Google: account da scegliere, accesso da rinnovare, lettura vecchia", () => {
    expect(riga(col({ google: { stato: "needs_customer_selection", account: null, ultimo_ok: null, errore: false } }), "Spesa e clic Google Ads")).toMatchObject({ stato: "parziale", chi: "Agenzia" });
    expect(riga(col({ google: { stato: "expired", account: null, ultimo_ok: null, errore: false } }), "Spesa e clic Google Ads").stato).toBe("autorizzazione");
    expect(riga(col({ google: { stato: "connected", account: "T", ultimo_ok: "2026-12-01T00:00:00Z", errore: false } }), "Spesa e clic Google Ads").stato).toBe("parziale");
  });

  it("il riassunto non conta come mancante ciò che non esiste per natura", () => {
    const r = riassuntoCopertura(coperturaCliente(col(), oggi));
    expect(r.totale).toBe(8);
    expect(r.disponibili).toBe(7); // gli ordini restano parziali: arrivano alla campagna solo se collegati
  });
});
