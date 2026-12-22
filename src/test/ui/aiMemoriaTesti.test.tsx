/**
 * Assistente AI → scheda «Memoria» (AIMemoryPage).
 *
 * - Parole di chi legge: «Abitudine», «Poco sicuro», «ricordi»: niente memory/persona/hits/confidence nel testo.
 * - Gli errori dicono il motivo, e un ricordo che le regole di accesso non lasciano toccare lo dice.
 * - Una lettura fallita non è «nessun ricordo»; un ricordo appena scritto non è «da verificare».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const stato = vi.hoisted(() => ({
  memorie: [] as Record<string, unknown>[],
  esitoModifica: { data: [{ id: "m1" }] as unknown, error: null as unknown },
  esitoElimina: { data: [{ id: "m1" }] as unknown, error: null as unknown },
  esitoCrea: null as unknown,
  erroreLettura: null as unknown,
  ruolo: "company_admin",
  chiamateRpc: [] as { nome: string; args: Record<string, unknown> }[],
  success: vi.fn(), error: vi.fn(),
  azienda: { id: "company-1", name: "Rossi Costruzioni" },
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: stato.azienda, user: {id:"utente"}, role: stato.ruolo }) }));
vi.mock("sonner", () => ({ toast: { success: stato.success, error: stato.error } }));
vi.mock("@/integrations/supabase/client", () => {
  /** Una catena che si può aspettare in qualunque punto: cosa risponde dipende dal verbo (select, update, delete). */
  const catena = (tabella: string) => {
    let verbo: "select" | "update" | "delete" = "select";
    const b: Record<string, unknown> = {};
    const metodo = (nome: string) => (..._args: unknown[]) => {
      if (nome === "update" || nome === "delete") verbo = nome;
      return b;
    };
    for (const nome of ["select", "eq", "or", "order", "limit", "update", "delete", "in"]) b[nome] = metodo(nome);
    b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => {
      const risposta = tabella === "ai_personas_public" ? { data: [{ persona_key: "cfo", display_name: "Direttore finanziario", category: "finance" }, { persona_key: "silvio", display_name: "Silvio", category: "executive" }], error: null }
        : verbo === "update" ? stato.esitoModifica
        : verbo === "delete" ? stato.esitoElimina
        : stato.erroreLettura ? { data: null, error: stato.erroreLettura } : { data: stato.memorie, error: null };
      return Promise.resolve(risposta).then(ok, ko);
    };
    return b;
  };
  return {
    supabase: {
      from: (tabella: string) => catena(tabella),
      rpc: async (nome: string, args: Record<string, unknown>) => { stato.chiamateRpc.push({ nome, args }); return { data: null as unknown, error: stato.esitoCrea }; },
      channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
      removeChannel: () => {},
    },
  };
});

import AIMemoryPage from "@/pages/azienda/AIMemoryPage";

const RICORDO = {
  id: "m1", company_id: "company-1", user_id: null as string | null, persona_key: "cfo", memory_type: "pattern",
  content: "Bianchi paga sempre a 45 giorni", source: "ai_feedback", confidence: 0.9, enabled: true, hits_count: 4,
  last_used_at: null as string | null, created_at: new Date().toISOString(),
};

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={client}><AIMemoryPage /></QueryClientProvider></MemoryRouter>);
}
/** Elimina e Disattiva stanno nel menu «Altre azioni». */
const dalMenu = async (voce: string) => {
  const bottone = screen.getByRole("button", { name: "Altre azioni" });
  bottone.focus();
  fireEvent.keyDown(bottone, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
};
const attendi = () => screen.findByText("Bianchi paga sempre a 45 giorni");

beforeEach(() => {
  stato.memorie = [RICORDO];
  stato.esitoModifica = { data: [{ id: "m1" }], error: null };
  stato.esitoElimina = { data: [{ id: "m1" }], error: null };
  stato.esitoCrea = null;
  stato.erroreLettura = null;
  stato.ruolo = "company_admin";
  stato.chiamateRpc.length = 0;
  stato.success.mockClear(); stato.error.mockClear();
  window.confirm = () => true;
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

describe("Memoria dell'Assistente AI: le parole di chi legge", () => {
  it("una riga per ricordo, con tipo, ambito e provenienza", async () => {
    apri();
    await attendi();
    expect(screen.getByText(/Abitudine · Tutta l'azienda · dall'assistente/)).toBeInTheDocument();
    expect(screen.getByLabelText("Cerca tra i ricordi")).toBeInTheDocument();
    expect(screen.queryByText("Poco sicuro")).toBeNull();
  });

  it("dice cosa non va una volta sola, e un ricordo appena scritto e mai usato va bene così", async () => {
    stato.memorie = [{ ...RICORDO, hits_count: 0 }, { ...RICORDO, id: "m2", content: "Verdi forse cambia banca", confidence: 0.6 },
      { ...RICORDO, id: "m3", content: "Neri non risponde mai", confidence: 0.3 }];
    apri();
    await attendi();
    expect(screen.getAllByText("Poco sicuro")).toHaveLength(1);
    expect(screen.getAllByText("Troppo incerto: gli assistenti non lo usano")).toHaveLength(1);
  });

  it("una lettura fallita non diventa «nessun ricordo»", async () => {
    stato.erroreLettura = { message: "Failed to fetch" };
    apri();
    expect(await screen.findByText("Non riesco a leggere i ricordi in questo momento.")).toBeInTheDocument();
    expect(screen.queryByText(/Ancora nessun ricordo/)).toBeNull();
    stato.erroreLettura = null;
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await attendi();
  });

  it("chi non è amministratore vede i ricordi dell'azienda ma non li può cambiare", async () => {
    stato.ruolo = "employee";
    apri();
    await attendi();
    expect(screen.queryByTitle("Modifica")).toBeNull();
    expect(screen.queryByText("Prove e cronologia")).toBeNull();
  });

  it("nessuna parola del codice: Pattern, hits, entries, Confidence, memory, bassa fiducia, QA, «Aggiornamento live»", async () => {
    apri();
    await attendi();
    const testo = document.body.textContent ?? "";
    expect(testo).not.toMatch(/\bpattern\b/i);
    expect(testo).not.toMatch(/\bhits\b/i);
    expect(testo).not.toMatch(/\bentries\b/i);
    expect(testo).not.toMatch(/confidence/i);
    expect(testo).not.toMatch(/\bmemory\b/i);
    expect(testo).not.toMatch(/bassa fiducia/i);
    expect(testo).not.toMatch(/\bQA\b/);
    expect(testo).not.toMatch(/aggiornamento live/i);
    expect(testo).not.toMatch(/user_id/);
  });
});

describe("Memoria dell'Assistente AI: gli errori dicono il motivo", () => {
  it("eliminare: un ricordo eliminato lo dice", async () => {
    apri();
    await attendi();
    await dalMenu("Elimina");
    await waitFor(() => expect(stato.success).toHaveBeenCalledWith("Ricordo eliminato"));
    expect(stato.error).not.toHaveBeenCalled();
  });

  it("eliminare: se le regole di accesso non eliminano niente, non dice «eliminato»", async () => {
    stato.esitoElimina = { data: [], error: null };
    apri();
    await attendi();
    await dalMenu("Elimina");
    await waitFor(() => expect(stato.error).toHaveBeenCalledOnce());
    expect(stato.error).toHaveBeenCalledWith("Non sono riuscito a eliminare il ricordo", { description: "Non hai il permesso di eliminare questo ricordo." });
    expect(stato.success).not.toHaveBeenCalled();
  });

  it("eliminare: un rifiuto del database si traduce (niente «[object Object]»)", async () => {
    stato.esitoElimina = { data: null, error: { code: "42501", message: "permission denied for table ai_persona_memory" } };
    apri();
    await attendi();
    await dalMenu("Elimina");
    await waitFor(() => expect(stato.error).toHaveBeenCalledOnce());
    expect(stato.error).toHaveBeenCalledWith("Non sono riuscito a eliminare il ricordo", { description: "Non hai i permessi per questa operazione. Chiedi al titolare dell'azienda di darti l'accesso." });
  });

  it("disattivare: zero righe toccate lo dice", async () => {
    stato.esitoModifica = { data: [], error: null };
    apri();
    await attendi();
    await dalMenu("Disattiva");
    await waitFor(() => expect(stato.error).toHaveBeenCalledOnce());
    expect(stato.error).toHaveBeenCalledWith("Non sono riuscito ad aggiornare il ricordo", { description: "Non hai il permesso di modificare questo ricordo." });
  });

  it("aggiungere: la finestra ha le etichette collegate e «Ricordo salvato» arriva dopo il salvataggio", async () => {
    apri();
    await attendi();
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi ricordo/ }));
    const finestra = await screen.findByRole("dialog");
    expect(within(finestra).getByLabelText("Assistente")).toBeInTheDocument();
    expect(within(finestra).getByLabelText("Tipo")).toBeInTheDocument();
    expect(within(finestra).getByLabelText("Sicurezza (100%)")).toBeInTheDocument();
    expect(finestra).toHaveTextContent("L’assistente potrà richiamare questo ricordo quando è pertinente.");
    fireEvent.change(within(finestra).getByLabelText("Contenuto"), { target: { value: "Rossi vuole il preventivo entro venerdì" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva ricordo" }));
    await waitFor(() => expect(stato.success).toHaveBeenCalledWith("Ricordo salvato"));
    expect(stato.chiamateRpc).toHaveLength(1);
    expect(stato.chiamateRpc[0].nome).toBe("record_persona_memory");
    expect(stato.chiamateRpc[0].args).toMatchObject({ p_user_id:"utente", p_content: "Rossi vuole il preventivo entro venerdì", p_company_id: "company-1" });
  });

  it("condivide solo dopo la scelta esplicita", async () => {
    apri();
    await attendi();
    fireEvent.click(screen.getByRole("button",{name:/Aggiungi ricordo/}));
    fireEvent.click(screen.getByLabelText("Azienda"));
    fireEvent.change(screen.getByLabelText("Contenuto"),{target:{value:"Tono professionale"}});
    fireEvent.click(screen.getByRole("button",{name:"Salva ricordo"}));
    await waitFor(() => expect(stato.chiamateRpc[0]?.args.p_user_id).toBeNull());
  });

  it("modificare: salva il testo nuovo; se le regole di accesso non toccano niente, lo dice", async () => {
    apri();
    await attendi();
    fireEvent.click(screen.getByTitle("Modifica"));
    let finestra = await screen.findByRole("dialog");
    expect(finestra).toHaveTextContent("Modifica ricordo");
    fireEvent.change(within(finestra).getByLabelText("Contenuto"), { target: { value: "Bianchi paga a 60 giorni" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva modifiche" }));
    await waitFor(() => expect(stato.success).toHaveBeenCalledWith("Ricordo salvato"));
    cleanup();

    stato.esitoModifica = { data: [], error: null };
    stato.success.mockClear();
    apri();
    await attendi();
    fireEvent.click(screen.getByTitle("Modifica"));
    finestra = await screen.findByRole("dialog");
    fireEvent.change(within(finestra).getByLabelText("Contenuto"), { target: { value: "Bianchi paga a 60 giorni" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva modifiche" }));
    await waitFor(() => expect(stato.error).toHaveBeenCalledOnce());
    expect(stato.error).toHaveBeenCalledWith("Non sono riuscito a salvare il ricordo", { description: "Non hai il permesso di modificare questo ricordo." });
    expect(stato.success).not.toHaveBeenCalled();
  });

  it("aggiungere: un rifiuto dice il motivo e la finestra resta aperta", async () => {
    stato.esitoCrea = { code: "23505", message: "duplicate key value violates unique constraint" };
    apri();
    await attendi();
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi ricordo/ }));
    const finestra = await screen.findByRole("dialog");
    fireEvent.change(within(finestra).getByLabelText("Contenuto"), { target: { value: "Rossi vuole il preventivo entro venerdì" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva ricordo" }));
    await waitFor(() => expect(stato.error).toHaveBeenCalledOnce());
    expect(stato.error).toHaveBeenCalledWith("Non sono riuscito a salvare il ricordo", { description: "Esiste già un elemento con questi dati. Controlla e riprova." });
    expect(stato.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

it("simula il richiamo senza inviare la domanda o alterare il filtro della lista", async () => {
  apri();
  await attendi();
  fireEvent.click(screen.getByText("Prove e cronologia"));
  fireEvent.change(screen.getByLabelText("Assistente della prova"), {target:{value:"cfo"}});
  fireEvent.change(screen.getByLabelText("Domanda"), {target:{value:"Bianchi"}});
  expect(await screen.findByText("Ne userebbe 1 su 1")).toBeInTheDocument();
  expect(screen.getByText("Tutti gli assistenti")).toBeInTheDocument();
  expect(stato.chiamateRpc).toHaveLength(0);
});
it("prova una correzione senza cambiare la fonte",async()=>{
    apri();
    await attendi();
    fireEvent.click(screen.getByText("Prove e cronologia"));
    fireEvent.click(screen.getByText("Chiedi alla memoria"));
    fireEvent.change(screen.getByLabelText("Chiedi alla memoria"),{target:{value:"Quando paga Bianchi?"}});
    fireEvent.click(screen.getByRole("button",{name:"Chiedi"}));
    fireEvent.click(await screen.findByText("Prova una correzione"));
    fireEvent.change(screen.getByLabelText("Bozza"),{target:{value:"Bianchi paga a 30 giorni"}});
    expect(screen.getAllByText("Bianchi paga a 30 giorni").length).toBeGreaterThan(1);
    fireEvent.click(screen.getByText("Annulla"));
    expect(screen.queryByText("Bianchi paga a 30 giorni")).toBeNull();
    expect(screen.getAllByText("Bianchi paga sempre a 45 giorni").length).toBeGreaterThan(1);
  });
