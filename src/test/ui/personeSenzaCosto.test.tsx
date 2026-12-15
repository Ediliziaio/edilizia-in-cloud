import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersoneSenzaCosto } from "@/components/hr/PersoneSenzaCosto";
import type { PersonaSenzaCosto } from "@/hooks/useOperai";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), errore: vi.fn(), ok: vi.fn(),
  p: { canViewPersone: true, canViewCosts: true, canEditPersone: true, solaLettura: false, isLoading: false },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => mocks.p }));
vi.mock("sonner", () => ({ toast: { error: mocks.errore, success: mocks.ok } }));

const PERSONE: PersonaSenzaCosto[] = [
  { profilo_id: "h1", nome: "Anna", cognome: "Bianchi", mansione: "Muratore", stipendio_lordo: null, ore_mese: null },
  { profilo_id: "h2", nome: "Luca", cognome: "Verdi", mansione: null, stipendio_lordo: 1800, ore_mese: null },
];
let elenco = [...PERSONE];
const salvataggi: unknown[] = [];

const monta = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PersoneSenzaCosto /></QueryClientProvider>,
);
const apri = async () => fireEvent.click(await screen.findByRole("button", { name: /persone senza costo orario/ }));
const scrivi = (etichetta: string, valore: string) => fireEvent.change(screen.getByLabelText(etichetta), { target: { value: valore } });

beforeEach(() => {
  elenco = [...PERSONE];
  salvataggi.length = 0;
  mocks.errore.mockClear();
  mocks.p = { canViewPersone: true, canViewCosts: true, canEditPersone: true, solaLettura: false, isLoading: false };
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "x" }, error: null as unknown }) }) }) }) });
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation(async (fn: string, args: { p_profilo_id?: string; p_dati?: Record<string, string> }) => {
    if (fn === "personale_senza_costo") return { data: elenco, error: null };
    if (fn === "personale_salva_costo") {
      salvataggi.push(args);
      elenco = elenco.filter((p) => p.profilo_id !== args.p_profilo_id);
      return { data: null as unknown, error: null as unknown };
    }
    const d = (salvataggi.at(-1) as { p_dati: Record<string, string> }).p_dati;
    const num = (k: string) => (d[k] ? Number(d[k].replace(",", ".")) : null);
    return { data: { ha_scheda_costo: true, costo_orario: 1, costo_orario_scritto: num("costo_orario"), stipendio_lordo: num("stipendio_lordo"), ore_mese: num("ore_mese"), contributi_percento: null }, error: null };
  });
});
afterEach(cleanup);

describe("Personale: persone senza costo orario", () => {
  it.each(["canViewCosts", "canViewPersone"] as const)("senza %s non legge e non avvisa", async (permesso) => {
    mocks.p = { ...mocks.p, [permesso]: false };
    monta();
    await Promise.resolve();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("se non manca a nessuno non mostra niente", async () => {
    elenco = [];
    monta();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("salva lordo e ore con la RPC della scheda, toglie la riga e passa alla successiva", async () => {
    monta(); await apri();
    scrivi("Lordo al mese (€) — Bianchi Anna", "2.100");
    scrivi("Ore al mese — Bianchi Anna", "173");
    screen.getByLabelText("Ore al mese — Bianchi Anna").focus();
    fireEvent.click(screen.getByRole("button", { name: "Salva il costo di Bianchi Anna" }));
    await waitFor(() => expect(screen.queryByLabelText("Ore al mese — Bianchi Anna")).toBeNull());
    expect(salvataggi).toEqual([{ p_profilo_id: "h1", p_dati: { stipendio_lordo: "2100", ore_mese: "173" } }]);
    expect(screen.getByRole("button", { name: /1 persona senza costo orario/, hidden: true })).toBeTruthy();
  });

  it("col lordo già scritto basta aggiungere le ore: si manda solo il campo cambiato", async () => {
    monta(); await apri();
    scrivi("Ore al mese — Verdi Luca", "160");
    fireEvent.click(screen.getByRole("button", { name: "Salva il costo di Verdi Luca" }));
    await waitFor(() => expect(salvataggi).toEqual([{ p_profilo_id: "h2", p_dati: { ore_mese: "160" } }]));
  });

  it.each([
    ["solo il lordo", "Lordo al mese (€)", "2000", "Scrivi lordo e ore, oppure il costo orario."],
    ["costo a zero", "Costo orario (€)", "0", "Scrivi lordo e ore, oppure il costo orario."],
    ["un testo", "Costo orario (€)", "venti", "Inserisci valori numerici validi e non negativi."],
    ["ore non intere", "Ore al mese", "160,5", "Le ore mensili devono essere intere, tra 1 e 744 (come il campo del database)."],
  ])("%s non si salva e dice perché", async (_caso, campo, valore, messaggio) => {
    monta(); await apri();
    scrivi(`${campo} — Bianchi Anna`, valore);
    fireEvent.click(screen.getByRole("button", { name: "Salva il costo di Bianchi Anna" }));
    expect(mocks.errore).toHaveBeenCalledWith(messaggio);
    expect(salvataggi).toEqual([]);
  });

  it("la data passata viaggia come decorrenza", async () => {
    monta(); await apri();
    const dal = screen.getByLabelText("Vale dal") as HTMLInputElement;
    const ieri = new Date(`${dal.value}T12:00:00Z`); ieri.setUTCDate(ieri.getUTCDate() - 1);
    fireEvent.change(dal, { target: { value: ieri.toISOString().slice(0, 10) } });
    scrivi("Costo orario (€) — Bianchi Anna", "24,50");
    fireEvent.click(screen.getByRole("button", { name: "Salva il costo di Bianchi Anna" }));
    await waitFor(() => expect(salvataggi).toEqual([{ p_profilo_id: "h1", p_dati: { costo_orario: "24,5", decorrenza: ieri.toISOString().slice(0, 10) } }]));
  });

  it("chi non può modificare vede l'elenco ma non scrive", async () => {
    mocks.p = { ...mocks.p, canEditPersone: false };
    monta(); await apri();
    expect((screen.getByLabelText("Ore al mese — Bianchi Anna") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByLabelText("Vale dal")).toBeNull();
  });
});

describe("migrazione personale_senza_costo", () => {
  const sql = readFileSync("supabase/migrations/20291214223000_personale_senza_costo.sql", "utf8");
  it("usa la definizione di costo del database e chiede Personale e Costi", () => {
    expect(sql).toContain("private.costo_orario_da_scheda(e)");
    expect(sql).toContain("public.puo_vedere_persone(p_company_id)");
    expect(sql).toContain("->>'personal')::boolean is not true");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.personale_senza_costo(uuid) FROM PUBLIC, anon;");
  });
});
