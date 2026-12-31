import { type PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { useMyTaskCount } from "@/hooks/useMyTaskCount";
import { useUnreadEmailCount } from "@/hooks/useUnreadEmailCount";
import { useInternalChatUnreadTotal } from "@/hooks/useInternalChatUnreadTotal";
import { useConversazioniNonLette } from "@/hooks/useConversazioniNonLette";
import { useNotifications } from "@/hooks/useNotifications";

const richieste = vi.hoisted(() => ({ scadenze: vi.fn(), letture: vi.fn(), apriCanale: vi.fn(), chiudiCanale: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "utente" }, profile: { id: "profilo" }, effectiveCompany: { id: "azienda" } }),
}));
vi.mock("@/lib/orders/archivedOrderScope", () => ({
  loadArchivedOrderIds: async (): Promise<string[]> => [],
  excludeArchivedOrders: (query: unknown) => query,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      richieste.letture(tabella);
      let primaDi: string | undefined;
      const query = {
        select: () => query,
        eq: () => query,
        not: () => query,
        order: () => query,
        limit: () => query,
        lt: (_campo: string, limite: string) => { primaDi = limite; return query; },
        abortSignal: () => query,
        then: (risolvi: (r: { data: never[]; error: null; count: number }) => unknown) =>
          Promise.resolve((tabella === "tasks_personali_e_aree" && richieste.scadenze(primaDi)) || { data: [] as never[], error: null, count: 0 }).then(risolvi),
      };
      return query;
    },
    rpc: async (funzione: string): Promise<{ data: number | { unread_count: number }[]; error: null }> => {
      richieste.letture(funzione);
      const data = funzione === "get_internal_chat_sidebar_state" ? [{ unread_count: 3 }] : 2;
      return { data, error: null };
    },
    channel: (nome: string) => {
      richieste.apriCanale(nome);
      const canale = { on: () => canale, subscribe: () => canale };
      return canale;
    },
    removeChannel: richieste.chiudiCanale,
  },
}));

beforeEach(() => vi.clearAllMocks());

it("avvia letture e realtime solo quando servono e li sospende se la voce non è più visibile", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result, rerender, unmount } = renderHook(({ pronti }) => ({
    attivita: useMyTaskCount(pronti),
    posta: useUnreadEmailCount(pronti),
    chat: useInternalChatUnreadTotal(pronti),
    conversazioni: useConversazioniNonLette(pronti),
    notifiche: useNotifications(pronti),
  }), { wrapper, initialProps: { pronti: false } });

  expect(richieste.letture).not.toHaveBeenCalled();
  expect(richieste.apriCanale).not.toHaveBeenCalled();

  rerender({ pronti: true });
  await waitFor(() => {
    expect(result.current.chat).toBe(3);
    expect(result.current.conversazioni).toBe(2);
    expect(result.current.attivita.data?.total).toBe(0);
    expect(result.current.posta.data?.unread).toBe(0);
    expect(result.current.notifiche.tutteLeNonLetteVisibili).toBe(true);
  });
  expect(richieste.letture.mock.calls.flat().sort()).toEqual([
    "company_task_statuses", "conversazioni_non_lette", "email_inbox", "get_internal_chat_sidebar_state",
    "lifecycle_notifications", "notifications", "notifications", "tasks_personali_e_aree",
  ]);
  expect(richieste.apriCanale).toHaveBeenCalledTimes(1);

  const letturePrimaDellaSospensione = richieste.letture.mock.calls.length;
  rerender({ pronti: false });
  await act(() => client.invalidateQueries());
  expect(richieste.letture).toHaveBeenCalledTimes(letturePrimaDellaSospensione);
  expect(richieste.chiudiCanale).toHaveBeenCalledTimes(1);
  unmount();
  client.clear();
});

it("conta anche le scadenze oltre le prime 200 senza scaricare tutte le attività", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  richieste.scadenze.mockReturnValueOnce({
    data: Array.from({ length: 200 }, () => ({ due_date: "2000-01-01" })), count: 216, error: null,
  }).mockReturnValueOnce({ data: null, count: 205, error: null })
    .mockReturnValueOnce({ data: null, count: 207, error: null });
  const { result, unmount } = renderHook(() => useMyTaskCount(), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual({ total: 216, overdue: 205, dueToday: 2 }));
  expect(richieste.scadenze).toHaveBeenCalledTimes(3);
  unmount();
  client.clear();
});
