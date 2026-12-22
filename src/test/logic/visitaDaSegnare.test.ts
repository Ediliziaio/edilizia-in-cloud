import { beforeEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const { righe, rpc, toast } = vi.hoisted(() => {
  const t = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { righe: { data: [] as unknown[] }, rpc: vi.fn(), toast: t };
});
vi.mock("sonner", () => ({ toast }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not"]) q[m] = () => q;
  q.in = async () => ({ data: righe.data, error: null as null });
  return { supabase: { from: () => q, rpc } };
});
import { giornoDellaVisita, proponiVisitaFatta } from "@/lib/manutenzione/visitaDaSegnare";

const piano = (altro = {}) => ({ id: "p1", impianto_id: "i1", ultima_esecuzione: null as null, attivo: true, ...altro });
const chiama = () => proponiVisitaFatta({ companyId: "c1", ids: ["t1"], t: (s) => s, queryClient: new QueryClient() });

beforeEach(() => { vi.clearAllMocks(); rpc.mockResolvedValue({ error: null }); });

it("un intervento senza ricorrenza, o già segnato, non chiede niente", async () => {
  righe.data = [];
  await chiama();
  righe.data = [{ id: "t1", created_at: "2026-12-01T08:00:00Z", piano: piano({ ultima_esecuzione: "2026-12-10" }) }];
  await chiama();
  expect(toast).not.toHaveBeenCalled();
});

it("chiede, e segna solo quando si tocca il pulsante", async () => {
  righe.data = [{ id: "t1", created_at: "2026-12-01T08:00:00Z", piano: piano({ ultima_esecuzione: "2026-06-10" }) }];
  await chiama();
  expect(rpc).not.toHaveBeenCalled();
  toast.mock.calls[0][1].action.onClick();
  await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(rpc).toHaveBeenCalledWith("manutenzione_registra_esecuzione",
    expect.objectContaining({ p_piano_id: "p1", p_impianto_id: "i1", p_operazione: "t1", p_esito: "ok" }));
});

it("conta il giorno in cui si è andati, non quello in cui si chiude", () => {
  const adesso = new Date().toISOString();
  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const visita = (prevista: string | null, effettiva: string | null) => giornoDellaVisita({ data_intervento_prevista: prevista, data_intervento_effettiva: effettiva });
  expect(visita("2026-01-03T09:00:00Z", adesso)).toBe("2026-01-03");
  expect(visita("2026-01-03T09:00:00Z", "2026-01-04T23:30:00Z")).toBe("2026-01-05");
  expect(visita("2099-01-03T09:00:00Z", adesso)).toBe(oggi);
  expect(visita(null, null)).toBe(oggi);
});

it("se il salvataggio non riesce lo dice", async () => {
  rpc.mockResolvedValue({ error: { message: "no" } });
  righe.data = [{ id: "t1", created_at: "2026-12-01T08:00:00Z", piano: piano() }];
  await chiama();
  toast.mock.calls[0][1].action.onClick();
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(toast.success).not.toHaveBeenCalled();
});
