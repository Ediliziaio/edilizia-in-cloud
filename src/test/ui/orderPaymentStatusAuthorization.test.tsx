import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrderPaymentStatus } from "@/components/orders/OrderPaymentStatus";
const m = vi.hoisted(() => ({ native: false, override: "inherit" as "inherit" | "allow" | "deny", rpc: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "office" }, effectiveCompany: { id: "company" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrderPaymentStatus: m.native, canViewOrderAmounts: false, isLoading: false, actionPolicy: { version: 1, actions: { "can_view_order_payment_status.1": { decision: m.override, scope: "company" } } } }) }));
vi.mock("@/hooks/useOrderAuthorization", () => ({ useOrderAuthorization: () => ({ read: true }) }));
vi.mock("@/contexts/ActionPermissionsContext", () => ({ useActionPermissions: () => ({ loading: false, decide: (_id: string, native: boolean) => ({ allowed: m.override === "inherit" ? native : m.override === "allow", reason: "legacy" }) }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
let client: QueryClient;
const draw = () => { client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });return render(<QueryClientProvider client={client}><OrderPaymentStatus orderId="order" /></QueryClientProvider>); };
beforeEach(() => { vi.clearAllMocks();m.native = false;m.override = "inherit";m.rpc.mockResolvedValue({ data: { status: "parziale" }, error: null }); });
afterEach(() => { cleanup();client?.clear(); });
it("uses the dedicated verified status-only command without granting amount visibility", async () => {
  m.override = "allow";draw();
  expect(await screen.findByText("Una parte delle rate registrate è stata incassata")).toBeInTheDocument();
  expect(m.rpc).toHaveBeenCalledWith("commessa_stato_incassi", { p_order_id: "order" });
  expect(screen.queryByText(/500|600|1.000/)).not.toBeInTheDocument();
  expect(m.native).toBe(false);
});
it("an explicit denial removes the native status-only reader", async () => {
  m.native = true;m.override = "deny";const { container } = draw();
  expect(container).toBeEmptyDOMElement();await waitFor(() => expect(m.rpc).not.toHaveBeenCalled());
});
it("preserves the inherited visible state without changing the existing command", async () => {
  m.native = true;draw();
  expect(await screen.findByText("Una parte delle rate registrate è stata incassata")).toBeInTheDocument();
  expect(m.rpc).toHaveBeenCalledTimes(1);
});
