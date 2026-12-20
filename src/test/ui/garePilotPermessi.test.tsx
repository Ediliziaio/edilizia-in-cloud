import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useGarePilot } from "@/modules/gare-appalti/useGarePilot";

const { auth, rpc } = vi.hoisted(() => {
  const id = "d2000000-0000-4000-a000-000000000002";
  return {
    auth: { user: { id: "staff" }, profile: { company_id: id }, effectiveCompany: { id }, isImpersonating: false },
    rpc: vi.fn(),
  };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

it("Gare esclude altre aziende e impersonazione anche con un ruolo in cache e recepisce la revoca", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  rpc.mockResolvedValueOnce({ data: "editor" }).mockResolvedValue({ data: null });
  const { result, rerender, unmount } = renderHook(useGarePilot, {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.role).toBe("editor"));
  auth.isImpersonating = true;
  rerender();
  expect(result.current.role).toBeNull();
  auth.isImpersonating = false;
  auth.profile.company_id = "altra";
  rerender();
  expect(result.current.role).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
  auth.profile.company_id = auth.effectiveCompany.id;
  rerender();
  await client.invalidateQueries({ queryKey: ["gare-pilot"] });
  await waitFor(() => expect(result.current.role).toBeNull());
  expect(rpc).toHaveBeenCalledTimes(2);
  unmount();
  client.clear();
});
