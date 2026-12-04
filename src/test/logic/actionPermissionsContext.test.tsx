import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ActionPermissionsProvider,
  useActionPermissions,
} from "@/contexts/ActionPermissionsContext";
import { parseActionPolicy } from "../../../shared/authorization/policy";
import { parseAuthorizationSnapshot } from "../../../shared/authorization/snapshot";
import {
  fetchAuthorizationSnapshot,
  fetchAuthorizationPreview,
} from "@/lib/authorization/api";
import type { ActionPolicy } from "../../../shared/authorization/types";

vi.mock("@/lib/authorization/api", () => ({
  fetchAuthorizationSnapshot: vi.fn(),
  fetchAuthorizationPreview: vi.fn(),
}));
const id = "can_view_orders.3";
const snapshot = () =>
  parseAuthorizationSnapshot({
    user_id: "staff",
    blocked: false,
    companies: {
      company: {
        policy: {
          version: 1,
          actions: { [id]: { decision: "allow", scope: "company" } },
        },
        read_only: false,
        branch_users: [],
      },
    },
    actions: {
      [id]: {
        ready: true,
        read_only_blocked: true,
        scopes: ["legacy", "company"],
      },
    },
  });
const policy = (decision = "allow") =>
  parseActionPolicy({
    version: 1,
    actions: { [id]: { decision, scope: "company" } },
  });
function Consumer() {
  const { decide } = useActionPermissions();
  return (
    <div>
      <p>Pagina operativa</p>
      <button disabled={!decide(id, true).allowed}>Modifica</button>
    </div>
  );
}
function fixture(
  actionPolicy?: ActionPolicy,
  previewUserId?: string,
  isAdmin = false,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const ui = (next = actionPolicy) => (
    <QueryClientProvider client={client}>
      <ActionPermissionsProvider
        permissions={{
          actionPolicy: next,
          actionPermissionsRevision: 1,
          isAdmin,
        }}
        companyId="company"
        userId="staff"
        previewUserId={previewUserId}
      >
        <Consumer />
      </ActionPermissionsProvider>
    </QueryClientProvider>
  );
  return { client, ui };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(snapshot());
  vi.mocked(fetchAuthorizationPreview).mockResolvedValue(snapshot());
});
afterEach(cleanup);
describe("shared action context without loading regressions", () => {
  it("inherits the administrator capability after promotion without querying or applying an old operational denial", () => {
    const { ui } = fixture(policy("deny"), undefined, true);
    render(ui());
    expect(screen.getByRole("button")).not.toBeDisabled();
    expect(fetchAuthorizationSnapshot).not.toHaveBeenCalled();
  });
  it("adds no request for an unchanged legacy user and keeps its working edit button", () => {
    const { ui } = fixture();
    const { rerender } = render(ui());
    rerender(ui());
    expect(screen.getByRole("button")).not.toBeDisabled();
    expect(fetchAuthorizationSnapshot).not.toHaveBeenCalled();
  });
  it("applies a denial without adding a network dependency", () => {
    const { ui } = fixture(policy("deny"));
    render(ui());
    expect(screen.getByRole("button")).toBeDisabled();
    expect(fetchAuthorizationSnapshot).not.toHaveBeenCalled();
  });
  it("checks a positive grant once for all consumers and retains the page during refresh", async () => {
    const { ui, client } = fixture(policy());
    render(ui());
    await waitFor(() => expect(screen.getByRole("button")).not.toBeDisabled());
    expect(fetchAuthorizationSnapshot).toHaveBeenCalledTimes(1);
    const page = screen.getByText("Pagina operativa");
    let resolve: (value: ReturnType<typeof snapshot>) => void = () => {};
    vi.mocked(fetchAuthorizationSnapshot).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = client.invalidateQueries({
      queryKey: ["authorization-snapshot"],
    });
    await waitFor(() =>
      expect(fetchAuthorizationSnapshot).toHaveBeenCalledTimes(2),
    );
    expect(screen.getByText("Pagina operativa")).toBe(page);
    resolve(snapshot());
    await pending;
    expect(screen.getByText("Pagina operativa")).toBe(page);
  });
  it("uses the bounded preview API when simulating another user", async () => {
    const { ui } = fixture(policy(), "preview-person");
    render(ui());
    await waitFor(() =>
      expect(fetchAuthorizationPreview).toHaveBeenCalledWith(
        "company",
        "preview-person",
        expect.any(AbortSignal),
      ),
    );
    expect(fetchAuthorizationSnapshot).not.toHaveBeenCalled();
  });
  it("updates a revoked button immediately without remounting operational content", async () => {
    const { ui } = fixture(policy());
    const { rerender } = render(ui());
    await waitFor(() => expect(screen.getByRole("button")).not.toBeDisabled());
    const page = screen.getByText("Pagina operativa");
    rerender(ui(policy("deny")));
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.getByText("Pagina operativa")).toBe(page);
  });
});
