import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { DisponibilitaOperatore } from "@/components/telephony/DisponibilitaOperatore";
import { CentralinoInterni } from "@/components/telephony/CentralinoInterni";
const state = vi.hoisted(() => ({
  call: vi.fn(),
  save: vi.fn(),
  error: false,
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
}));
vi.mock("@/components/telephony/SoftphoneProvider", () => ({
  useSoftphoneOptional: () => ({ status: "idle", startCall: state.call }),
}));
vi.mock("@/hooks/useUnifiedAgents", () => ({
  useUnifiedAgents: () => ({
    data: [
      {
        id: "ag",
        nome: "Ufficio",
        tipo: "vocale",
        stato: "attivo",
        tools_config: {
          voice_provider: "fish_audio",
          system_tools: { transfer_number: true },
          fish: {
            routing: "first_available",
            routing_retry: true,
            routing_ticket_owner: true,
            routing_extensions: { a: "201", b: "202" },
          },
        },
      },
    ],
  }),
}));
vi.mock("@/hooks/useOperatorePresenza", () => ({
  useOperatorePresenza: () => ({
    errore: state.error,
    disponibile: false,
    telefono: "",
    impostaDisponibilita: state.save,
    colleghi: [] as never[],
    team: [
      {
        user_id: "a",
        nome: "Ada",
        telefono: "+390211111111",
        libero: true,
        stato: "Libero",
      },
      {
        user_id: "b",
        nome: "Luca",
        telefono: "+390222222222",
        libero: false,
        stato: "Occupato",
      },
    ],
  }),
}));
const show = () =>
  render(
    <MemoryRouter>
      <CentralinoInterni />
    </MemoryRouter>,
  );
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.error = false;
});
it("simula senza chiamare e non devia un interno occupato", () => {
  show();
  expect(screen.getByRole("status")).toHaveTextContent("Ada");
  const input = screen.getByLabelText("Prova interno");
  fireEvent.change(input, { target: { value: "202" } });
  expect(screen.getByRole("status")).toHaveTextContent("non disponibile");
  fireEvent.change(input, { target: { value: "999" } });
  expect(screen.getByRole("status")).toHaveTextContent("non trovato");
  expect(state.call).not.toHaveBeenCalled();
});
it("filtra e richiede conferma per una nuova chiamata", () => {
  show();
  fireEvent.click(screen.getByText("Solo liberi"));
  expect(screen.queryByText("Luca")).toBeNull();
  fireEvent.click(screen.getByText("Chiama"));
  expect(state.call).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Conferma chiamata"));
  expect(state.call).toHaveBeenCalledWith("+390211111111", { name: "Ada" });
});
it("registra il numero senza attivare la disponibilità", () => {
  render(<DisponibilitaOperatore />);
  fireEvent.change(screen.getByLabelText("Il tuo numero"), {
    target: { value: "+39 02 11111111" },
  });
  fireEvent.click(screen.getByText("Salva"));
  expect(state.save).toHaveBeenCalledWith(false, "+390211111111");
});
it("non mostra azioni se la rubrica fallisce", () => {
  state.error = true;
  show();
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByText("Chiama")).toBeNull();
});

it("mostra le regole del reparto solo per chiamate generiche", () => {
  show();
  expect(screen.getByText(/Secondo tentativo con consenso/)).toHaveTextContent(
    "nessuna alternativa libera",
  );
  expect(screen.getByText(/responsabile di un ticket/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Prova interno"), {
    target: { value: "201" },
  });
  expect(screen.queryByText(/Secondo tentativo con consenso/)).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Ada");
});

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/fishAgentProxy", () => ({ callFishAgent: api }));
import { VerificaPassaggi } from "@/components/telephony/VerificaPassaggi";
it("diagnostica su richiesta con istruzioni ed errore senza vecchi risultati", async () => {
  api
    .mockResolvedValueOnce({
      checkedAt: new Date().toISOString(),
      checks: [{ label: "Linea", ok: false, hint: "Collega una linea" }],
    })
    .mockRejectedValueOnce(Error());
  render(<VerificaPassaggi company="a" agent="b" />);
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Verifica senza chiamare"));
  expect(await screen.findByText("Collega una linea")).toBeVisible();
  expect(api).toHaveBeenCalledWith("a", "b", "routing_check");
  fireEvent.click(screen.getByText("Verifica senza chiamare"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Collega una linea")).toBeNull();
});

import { PianoPbx } from "@/components/telephony/PianoPbx";
it("visualizza i tasti del menu e impedisce di esportare una bozza incompleta", async () => {
  render(<PianoPbx />);
  fireEvent.click(screen.getByText("File per il tecnico del centralino"));
  fireEvent.click(screen.getByText("Aggiungi reparto"));
  expect(screen.getByText("Tasto 2")).toBeVisible();
  fireEvent.click(screen.getByText("Scarica bozza ZIP"));
  expect(await screen.findByRole("alert")).toHaveTextContent("nome diverso");
  fireEvent.click(screen.getAllByText("Rimuovi reparto")[0]);
  expect(screen.getByText("Ingresso diretto")).toBeVisible();
});
