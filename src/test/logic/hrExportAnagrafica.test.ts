import { beforeEach, expect, it, vi } from "vitest";
import { leggiAnagraficaHrExport } from "@/lib/personale/leggiAnagraficaHrExport";

const api = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), in: vi.fn(), abortSignal: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: api.from } }));
const riga = (id: string, company = "a") => ({
  id, company_id: company, nome: "Mario", cognome: "Rossi",
  codice_fiscale: "CF_TEST", matricola: "010", ccnl: "Edilizia", iban: "vietato", pin_timbratura: "vietato",
});
beforeEach(() => {
  vi.clearAllMocks();
  api.from.mockReturnValue(api);
  api.select.mockReturnValue(api);
  api.eq.mockReturnValue(api);
  api.in.mockReturnValue(api);
  api.abortSignal.mockImplementation(async () => {
    const ids = api.in.mock.calls.at(-1)?.[1] as string[];
    return { data: ids.map(id => riga(id)), error: null };
  });
});

it("legge gli ID selezionati a lotti di 100 e scarta ogni campo estraneo", async () => {
  const ids = Array.from({ length: 201 }, (_, i) => String(i + 1));
  const { signal } = new AbortController();
  const profili = await leggiAnagraficaHrExport("a", ids, "consulente", signal);
  expect(api.from).toHaveBeenCalledTimes(3);
  expect(api.from).toHaveBeenCalledWith("hr_profili");
  expect(api.in.mock.calls.map(([, ids]) => ids.length)).toEqual([100, 100, 1]);
  expect(api.eq).toHaveBeenCalledWith("company_id", "a");
  expect(api.abortSignal).toHaveBeenCalledWith(signal);
  const richiesti = api.select.mock.calls[0][0];
  expect(richiesti).toContain("codice_fiscale");
  expect(richiesti).toContain("ccnl");
  expect(richiesti).not.toMatch(/iban|pin_|password|email/);
  expect(profili.map(p => p.id)).toEqual(ids);
  expect(profili[0]).toMatchObject({ codice_fiscale: "CF_TEST", ccnl: "Edilizia" });
  expect(profili[0]).not.toHaveProperty("iban");
  expect(profili[0]).not.toHaveProperty("pin_timbratura");
});

it("minimizza la proiezione per cantiere anche con una risposta che sovraespone campi", async () => {
  const [profilo] = await leggiAnagraficaHrExport("a", ["1"], "cantiere", new AbortController().signal);
  expect(api.select.mock.calls[0][0]).not.toMatch(/codice_fiscale|matricola|ccnl|contratto/);
  expect(profilo).toMatchObject({ codice_fiscale: null, matricola: null, ccnl: null });
});

it.each([
  { righe: [riga("1", "b")], messaggio: /non corrisponde/ },
  { righe: [riga("2")], messaggio: /non corrisponde/ },
  { righe: [riga("1"), riga("1")], messaggio: /non corrisponde/ },
  { righe: [], messaggio: /Mancano alcune/ },
])("rifiuta un insieme di anagrafiche difforme", async ({ righe, messaggio }) => {
  api.abortSignal.mockResolvedValueOnce({ data: righe, error: null });
  await expect(leggiAnagraficaHrExport("a", ["1"], "anagrafica", new AbortController().signal)).rejects.toThrow(messaggio);
});
