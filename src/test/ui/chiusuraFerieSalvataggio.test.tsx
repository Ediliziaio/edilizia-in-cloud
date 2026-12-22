import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { aggiungiFeste, useRestituisciFerie, useScalaFerie } from "@/hooks/useChiusuraFerie";
import type { RichiestaWithProfilo } from "@/hooks/useRichieste";

const m = vi.hoisted(() => ({ passi: [] as unknown[][], rpc: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "a" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  // Ogni richiamo vale sia come passo della catena sia come risposta finale.
  const catena = (): Record<string, unknown> => new Proxy({}, { get: (_, nome) => nome === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null })
    : (...args: unknown[]) => { if (["insert", "update", "delete", "in"].includes(String(nome))) m.passi.push([nome, ...args]); return catena(); } });
  return { supabase: { from: () => catena(), rpc: (...args: unknown[]) => m.rpc(...args) } };
});
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const scritture = () => m.passi.filter(([n]) => n !== "in").map(([n, v]) => [n, (v as { stato?: string } | undefined)?.stato]);
beforeEach(() => { m.passi = []; m.rpc.mockReset().mockResolvedValue({ data: null, error: null }); });
afterEach(cleanup);

it("scala una persona alla volta, prima mette le feste; se una non passa toglie solo la sua riga e va avanti", async () => {
  m.rpc.mockImplementation((nome: string) => Promise.resolve(nome === "hr_update_richiesta_stato" && m.rpc.mock.calls.filter(([n]) => n === nome).length === 1
    ? { data: null, error: { message: "Saldo ferie insufficiente" } } : { data: null, error: null }));
  const { result } = renderHook(() => useScalaFerie({ dal: "2026-12-24", al: "2027-01-06", nome: "Chiusura natalizia" }), { wrapper });
  const feste = [{ data: "2026-12-25", descrizione: "Natale", ricorrente: true }, { data: "2027-01-01", descrizione: "Capodanno", ricorrente: true }];
  let esito: unknown;
  await act(async () => { esito = await result.current.mutateAsync({ voci: ["uno", "due"], prima: aggiungiFeste(feste) }); });
  expect(esito).toEqual({ riuscite: 1, errori: { uno: expect.stringContaining("insufficiente") } });
  expect(m.rpc.mock.calls.map(([n]) => n)).toEqual(["hr_importa_festivita", "hr_importa_festivita", "hr_update_richiesta_stato", "hr_update_richiesta_stato"]);
  expect(m.rpc.mock.calls[0][1]).toEqual({ p_company: "a", p_anno: 2026, p_festivita: [feste[0]] });
  expect(m.rpc.mock.calls[3][1]).toMatchObject({ p_stato: "approvata", p_note_risposta: "Chiusura aziendale: Chiusura natalizia" });
  expect(scritture()).toEqual([["insert", "annullata"], ["update", "in_attesa"], ["delete", undefined], ["insert", "annullata"], ["update", "in_attesa"]]);
  expect(m.passi).toContainEqual(["in", "stato", ["annullata", "in_attesa"]]);
});

it("se le feste non si possono aggiungere non scala niente a nessuno", async () => {
  m.rpc.mockResolvedValue({ data: null, error: { message: "no" } });
  const { result } = renderHook(() => useScalaFerie({ dal: "2026-12-24", al: "2026-12-31", nome: "X" }), { wrapper });
  await act(async () => { await expect(result.current.mutateAsync({ voci: ["uno"], prima: aggiungiFeste([{ data: "2026-12-25", descrizione: "Natale", ricorrente: true }]) })).rejects.toBeTruthy(); });
  expect(scritture()).toEqual([]);
});

it("togliere la chiusura annulla l'approvazione di ognuno, senza cancellare righe", async () => {
  const { result } = renderHook(() => useRestituisciFerie(), { wrapper });
  await act(async () => { await result.current.mutateAsync({ voci: [{ id: "r1", note_risposta: "Chiusura aziendale: X" }, { id: "r2", note_risposta: "Chiusura aziendale: X" }] as RichiestaWithProfilo[] }); });
  expect(m.rpc.mock.calls.map(([, p]) => [(p as { p_richiesta_id: string }).p_richiesta_id, (p as { p_stato: string }).p_stato])).toEqual([["r1", "revocata"], ["r2", "revocata"]]);
  expect(scritture()).toEqual([]);
});
