import { describe, expect, it } from "vitest";
import { modifichePiano, type DatiPiano } from "@/lib/modifichePiano";

const base: DatiPiano = {
  name: "Pro", description: "", slug: "pro", price_monthly: 247, price_yearly: 2470, max_orders: -1, max_users: 10, max_storage_mb: 10240, trial_days: 31,
  features: [], included_modules: ["ordini"], is_active: true, is_full_plan: true, position: 2, stripe_product_id: "", stripe_price_monthly_id: "", stripe_price_yearly_id: "",
};
const con = (x: Partial<DatiPiano>, aziende: number | null = 4) => modifichePiano(base, { ...base, ...x }, { aziende, nomeModulo: (m) => m });

describe("Cosa cambia salvando un piano", () => {
  it("senza modifiche non c'è niente da confermare", () => expect(con({})).toEqual([]));
  it("il prezzo non tocca chi paga già con Stripe, e lo dice", () => {
    const [g] = con({ price_monthly: 297 });
    expect(g.id).toBe("prezzo");
    expect(g.voci[0].prima).toContain("247,00"); expect(g.voci[0].dopo).toContain("297,00");
    expect(g.nota).toContain("continua col prezzo del suo abbonamento");
    expect(g.nota).toContain("Chi si abbona da adesso paga il prezzo nuovo");
  });
  it("con un prezzo collegato a Stripe avvisa che anche i nuovi pagano quello", () => {
    const collegato = { ...base, stripe_price_monthly_id: "price_1" };
    const [g] = modifichePiano(collegato, { ...collegato, price_monthly: 297 }, { aziende: 4, nomeModulo: (m) => m });
    expect(g.nota).toContain("aggiornalo anche lì");
  });
  it("limiti e moduli valgono subito e segna ciò che si toglie", () => {
    const [g] = con({ max_orders: 50, max_users: -1, included_modules: ["magazzino"] });
    expect(g.nota).toBe("Vale da subito per le 4 aziende che hanno questo piano.");
    expect(g.voci.filter((v) => v.toglie).map((v) => v.nome)).toEqual(["Ordini", "Modulo ordini"]);
  });
  it("se il numero di aziende non è stato letto non dice zero", () => expect(con({ max_users: 5 }, null)[0].nota).toContain("tutte le aziende"));
  it("la prova riguarda solo chi arriva", () => expect(con({ trial_days: 14 })[0].id).toBe("nuovi"));
});
