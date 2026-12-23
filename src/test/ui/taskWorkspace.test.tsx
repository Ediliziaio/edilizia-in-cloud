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
  completed: false,
  action: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
  mail: vi.fn(),
  readAll: vi.fn(),
  invoke: vi.fn(),
  emptyThread: false,
  content: [] as {
    id: string;
    user_id: string;
    content: string;
    created_at: string;
  }[],
  actions: vi.fn(),
}));
vi.mock("@/lib/attivita/collaboration", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/attivita/collaboration")>()),
  commitAction: state.action,
  actions: state.actions,
  mail: state.mail,
  markAllRead: state.readAll,
}));
vi.mock("@/hooks/useTaskStatuses", async () => {
  const { DEFAULT_TASK_STATUS_DEFINITIONS } = await import("@/lib/taskStatuses");
  return { useTaskStatuses: () => ({ statuses: DEFAULT_TASK_STATUS_DEFINITIONS }) };
});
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
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
  dateFnsCampo: (): undefined => undefined,
}));
vi.mock("@/lib/profilesLookup", () => ({
  nomeProfilo: (p: { first_name?: string } | undefined, fallback: string) => p?.first_name ?? fallback,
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
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ order: () => ({ limit: async () => ({ data: [] as never[], error: null as null }) }) }),
          order: async () => ({
            data:
              table === "task_checklist_items"
                ? [
                    {
                      id: "c1",
                      title: "Posa",
                      assigned_to: "me",
                      is_completed: false,
                      position: 1,
                    },
                    {
                      id: "c2",
                      title: "Misure",
                      assigned_to: "me",
                      is_completed: true,
                      position: 4,
                    },
                    {
                      id: "c3",
                      title: "Finiture",
                      assigned_to: "luca",
                      is_completed: false,
                      position: 5,
                    },
                  ]
                : state.emptyThread || state.content.length
                  ? state.content
                  : [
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
  state.emptyThread = false;
  state.content = [];
  state.role = "company_admin";
  state.readonly = false;
  state.completed = false;
  sessionStorage.clear();
  state.invoke.mockReset();
  state.action.mockReset();
  state.actions.mockReset().mockResolvedValue([]);
  state.mail.mockReset().mockResolvedValue([]);
});
function mount(
  inbox = false,
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  summary?: { target: HTMLElement; base: string },
  panel?: Parameters<typeof TaskDiscussion>[0]["panel"],
) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        {inbox ? (
          <TaskInbox />
        ) : (
          <TaskDiscussion
            summary={summary}
            panel={panel}
            completed={state.completed}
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
    target: { value: "2099-12-22" },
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
    deadline: "2099-12-22",
  });
});
it("in sola lettura non offre delega né messaggi", async () => {
  state.readonly = true;
  mount();
  await screen.findByText("Misurare la porta");
  expect(screen.queryByText("Delega")).toBeNull();
  expect(screen.queryByText("+ Delega attività")).toBeNull();
  expect(screen.queryByLabelText("Scrivi un commento...")).toBeNull();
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
    await screen.findByLabelText("Scrivi un commento..."),
    { target: { value: "Misure parete" } },
  );
  expect(screen.queryByRole("checkbox", { name: /Luca/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Notifica" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Luca/ }));
  expect(screen.getByRole("checkbox", { name: /Luca/ })).toBeChecked();
  first.unmount();
  mount();
  expect(
    await screen.findByLabelText("Scrivi un commento..."),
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
  const input = await screen.findByLabelText("Scrivi un commento...");
  fireEvent.change(input, { target: { value: "Ciao @Luc" } });
  fireEvent.click(await screen.findByRole("option", { name: "Avvisa Luca Sala" }));
  const chip = screen.getByRole("button", { name: "@Luca Sala" });
  fireEvent.click(chip);
  expect(input).toHaveValue("Ciao @Luca Sala ");
  expect(screen.queryByRole("button", { name: "@Luca Sala" })).toBeNull();
});
it("isola la delega e torna alla bozza quando si annulla", async () => {
  mount();
  const comment = await screen.findByLabelText("Scrivi un commento...");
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
  const input = await screen.findByLabelText("Scrivi un commento...");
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
      expect(await screen.findByText("Responsabile")).toBeVisible();
  }
  expect(input).toBeVisible();
  expect(input).toHaveValue("Rilievo da completare");
  expect(state.action).not.toHaveBeenCalled();
});
it("Rispondi porta al campo di scrittura senza perdere il testo", async () => {
  mount();
  const editor = await screen.findByLabelText("Scrivi un commento...");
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

const assignedJobs = [
  {
    id: "one",
    title: "Verifica umidità",
    status: "da_fare",
    stage: "active",
    due_date: "2001-02-01",
    assigned_to: "luca",
    priority: "alta",
  },
  {
    id: "two",
    title: "Controlla pavimento",
    status: "completata",
    stage: "done",
    due_date: "2000-02-01",
    assigned_to: "luca",
  },
  {
    id: "three",
    title: "Rilievo",
    status: "da_fare",
    stage: "active",
    due_date: null,
    assigned_to: "me",
  },
];
function teamSetup(summary?: Parameters<typeof mount>[2]) {
  state.actions.mockResolvedValue([
    {
      id: "watch",
      kind: "watch",
      recipient: "luca",
      actor: "me",
      created_at: "2026-03-01",
    },
    ...assignedJobs.map((j) => ({
      id: j.id,
      kind: "delegate",
      recipient: j.assigned_to,
      actor: "me",
      created_at: "2026-02-12",
      blocking: j.id !== "three",
      subject: j.title,
    })),
  ]);
  state.mail.mockResolvedValue(assignedJobs);
  mount(false, undefined, summary);
}
async function tab(name: string) {
  await screen.findByText("Misurare la porta");
  fireEvent.click(screen.getByRole("button", { name }));
}
it("unisce responsabile e osservatore, passa ai suoi aperti e rimuove il filtro", async () => {
  teamSetup();
  await tab("Persone");
  expect(await screen.findByText("Responsabile")).toBeVisible();
  expect(screen.getByText("Osservatore")).toBeVisible();
  expect(screen.getByText("Partecipanti · 1")).toBeVisible();
  fireEvent.click(
    await screen.findByRole("button", { name: /Incarichi · Aperti/ }),
  );
  expect(screen.getByText("Verifica umidità")).toBeVisible();
  expect(screen.queryByText("Rilievo")).toBeNull();
  expect(screen.queryByText("Controlla pavimento")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Luca Sala" }));
  expect(screen.getByText("Rilievo")).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
});
it("ordina le scadenze, filtra i blocchi e non considera in ritardo le concluse", async () => {
  teamSetup();
  await tab("Incarichi");
  const first = await screen.findByRole("link", { name: /Verifica umidità/ });
  expect(first).toHaveAttribute(
    "href",
    "/azienda/attivita?tab=posta&scheda=one",
  );
  expect(screen.getAllByRole("link")[0]).toBe(first);
  expect(screen.getByRole("button", { name: /In ritardo/ })).toHaveTextContent(
    "1",
  );
  fireEvent.click(screen.getByRole("button", { name: /Bloccante/ }));
  expect(screen.getAllByRole("link")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /Tutti/ }));
  fireEvent.change(screen.getByLabelText("Cerca attività"), {
    target: { value: "umidita luca" },
  });
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(state.action).not.toHaveBeenCalled();
});
it("non mostra percentuali o titoli ricavati da deleghe non accessibili", async () => {
  teamSetup();
  state.mail.mockResolvedValue(assignedJobs.slice(1));
  await tab("Incarichi");
  expect(await screen.findByText(/Incarico non disponibile/)).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByText("Verifica umidità")).toBeNull();
});
it("delega con destinatario precompilato e attende la conferma", async () => {
  teamSetup();
  await tab("Persone");
  fireEvent.click(await screen.findByRole("button", { name: "Delega" }));
  expect(
    screen.getByRole("combobox", { name: "Destinatario" }),
  ).toHaveTextContent("Luca Sala");
  expect(screen.getByText("Conferma")).toBeDisabled();
  expect(state.action).not.toHaveBeenCalled();
});
it("mantiene il ruolo attuale fino alla conferma del cambio", async () => {
  teamSetup();
  await tab("Persone");
  fireEvent.click(
    await screen.findByRole("button", { name: "Aggiungi persona" }),
  );
  await scegliNelMenu("Destinatario", "Luca Sala");
  fireEvent.click(screen.getByRole("button", { name: "Osservatore" }));
  expect(screen.getByText("Conferma")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Collaboratore" }));
  expect(state.action).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Conferma"));
  await waitFor(() => expect(state.action).toHaveBeenCalledTimes(1));
  expect(state.action.mock.calls[0][4]).toMatchObject({
    kind: "invite",
    recipient: "luca",
  });
});
it("chiede conferma per rimuovere un ruolo e consente di annullare", async () => {
  teamSetup();
  await tab("Persone");
  fireEvent.keyDown(
    await screen.findByRole("button", { name: /Altre azioni · Luca/ }),
    { key: "ArrowDown" },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: /Rimuovi/ }));
  expect(screen.getByText(/Conferma rimozione/)).toBeVisible();
  fireEvent.click(screen.getByText("Annulla"));
  expect(state.action).not.toHaveBeenCalled();
});
it("non propone nuove deleghe su una scheda conclusa", async () => {
  state.completed = true;
  teamSetup();
  await tab("Persone");
  expect(screen.queryByRole("button", { name: /Delega/ })).toBeNull();
  await tab("Incarichi");
  expect(
    screen.queryByRole("button", { name: "Richiedi approvazione" }),
  ).toBeNull();
});
it("in sola lettura filtra gli incarichi ma non gestisce i partecipanti", async () => {
  state.readonly = true;
  teamSetup();
  await tab("Persone");
  expect(screen.queryByRole("button", { name: "Aggiungi persona" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Altre azioni/ })).toBeNull();
  await tab("Incarichi");
  expect(await screen.findByRole("button", { name: /Aperti/ })).toBeEnabled();
  expect(state.action).not.toHaveBeenCalled();
});
it("la ricerca nei messaggi non nasconde niente nella cronologia", async () => {
  state.content = [
    "Misurare la porta",
    "Rilievo quote",
    "Consegna martedì",
    ...["Uno", "Due", "Tre", "Quattro", "Cinque"],
  ].map((content, i) => ({
    content,
    id: String(i),
    user_id: "luca",
    created_at: "2026-03-01",
  }));
  teamSetup();
  const search = await screen.findByLabelText("Cerca nei messaggi");
  fireEvent.change(search, { target: { value: "martedi" } });
  expect(screen.queryByText("Misurare la porta")).toBeNull();
  expect(screen.getByText("Consegna martedì")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cronologia" }));
  expect(await screen.findByText("Controlla pavimento")).toBeVisible();
  expect(screen.getByText("Verifica umidità")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Messaggi" }));
  expect(screen.getByLabelText("Cerca nei messaggi")).toHaveValue("martedi");
});
it("nella checklist Miei mostra solo le voci aperte della persona corrente", async () => {
  mount();
  await tab("Checklist");
  fireEvent.click(await screen.findByRole("button", { name: /Miei/ }));
  expect(screen.getByText("Posa")).toBeVisible();
  expect(screen.queryByText("Misure")).toBeNull();
  expect(screen.queryByText("Finiture")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Conclusi/ }));
  expect(screen.getByText("Misure")).toBeVisible();
});
it("carica 101 incarichi in tre pagine e mantiene l'ultimo ricercabile", async () => {
  const tasks = Array.from({ length: 101 }, (_, i) => ({
    ...assignedJobs[0],
    id: String(i),
    title: "Test " + i,
  }));
  state.actions.mockResolvedValue(
    tasks.map((t) => ({
      id: t.id,
      actor: "me",
      recipient: "luca",
      kind: "delegate",
    })),
  );
  state.mail.mockImplementation(async (_c, _mode, _page, ids: string[]) =>
    tasks.filter((t) => ids.includes(t.id)),
  );
  mount();
  await tab("Incarichi");
  fireEvent.change(await screen.findByLabelText("Cerca attività"), {
    target: { value: "Test 100" },
  });
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByText("Test 100")).toBeVisible();
  expect(state.mail.mock.calls.map((c) => c[3].length)).toEqual([50, 50, 1]);
});
it("il nuovo tentativo dopo un errore ripristina gli incarichi", async () => {
  teamSetup();
  state.mail.mockRejectedValueOnce(Error("offline"));
  await tab("Incarichi");
  fireEvent.click(
    await screen.findByRole("button", { name: /Incarichi non disponibili/ }),
  );
  expect(await screen.findByText("Rilievo")).toBeVisible();
});
it("limita l'elenco ai collaboratori e cerca per nome fra i partecipanti", async () => {
  state.actions.mockResolvedValue(
    ["invite", "watch", "watch"].map((kind, i) => ({
      kind,
      id: String(i),
      recipient: "staff" + i,
      actor: "me",
      created_at: "2026-12-01",
    })),
  );
  mount();
  await tab("Persone");
  fireEvent.click(
    await screen.findByRole("button", { name: /Collaboratore 1/ }),
  );
  expect(screen.queryByText("Responsabile")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Tutti 4/ }));
  fireEvent.change(screen.getByLabelText("Cerca per nome"), {
    target: { value: "sala" },
  });
  expect(screen.getByText("Responsabile")).toBeVisible();
  expect(screen.queryByText("Osservatore", { selector: "span" })).toBeNull();
  expect(screen.getByRole("button", { name: "Osservatore 0" })).toBeVisible();
});

it("ordina le sottoattività accanto al modulo e apre la delega senza inviarla", async () => {
  const target = document.createElement("div");
  document.body.append(target);
  teamSetup({ target, base: "/azienda/attivita" });
  await waitFor(() => expect(target.querySelectorAll("a")).toHaveLength(3));
  expect(target.querySelector("progress")?.value).toBe(1);
  expect(target.querySelector("a")?.target).toBe("_blank");
  fireEvent.change(target.querySelector("select")!, { target: { value: "date" } });
  expect(target.querySelector("a")?.textContent).toContain("Controlla pavimento");
  fireEvent.change(target.querySelector("select")!, { target: { value: "priority" } });
  expect(target.querySelector("a")?.textContent).toContain("Verifica umidità");
  fireEvent.click(target.querySelector("button")!);
  // Si apre sotto la propria riga: la riga resta, e la conversazione accanto non cambia.
  const field = await screen.findByLabelText("Risultato richiesto");
  expect(target.contains(field)).toBe(true);
  expect(target.querySelector("[data-delega]")).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByLabelText("Scrivi un commento...")).toBeVisible();
  expect(state.action).not.toHaveBeenCalled();
  target.remove();
});
it("il riepilogo dello staff non offre la delega e nasconde i dati non accessibili", async () => {
  state.role = "company_staff";
  const target = document.createElement("div");
  teamSetup({ target, base: "/azienda/attivita" });
  state.mail.mockResolvedValue(assignedJobs.slice(1));
  await waitFor(() => expect(target.querySelectorAll("a")).toHaveLength(2));
  expect(target.textContent).not.toContain("Verifica umidità");
  expect(target.querySelector("progress")).toBeNull();
  expect(target.textContent).not.toContain("Delega");
  expect(target.querySelector('[aria-label^="Cambia assegnatario"]')).toBeNull();
  expect(target.querySelector('[aria-label="Cambia priorità · Rilievo"]')).not.toBeNull();
  expect(target.querySelector('[aria-label="Cambia priorità · Controlla pavimento"]')).toBeNull();
});

it("avvia una menzione nella conversazione vuota senza inviare il messaggio", async () => {
  state.emptyThread = true;
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Menziona" }));
  const editor = screen.getByLabelText("Scrivi un commento...");
  expect(editor).toHaveFocus();
  expect(editor).toHaveValue("@");
  expect(screen.getByRole("option", { name: "Avvisa Luca Sala" })).toBeVisible();
  expect(state.action).not.toHaveBeenCalled();
});

it("con la chiocciola sceglie da tastiera a chi assegnare, senza inviare", async () => {
  state.emptyThread = true;
  mount();
  const editor = await screen.findByLabelText("Scrivi un commento...");
  fireEvent.change(editor, { target: { value: "Porta i colori @lu" } });
  const target = await screen.findByRole("option", { name: "Assegna a Luca Sala" });
  while (target.getAttribute("aria-selected") !== "true") fireEvent.keyDown(editor, { key: "ArrowDown" });
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(editor).toHaveValue("Porta i colori ");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("button", { name: "Annulla assegnazione" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Assegna" })).toBeEnabled();
  expect(state.action).not.toHaveBeenCalled();
});

it("Esc chiude solo l'elenco della chiocciola e chi non è amministratore non può assegnare", async () => {
  state.role = "company_staff";
  mount();
  const editor = await screen.findByLabelText("Scrivi un commento...");
  fireEvent.change(editor, { target: { value: "Ciao @" } });
  await screen.findByRole("option", { name: "Avvisa Luca Sala" });
  expect(screen.queryByRole("option", { name: /^Assegna a/ })).toBeNull();
  const outside = vi.fn();
  document.addEventListener("keydown", outside, true);
  fireEvent.keyDown(editor, { key: "Escape" });
  document.removeEventListener("keydown", outside, true);
  expect(outside).not.toHaveBeenCalled();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(editor).toHaveValue("Ciao @");
});

it("Regia espande una riga di tabella senza aprire o selezionare la madre", async () => {
  state.actions.mockResolvedValue([{kind:"delegate",id:"child"}]);
  state.mail.mockResolvedValue([{id:"child",title:"Verifica posa",status:"da_fare",children:0}]);
  const open = vi.fn();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <table><tbody><TaskBranch row={{id:"p",title:"Madre",children:1} as MailRow} scope="me" company="A" columns={4}>
      {toggle=><tr onClick={open}><td>{toggle}Madre</td></tr>}
    </TaskBranch></tbody></table>
  </QueryClientProvider></MemoryRouter>);
  const toggle = screen.getByRole("button",{name:"Incarichi · Madre"});
  fireEvent.click(toggle);
  const link = await screen.findByRole("link",{name:/Verifica posa/});
  expect(link.closest("td")).toHaveAttribute("colspan","4");
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  expect(screen.queryAllByRole("row")).toHaveLength(1);
});

it("Posta mostra i totali server e segna la singola conversazione come letta",async()=>{
  state.mail.mockResolvedValue([{id:"c",title:"Cantiere",total:87,unread:2,status:"da_fare"}]);
  state.action.mockResolvedValue(null);
  mount(true);
  fireEvent.click(await screen.findByRole("button",{name:"Segna come letto · Cantiere"}));
  await waitFor(()=>expect(state.action).toHaveBeenCalledWith("A","c","me",expect.any(String),{kind:"read",recipient:"me"}));
  expect(await screen.findByRole("button",{name:/Menzioni.*87/})).toBeVisible();
});

it("esclude il primo approvatore dal secondo livello",async()=>{
 state.actions.mockResolvedValue([
 {kind:"approve",actor:"luca",recipient:"me",reference_id:"rev",id:"ok"},
 {kind:"review",id:"rev",actor:"me",recipient:"luca",subject:"Verbale"}
 ]);
 mount();await tab("Persone");
 fireEvent.click(await screen.findByRole("button",{name:/Richiedi un secondo livello/}));
 expect(screen.getByDisplayValue("Secondo livello · Verbale")).toBeVisible();
 expect(screen.getByText("Conferma")).toBeDisabled();
 expect(state.action).not.toHaveBeenCalled();
});

it("Posta cerca e ordina senza segnare le attività come lette e mantiene le viste secondarie", async () => {
  state.mail.mockResolvedValue([
    {id:"a",title:"Posa infissi",status:"da_fare",total:2,unread:2,due_date:"2026-10-19"},
    {id:"b",title:"Rilievo misure",status:"da_fare",total:2,unread:1,due_date:"2026-10-12"},
  ]);
  mount(true);
  await screen.findByText("Posa infissi");
  fireEvent.change(screen.getByLabelText("Ordina per"),{target:{value:"date"}});
  expect(screen.getAllByRole("button",{name:/Posa infissi|Rilievo misure/})[0]).toHaveTextContent("Rilievo misure");
  fireEvent.change(screen.getByLabelText("Cerca attività"),{target:{value:"INFISSI"}});
  expect(screen.queryByText("Rilievo misure")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Altre viste"}));
  fireEvent.click(screen.getByRole("button",{name:"Scadute"}));
  await waitFor(()=>expect(state.mail).toHaveBeenCalledWith("A","late",0));
  expect(screen.getByLabelText("Cerca attività")).toHaveValue("");
  expect(state.action).not.toHaveBeenCalled();
});
it("Posta in sola lettura non offre la conferma di lettura",async()=>{
  state.readonly=true;
  state.mail.mockResolvedValue([{id:"a",title:"Cantiere",status:"da_fare",total:1,unread:3}]);
  mount(true);
  await screen.findByText("Cantiere");
  expect(screen.queryByRole("button",{name:/Segna come letto/})).toBeNull();
  expect(screen.queryByText("Successiva")).toBeNull();
});

it("Posta permette di leggere una nuova assegnazione anche senza commenti", async () => {
  state.mail.mockResolvedValue([{id:"a",title:"Posa",total:1,unread:0,new_assignment:true,status:"da_fare"}]);
  state.action.mockImplementation(async () => { state.mail.mockResolvedValue([]); });
  mount(true);
  expect(await screen.findByText("Nuova assegnazione")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Segna come letto · Posa"}));
  await waitFor(()=>expect(screen.queryByText("Posa")).toBeNull());
  expect(state.action).toHaveBeenCalledTimes(1);
});

it("Esc chiude solo la delega e riaprendola il testo c'è ancora; Annulla lo butta", async () => {
  const target = document.createElement("div");
  document.body.append(target);
  teamSetup({ target, base: "/azienda/attivita" });
  await waitFor(() => expect(target.querySelectorAll("a")).toHaveLength(3));
  const row = () => target.querySelector<HTMLElement>("[data-delega]")!;
  const outside = vi.fn();
  document.addEventListener("keydown", outside);
  fireEvent.click(row());
  fireEvent.change(await screen.findByLabelText("Risultato richiesto"), { target: { value: "Porta le chiavi" } });
  fireEvent.keyDown(screen.getByLabelText("Risultato richiesto"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByLabelText("Risultato richiesto")).toBeNull());
  expect(outside).not.toHaveBeenCalled();
  document.removeEventListener("keydown", outside);
  fireEvent.click(row());
  expect(await screen.findByLabelText("Risultato richiesto")).toHaveValue("Porta le chiavi");
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  await waitFor(() => expect(screen.queryByLabelText("Risultato richiesto")).toBeNull());
  fireEvent.click(row());
  expect(await screen.findByLabelText("Risultato richiesto")).toHaveValue("");
  expect(state.action).not.toHaveBeenCalled();
  target.remove();
});

it("Posta segna tutte come lette solo dopo la conferma, con un unico salvataggio", async () => {
  state.mail.mockResolvedValue([
    {id:"a",title:"Posa",status:"da_fare",total:2,unread:2},
    {id:"b",title:"Rilievo",status:"da_fare",total:2,unread:0,new_request:true},
  ]);
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  mount(true);
  const all = await screen.findByRole("button", { name: "Segna tutte come lette" });
  fireEvent.click(all);
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  expect(state.readAll).not.toHaveBeenCalled();
  ask.mockReturnValue(true);
  fireEvent.click(all);
  await waitFor(() => expect(state.readAll).toHaveBeenCalledWith("A", ["a", "b"], "me"));
  expect(state.readAll).toHaveBeenCalledTimes(1);
  ask.mockRestore();
});
