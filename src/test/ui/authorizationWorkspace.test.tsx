import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AuthorizationWorkspace } from "@/components/users/AuthorizationWorkspace";
import {
  fetchAuthorizationBindings,
  fetchAuthorizationUser,
  fetchAuthorizationOrganization,
  fetchAuthorizationPipelines,
  saveAuthorizationUser,
} from "@/lib/authorization/api";
import type { AuthorizationUserWorkspace } from "@/lib/authorization/api";
import type { ActionBinding } from "../../../shared/authorization/types";

vi.mock("@/lib/authorization/api", () => ({
  fetchAuthorizationBindings: vi.fn(),
  fetchAuthorizationUser: vi.fn(),
  fetchAuthorizationOrganization: vi.fn(),
  fetchAuthorizationPipelines: vi.fn(),
  saveAuthorizationUser: vi.fn(),
  saveAuthorizationDelegation: vi.fn(),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT:
    () =>
    (text: string, values: Record<string, string> = {}) =>
      text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? ""),
}));
const read = "can_view_orders.1",
  edit = "can_view_orders.3",
  remove = "can_delete_orders.1";
const binding: ActionBinding = {
  ready: true,
  read_only_blocked: true,
  scopes: ["legacy", "company"],
};
const source = (): AuthorizationUserWorkspace => ({
  companyId: "company",
  userId: "person",
  revision: 0,
  permissions: {
    can_view_orders: true,
    can_edit_orders: true,
    can_manage_purchasing: true,
    can_view_costs: false,
    visible_areas: [],
    action_permissions: null,
  },
});
function fixture(
  readOnly = false,
  onDirtyChange?: (dirty: boolean) => void,
  entry = "/",
  role = "company_staff",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const result = render(
    <MemoryRouter initialEntries={[entry]}>
      <QueryClientProvider client={client}>
        <AuthorizationWorkspace
          companyId="company"
          userId="person"
          userName="Collega Test"
          role={role}
          readOnly={readOnly}
          onDirtyChange={onDirtyChange}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...result, client };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchAuthorizationPipelines).mockResolvedValue([
    { id: "pipeline-a", name: "Vendite" },
    { id: "pipeline-b", name: "Assistenza" },
  ]);
  vi.mocked(fetchAuthorizationUser).mockResolvedValue(source());
  vi.mocked(fetchAuthorizationBindings).mockResolvedValue({
    [read]: binding,
    [edit]: binding,
    [remove]: binding,
  });
  vi.mocked(fetchAuthorizationOrganization).mockResolvedValue({
    companyId: "company",
    people: [],
    delegations: [],
    canManageDelegations: false,
  });
  vi.mocked(saveAuthorizationUser).mockImplementation(
    async (workspace, legacy, actions) => ({
      changed: true,
      workspace: {
        ...workspace,
        revision: workspace.revision + 1,
        permissions: {
          ...workspace.permissions,
          ...legacy,
          action_permissions: { version: 1, actions },
        },
      },
    }),
  );
});
afterEach(cleanup);
const ready = () =>
  screen.findByLabelText("Modificare commessa · Autorizzazione");

describe("official authorization workspace", () => {
  it("keeps a field prerequisite explicit and limits its shortcut to assigned phases", async () => {
    const phase = "trasversale.5.2",
      photo = "trasversale.5.6";
    vi.mocked(fetchAuthorizationUser).mockResolvedValue({
      ...source(),
      permissions: {
        ...source().permissions,
        action_permissions: {
          version: 1,
          actions: {
            [phase]: { decision: "deny", scope: "assigned" },
          },
        },
      },
    });
    vi.mocked(fetchAuthorizationBindings).mockResolvedValue({
      [phase]: { ...binding, scopes: ["assigned"] },
      [photo]: { ...binding, scopes: ["assigned"] },
    });
    fixture(false, undefined, "/?gruppo=lavori");
    fireEvent.change(
      await screen.findByLabelText(
        "Aggiungere foto operative · Autorizzazione",
      ),
      {
        target: { value: "allow" },
      },
    );
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Consenti sulle lavorazioni assegnate",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalledOnce());
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][1]).toEqual({});
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][2]).toEqual({
      [phase]: { decision: "allow", scope: "assigned" },
      [photo]: { decision: "allow", scope: "assigned" },
    });
  });
  it("offers an explicit consultation shortcut without promoting the old billing module", async () => {
    const readBilling = "can_view_billing.1",
      editBilling = "can_view_billing.3";
    vi.mocked(fetchAuthorizationUser).mockResolvedValue({
      ...source(),
      permissions: { ...source().permissions, can_view_billing: false },
    });
    vi.mocked(fetchAuthorizationBindings).mockResolvedValue({
      [readBilling]: binding,
      [editBilling]: binding,
    });
    fixture(false, undefined, "/?gruppo=fatture");
    fireEvent.change(
      await screen.findByLabelText(
        "Modificare fattura nei limiti dello stato · Autorizzazione",
      ),
      { target: { value: "allow" } },
    );
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Consenti la consultazione nell’azienda",
      }),
    );
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalledOnce());
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][1]).toEqual({});
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][2]).toEqual({
      [readBilling]: { decision: "allow", scope: "company" },
      [editBilling]: { decision: "allow", scope: "legacy" },
    });
  });
  it("keeps ledger grants in draft until consultation is enabled, without promoting the old module", async () => {
    const readPn = "can_view_prima_nota.1",
      createPn = "can_view_prima_nota.2";
    vi.mocked(fetchAuthorizationUser).mockResolvedValue({
      ...source(),
      permissions: { ...source().permissions, can_view_prima_nota: false },
    });
    vi.mocked(fetchAuthorizationBindings).mockResolvedValue({
      [readPn]: binding,
      [createPn]: binding,
    });
    fixture();
    fireEvent.click(
      await screen.findByRole("button", { name: "Pagamenti e contabilità" }),
    );
    fireEvent.change(
      await screen.findByLabelText("Registrare movimento · Autorizzazione"),
      { target: { value: "allow" } },
    );
    expect(
      screen.getByText(
        "Completa la consultazione della prima nota prima di salvare queste autorizzazioni.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    fireEvent.change(
      screen.getByLabelText("Consultare prima nota · Autorizzazione"),
      { target: { value: "allow" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][1]).toEqual({});
    expect(
      Object.keys(vi.mocked(saveAuthorizationUser).mock.calls[0][2]).sort(),
    ).toEqual([readPn, createPn].sort());
  });
  it("explains an unusable edit grant and accepts consultation in the same draft without changing legacy flags", async () => {
    const workspace = source();
    workspace.permissions = {
      ...workspace.permissions,
      can_view_orders: false,
      can_edit_orders: false,
    };
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(workspace);
    fixture();
    fireEvent.change(await ready(), { target: { value: "allow" } });
    expect(
      screen.getByText(
        "Completa la consultazione delle commesse prima di salvare queste autorizzazioni.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
    fireEvent.change(
      screen.getByLabelText("Consultare elenco e dettaglio · Autorizzazione"),
      { target: { value: "allow" } },
    );
    expect(
      screen.queryByText(
        "Completa la consultazione delle commesse prima di salvare queste autorizzazioni.",
      ),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][1]).toEqual({});
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][2]).toEqual({
      [read]: { decision: "allow", scope: "legacy" },
      [edit]: { decision: "allow", scope: "legacy" },
    });
  });
  it("opens the linked email group without changing the saved rights", async () => {
    fixture(
      false,
      undefined,
      "/azienda/impostazioni/utenti/person?tab=permissions&gruppo=email",
    );
    await screen.findByLabelText(
      "Leggere messaggi e allegati autorizzati · Autorizzazione",
    );
    expect(
      screen.queryByLabelText("Modificare commessa · Autorizzazione"),
    ).not.toBeInTheDocument();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });

  it("keeps a permission draft while changing groups through the URL", async () => {
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Email, caselle e mittenti" }),
    );
    await screen.findByLabelText(
      "Leggere messaggi e allegati autorizzati · Autorizzazione",
    );
    expect(screen.getByText("1 modifica in bozza")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Commesse$/ }));
    expect(await ready()).toHaveValue("deny");
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });

  it("selects only visible ready operations and can clear selection without saving", async () => {
    fixture();
    await ready();
    const quick = screen.getByRole("combobox", { name: "Selezione rapida" });
    fireEvent.change(quick, { target: { value: "write" } });
    expect(screen.getByText("2 selezionate")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: /Seleziona le attività visibili di Gestione della commessa/,
      }),
    ).toBePartiallyChecked();
    fireEvent.change(quick, { target: { value: "clear" } });
    expect(screen.getByText("0 selezionate")).toBeInTheDocument();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });

  it("drops selections hidden by a new filter before any bulk change", async () => {
    fixture();
    await ready();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Selezione rapida" }),
      { target: { value: "all" } },
    );
    expect(screen.getByText("3 selezionate")).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Filtra attività" }),
      { target: { value: "read" } },
    );
    expect(screen.getByText("0 selezionate")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Consenti" })).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });

  it("keeps the role editor guarded until the parent user detail has refreshed after a save", async () => {
    const dirty = vi.fn();
    const { client } = fixture(false, dirty);
    await ready();
    let resolveRefresh!: (value: unknown) => void;
    const refresh = new Promise((resolve) => {
      resolveRefresh = resolve;
    });
    const observer = new QueryObserver(client, {
      queryKey: ["user-detail", "person", "company"],
      initialData: { permissions: source().permissions },
      staleTime: Infinity,
      queryFn: () => refresh,
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      fireEvent.change(await ready(), { target: { value: "deny" } });
      fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
      await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalled());
      await screen.findByRole("button", { name: "Salvataggio…" });
      expect(dirty.mock.calls.at(-1)?.[0]).toBe(true);
      resolveRefresh({ permissions: source().permissions });
      await waitFor(() => expect(dirty.mock.calls.at(-1)?.[0]).toBe(false));
    } finally {
      resolveRefresh({});
      unsubscribe();
    }
  });
  const adminSource = (): AuthorizationUserWorkspace => ({
    ...source(),
    management: {
      mode: "administrator",
      editableActions: null,
      allowedScopes: {
        [read]: ["legacy", "company"],
        [edit]: ["legacy", "company"],
        [remove]: ["legacy", "company"],
      },
      canRestoreInheritance: true,
      canManageAreas: true,
    },
  });
  it("keeps common changes and activity changes in one sparse, confirmed save", async () => {
    const initial = adminSource();
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Solo il portafoglio CRM assegnato" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        initial,
        { only_assigned: true },
        { [edit]: { decision: "deny", scope: "legacy" } },
      ),
    );
  });
  it("keeps existing module edits in the same atomic draft and supports undo", async () => {
    const initial = adminSource();
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
    fireEvent.change(
      screen.getByRole("textbox", { name: "Cerca un modulo attuale" }),
      { target: { value: "Ordini e Commesse" } },
    );
    const view = screen.getByRole("switch", { name: "Ordini e Commesse" });
    expect(view).toBeChecked();
    fireEvent.click(view);
    expect(view).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima" }));
    expect(view).toBeChecked();
    fireEvent.click(view);
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        initial,
        { can_view_orders: false, can_edit_orders: false },
        {},
      ),
    );
  });
  it("separates inherited edits without silently switching off existing rights", async () => {
    const initial = adminSource();
    initial.permissions = {
      ...initial.permissions,
      can_view_billing: true,
      permessi_dettagliati: false,
    };
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    fireEvent.click(
      screen.getByRole("switch", {
        name: "Distingui visualizzazione e modifica",
      }),
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Cerca un modulo attuale" }),
      { target: { value: "Ordini e Commesse" } },
    );
    expect(
      screen.getByRole("switch", { name: "Ordini e Commesse · Modifica" }),
    ).toBeChecked();
    fireEvent.click(
      screen.getByRole("switch", { name: "Ordini e Commesse · Modifica" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        initial,
        {
          permessi_dettagliati: true,
          can_view_controllo_gestione: true,
          can_edit_orders: false,
        },
        {},
      ),
    );
  });
  it("keeps email discoverable and readonly company writes disabled in the legacy controls", async () => {
    const initial = adminSource();
    initial.permissions = {
      ...initial.permissions,
      sola_lettura: true,
      can_view_marketing_email: true,
      can_delete_orders: false,
    };
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    const search = screen.getByRole("textbox", {
      name: "Cerca un modulo attuale",
    });
    fireEvent.change(search, { target: { value: "email" } });
    expect(
      screen.getByRole("switch", { name: "Email Marketing" }),
    ).toBeChecked();
    fireEvent.change(search, { target: { value: "Elimina Ordini" } });
    expect(
      screen.getByRole("switch", { name: "Elimina Ordini" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });
  it("preserves unavailable saved pipeline references while editing a known pipeline and compares names", async () => {
    const initial = adminSource();
    initial.permissions = {
      ...initial.permissions,
      pipeline_visibili: ["not-in-list", "pipeline-a"],
    };
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "Assistenza" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confronto" }));
    expect(screen.getByText(/Vendite, Assistenza/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        initial,
        { pipeline_visibili: ["not-in-list", "pipeline-a", "pipeline-b"] },
        {},
      ),
    );
  });
  it("keeps the saved pipeline scope when its selector cannot load and saves an independent change", async () => {
    const initial = adminSource();
    initial.permissions = {
      ...initial.permissions,
      pipeline_visibili: ["not-in-list"],
    };
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    vi.mocked(fetchAuthorizationPipelines).mockRejectedValue(
      new Error("offline"),
    );
    fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    await screen.findByText(/Impossibile caricare le pipeline/);
    fireEvent.click(
      screen.getByRole("switch", { name: "Solo il portafoglio CRM assegnato" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        initial,
        { only_assigned: true },
        {},
      ),
    );
  });
  it("can undo a common choice independently from the previous activity choice", async () => {
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(adminSource());
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Solo il portafoglio CRM assegnato" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima" }));
    expect(
      screen.getByRole("switch", { name: "Solo il portafoglio CRM assegnato" }),
    ).not.toBeChecked();
    fireEvent.click(
      screen.getByRole("button", { name: "Attività e permessi" }),
    );
    expect(await ready()).toHaveValue("deny");
  });
  it("conserva la bozza se il database è occupato e riprova solo su richiesta", async () => {
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    vi.mocked(saveAuthorizationUser).mockRejectedValueOnce(
      Object.assign(new Error("Lock timeout"), { code: "55P03" }),
    );
    const save = screen.getByRole("button", { name: "Salva permessi" });
    fireEvent.click(save);
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(save).toBeEnabled());
    expect(await ready()).toHaveValue("deny");
    expect(fetchAuthorizationUser).toHaveBeenCalledTimes(1);
    fireEvent.click(save);
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(save).toBeDisabled());
  });
  it("ricarica la versione concorrente senza perdere la bozza o ripetere il salvataggio", async () => {
    fixture();
    const field = await ready();
    fireEvent.change(field, { target: { value: "deny" } });
    vi.mocked(fetchAuthorizationUser).mockResolvedValue({
      ...source(), revision: 1,
      permissions: {
        ...source().permissions,
        action_permissions: { version: 1, actions: { [remove]: { decision: "deny", scope: "company" } } },
      },
    });
    vi.mocked(saveAuthorizationUser).mockRejectedValueOnce(
      Object.assign(new Error("Revisione superata"), { code: "PT409" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    expect(await screen.findByRole("button", { name: "Confronta" })).toBeVisible();
    expect(await ready()).toHaveValue("deny");
    expect(screen.getByRole("button", { name: "Salva permessi" })).toBeDisabled();
    expect(saveAuthorizationUser).toHaveBeenCalledTimes(1);
    expect(fetchAuthorizationUser).toHaveBeenCalledTimes(2);
  });
  it("does not silently rebase a dirty common draft over a concurrent coarse update", async () => {
    const initial = adminSource();
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(initial);
    const { client } = fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Dati, limiti e modelli" }),
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Solo il portafoglio CRM assegnato" }),
    );
    client.setQueryData(["authorization-user", "company", "person"], {
      ...initial,
      revision: 1,
      permissions: { ...initial.permissions, can_view_orders: false },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Salva permessi" }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole("switch", { name: "Solo il portafoglio CRM assegnato" }),
    ).toBeChecked();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });
  it("shows only delegated activities and only the permitted positive scopes", async () => {
    const delegated = {
      ...source(),
      management: {
        mode: "delegate" as const,
        editableActions: [edit],
        allowedScopes: { [edit]: ["branch" as const] },
        canRestoreInheritance: false,
        canManageAreas: false,
      },
    };
    vi.mocked(fetchAuthorizationUser).mockResolvedValue(delegated);
    vi.mocked(fetchAuthorizationBindings).mockResolvedValue({
      [edit]: { ...binding, scopes: ["legacy", "company", "branch"] },
    });
    fixture();
    const control = await ready();
    expect(
      screen.queryByLabelText("Consultare elenco e dettaglio · Autorizzazione"),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Deleghe" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Dati, limiti e modelli" }),
    ).toBeNull();
    fireEvent.change(control, { target: { value: "allow" } });
    expect(screen.getByLabelText("Modificare commessa · Ambito")).toHaveValue(
      "branch",
    );
    expect(
      screen.getByRole("button", { name: "Ripristina eredità" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        delegated,
        {},
        { [edit]: { decision: "allow", scope: "branch" } },
      ),
    );
  });
  it("opens without rewriting any existing access or emitting a save", async () => {
    fixture();
    await ready();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText("Modificare commessa · Autorizzazione"),
    ).toHaveValue("inherit");
  });
  it("saves only the changed action with its original expected revision", async () => {
    fixture();
    fireEvent.change(await ready(), { target: { value: "allow" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        source(),
        {},
        { [edit]: { decision: "allow", scope: "legacy" } },
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Salva permessi" }),
      ).toBeDisabled(),
    );
  });
  it("lists all 410 catalog activities across the groups, each with a distinct selector name", async () => {
    fixture();
    await ready();
    const group = screen.getByLabelText("Gruppo di attività") as HTMLSelectElement;
    const names: string[] = [];
    for (const option of Array.from(group.options)) {
      fireEvent.change(group, { target: { value: option.value } });
      await waitFor(() => expect(group.value).toBe(option.value));
      names.push(
        ...screen
          .getAllByRole("combobox")
          .map((element) => element.getAttribute("aria-label") ?? "")
          .filter((name) => name.endsWith(" · Autorizzazione")),
      );
    }
    expect(names).toHaveLength(410);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain(
      "Consultare dettagli autorizzati (Cruscotto Economico) · Autorizzazione",
    );
    expect(names).toContain("Consultare sedi · Autorizzazione");
  });
  it("includes operative email, mailbox connections and campaigns in search", async () => {
    fixture();
    await ready();
    fireEvent.change(
      screen.getByPlaceholderText("Cerca un’attività, un modulo o email…"),
      { target: { value: "caselle" } },
    );
    expect(
      screen.getByText("Consultare le proprie connessioni email"),
    ).toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText("Cerca un’attività, un modulo o email…"),
      { target: { value: "Posta operativa" } },
    );
    expect(
      screen.getByText("Inviare da una casella autorizzata"),
    ).toBeInTheDocument();
  });
  it("keeps delete rights inside commesse but changes no destructive action from a read selection", async () => {
    fixture();
    await ready();
    expect(screen.getByText("Eliminazione")).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Selezione rapida" }),
      { target: { value: "read" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Consenti" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalled());
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][2]).toEqual({
      [read]: { decision: "allow", scope: "legacy" },
    });
  });
  it("supports undo without resetting the baseline permissions", async () => {
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima" }));
    expect(
      screen.getByLabelText("Modificare commessa · Autorizzazione"),
    ).toHaveValue("inherit");
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
  });
  it("keeps the existing purchasing-derived visibility of costs", async () => {
    fixture();
    await ready();
    fireEvent.change(screen.getByLabelText("Gruppo di attività"), {
      target: { value: "analisi" },
    });
    const label = screen.getByText("Consultare costi aggregati");
    expect(label.closest("label")).toHaveTextContent(
      "Modulo attualmente abilitato",
    );
  });
  it("does not silently overwrite a policy changed by another editor", async () => {
    const { client } = fixture();
    fireEvent.change(await ready(), { target: { value: "allow" } });
    client.setQueryData(["authorization-user", "company", "person"], {
      ...source(),
      revision: 1,
      permissions: {
        ...source().permissions,
        action_permissions: {
          version: 1,
          actions: { [edit]: { decision: "deny", scope: "legacy" } },
        },
      },
    });
    await waitFor(() =>
      expect(
        screen.getByText(/Un’altra persona ha aggiornato/),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });
  it("retains the local action draft after an independent area update", async () => {
    const { client } = fixture();
    fireEvent.change(await ready(), { target: { value: "allow" } });
    client.setQueryData(["authorization-user", "company", "person"], {
      ...source(),
      revision: 1,
      permissions: { ...source().permissions, visible_areas: ["tecnico"] },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Salva permessi" }),
      ).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalled());
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][0].revision).toBe(1);
    expect(
      vi.mocked(saveAuthorizationUser).mock.calls[0][0].permissions
        ?.visible_areas,
    ).toEqual(["tecnico"]);
  });
  it("offers no writable controls to a read-only inspector", async () => {
    fixture(true);
    expect(await ready()).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
  });
  it("does not interpret an empty selected-area draft as all areas", async () => {
    fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Aree e organigramma" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Solo aree selezionate" }),
    );
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(screen.getByText(/Seleziona almeno un’area/)).toBeInTheDocument();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });
  it("saves areas and actions atomically with the same original revision", async () => {
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Aree e organigramma" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Solo aree selezionate" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Tecnico" }));
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Salva aree" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        source(),
        { visible_areas: ["tecnico"] },
        { [edit]: { decision: "deny", scope: "legacy" } },
      ),
    );
    expect(saveAuthorizationUser).toHaveBeenCalledTimes(1);
  });
  it("undoes area selection and mode in the same history without dropping action edits", async () => {
    fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Aree e organigramma" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Solo aree selezionate" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Tecnico" }));
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima" }));
    expect(
      screen.getByRole("radio", { name: "Solo aree selezionate" }),
    ).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima" }));
    expect(screen.getByRole("radio", { name: "Tutte le aree" })).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() =>
      expect(saveAuthorizationUser).toHaveBeenCalledWith(
        source(),
        {},
        { [edit]: { decision: "deny", scope: "legacy" } },
      ),
    );
  });
  it("retains unknown existing areas and conflicts with a concurrent area change", async () => {
    vi.mocked(fetchAuthorizationUser).mockResolvedValue({
      ...source(),
      permissions: {
        ...source().permissions,
        visible_areas: ["reparto-storico"],
      },
    });
    const { client } = fixture();
    await ready();
    fireEvent.click(
      screen.getByRole("button", { name: "Aree e organigramma" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "reparto-storico" }),
    ).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Tecnico" }));
    client.setQueryData(["authorization-user", "company", "person"], {
      ...source(),
      revision: 1,
      permissions: { ...source().permissions, visible_areas: ["commerciale"] },
    });
    await screen.findByText(/Un’altra persona ha aggiornato/);
    expect(
      screen.getByRole("checkbox", { name: "reparto-storico" }),
    ).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Salva permessi" }),
    ).toBeDisabled();
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });
  it("shows independently refreshed areas when safely retaining an untouched action draft", async () => {
    const { client } = fixture();
    fireEvent.change(await ready(), { target: { value: "deny" } });
    client.setQueryData(["authorization-user", "company", "person"], {
      ...source(),
      revision: 1,
      permissions: { ...source().permissions, visible_areas: ["tecnico"] },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Aree e organigramma" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "Solo aree selezionate" }),
      ).toBeChecked(),
    );
    expect(screen.getByRole("checkbox", { name: "Tecnico" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Salva permessi" }));
    await waitFor(() => expect(saveAuthorizationUser).toHaveBeenCalled());
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][1]).toEqual({});
    expect(vi.mocked(saveAuthorizationUser).mock.calls[0][0].revision).toBe(1);
  });
  it("reports an initial read error instead of showing an endless loading state", async () => {
    vi.mocked(fetchAuthorizationUser).mockRejectedValue(new Error("timeout"));
    fixture();
    expect(
      await screen.findByText(
        "Non è stato possibile caricare i permessi della persona.",
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Caricamento delle autorizzazioni…"),
    ).not.toBeInTheDocument();
  });
});

describe("Anteprima nella scheda utente", () => {
  function setupPreview(mode: "administrator" | "delegate" = "administrator") {
    const ids = ["can_view_costs.1", "can_view_costs.2", "can_view_costs.3"];
    vi.mocked(fetchAuthorizationBindings).mockResolvedValue(
      Object.fromEntries(ids.map(id => [id, binding])),
    );
    vi.mocked(fetchAuthorizationUser).mockResolvedValue({
      ...source(),
      management: {
        mode, editableActions: ids, allowedScopes: {},
        canRestoreInheritance: true, canManageAreas: false,
      },
    });
    fixture(false, undefined, "/?gruppo=analisi");
  }
  it("confronta il costo prima e dopo senza salvare né caricare dati reali", async () => {
    setupPreview();
    const select = await screen.findByLabelText("Consultare costo del personale aggregato · Autorizzazione");
    fireEvent.change(select, { target: { value: "deny" } });
    fireEvent.click(screen.getByRole("button", { name: "Anteprima utente" }));
    expect(screen.queryByText("90 €")).toBeNull();
    expect(screen.getByText("Negata")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Prima"));
    expect(screen.getByText("90 €")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Dopo"));
    expect(screen.queryByText("90 €")).toBeNull();
    fireEvent.click(screen.getByText("Apri gruppo nell’editor"));
    expect(select).toHaveValue("deny");
    expect(fetchAuthorizationUser).toHaveBeenCalledTimes(1);
    expect(saveAuthorizationUser).not.toHaveBeenCalled();
  });
  it("non espone l’anteprima a un delegato", async () => {
    setupPreview("delegate");
    await screen.findByLabelText("Consultare costo del personale aggregato · Autorizzazione");
    expect(screen.queryByText("Anteprima utente")).toBeNull();
  });
});

it("ripristina la bozza prima di un passaggio senza salvare", async () => {
  fixture();
  fireEvent.change(await ready(), {target: {value: "deny"}});
  fireEvent.click(screen.getByText("Rivedi modifiche"));
  fireEvent.click(screen.getByText(/Cronologia della bozza/));
  fireEvent.click(screen.getByText("Torna a prima del passaggio 1"));
  expect(screen.getByText("0 modifiche in bozza")).toBeInTheDocument();
  expect(saveAuthorizationUser).not.toHaveBeenCalled();
});

it.each(["operaio", "capo"])("modello %s limitato ai cantieri assegnati", async model => {
  const ids = [1,2,3,4,5,6].map(n => "trasversale.5." + n);
  vi.mocked(fetchAuthorizationUser).mockResolvedValue({
    ...source(),
    management: {
      mode: "administrator", editableActions: ids,
      allowedScopes: Object.fromEntries(ids.map(id => [id, ["assigned"]])),
      canRestoreInheritance: true, canManageAreas: false,
    },
  });
  vi.mocked(fetchAuthorizationBindings).mockResolvedValue(
    Object.fromEntries(ids.map(id => [id, {...binding, scopes: ["assigned"]}])),
  );
  fixture(false, undefined, "/", "employee");
  fireEvent.click(await screen.findByText("Dati, limiti e modelli"));
  fireEvent.change(screen.getByLabelText("Modello per cantieri assegnati"), {target: {value: model}});
  fireEvent.click(screen.getByText("Applica alla bozza"));
  expect(screen.getByText(model === "capo" ? "6 modifiche in bozza" : "4 modifiche in bozza")).toBeInTheDocument();
  expect(saveAuthorizationUser).not.toHaveBeenCalled();
});

// Difetto 78: con nessuna azione collegata le scelte sono tutte spente; la pagina lo dice e apre l'altra scheda.
it("senza azioni attive lo dice invece di lasciare le scelte spente senza spiegazione", async () => {
  vi.mocked(fetchAuthorizationBindings).mockResolvedValue({ [read]: { ...binding, ready: false } });
  fixture(false, undefined, "/", "company_staff");
  expect(await screen.findByText(/Le scelte per singola attività non sono ancora attive/)).toBeInTheDocument();
});

it("senza azioni attive, chi amministra trova aperta «Dati, limiti e modelli»", async () => {
  vi.mocked(fetchAuthorizationBindings).mockResolvedValue({ [read]: { ...binding, ready: false } });
  vi.mocked(fetchAuthorizationUser).mockResolvedValue({ ...source(), management: { mode: "administrator", editableActions: null, targetIsAdministrator: false } } as AuthorizationUserWorkspace);
  fixture();
  expect(await screen.findByText(/non sono ancora attive: usa/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Modificare commessa · Autorizzazione")).toBeNull();
});
