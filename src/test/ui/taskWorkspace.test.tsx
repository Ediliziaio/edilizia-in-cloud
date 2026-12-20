import { setupRadixMenus, scegliNelMenu } from "@/test/helpers/radixMenus";
import "@testing-library/jest-dom/vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import TaskDiscussion from "@/components/attivita/TaskDiscussion";
import TaskInbox from "@/components/attivita/TaskInbox";
const state = vi.hoisted(() => ({
  role: "company_admin",
  readonly: false,
  action: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
  mail: vi.fn(),
  invoke: vi.fn(),
  actions: vi.fn(),
}));
vi.mock("@/lib/attivita/collaboration", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/attivita/collaboration")>()),
  commitAction: state.action,
  actions: state.actions,
  mail: state.mail,
}));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: () => ({
    data: [{ id: "luca", first_name: "Luca", last_name: "Sala" }],
  }),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    role: state.role,
    user: { id: "me" },
    effectiveCompany: { id: "A" },
    profile: { company_id: "A" },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isAdmin: state.role === "company_admin",
    solaLettura: state.readonly,
    isLoading: false,
  }),
}));
vi.mock("@/components/attivita/TaskDetailPanel", () => ({
  TaskDetailPanel: (): null => null,
}));
vi.mock("@/components/attivita/TaskDocuments", () => ({
  TaskHistory: (): null => null,
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
  dateFnsCampo: (): undefined => undefined,
}));
vi.mock("@/lib/profilesLookup", () => ({
  caricaProfiliPerId: async () =>
    new Map([["luca", { first_name: "Luca", last_name: "Sala" }]]),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    get channel() {
      return state.channel.getMockImplementation() ? state.channel : undefined;
    },
    removeChannel: state.removeChannel,
    functions: { invoke: state.invoke },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: [
              {
                id: "m1",
                user_id: "luca",
                content: "Misurare la porta",
                created_at: "2026-12-20T08:00:00Z",
              },
            ],
          }),
        }),
      }),
    }),
  },
}));
setupRadixMenus();
afterEach(cleanup);
beforeEach(() => {
  state.channel.mockReset();
  state.role = "company_admin";
  state.readonly = false;
  sessionStorage.clear();
  state.invoke.mockReset();
  state.action.mockReset();
  state.actions.mockReset().mockResolvedValue([]);
  state.mail.mockReset().mockResolvedValue([]);
});
function mount(
  inbox = false,
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        {inbox ? (
          <TaskInbox />
        ) : (
          <TaskDiscussion
            company="A"
            id="parent"
            title="Sopralluogo"
            assignee="luca"
            name="Luca Sala"
            readOnly={state.readonly}
          />
        )}
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
it("delega dal messaggio e conserva origine e chiave dopo errore", async () => {
  state.action
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce(null);
  mount();
  fireEvent.click(await screen.findByText("Delega"));
  expect(screen.getByLabelText("Risultato richiesto")).toHaveValue(
    "Misurare la porta",
  );
  await scegliNelMenu("Destinatario", /Luca/);
  fireEvent.change(screen.getByLabelText("Scadenza"), {
    target: { value: "2026-12-22" },
  });
  fireEvent.click(screen.getByLabelText(/Blocca la chiusura/));
  fireEvent.click(screen.getByText("Conferma"));
  await waitFor(() => expect(state.action).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText("Conferma")).toBeEnabled());
  fireEvent.click(screen.getByText("Conferma"));
  await waitFor(() => expect(state.action).toHaveBeenCalledTimes(2));
  expect(state.action.mock.calls[0]).toEqual(state.action.mock.calls[1]);
  expect(state.action.mock.calls[0][4]).toMatchObject({
    kind: "delegate",
    recipient: "luca",
    reference_id: "m1",
    blocking: true,
    deadline: "2026-12-22",
  });
});
it("in sola lettura non offre delega né messaggi", async () => {
  state.readonly = true;
  mount();
  await screen.findByText("Misurare la porta");
  expect(screen.queryByText("Delega")).toBeNull();
  expect(screen.queryByText("+ Delega attività")).toBeNull();
  expect(screen.queryByPlaceholderText("Scrivi un commento...")).toBeNull();
});
it("solo il destinatario può approvare una richiesta", async () => {
  state.role = "company_staff";
  state.actions.mockResolvedValue([
    {
      id: "rev",
      actor: "admin",
      recipient: "me",
      kind: "review",
      subject: "Documenti",
    },
  ]);
  mount();
  fireEvent.click(await screen.findByText("Approva"));
  await waitFor(() =>
    expect(state.action.mock.calls[0][4]).toMatchObject({
      kind: "approve",
      recipient: "admin",
      reference_id: "rev",
    }),
  );
  expect(screen.queryByText("+ Delega attività")).toBeNull();
});
it("la posta cambia perimetro e pagina sul server", async () => {
  state.mail.mockResolvedValue([
    { id: "D", title: "Porta", status: "da_fare", total: 52 },
  ]);
  mount(true);
  fireEvent.click(await screen.findByText("Successiva"));
  await waitFor(() =>
    expect(state.mail).toHaveBeenCalledWith("A", "unread", 1),
  );
  fireEvent.click(screen.getByText("Delegate"));
  await waitFor(() =>
    expect(state.mail).toHaveBeenCalledWith("A", "delegated", 0),
  );
});
it("Silvio apre soltanto una bozza dopo conferma", async () => {
  const capture = vi.fn();
  window.addEventListener("silvio:open-chat", capture, { once: true });
  mount();
  await screen.findByText("Misurare la porta");
  fireEvent.click(screen.getByText("Riassumi la conversazione"));
  expect(capture).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Apri bozza in Silvio"));
  expect(capture.mock.calls[0][0].detail.draft).toContain("parent");
});
import { TaskTranscript } from "@/components/attivita/TaskTranscript";
import { TaskBranch } from "@/components/attivita/TaskBranch";
import type { MailRow } from "@/lib/attivita/collaboration";
import { StrictMode } from "react";
it("recupera il testo nella stessa sessione senza ripristinare destinatari", async () => {
  const first = mount();
  fireEvent.change(
    await screen.findByPlaceholderText("Scrivi un commento..."),
    { target: { value: "Misure parete" } },
  );
  expect(screen.queryByRole("checkbox", { name: /Luca/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Notifica" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Luca/ }));
  expect(screen.getByRole("checkbox", { name: /Luca/ })).toBeChecked();
  first.unmount();
  mount();
  expect(
    await screen.findByPlaceholderText("Scrivi un commento..."),
  ).toHaveValue("Misure parete");
  fireEvent.click(screen.getByRole("button", { name: "Notifica" }));
  expect(
    await screen.findByRole("checkbox", { name: /Luca/ }),
  ).not.toBeChecked();
});
it("non invoca il servizio senza attivazione, poi usa una sola richiesta e permette la revisione", async () => {
  state.invoke.mockResolvedValue({ data: { text: "Rilievo" }, error: null });
  const delegate = vi.fn(),
    clip = new Blob(["test"], { type: "audio/webm" });
  const ui = (auto: boolean) => (
    <StrictMode>
      <TaskTranscript clip={clip} auto={auto} delegate={delegate} />
    </StrictMode>
  );
  const el = render(ui(false));
  expect(state.invoke).not.toHaveBeenCalled();
  el.rerender(ui(true));
  const area = await screen.findByLabelText("Trascrizione");
  expect(state.invoke).toHaveBeenCalledTimes(1);
  expect(state.invoke.mock.calls[0][0]).toBe("silvio-transcribe-audio");
  fireEvent.change(area, { target: { value: "Rilievo cucina" } });
  fireEvent.click(screen.getByText("Delega"));
  expect(delegate).toHaveBeenCalledWith("Rilievo cucina");
});
it("espande gli incarichi su richiesta e lascia la selezione della pagina invariata", async () => {
  state.actions.mockResolvedValue([{ kind: "delegate", id: "child" }]);
  state.mail.mockResolvedValue([
    { id: "child", title: "Misurare vano", status: "da_fare", children: 0 },
  ]);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TaskBranch
          row={{ id: "p", title: "Madre", children: 1 } as MailRow}
          scope="me"
          company="A"
        >
          Madre
        </TaskBranch>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(state.actions).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Incarichi · Madre" }));
  expect(
    await screen.findByRole("link", { name: /Misurare vano/ }),
  ).toHaveAttribute("href", "/azienda/attivita?tab=posta&scheda=child");
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it("aggiorna la conversazione corretta e rilascia il canale alla chiusura", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const on = vi.fn().mockReturnThis();
  const channel = { on, subscribe: vi.fn().mockReturnThis() };
  state.channel.mockReturnValue(channel);
  const view = mount(false, qc);
  await screen.findByText("Misurare la porta");
  expect(state.channel).toHaveBeenCalledWith("task-chat:A:parent:me");
  expect(on.mock.calls[0][1]).toMatchObject({
    event: "INSERT",
    table: "task_comments",
    filter: "task_id=eq.parent",
  });
  on.mock.calls[0][2]();
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: ["task-comments", "parent", "A", "me"],
  });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["task-mail"] });
  view.unmount();
  expect(state.removeChannel).toHaveBeenCalledWith(channel);
});
it("permette di togliere la notifica dal riepilogo mantenendo il testo", async () => {
  mount();
  const input = await screen.findByPlaceholderText("Scrivi un commento...");
  fireEvent.change(input, { target: { value: "Ciao @Luc" } });
  fireEvent.click(await screen.findByText("@Luca Sala"));
  const chip = screen.getByRole("button", { name: "@Luca Sala" });
  fireEvent.click(chip);
  expect(input).toHaveValue("Ciao @Luca Sala ");
  expect(screen.queryByRole("button", { name: "@Luca Sala" })).toBeNull();
});
it("isola la delega e torna alla bozza quando si annulla", async () => {
  mount();
  const comment = await screen.findByPlaceholderText("Scrivi un commento...");
  fireEvent.change(comment, { target: { value: "Da verificare" } });
  fireEvent.click(await screen.findByText("Delega"));
  expect(comment).not.toBeVisible();
  expect(screen.getByText("Conferma")).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "+ Delega attività" }),
  ).toBeNull();
  fireEvent.click(screen.getByText("Annulla"));
  expect(comment).toBeVisible();
  expect(comment).toHaveValue("Da verificare");
  expect(state.action).not.toHaveBeenCalled();
});
it("separa sei sezioni e due strumenti, mantenendo la bozza quando si cambia vista", async () => {
  mount();
  const input = await screen.findByPlaceholderText("Scrivi un commento...");
  fireEvent.change(input, { target: { value: "Rilievo da completare" } });
  const nav = screen.getByRole("group", { name: "Collaborazione" });
  const tools = screen.getByRole("group", { name: "Altri strumenti" });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Messaggi" })).toHaveTextContent(
      "Messaggi1",
    ),
  );
  expect(
    Array.from(nav.querySelectorAll("button"), (b) =>
      b.getAttribute("aria-label"),
    ),
  ).toEqual([
    "Messaggi",
    "Incarichi",
    "Allegati",
    "Checklist",
    "Persone",
    "Cronologia",
  ]);
  expect(
    Array.from(tools.querySelectorAll("button"), (b) => b.textContent),
  ).toEqual(["Cantiere", "Esterni"]);
  for (const name of [
    "Incarichi",
    "Persone",
    "Cronologia",
    "Esterni",
    "Messaggi",
  ]) {
    const button = screen.getByRole("button", { name });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect([
      ...nav.querySelectorAll("[aria-pressed=true]"),
      ...tools.querySelectorAll("[aria-pressed=true]"),
    ]).toHaveLength(1);
    if (name === "Incarichi")
      expect(
        await screen.findByText("Nessun incarico delegato."),
      ).toBeVisible();
    if (name === "Persone")
      expect(
        await screen.findByText("Nessun partecipante trovato."),
      ).toBeVisible();
  }
  expect(input).toBeVisible();
  expect(input).toHaveValue("Rilievo da completare");
  expect(state.action).not.toHaveBeenCalled();
});
it("Rispondi porta al campo di scrittura senza perdere il testo", async () => {
  mount();
  const editor = await screen.findByPlaceholderText("Scrivi un commento...");
  fireEvent.change(editor, { target: { value: "Misure pronte" } });
  fireEvent.click(await screen.findByRole("button", { name: "Rispondi" }));
  expect(editor).toHaveFocus();
  expect(editor).toHaveValue("Misure pronte");
  expect(screen.getByRole("button", { name: "Invia commento" })).toBeEnabled();
  expect(state.action).not.toHaveBeenCalled();
});
it.each([
  ["Segna conversazione come letta", "read"],
  ["Segna come letto", "ack"],
])(
  "distingue la lettura della chat dal singolo messaggio con %s",
  async (name, kind) => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name }));
    await waitFor(() => expect(state.action).toHaveBeenCalledTimes(1));
    expect(state.action.mock.calls[0][4]).toEqual({
      kind,
      recipient: "me",
      ...(kind === "ack" ? { reference_id: "m1" } : {}),
    });
  },
);
