import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreaCommessaVeloce } from "@/hooks/useCreaCommessaVeloce";
import type { DatiCommessaVeloce } from "@/lib/orders/commessaVeloce";
import {
  creaLavoroRapido,
  LavoroRapidoRifiutato,
} from "@/lib/orders/lavoroRapido";
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  invoke: vi.fn(),
  invalidateQueries: vi.fn(),
  access: { create: true, read: true, scoped: false },
  permissions: { canEditOrders: true, canEditCustomers: false },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: m.rpc, from: m.from, functions: { invoke: m.invoke } },
}));
vi.mock("@/hooks/useOrderAuthorization", () => ({
  useOrderAuthorization: () => m.access,
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => m.permissions,
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => "a0000000-0000-4000-8000-000000000001",
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "10000000-0000-4000-8000-000000000002" } }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: m.invalidateQueries }),
}));
vi.mock("@/hooks/useCompanyCustomers", () => ({
  companyCustomersKeys: {
    byCompany: (id: string) => ["company-customers", id],
  },
}));
vi.mock("@/hooks/useProgrammazioneGiornata", () => ({
  SELECT_COMMESSA: "id",
  commessaDaRiga: (row: { id: string }) => row,
}));
const A = "a0000000-0000-4000-8000-000000000001",
  O = "ff210000-0000-4000-8000-000000000001",
  C = "10000000-0000-4000-8000-000000000003";
const draft = (): DatiCommessaVeloce => ({
  clienteId: C,
  clienteNuovo: null,
  descrizione: "Intervento",
  indirizzo: "Via sintetica 1",
  dal: "2026-12-05",
  al: null,
});
const response = (data: unknown, error: unknown = null) =>
  m.rpc.mockImplementation(() =>
    Object.assign(Promise.resolve({ data, error }), {
      abortSignal: () => Promise.resolve({ data, error }),
    }),
  );
beforeEach(() => {
  vi.clearAllMocks();
  m.access = { create: true, read: true, scoped: false };
  m.permissions = { canEditOrders: true, canEditCustomers: false };
  m.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        maybeSingle: async (): Promise<{ data: null; error: null }> => ({
          data: null,
          error: null,
        }),
      }),
    }),
  });
  response({ id: O, success: true });
});
describe("quick order entrypoints and preserved authority", () => {
  it("rejects before creating any customer when order creation is denied", async () => {
    m.access.create = false;
    const { result } = renderHook(() => useCreaCommessaVeloce());
    await act(async () => {
      expect(
        await result.current.crea({
          ...draft(),
          clienteId: null,
          clienteNuovo: "Nuovo cliente",
        }),
      ).toBeNull();
    });
    expect(m.invoke).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(result.current.errore).toMatch(/permesso/);
  });
  it("keeps new-customer authority separate from a positive order grant", async () => {
    m.access.scoped = true;
    m.permissions.canEditOrders = false;
    const { result } = renderHook(() => useCreaCommessaVeloce());
    await act(async () => {
      expect(
        await result.current.crea({
          ...draft(),
          clienteId: null,
          clienteNuovo: "Nuovo cliente",
        }),
      ).toBeNull();
    });
    expect(m.invoke).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(result.current.errori?.cliente).toMatch(/cliente esistente/);
  });
  it("uses the bounded command with an existing customer and retains its retry identity", async () => {
    m.access.scoped = true;
    m.permissions.canEditOrders = false;
    response({
      company_id: A,
      order_id: O,
      version: 1,
      success: true,
      already_created: true,
    });
    const { result } = renderHook(() => useCreaCommessaVeloce());
    await act(async () => {
      expect((await result.current.crea(draft()))?.esito).toEqual({
        orderId: O,
        giaCreata: true,
      });
    });
    await act(async () => {
      await result.current.crea(draft());
    });
    expect(
      m.rpc.mock.calls.every(
        (call) => call[0] === "authorization_order_create",
      ),
    ).toBe(true);
    expect(m.rpc.mock.calls[0][1]._data.creation_request_id).toBe(
      m.rpc.mock.calls[1][1]._data.creation_request_id,
    );
    expect(m.invoke).not.toHaveBeenCalled();
  });
  it("preserves the native endpoint for inherited users", async () => {
    const { result } = renderHook(() => useCreaCommessaVeloce());
    await act(async () => {
      expect((await result.current.crea(draft()))?.esito.orderId).toBe(O);
    });
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.rpc.mock.calls[0][0]).toBe("create_order_atomic");
  });
  it("reports server revocation without retrying through the inherited endpoint", async () => {
    m.access.scoped = true;
    response(null, { code: "42501", message: "Revocato" });
    const { result } = renderHook(() => useCreaCommessaVeloce());
    await act(async () => {
      expect(await result.current.crea(draft())).toBeNull();
    });
    expect(result.current.errore).toBe("Revocato");
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.from).not.toHaveBeenCalled();
  });
  it("keeps explicit database rejection distinct from an uncertain document creation", async () => {
    response(null, { code: "42501", message: "Revocato" });
    await expect(
      creaLavoroRapido(
        {
          companyId: A,
          customerId: C,
          descrizione: "Intervento",
          indirizzo: "Via 1",
          giorno: "2026-12-05",
          requestId: crypto.randomUUID(),
        },
        true,
      ),
    ).rejects.toBeInstanceOf(LavoroRapidoRifiutato);
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.rpc.mock.calls[0][0]).toBe("authorization_order_create");
  });
});
