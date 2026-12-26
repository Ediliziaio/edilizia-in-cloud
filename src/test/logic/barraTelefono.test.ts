/** La barra in basso del telefono: cinque posti fissi, mai una voce che la persona non può aprire. */
import { describe, expect, it } from "vitest";
import { creazioni, postoAcceso, sezioniBarra } from "@/lib/navigazione/barraTelefono";

const tutte = new Set(["/azienda/ordini", "/azienda/ordini?tab=programmazione", "/azienda/marketing/opportunita", "/azienda/clienti", "/azienda/magazzino", "/azienda/documenti", "/azienda/email", "/azienda/chat", "/azienda/prima-nota", "/azienda/tesoreria"]);
const id = (x: { id: string }[]) => x.map((v) => v.id);

describe("barra in basso del telefono", () => {
  it("titolare: commesse e programma; Silvio non c'è", () => {
    expect(id(sezioniBarra({ isAdmin: true, canEditOrders: true }, tutte))).toEqual(["commesse", "programma"]);
    expect(id(creazioni({ isAdmin: true, canEditOrders: true, canEditWarehouse: true, canEditCustomers: true }, tutte))).toEqual(["programma", "rapportino", "arrivo", "attivita", "commessa", "cliente"]);
  });
  it("commerciale: trattative e il suo calendario, senza creare lavori", () => {
    const p = { canViewMarketingOpportunities: true, canViewMarketingAppointments: true, canEditCustomers: true };
    expect(id(sezioniBarra(p, tutte))).toEqual(["opportunita", "calendario"]);
    expect(id(creazioni(p, tutte))).toEqual(["attivita", "cliente"]);
  });
  it("una sezione che non si può aprire lascia il posto alla successiva", () => {
    expect(id(sezioniBarra({ canEditOrders: true }, new Set(["/azienda/magazzino", "/azienda/chat"])))).toEqual(["magazzino", "chat"]);
    expect(sezioniBarra({}, new Set())).toEqual([]);
  });
  it("sola lettura, permessi in arrivo o non letti: niente «+»", () => {
    for (const p of [{ solaLettura: true }, { isLoading: true }, { loadError: new Error("rete") }] as Parameters<typeof creazioni>[0][]) expect(creazioni({ isAdmin: true, canEditOrders: true, ...p }, tutte)).toEqual([]);
  });
  it("«Programma» si accende al posto di «Commesse», e la commessa aperta accende «Commesse»", () => {
    const voci = sezioniBarra({ isAdmin: true, canEditOrders: true }, tutte);
    expect(postoAcceso(voci, "/azienda/ordini", "?tab=programmazione&giorno=2026-12-28")).toBe(1);
    expect(postoAcceso(voci, "/azienda/ordini", "?tab=rapportini")).toBe(0);
    expect(postoAcceso(voci, "/azienda/ordini/abc", "")).toBe(0);
    expect(postoAcceso(voci, "/azienda/ordinazioni", "")).toBe(-1);
  });
});
