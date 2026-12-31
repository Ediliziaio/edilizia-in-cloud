import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNumeriInserzioni } from "@/hooks/useNumeriInserzioni";
import { campagnaDelContatto, type CampagnaDaContare } from "@/lib/ads/numeriInserzioni";

const db = vi.hoisted(() => ({ invoke: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: db.invoke }, from: db.from } }));

const aziende = [
  { id: "m", piattaforma: "meta", codice: "77", nome: "Bagni", pubblicata: true, inCorso: true },
  { id: "g", piattaforma: "google", codice: "77", nome: "Bagni", pubblicata: true, inCorso: true },
] satisfies CampagnaDaContare[];
const giorno = "2026-01-06";
const da = new Date("2026-01-05T00:00:00"), a = new Date(giorno + "T00:00:00");
const lead = (id: string, codice: string) => ({ id, created_at: giorno + "T12:00:00", google_campaign_id: codice });
const risposta = (cliente: string, valuta = "EUR") => ({ data: {
  cliente, valuta, campagne: [{ codice: "77", nome: "Bagni" }, { codice: "88", nome: "Bagni" }, { codice: "99", nome: "Nessun costo" }],
  giorni: [
    { codice: "77", giorno: "2026-01-05", micros: 10_000_000 },
    { codice: "77", giorno, micros: 15_000_000 },
    { codice: "88", giorno, micros: 5_000_000 },
    { codice: "88", giorno: "2026-01-04", micros: 3_000_000 },
  ],
} });
function monta(campagne: CampagnaDaContare[] = aziende) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(({ azienda, cliente }) => useNumeriInserzioni(azienda, campagne, da, a, {
    cliente, errore: false, inAttesa: false, riprova: vi.fn(),
  }), { initialProps: { azienda: "A", cliente: "1" },
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
}
let extra: unknown[];
beforeEach(() => {
  extra = [];
  db.invoke.mockReset().mockImplementation((_fn, { body }) => {
    const { data } = risposta("1");
    return { data: { ...data, da: body.date_start, a: body.date_end } };
  });
  db.from.mockReset().mockImplementation((tabella: string) => {
    const dati: Record<string, unknown[]> = {
      marketing_contacts: [...extra, lead("a", "77"), lead("a", "77"), lead("b", "88"), lead("c", "88"),
        { id: "d", created_at: giorno + "T11:00:00", meta_campaign_id: "77" }],
      meta_insights_cache: [{ campaign_id: "m", date_start: giorno, spend_cents: 5000 }],
      campaign_costs: [{ campaign_name: "Bagni", date: giorno, source: "google_ads", spend_amount: 900 }],
    };
    return { select() { return this; }, eq() { return this; }, gte() { return this; }, lte() { return this; },
      is() { return this; }, lt() { return this; }, order() { return this; }, range: () => ({ data: dati[tabella] ?? [] }) };
  });
});

describe("Spesa Google Ads nel riepilogo azienda", () => {
  it("riconcilia il conto con campagne omonime, esterne, giorni senza costi e contatti distinti", async () => {
    const { result } = monta();
    await waitFor(() => expect(result.current.inAttesa).toBe(false));
    expect(db.invoke).toHaveBeenCalledWith("google-ads-sync-campaigns", { body: expect.objectContaining({ action: "spesa", company_id: "A" }) });
    expect(db.from).not.toHaveBeenCalledWith("google_ads_stats");
    expect(result.current.riepilogoGoogle).toEqual({ spesaCent: 3000, contatti: 3, costoCent: 1000 });
    expect(result.current.totale).toMatchObject({ spesaCent: 8000, contatti: 4, costoCent: 2000 });
    expect(result.current.perCampagna.get("g")).toMatchObject({ costoCent: 2500, contatti: 1 });
    expect(result.current.perCampagna.get("google:88")).toMatchObject({ costoCent: 250, spesaPrimaCent: 300 });
    expect(result.current.perCampagna.get("google:99")).toMatchObject({ spesaCent: 0, costoCent: null });
    expect(result.current.perCampagna.get("m")?.costoCent).toBe(5000);
  });
  it("conta i clic confermati senza codice una sola volta nel conto, anche con segnali Meta", async () => {
    const base = { source: "Google Ads", created_at: giorno + "T12:00:00" };
    const primo = { ...base, id: "p", gclid: "clic" };
    extra = [primo, primo, { ...base, id: "q", wbraid: "clic", meta_campaign_id: "77" },
      { ...base, id: "r", gbraid: "clic", attr_source: "facebook", source_campaign_id: "77" },
      { ...base, id: "s", gclid: " " }, { ...base, id: "t", gclid: "clic", google_campaign_id: "altro" },
      { ...base, id: "u", gclid: "clic", created_at: "2026-01-04T12:00:00" }];
    const { result } = monta();
    await waitFor(() => expect(result.current.inAttesa).toBe(false));
    expect(result.current.googleSenzaCampagna).toBe(3);
    expect(result.current.contattiNonAbbinati).toBe(2);
    expect(result.current.riepilogoGoogle).toEqual({ spesaCent: 3000, contatti: 6, costoCent: 500 });
    expect(result.current.totale).toMatchObject({ contatti: 7, costoCent: 1143, contattiPrima: 1 });
    expect(result.current.perCampagna.get("m")?.contatti).toBe(1);
    expect(result.current.perCampagna.get("g")?.contatti).toBe(1);
  });
  it("al cambio azienda non accetta la risposta del conto precedente", async () => {
    const { result, rerender } = monta();
    await waitFor(() => expect(result.current.totale.costoCent).toBe(2000));
    rerender({ azienda: "B", cliente: "2" });
    expect(result.current.totale.costoCent).toBeNull();
    await waitFor(() => expect(result.current.erroreGoogle).toBe(true));
    expect(result.current.totale.spesaCent).toBeNull();
    expect(result.current.riepilogoGoogle).toBeNull();
  });
  it("non somma dollari ed euro", async () => {
    db.invoke.mockImplementation((_fn, { body }) => ({ data: { ...risposta("1", "USD").data, da: body.date_start, a: body.date_end } }));
    const { result } = monta();
    await waitFor(() => expect(result.current.valutaNonEuro).toBe("USD"));
    expect(result.current.totale.costoCent).toBeNull();
    expect(result.current.spesaDelMeseCent).toBeNull();
  });
  it("un guasto Google lascia leggibile Meta senza presentare un totale parziale", async () => {
    db.invoke.mockResolvedValue({ error: new Error("offline") });
    const { result } = monta();
    await waitFor(() => expect(result.current.inAttesa).toBe(false));
    expect(result.current.perCampagna.get("m")?.spesaCent).toBe(5000);
    expect(result.current.totale.spesaCent).toBeNull();
    expect(result.current.totale.costoCent).toBeNull();
  });
  it("non attribuisce codici sconosciuti o conflittuali per somiglianza del nome", () => {
    expect(campagnaDelContatto({ ...lead("a", "123"), attr_campaign: "Bagni" }, aziende)).toBeNull();
    expect(campagnaDelContatto({ ...lead("b", "77"), meta_campaign_id: "77" }, aziende)).toBeNull();
  });
});
