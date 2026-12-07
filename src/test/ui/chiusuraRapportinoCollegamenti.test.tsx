import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const state = vi.hoisted(() => ({ inserts: [] as Record<string, unknown>[], updates: [] as { table: string; values: Record<string, unknown> }[], rpcCalls: [] as Record<string, unknown>[], naviga: vi.fn(), ticketFailures: 0, rpcFailures: 0, uploads: 0 }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" }, effectiveCompany: { id: "azienda" } }) }));
// Le azioni di ticket, interventi e manutenzione hanno test propri: qui interessano i collegamenti.
vi.mock("@/hooks/useManutenzioneAuthorization", () => ({ useManutenzioneAuthorization: () => ({ read: true, crea: true, modifica: true, programma: true, archivia: true, hasOverride: false, loading: false }) }));
vi.mock("@/hooks/useTicketsAuthorization", () => ({ useTicketsAuthorization: () => ({ read: true, apri: true, modifica: true, assegna: true, chiudi: true, hasOverride: false, loading: false }) }));
vi.mock("@/hooks/useInterventiAuthorization", () => ({ useInterventiAuthorization: () => ({ read: true, programma: true, assegna: true, esegui: true, chiudi: true, hasOverride: false, loading: false }) }));
vi.mock("@/components/firma/FirmaDigitaleCanvas", () => ({ FirmaDigitaleCanvas: ({ onFirmaCompleta }: { onFirmaCompleta: (s: string) => void }) => <button onClick={() => onFirmaCompleta("data:image/png;base64,YQ==")}>Firma test</button> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => ({
    insert: (values: Record<string, unknown>) => { state.inserts.push(values); return { select: () => ({ single: async () => ({ data: { id: "nuovo" }, error: null as null }) }) }; },
    update: (values: Record<string, unknown>) => { state.updates.push({ table, values }); return { eq: () => table === "tickets" ? { eq: () => ({ select: () => ({ single: async () => { if (state.ticketFailures > 0) { state.ticketFailures--; return { data: null as null, error: { message: "Errore temporaneo" } }; } return { data: { id: "t1" }, error: null as null }; } }) }) } : Promise.resolve({ error: null }) }; },
  }),
  storage: { from: () => ({ upload: async () => { state.uploads++; return { error: null as null }; }, getPublicUrl: () => ({ data: { publicUrl: "https://example.test/firma.png" } }) }) },
  rpc: async (_name: string, values: Record<string, unknown>) => { state.rpcCalls.push(values); if (state.rpcFailures > 0) { state.rpcFailures--; return { error: { message: "Errore temporaneo" } }; } return { error: null }; },
} }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey[0] === "ticket-chiusura" ? { id: "t1", company_id: "azienda", subject: "Intervento", impianto_id: "impianto", customer: null as null } : queryKey[0] === "piani-chiusura-intervento" ? [{ id: "piano1", titolo: "Visita semestrale" }] : [{ id: "precedente", numero: 1, stato: "firmato", firma_tecnico_url: "firma" }], isLoading: false, isError: false }),
  useMutation: ({ mutationFn, onSuccess, onError }: { mutationFn: () => Promise<void>; onSuccess: () => void; onError: (e: Error) => void }) => ({ mutate: () => { void mutationFn().then(onSuccess).catch(onError); }, isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
import ChiusuraIntervento from "@/pages/azienda/ChiusuraIntervento";
afterEach(() => { cleanup(); state.inserts = []; state.updates = []; state.rpcCalls = []; state.ticketFailures = 0; state.rpcFailures = 0; state.uploads = 0; });

it("crea un nuovo rapportino per l'impianto senza sovrascrivere quello firmato e chiude l'intervento", async () => {
  render(<MemoryRouter initialEntries={["/azienda/assistenza/t1/chiudi"]}><Routes><Route path="/azienda/assistenza/:id/chiudi" element={<ChiusuraIntervento />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  fireEvent.change(screen.getByLabelText("Ore di lavoro effettive"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi materiale" }));
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Guarnizione" } });
  fireEvent.change(screen.getByLabelText("Quantità"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Avanti — Firma" }));
  fireEvent.click(screen.getByRole("button", { name: "Firma test" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(state.updates.some((u) => u.table === "tickets")).toBe(true));
  expect(state.inserts).toHaveLength(1);
  expect(state.inserts[0]).toMatchObject({ ticket_id: "t1", impianto_id: "impianto", numero: 2 });
  expect(state.updates.find((u) => u.table === "rapportini_intervento")?.values).toMatchObject({ materiali_usati: [{ nome: "Guarnizione", quantita: 3, unita: "pz" }] });
  expect(state.updates.find((u) => u.table === "tickets")?.values).toMatchObject({ status: "risolto" });
  expect(state.rpcCalls).toHaveLength(0);
});

it("registra la visita periodica solo quando l'operatore sceglie il piano", async () => {
  render(<MemoryRouter initialEntries={["/azienda/assistenza/t1/chiudi"]}><Routes><Route path="/azienda/assistenza/:id/chiudi" element={<ChiusuraIntervento />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  fireEvent.change(screen.getByLabelText("Collega alla visita periodica (facoltativo)"), { target: { value: "piano1" } });
  fireEvent.click(screen.getByRole("button", { name: "Avanti — Firma" }));
  fireEvent.click(screen.getByRole("button", { name: "Firma test" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(state.rpcCalls).toHaveLength(1));
  expect(state.rpcCalls[0]).toMatchObject({ p_piano_id: "piano1", p_impianto_id: "impianto", p_operazione: "nuovo", p_esito: "ok" });
});

it("ritenta la visita con lo stesso identificativo senza duplicare il rapportino", async () => {
  state.rpcFailures = 1;
  render(<MemoryRouter initialEntries={["/azienda/assistenza/t1/chiudi"]}><Routes><Route path="/azienda/assistenza/:id/chiudi" element={<ChiusuraIntervento />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  fireEvent.change(screen.getByLabelText("Collega alla visita periodica (facoltativo)"), { target: { value: "piano1" } });
  fireEvent.click(screen.getByRole("button", { name: "Avanti — Firma" }));
  fireEvent.click(screen.getByRole("button", { name: "Firma test" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(state.rpcCalls).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(state.rpcCalls).toHaveLength(2));
  expect(state.rpcCalls[1]).toEqual(state.rpcCalls[0]);
  expect(state.inserts).toHaveLength(1);
  expect(state.uploads).toBe(1);
});

it("riprende la chiusura senza riscrivere firma e rapportino dopo un errore sul ticket", async () => {
  state.ticketFailures = 1;
  render(<MemoryRouter initialEntries={["/azienda/assistenza/t1/chiudi"]}><Routes><Route path="/azienda/assistenza/:id/chiudi" element={<ChiusuraIntervento />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  fireEvent.click(screen.getByRole("button", { name: "Avanti — Firma" }));
  fireEvent.click(screen.getByRole("button", { name: "Firma test" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(state.updates.filter((u) => u.table === "tickets")).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
  await waitFor(() => expect(state.updates.filter((u) => u.table === "tickets")).toHaveLength(2));
  expect(state.inserts).toHaveLength(1);
  expect(state.uploads).toBe(1);
  expect(state.updates.filter((u) => u.table === "rapportini_intervento")).toHaveLength(1);
});
