import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  render,
  screen,
  waitFor,
  cleanup,
  act,
  fireEvent,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { AuthorizationSnapshotError } from "@/lib/authorization/snapshotError";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ActionPermissionsProvider,
  useActionPermissions,
} from "@/contexts/ActionPermissionsContext";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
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
const readId = "can_view_orders.1";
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
  children: ReactNode = <Consumer />,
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
        {children}
      </ActionPermissionsProvider>
    </QueryClientProvider>
  );
  return { client, ui };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(snapshot());
  vi.mocked(fetchAuthorizationPreview).mockResolvedValue({...snapshot(),user_id:"preview-person"});
});

it("nega ogni azione esplicita e ripristina i diritti nativi senza richieste aggiuntive", () => {
  function Matrix() {
    const { decide } = useActionPermissions();
    return <output>{AUTHORIZATION_ACTIONS.filter(({ id }) => decide(id, true).allowed).length}</output>;
  }
  const denied = parseActionPolicy({
    version: 1,
    actions: Object.fromEntries(AUTHORIZATION_ACTIONS.map(({ id }) => [id, { decision: "deny", scope: "legacy" }])),
  });
  const { ui } = fixture(denied, undefined, false, <Matrix />);
  const { rerender } = render(ui());
  expect(screen.getByRole("status").textContent).toBe("0");
  rerender(ui(parseActionPolicy({ version: 1, actions: {} })));
  expect(screen.getByRole("status").textContent).toBe(String(AUTHORIZATION_ACTIONS.length));
  expect(fetchAuthorizationSnapshot).not.toHaveBeenCalled();
});

const readWritePolicy = () =>
  parseActionPolicy({
    version: 1,
    actions: {
      [readId]: { decision: "allow", scope: "company" },
      [id]: { decision: "allow", scope: "company" },
    },
  });
function readWriteSnapshot(read = true) {
  const result = snapshot();
  result.companies.company.policy = readWritePolicy();
  result.companies.company.policy.actions[readId] = {
    decision: read ? "allow" : "deny",
    scope: "company",
  };
  result.actions[readId] = {
    ready: true,
    read_only_blocked: false,
    scopes: ["legacy", "company"],
  };
  return result;
}
function ReadGatedEditor() {
  const { decide } = useActionPermissions();
  if (!decide(readId, false).allowed) return <p>Accesso non verificato</p>;
  return (
    <section aria-label="Commessa aperta">
      <input aria-label="Bozza" defaultValue="" />
      <button disabled={!decide(id, false).allowed}>Salva bozza</button>
    </section>
  );
}
describe("verified read continuity", () => {
  it("keeps the mounted editor and draft on a temporary background outage, but suspends writes", async () => {
    vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(
      readWriteSnapshot(),
    );
    const { ui, client } = fixture(
      readWritePolicy(),
      undefined,
      false,
      <ReadGatedEditor />,
    );
    render(ui());
    const draft = await screen.findByRole("textbox", { name: "Bozza" });
    fireEvent.change(draft, { target: { value: "Lavoro non ancora salvato" } });
    vi.mocked(fetchAuthorizationSnapshot).mockRejectedValue(
      new AuthorizationSnapshotError(
        { message: "Temporarily unavailable" },
        503,
      ),
    );
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["authorization-snapshot"] });
    });
    expect(screen.getByRole("textbox", { name: "Bozza" })).toBe(draft);
    expect(draft).toHaveValue("Lavoro non ancora salvato");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Salva bozza" }),
      ).toBeDisabled(),
    );
    vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(
      readWriteSnapshot(),
    );
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["authorization-snapshot"] });
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Salva bozza" }),
      ).not.toBeDisabled(),
    );
    expect(screen.getByRole("textbox", { name: "Bozza" })).toBe(draft);
  });
  it("never admits an initial positive grant without a verified snapshot", async () => {
    vi.mocked(fetchAuthorizationSnapshot).mockRejectedValue(
      new AuthorizationSnapshotError({ message: "Offline" }, 0),
    );
    const { ui, client } = fixture(
      readWritePolicy(),
      undefined,
      false,
      <ReadGatedEditor />,
    );
    render(ui());
    await waitFor(
      () =>
        expect(client.getQueryCache().getAll()[0].state.status).toBe("error"),
      { timeout: 3000 },
    );
    await waitFor(() =>
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Accesso non verificato")).toBeInTheDocument();
  });
  it.each([
    new AuthorizationSnapshotError(
      { message: "Session expired", code: "PGRST301" },
      401,
    ),
    new AuthorizationSnapshotError(
      { message: "Access denied", code: "42501" },
      503,
    ),
    new AuthorizationSnapshotError(
      { message: "Access denied", code: "57014" },
      403,
    ),
    new Error("Invalid authorization snapshot"),
  ])(
    "fails closed on an authoritative rejection or invalid response: %s",
    async (error) => {
      vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(
        readWriteSnapshot(),
      );
      const { ui, client } = fixture(
        readWritePolicy(),
        undefined,
        false,
        <ReadGatedEditor />,
      );
      render(ui());
      await screen.findByRole("textbox");
      vi.mocked(fetchAuthorizationSnapshot).mockRejectedValue(error);
      await act(async () => {
        await client.invalidateQueries({
          queryKey: ["authorization-snapshot"],
        });
      });
      await waitFor(() =>
        expect(screen.queryByRole("textbox")).not.toBeInTheDocument(),
      );
    },
  );
  it("immediately applies a confirmed read revocation", async () => {
    vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(
      readWriteSnapshot(),
    );
    const { ui, client } = fixture(
      readWritePolicy(),
      undefined,
      false,
      <ReadGatedEditor />,
    );
    render(ui());
    await screen.findByRole("textbox");
    vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(
      readWriteSnapshot(false),
    );
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["authorization-snapshot"] });
    });
    await waitFor(() =>
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument(),
    );
  });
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
  it.each([undefined,"preview-person"])("ignora una risposta relativa a un’altra persona, anteprima %s", async preview=>{
    const response={...snapshot(),user_id:"altra-persona"};
    vi.mocked(fetchAuthorizationSnapshot).mockResolvedValue(response);
    vi.mocked(fetchAuthorizationPreview).mockResolvedValue(response);
    const {ui,client}=fixture(policy(),preview);
    render(ui());
    await waitFor(()=>expect(client.getQueryState(["authorization-snapshot","staff","company",preview??null,1])?.status).toBe("success"));
    expect(screen.getByRole("button")).toBeDisabled();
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
    await waitFor(()=>expect(screen.getByRole("button")).toBeEnabled());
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
