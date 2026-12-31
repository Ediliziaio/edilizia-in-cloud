import { expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OutreachEsiti } from "@/components/admin/outreach/OutreachEsiti";
import { SimulazioneAvvio } from "@/components/admin/outreach/SimulazioneAvvio";

const { rpc, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke } } }));

it("mostra l'anomalia e invia all'AI solo i contatori su richiesta", async () => {
  const esiti = { raggiunti: 200, risposte: 10, interessati: 4, appuntamenti: 2, vinti: 1, reclami: 0, rimbalzi: 2, disiscritti: 3 };
  rpc.mockResolvedValue({ data: { ...esiti, problemi: [{ motivo: "Consegna incerta", totale: 4, dal: "2026-01-01" }] } });
  invoke.mockResolvedValue({ data: { proposta: "Confronta due inviti." } });
  render(<QueryClientProvider client={new QueryClient()}><OutreachEsiti companyId="co" sequenceId="seq" /></QueryClientProvider>);
  expect(await screen.findByText(/Consegna incerta/)).toBeVisible();
  expect(rpc).toHaveBeenCalledWith("outreach_esiti", { p_company: "co", p_sequence: "seq" });
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Suggerisci un test con AI"));
  expect(await screen.findByText("Confronta due inviti.")).toBeVisible();
  expect(invoke).toHaveBeenCalledWith("outreach-ai-summary", { body: { azione: "analizza_conversioni", esiti } });
});

it("rimuove il seguito quando il contatto risponde", () => {
  render(<SimulazioneAvvio tracking={false} nodi={[
    { id:"1", channel:"email", step_order:0, subject:"Primo" },
    { id:"2", channel:"email", step_order:1, subject:"Seguito" },
  ]} />);
  fireEvent.click(screen.getByText(/Simula la sequenza/));
  expect(screen.getByText(/Seguito/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Comportamento del contatto"), { target: { value: "risposta" } });
  expect(screen.queryByText(/Seguito/)).toBeNull();
  expect(screen.getByText(/sequenza interrotta/)).toBeVisible();
});
