import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { UserActivityLogTab } from "@/components/users/UserActivityLogTab";

type Risposta = { data: unknown[]; error: null | { message: string } };
const leggi = vi.hoisted(() => vi.fn<(tabella: string) => Promise<Risposta>>());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (tabella: string) => {
    const q = {
      select: () => q, eq: () => q, or: () => q, order: () => q, limit: () => q,
      gte: () => q, lte: () => q, in: () => q,
      then: (ok: (r: Risposta) => unknown, ko: (e: unknown) => unknown) => leggi(tabella).then(ok, ko),
    };
    return q;
  } },
}));

const vuoto: Risposta = { data: [], error: null };
const errore: Risposta = { data: [], error: { message: "Lettura fallita" } };
function nota(content: string, contact_id: string | null = null): Risposta {
  return { data: [{ id: content, content, created_at: "2025-03-10T12:00:00Z", contact_id }], error: null };
}
function sospesa() {
  let risolvi!: (risposta: Risposta) => void;
  const promessa = new Promise<Risposta>((resolve) => { risolvi = resolve; });
  return { promessa, risolvi };
}
let client: QueryClient;
const scarica = vi.fn((_file: Blob) => "blob:finto");
const csv = () => screen.getByRole("button", { name: "CSV" });
function apri() {
  render(<QueryClientProvider client={client}><UserActivityLogTab userId="persona" /></QueryClientProvider>);
}
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  leggi.mockReset().mockImplementation(async (tabella) => tabella === "marketing_contact_notes" ? nota("Periodo precedente") : vuoto);
  scarica.mockClear();
  vi.stubGlobal("URL", class extends URL { static createObjectURL = scarica; static revokeObjectURL = vi.fn(); });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { cleanup(); client.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("blocca il CSV a ogni cambio data ed esporta solo il giorno scelto anche se la risposta intermedia arriva per ultima", async () => {
  apri();
  expect(csv()).toBeDisabled();
  await waitFor(() => expect(csv()).toBeEnabled());
  const primaData = sospesa();
  const secondaData = sospesa();
  leggi.mockImplementation((t) => t === "marketing_contact_notes" ? primaData.promessa : Promise.resolve(vuoto));
  fireEvent.change(screen.getByLabelText("Dal giorno"), { target: { value: "2025-03-10" } });
  fireEvent.click(csv());
  expect(scarica).not.toHaveBeenCalled();
  expect(csv()).toBeDisabled();
  await waitFor(() => expect(leggi.mock.calls.filter(([t]) => t === "marketing_contact_notes")).toHaveLength(2));
  leggi.mockImplementation((t) => t === "marketing_contact_notes" ? secondaData.promessa : Promise.resolve(vuoto));
  fireEvent.change(screen.getByLabelText("Al giorno"), { target: { value: "2025-03-10" } });
  expect(csv()).toBeDisabled();
  secondaData.risolvi(nota("Giorno richiesto"));
  await screen.findByText("Giorno richiesto");
  primaData.risolvi(nota("Periodo intermedio"));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  fireEvent.click(csv());
  expect(scarica).toHaveBeenCalledTimes(1);
  const testo = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(scarica.mock.calls[0][0]);
  });
  expect(testo).toContain("Giorno richiesto");
  expect(testo).not.toMatch(/Periodo precedente|Periodo intermedio/);
});

it("blocca il CSV durante il ricaricamento e dopo un errore anche con dati in cache", async () => {
  apri();
  await waitFor(() => expect(csv()).toBeEnabled());
  const attesa = sospesa();
  leggi.mockImplementation(async (t) => {
    if (t !== "marketing_contact_notes") return vuoto;
    await attesa.promessa;
    throw new Error("Rete non disponibile");
  });
  const aggiornamento = client.invalidateQueries({ queryKey: ["user-activity-log"] });
  await waitFor(() => expect(csv()).toBeDisabled());
  attesa.risolvi(vuoto);
  await aggiornamento;
  await screen.findByRole("alert");
  fireEvent.click(csv());
  expect(scarica).not.toHaveBeenCalled();
  leggi.mockImplementation(async (t) => t === "marketing_contact_notes" ? nota("Aggiornata") : vuoto);
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText("Aggiornata");
  expect(csv()).toBeEnabled();
});

it("mantiene leggibili le altre attività ma blocca il CSV se una fonte restituisce un errore", async () => {
  leggi.mockImplementation(async (t) => t === "tasks" ? errore : t === "marketing_contact_notes" ? nota("Nota leggibile") : vuoto);
  apri();
  await screen.findByText("Nota leggibile");
  expect(csv()).toBeDisabled();
  expect(screen.getByRole("alert")).toBeInTheDocument();
});

it("attende i nomi dei contatti e impedisce di esportare se non si leggono", async () => {
  const contatti = sospesa();
  leggi.mockImplementation(async (t) => t === "marketing_contacts" ? contatti.promessa : t === "marketing_contact_notes" ? nota("Nota cliente", "cliente") : vuoto);
  apri();
  await screen.findByText("Nota cliente");
  expect(csv()).toBeDisabled();
  contatti.risolvi(errore);
  await screen.findByRole("alert");
  expect(csv()).toBeDisabled();
  leggi.mockImplementation(async (t) => t === "marketing_contacts" ? { data: [{ id: "cliente", first_name: "Esempio" }], error: null } : vuoto);
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText("Esempio");
  expect(csv()).toBeEnabled();
});

it("passando a un periodo vuoto non mostra le righe precedenti e non offre un CSV vuoto", async () => {
  apri();
  await screen.findByText("Periodo precedente");
  const attesa = sospesa();
  leggi.mockImplementation(async (t) => t === "marketing_contact_notes" ? attesa.promessa : vuoto);
  fireEvent.click(screen.getByRole("button", { name: "Ieri" }));
  expect(screen.queryByText("Periodo precedente")).not.toBeInTheDocument();
  expect(csv()).toBeDisabled();
  attesa.risolvi(vuoto);
  await screen.findByText("Nessun evento nel periodo scelto.");
  expect(csv()).toBeDisabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
