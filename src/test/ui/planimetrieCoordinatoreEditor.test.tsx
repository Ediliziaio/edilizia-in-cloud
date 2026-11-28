import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import { AMBIENTE_PRINCIPALE_CHAT } from "../../../shared/planimetrie/chatProgetto";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import EditorPlanimetria from "@/components/planimetrie/editor/EditorPlanimetria";
import { ConversazioneProgettoSilvio, type MessaggioSilvio } from "@/components/quotes/conversazioneProgettoSilvio";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-prova" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewRenderAi: true }) }));

const trasporto = (risposta: Record<string, unknown>): { data: Record<string, unknown>; error: null } => ({ data: { success: true, ...risposta }, error: null });
const risposta = { testo: "Posso rinominare la camera.", modifiche: [{ tipo: "rinomina", valore: "Camera ospiti" }] };

function monta(vista: "fatto" | "progetto", popup = false) {
  const documento = structuredClone(bilocale) as Planimetria;
  const livello = documento.livelli[0];
  livello.proposte.push({ ...structuredClone(livello.fatto), id: "A", nome: "Variante A" });
  const onChange = vi.fn(), onPropostaComputo = vi.fn(), onRivediNelComputo = vi.fn();
  function Sessione() {
    const [messaggi, setMessaggi] = useState<MessaggioSilvio[]>([]);
    return <ConversazioneProgettoSilvio.Provider value={{ messaggi, setMessaggi }}>
      <EditorPlanimetria piantaIniziale={documento} vistaIniziale={vista} livelloIniziale={livello.id} propostaIniziale="A"
        inSilvio={popup} ambitoComputo={popup ? { livelloId: livello.id, propostaId: "A" } : undefined}
        onChange={onChange} onPropostaComputo={onPropostaComputo} onRivediNelComputo={popup ? onRivediNelComputo : undefined} puoRivedereNelComputo />
    </ConversazioneProgettoSilvio.Provider>;
  }
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Sessione /></QueryClientProvider></MemoryRouter>);
  if (!screen.queryByRole("textbox", { name: "Scrivi alla chat del disegno" })) {
    fireEvent.click(screen.getByRole("button", { name: popup ? "Chiedi a Silvio" : "Chat del disegno" }));
  }
  onChange.mockClear();
  onPropostaComputo.mockClear();
  return { documento, onChange, onPropostaComputo, onRivediNelComputo };
}

async function scrivi(testo: string) {
  const campo = screen.getByRole("textbox", { name: "Scrivi alla chat del disegno" });
  fireEvent.change(campo, { target: { value: testo } });
  await act(async () => { fireEvent.keyDown(campo, { key: "Enter" }); });
}

describe("coordinatore di Silvio dalla chat del disegno", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1480 });
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("in stato di fatto risponde alla domanda con il contesto della camera e protegge il rilievo", async () => {
    const { documento, onChange } = monta("fatto");
    const originale = structuredClone(documento);
    invoke.mockResolvedValue(trasporto({ risposta }));
    await scrivi("Quanto misura la camera?");
    expect(await screen.findByText(risposta.testo)).toBeInTheDocument();
    expect(await screen.findByText("Passa a Progetto per preparare la variante.")).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke.mock.calls[0][1].body).toMatchObject({
      company_id: "azienda-prova", assistenza: "chat-progetto", contesto: { ambiente: { nome: "Camera" } },
    });
    expect(screen.queryByRole("heading", { name: "Anteprima modifiche" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(documento).toEqual(originale);
  });

  it("nel popup l’interprete passa la richiesta agli specialisti e la proposta si può rivedere o scartare", async () => {
    const { documento, onPropostaComputo, onRivediNelComputo, onChange } = monta("progetto", true);
    const originale = structuredClone(documento);
    invoke.mockResolvedValueOnce(trasporto({ interpretazione: { comandi: [], domanda: "", silvio: true } }))
      .mockResolvedValueOnce(trasporto({ risposta }));
    await scrivi("Vorrei destinare la camera ai miei ospiti");
    await screen.findByRole("heading", { name: "Anteprima modifiche" }, { timeout: 5000 });
    expect(invoke.mock.calls.map(c => c[1].body.assistenza)).toEqual(["comando", "chat-progetto"]);
    const bozza = onPropostaComputo.mock.lastCall?.[0];
    expect(bozza.applicabile).toBe(true);
    expect(bozza.documento.livelli[0].proposte[0].locali.some((l: { nome: string }) => l.nome === "Camera ospiti")).toBe(true);
    expect(bozza.documento.livelli[0].fatto.locali.map((l: { nome: string }) => l.nome)).toEqual(originale.livelli[0].fatto.locali.map(l => l.nome));
    expect(onChange).not.toHaveBeenCalled();

    invoke.mockResolvedValueOnce(trasporto({ risposta: { testo: "La proposta resta in anteprima.", modifiche: [] } }));
    await scrivi("Quanto misura la camera?");
    await screen.findByText("La proposta resta in anteprima.");
    expect(onPropostaComputo.mock.lastCall?.[0]).toEqual(bozza);
    invoke.mockResolvedValueOnce(trasporto({ risposta: { testo: "Propongo un secondo nome.", modifiche: [{ tipo: "rinomina", valore: "Seconda camera", ambienteId: AMBIENTE_PRINCIPALE_CHAT }] } }));
    await scrivi("Quale nome suggerisci per Camera ospiti?");
    await screen.findByText("Applica o scarta la proposta aperta prima di aggiungere questa modifica.");
    expect(onPropostaComputo.mock.lastCall?.[0]).toEqual(bozza);
    fireEvent.click(screen.getByRole("button", { name: "Rivedi modifiche" }));
    expect(onRivediNelComputo).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Scarta" }));
    await waitFor(() => expect(onPropostaComputo.mock.lastCall?.[0]).toBeNull());
    expect(documento).toEqual(originale);
    expect(onChange).not.toHaveBeenCalled();
  });
});
