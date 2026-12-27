import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContestoStatistiche, creaMetricheGuide } from "@/components/guide/statisticheGuide";
import SupportChannelDialog from "@/components/layouts/SupportChannelDialog";

const api = vi.hoisted(() => ({ invoke: vi.fn(), requested: vi.fn(), error: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "io" }, profile: { id: "io", company_id: "a" }, effectiveCompany: { id: "a", name: "Azienda A" } }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: api.invoke } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: api.error } }));

const original = HTMLElement.prototype.scrollIntoView;
const privato = "Nota solo per Silvio";
const visibile = "Posso aprirti un ticket al supporto?";
const bottone = (name: string) => screen.getByRole("button", { name });
const cambia = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } });
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  api.invoke.mockReset().mockResolvedValueOnce({
    data: { reply: visibile, suggest_escalation: true, suggested_title: privato, suggested_priority: "alta" },
  });
  api.error.mockReset();
  api.requested.mockReset();
});
afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = original;
});

async function apri() {
  const metriche = creaMetricheGuide();
  render(<ContestoStatistiche.Provider value={metriche}>
    <SupportChannelDialog open onOpenChange={vi.fn()} onOpenChat={vi.fn()} onRequested={api.requested} />
  </ContestoStatistiche.Provider>);
  fireEvent.click(screen.getByText("Silvio Assistente AI"));
  const chat = screen.getByPlaceholderText("Scrivi a Silvio...");
  cambia(chat, privato);
  fireEvent.keyDown(chat, { key: "Enter" });
  fireEvent.click(await screen.findByRole("button", { name: "Apri ticket al supporto" }));
  const titolo = screen.getByLabelText("Titolo *");
  const descrizione = screen.getByLabelText("Descrizione *");
  expect(titolo).toHaveValue("");
  expect(descrizione).toHaveValue("");
  expect(bottone("Anteprima")).toBeDisabled();
  cambia(titolo, "Corso assente");
  cambia(descrizione, "Non trovo il corso.");
  return metriche;
}

it("mostra una bozza modificabile e invia soltanto i messaggi confermati", async () => {
  const metriche = await apri();
  const proprio = () => screen.getByRole("checkbox", { name: /Nota solo per Silvio/ });
  const ai = () => screen.getByRole("checkbox", { name: /Posso aprirti/ });
  expect(proprio()).not.toBeChecked();
  fireEvent.click(ai());
  fireEvent.click(proprio());
  fireEvent.click(bottone("Anteprima"));
  expect(screen.getByText(privato)).toBeVisible();
  expect(screen.getByText("Azienda A")).toBeVisible();
  fireEvent.click(bottone("Modifica"));
  expect(proprio()).toBeChecked();
  fireEvent.click(proprio());
  cambia(screen.getByLabelText("Descrizione *"), "Corso non visibile.");
  fireEvent.click(bottone("Anteprima"));
  expect(api.invoke).toHaveBeenCalledTimes(1); // solo la chat
  expect(screen.queryByText(privato)).toBeNull();
  expect(screen.getByText(visibile)).toBeVisible();
  expect(screen.getByText("Corso non visibile.")).toBeVisible();

  api.invoke.mockResolvedValueOnce({ data: { ticket_id: "ABC123" } });
  fireEvent.click(bottone("Apri ticket"));
  expect(await screen.findByText("#ABC123")).toBeVisible();
  expect(api.invoke).toHaveBeenLastCalledWith("support-ai-chat", { body: {
    action: "escalate", company_id: "a", titolo: "Corso assente", descrizione: "Corso non visibile.", priorita: "alta",
    conversation: [{ role: "assistant", content: visibile, included: true }],
  } });
  expect(api.requested).toHaveBeenCalledOnce();
  expect(metriche.leggi().conteggi).toEqual({ ticket: 1 });
});

it("può escludere tutta la chat e conserva l’anteprima se manca la conferma", async () => {
  const metriche = await apri();
  fireEvent.click(screen.getByRole("checkbox", { name: /Nota solo per Silvio/ }));
  fireEvent.click(bottone("Escludi tutti"));
  fireEvent.click(bottone("Anteprima"));
  expect(screen.getByText("Nessun messaggio della chat allegato.")).toBeVisible();
  api.invoke.mockResolvedValueOnce({ data: {} });
  fireEvent.click(bottone("Apri ticket"));
  await waitFor(() => expect(api.error).toHaveBeenCalledOnce());
  expect(api.requested).not.toHaveBeenCalled();
  expect(metriche.leggi().conteggi).toEqual({ erroreTicket: 1 });
  expect(api.invoke.mock.calls[1][1].body.conversation).toEqual([]);
  expect(JSON.stringify(api.invoke.mock.calls[1])).not.toContain(privato);
  expect(screen.getByText("Anteprima del ticket")).toBeVisible();
  expect(bottone("Apri ticket")).toBeEnabled();
});

it("una nuova conversazione parte senza allegati o campi della precedente", async () => {
  await apri();
  fireEvent.click(screen.getByRole("checkbox", { name: /Nota solo per Silvio/ }));
  fireEvent.click(bottone("Torna alla chat"));
  fireEvent.click(screen.getByRole("button", { name: "Apri ticket al supporto" }));
  expect(screen.getByRole("checkbox", { name: /Nota solo per Silvio/ })).toBeChecked();
  fireEvent.click(bottone("Torna alla chat"));
  fireEvent.click(bottone("Torna ai canali di assistenza"));
  fireEvent.click(screen.getByText("Silvio Assistente AI"));
  expect(screen.queryByText(privato)).toBeNull();
  expect(screen.queryByRole("button", { name: "Apri ticket al supporto" })).toBeNull();
});
