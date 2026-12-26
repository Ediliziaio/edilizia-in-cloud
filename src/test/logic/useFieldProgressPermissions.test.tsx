import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionPolicy } from "../../../shared/authorization/types";
import type { FieldProgressPermissions } from "@/lib/authorization/api";
import { useFieldProgressPermissions } from "@/hooks/campo/useFieldProgressPermissions";

const state = vi.hoisted(() => ({
  user: "actor",
  company: "company",
  policy: undefined as ActionPolicy | undefined,
  invalid: false,
  mounts: 0,
  fetch: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: state.user },
    profile: { company_id: state.company },
    effectiveCompany: { id: state.company },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    actionPolicy: state.policy,
    actionPolicyInvalid: state.invalid,
    actionPermissionsRevision: 1,
    isAdmin: false,
  }),
}));
vi.mock("@/lib/authorization/api", () => ({
  fetchAuthorizationFieldProgressPermissions: (...args: unknown[]) =>
    state.fetch(...args),
}));
const receipt = (): FieldProgressPermissions => ({
  actorId: state.user,
  companyId: state.company,
  orderId: "order",
  revision: 1,
  mode: "explicit",
  orderProgress: false,
  phases: { one: true, two: false },
});
function Harness() {
  const permissions = useFieldProgressPermissions("order", ["one", "two"]);
  useEffect(() => {
    state.mounts++;
  }, []);
  return (
    <div>
      <input aria-label="Draft" defaultValue="" />
      <output data-testid="one">
        {String(permissions.phaseAllowed("one", true))}
      </output>
      <output data-testid="two">
        {String(permissions.phaseAllowed("two", true))}
      </output>
      <output data-testid="guard">{String(permissions.guardRequired)}</output>
      <output data-testid="default">
        {permissions.defaultPercentage("two", 40)}
      </output>
    </div>
  );
}
const clients: QueryClient[] = [];
const start = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, gcTime: Infinity },
    },
  });
  clients.push(client);
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...render(<Harness />, { wrapper: Wrapper }) };
};
beforeEach(() => {
  vi.clearAllMocks();
  state.user = "actor";
  state.company = "company";
  state.policy = undefined;
  state.invalid = false;
  state.mounts = 0;
  state.fetch.mockImplementation(async () => receipt());
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
});
const allow = () => {
  state.policy = {
    version: 1,
    actions: { "trasversale.5.5": { decision: "allow", scope: "assigned" } },
  };
};
describe("field progress controls remain scoped and mounted", () => {
  it("keeps inheritance without a new progress request or changing existing values", () => {
    start();
    expect(screen.getByTestId("guard")).toHaveTextContent("false");
    expect(screen.getByTestId("one")).toHaveTextContent("true");
    expect(screen.getByTestId("default")).toHaveTextContent("40");
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("uses the verified per-phase decisions without assuming a visible phase is assigned", async () => {
    allow();
    start();
    await waitFor(() =>
      expect(screen.getByTestId("one")).toHaveTextContent("true"),
    );
    expect(screen.getByTestId("two")).toHaveTextContent("false");
    expect(screen.getByTestId("default")).toHaveTextContent("0");
    expect(state.fetch).toHaveBeenCalledWith(
      "company",
      "order",
      "actor",
      ["one", "two"],
      expect.any(AbortSignal),
    );
  });
  it("retains the form and draft when a subsequent verification fails", async () => {
    allow();
    const { client } = start();
    await waitFor(() =>
      expect(screen.getByTestId("one")).toHaveTextContent("true"),
    );
    fireEvent.change(screen.getByLabelText("Draft"), {
      target: { value: "My saved text" },
    });
    state.fetch.mockRejectedValue(new Error("Unavailable"));
    await act(async () => {
      await client.refetchQueries({ queryKey: ["field-progress-permissions"] });
    });
    await waitFor(() =>
      expect(screen.getByTestId("one")).toHaveTextContent("false"),
    );
    expect(screen.getByLabelText("Draft")).toHaveValue("My saved text");
    expect(state.mounts).toBe(1);
  });
  it("does not reuse another actor or company cache while the new check is pending", async () => {
    allow();
    const view = start();
    await waitFor(() =>
      expect(screen.getByTestId("one")).toHaveTextContent("true"),
    );
    let finish: (value: FieldProgressPermissions) => void = () => {
      throw Error("Missing deferred request");
    };
    state.fetch.mockImplementationOnce(
      () =>
        new Promise<FieldProgressPermissions>((resolve) => {
          finish = resolve;
        }),
    );
    state.user = "other";
    state.company = "other-company";
    view.rerender(<Harness />);
    expect(screen.getByTestId("one")).toHaveTextContent("false");
    await waitFor(() => expect(state.fetch).toHaveBeenCalledTimes(2));
    await act(async () =>
      finish({ ...receipt(), phases: { one: false, two: false } }),
    );
    expect(screen.getByTestId("one")).toHaveTextContent("false");
  });
  it("returns to the native behavior when the explicit rule is removed", async () => {
    allow();
    const view = start();
    await waitFor(() =>
      expect(screen.getByTestId("one")).toHaveTextContent("true"),
    );
    const calls = state.fetch.mock.calls.length;
    state.policy = undefined;
    view.rerender(<Harness />);
    expect(screen.getByTestId("two")).toHaveTextContent("true");
    expect(screen.getByTestId("guard")).toHaveTextContent("false");
    expect(state.fetch).toHaveBeenCalledTimes(calls);
  });
  it("does not grant progress from malformed action metadata", () => {
    state.invalid = true;
    start();
    expect(screen.getByTestId("guard")).toHaveTextContent("true");
    expect(screen.getByTestId("one")).toHaveTextContent("false");
    expect(state.fetch).not.toHaveBeenCalled();
  });
});
