import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnteprimaHub } from "@/components/marketing/preventivi/AnteprimaHub";
import type { UnifiedRow } from "@/components/marketing/preventivi/UnifiedPreventiviList";

const finti = vi.hoisted(() => ({
  righe: {} as Record<string, unknown>,
  note: [] as Record<string, unknown>[],
  permessi: {} as Record<string, boolean>,
  vistaDi: null as string | null,
  accesso: undefined as { edit: boolean } | undefined,
  inserisci: vi.fn(),
  attivita: [] as unknown[],
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ intlCampo: () => "it-IT", useT: () => (s: string, v?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v?.[k] ?? "")) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => finti.permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "a" }, viewAsUserId: finti.vistaDi }) }));
vi.mock("@/lib/commercial/api", async (vero) => ({ ...(await vero<object>()), enrichCommercialOpportunities: async (righe: object[]) => righe.map((x) => ({ ...x, commercial_access: finti.accesso })) }));
vi.mock("@/components/marketing/preventivi/CronologiaInvii", () => ({ CronologiaInvii: (): null => null }));
vi.mock("@/components/tasks/LinkedTasks", () => ({ LinkedTasks: (p: { opportunityId?: string; contactId?: string }) => <p>elenco {p.opportunityId ?? p.contactId}</p> }));
vi.mock("@/components/tasks/TaskDialog", () => ({
  TaskDialog: ({ open, task, onSaved }: { open: boolean; task: unknown; onSaved: () => void }) => {
    if (!open) return null;
    finti.attivita.push(task);
    return <button type="button" onClick={onSaved}>salva attività finta</button>;
  },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const riga = finti.righe[tabella] ?? null;
  const righe = tabella === "marketing_contact_notes" ? finti.note : riga ? [riga] : [];
  const q: Record<string, unknown> = {
    maybeSingle: () => Promise.resolve({ data: riga, error: null }),
    then: (f: (v: unknown) => unknown) => Promise.resolve({ data: righe, error: null }).then(f),
    insert: (v: unknown) => finti.inserisci(v),
  };
  for (const m of ["select", "eq", "is", "in", "or", "order", "limit", "range"]) q[m] = () => q;
  return q;
} } }));

const computo: UnifiedRow = {
  id: "d", tipo: "computo", numero: "OFF-1", cliente: "Rossi", commerciale_id: null, commerciale_nome: null,
  stato_unif: "bozza", stato_raw: "bozza", totale: 100, data: "2026-12-22", href: "/computo",
};
const chiudi = vi.fn();
const monta = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <AnteprimaHub r={computo} company="a" chiudi={chiudi} />
</MemoryRouter></QueryClientProvider>);
const campo = () => screen.findByRole("textbox", { name: "Nuovo appunto" });
const scrivi = async (testo: string) => {
  const c = await campo();
  fireEvent.change(c, { target: { value: testo } });
  return c;
};
const soloContatto = () => {
  finti.righe.computo_preventivo_drafts = { contatto: "c1", cliente: "", opportunita: null, indirizzo: "" };
  delete finti.righe.marketing_opportunities;
};
const salva = () => screen.getByRole("button", { name: "Salva appunto" });

beforeEach(() => {
  vi.clearAllMocks();
  finti.vistaDi = null;
  finti.accesso = undefined;
  finti.attivita = [];
  finti.note = [];
  finti.inserisci.mockResolvedValue({ error: null });
  finti.permessi = {
    canEditPreventivi: true, canViewMarketingContacts: true, canEditMarketingContacts: true,
    canEditMarketingOpportunities: true, canViewMarketingActivities: true,
  };
  finti.righe = {
    computo_preventivo_drafts: { contatto: "c1", cliente: "", opportunita: "o1", indirizzo: "Via Roma 1" },
    marketing_contacts: { id: "c1", first_name: "Mario", last_name: "Rossi" },
    marketing_opportunities: { id: "o1", name: "Tetto Rossi", contact_id: "c2", pipeline_id: "p1" },
  };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("l'appunto va sull'opportunità con il contatto DELL'OPPORTUNITÀ, poi il campo si svuota", async () => {
  monta();
  const c = await scrivi("  Richiamare lunedì per lo sconto ");
  fireEvent.click(salva());
  await waitFor(() => expect(c).toHaveValue(""));
  expect(finti.inserisci).toHaveBeenCalledWith({ contact_id: "c2", opportunity_id: "o1", company_id: "a", content: "Richiamare lunedì per lo sconto", created_by: "u" });
});

it("senza opportunità l'appunto va sul solo contatto e le attività pure", async () => {
  soloContatto();
  finti.note = [
    { id: "n1", content: "Generico", created_at: "2026-12-20T10:00:00Z", opportunity_id: null },
    { id: "n2", content: "Di un'altra trattativa", created_at: "2026-12-19T10:00:00Z", opportunity_id: "zz" },
  ];
  monta();
  expect(await screen.findByText("Generico")).toBeInTheDocument();
  expect(screen.queryByText("Di un'altra trattativa")).toBeNull();
  expect(screen.getByText("elenco c1")).toBeInTheDocument();
  await scrivi("Passa in negozio");
  fireEvent.keyDown(await campo(), { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(finti.inserisci).toHaveBeenCalledWith(expect.objectContaining({ contact_id: "c1", opportunity_id: null })));
});

it("senza contatto né opportunità: niente riquadro, e le attività dicono cosa manca", async () => {
  finti.righe = { computo_preventivo_drafts: { contatto: null, cliente: null, opportunita: null } };
  monta();
  expect(await screen.findByText("Per seguire le attività serve un contatto o un'opportunità.")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Nuovo appunto" })).toBeNull();
});

it("i primi tre appunti, poi «Mostra tutti»", async () => {
  finti.note = [1, 2, 3, 4].map((i) => ({ id: `n${i}`, content: `Appunto ${i}`, created_at: "2026-12-20T10:00:00Z", opportunity_id: "o1" }));
  monta();
  expect(await screen.findByText("Appunto 3")).toBeInTheDocument();
  expect(screen.queryByText("Appunto 4")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mostra tutti (4)" }));
  expect(screen.getByText("Appunto 4")).toBeInTheDocument();
});

it("se il salvataggio fallisce il testo resta", async () => {
  finti.inserisci.mockResolvedValue({ error: new Error("duplicate key value") });
  monta();
  const c = await scrivi("Non perdermi");
  fireEvent.click(salva());
  expect(await screen.findByText(/Salvataggio non confermato/)).toBeInTheDocument();
  expect(c).toHaveValue("Non perdermi");
});

it("doppio clic e tasti ripetuti: un solo invio", async () => {
  let fine: (v: { error: null }) => void = () => undefined;
  finti.inserisci.mockReturnValue(new Promise((ok) => { fine = ok; }));
  monta();
  const c = await scrivi("Una volta");
  const bottone = salva();
  fireEvent.click(bottone);
  fireEvent.click(bottone);
  fireEvent.keyDown(c, { key: "Enter", metaKey: true });
  await waitFor(() => expect(finti.inserisci).toHaveBeenCalled());
  fine({ error: null });
  await waitFor(() => expect(c).toHaveValue(""));
  expect(finti.inserisci).toHaveBeenCalledTimes(1);
});

it("«Assegna come attività» passa titolo, note e collegamenti, sempre lo stesso oggetto", async () => {
  monta();
  const testo = "Richiamare lunedì per lo sconto\nVuole il 10% sul totale";
  const c = await scrivi(testo);
  fireEvent.click(screen.getByRole("button", { name: "Assegna come attività" }));
  expect(finti.attivita[0]).toMatchObject({
    title: "Richiamare lunedì per lo sconto", notes: testo,
    opportunity_id: "o1", contact_id: "c2", category: "opportunita", assigned_to: "u",
  });
  fireEvent.click(screen.getByRole("button", { name: "salva attività finta" }));
  expect(c).toHaveValue("");
  expect(new Set(finti.attivita).size).toBe(1);
  expect(finti.inserisci).not.toHaveBeenCalled();
});

it("un testo breve diventa solo il titolo dell'attività", async () => {
  monta();
  await scrivi("Richiamare lunedì");
  fireEvent.click(screen.getByRole("button", { name: "Assegna come attività" }));
  expect(finti.attivita[0]).toMatchObject({ title: "Richiamare lunedì", notes: "" });
});

it.each([
  ["ruolo in sola lettura", () => { finti.permessi.solaLettura = true; }],
  ["vista di un altro utente", () => { finti.vistaDi = "altro"; }],
  ["senza il permesso sui contatti", () => { finti.permessi.canEditMarketingContacts = false; }],
])("%s: si legge ma non si scrive", async (_, prepara) => {
  prepara();
  finti.note = [{ id: "n1", content: "Già scritto", created_at: "2026-12-20T10:00:00Z", opportunity_id: "o1" }];
  monta();
  expect(await screen.findByText("Già scritto")).toBeInTheDocument();
  expect(screen.getByText("Appunti in sola lettura")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Nuovo appunto" })).toBeNull();
});

it("chi non può vedere i contatti non vede gli appunti", async () => {
  finti.permessi = { canEditPreventivi: true };
  finti.righe.quotes = { id: "q1", status: "bozza", internal_notes: "" };
  monta();
  expect(await screen.findByRole("textbox", { name: "Note interne" })).toBeInTheDocument();
  expect(screen.queryByText("Appunti")).toBeNull();
});

it("la nota interna vuota sparisce quando ci sono gli appunti", async () => {
  finti.righe.quotes = { id: "q1", status: "bozza", internal_notes: "" };
  monta();
  await campo();
  expect(screen.queryByRole("textbox", { name: "Note interne" })).toBeNull();
});

it("la nota interna già scritta resta, e si può modificare", async () => {
  finti.righe.quotes = { id: "q1", status: "bozza", internal_notes: "Sconto concordato" };
  monta();
  await campo();
  // Un campo solo dove scrivere: la nota già scritta si legge, e si apre con «Modifica».
  expect(screen.queryByRole("textbox", { name: "Note interne" })).toBeNull();
  expect(screen.getByText("Sconto concordato")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
  expect(screen.getByRole("textbox", { name: "Note interne" })).toHaveValue("Sconto concordato");
  // «Annulla» c'è subito, ed Esc chiude la correzione senza chiudere il popup.
  expect(screen.getByRole("button", { name: "Annulla" })).toBeEnabled();
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Note interne" }), { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: "Note interne" })).toBeNull();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
});

it("chiudendo con un appunto non salvato chiede conferma", async () => {
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
  monta();
  await scrivi("Da salvare");
  fireEvent.click(screen.getByRole("button", { name: /close|chiudi/i }));
  expect(conferma).toHaveBeenCalled();
  expect(chiudi).not.toHaveBeenCalled();
});

it("un link del popup con un appunto non salvato chiede conferma prima di uscire", async () => {
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
  monta();
  await scrivi("Da salvare");
  const apri = screen.getByRole("link", { name: "Modifica preventivo" });
  expect(fireEvent.click(apri)).toBe(false);
  expect(conferma).toHaveBeenCalledTimes(1);
  expect(await campo()).toHaveValue("Da salvare");
});

it("Esc mentre si corregge un appunto annulla la correzione e lascia aperto il popup", async () => {
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
  finti.permessi.isAdmin = true;
  finti.note = [{ id: "n1", content: "Già scritto", created_at: "2026-12-20T10:00:00Z", opportunity_id: "o1" }];
  monta();
  await screen.findByText("Già scritto");
  await campo();
  fireEvent.click(screen.getByRole("button", { name: "Modifica nota" }));
  const testo = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Testo della nota" });
  expect(testo.selectionStart).toBe("Già scritto".length);
  fireEvent.change(testo, { target: { value: "Corretto a metà" } });
  // Con la correzione a metà la X chiede conferma…
  fireEvent.click(screen.getByRole("button", { name: /close|chiudi/i }));
  expect(conferma).toHaveBeenCalledTimes(1);
  expect(chiudi).not.toHaveBeenCalled();
  // …ed Esc chiude solo la correzione.
  fireEvent.keyDown(testo, { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: "Testo della nota" })).toBeNull();
  expect(screen.getByRole("button", { name: "Modifica nota" })).toHaveFocus();
  expect(chiudi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /close|chiudi/i }));
  expect(conferma).toHaveBeenCalledTimes(1);
  expect(chiudi).toHaveBeenCalledTimes(1);
});

it("se l'opportunità è di sola lettura resta la nota interna dove scrivere", async () => {
  finti.accesso = { edit: false };
  finti.righe.quotes = { id: "q1", status: "bozza", internal_notes: "" };
  monta();
  expect(await screen.findByText("Appunti in sola lettura")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Note interne" })).toBeInTheDocument();
});
