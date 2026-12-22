/** I prezzi dei piani sono IVA esclusa: chi crea un abbonamento deve passare l'aliquota a Stripe. */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { aliquotaGiusta, aliquotaIvaPiani } from "../../../supabase/functions/_shared/ivaAbbonamento";

const a = (x = {}) => ({ id: "txr_ok", active: true, inclusive: false, percentage: 22, country: "IT", ...x });
const risposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

describe("IVA sui piani", () => {
  it("riconosce solo il 22% italiano, attivo e da aggiungere al prezzo", () => {
    expect(aliquotaGiusta([a({ inclusive: true }), a({ active: false }), a({ percentage: 10 }), a({ country: "DE" }), a()])?.id).toBe("txr_ok");
    expect(aliquotaGiusta([a({ inclusive: true })])).toBeNull();
  });
  it("se c'è già non ne crea un'altra", async () => {
    const f = vi.fn().mockResolvedValue(risposta({ data: [a()] }));
    expect(await aliquotaIvaPiani("sk", f)).toBe("txr_ok");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("se manca la crea, al 22% e non compresa nel prezzo", async () => {
    const f = vi.fn().mockResolvedValueOnce(risposta({ data: [] })).mockResolvedValueOnce(risposta({ id: "txr_nuova" }));
    expect(await aliquotaIvaPiani("sk", f)).toBe("txr_nuova");
    const corpo = f.mock.calls[1][1].body as URLSearchParams;
    expect([corpo.get("percentage"), corpo.get("inclusive"), corpo.get("country")]).toEqual(["22", "false", "IT"]);
  });
  it("se Stripe non risponde si ferma, invece di vendere senza IVA", async () => {
    await expect(aliquotaIvaPiani("sk", vi.fn().mockResolvedValue(risposta({ error: { message: "no" } }, 500)))).rejects.toThrow("non leggibile");
  });
  it.each(["create-checkout-session", "public-checkout"])("%s passa l'aliquota all'abbonamento del piano", (nome) => {
    const codice = readFileSync(`supabase/functions/${nome}/index.ts`, "utf8");
    expect(codice).toContain('"subscription_data[default_tax_rates][0]"');
    expect(codice).toContain("await aliquotaIvaPiani(stripeSecretKey)");
  });
});
