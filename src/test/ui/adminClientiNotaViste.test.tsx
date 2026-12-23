import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { addDays, format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotaRapida } from "@/components/admin/company/NotaRapida";
import { VisteSalvate } from "@/components/admin/company/VisteSalvate";
import { confrontaMese } from "@/hooks/superadmin/useAndamentoCanoni";

const db = vi.hoisted(() => ({ scritture: [] as { tabella: string; riga: Record<string, unknown> }[], erroreAttivita: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const lettura: Record<string, unknown> = { limit: async () => ({ data: [] as unknown[], error: null as null }) };
      for (const k of ["select", "eq", "in", "not", "order"]) lettura[k] = () => lettura;
      return {
        ...lettura,
        insert: async (riga: Record<string, unknown>) => {
          if (tabella === "cs_tasks" && db.erroreAttivita) return { error: { message: "non raggiungibile" } };
          db.scritture.push({ tabella, riga });
          return { error: null as null };
        },
      };
    },
  },
}));

beforeEach(() => { db.scritture = []; db.erroreAttivita = false; });
afterEach(cleanup);

const nota = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><NotaRapida azienda={{ id: "a1", name: "Edil Uno" }} note="/note" /></MemoryRouter>
  </QueryClientProvider>,
);
const apri = () => fireEvent.click(screen.getByRole("button", { name: "Scrivi nota o promemoria" }));

describe("Nota e promemoria nel dettaglio", () => {
  it("senza testo né data non si salva", () => {
    nota(); apri();
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  });

  it("la nota da sola non crea un'attività", async () => {
    nota(); apri();
    fireEvent.change(screen.getByLabelText("Nota su Edil Uno"), { target: { value: " Sentito il titolare " } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(screen.queryByLabelText("Nota su Edil Uno")).toBeNull());
    expect(db.scritture).toEqual([{ tabella: "company_notes", riga: { company_id: "a1", author_id: "admin", content: "Sentito il titolare" } }]);
  });

  it("se il promemoria non riesce, riprovando la nota non si scrive due volte", async () => {
    db.erroreAttivita = true;
    nota(); apri();
    fireEvent.change(screen.getByLabelText("Nota su Edil Uno"), { target: { value: "Bonifico in arrivo" } });
    fireEvent.click(screen.getByRole("button", { name: "Tra 3 giorni" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(db.scritture).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled());
    db.erroreAttivita = false;
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(db.scritture).toHaveLength(2));
    expect(db.scritture.map(s => s.tabella)).toEqual(["company_notes", "cs_tasks"]);
    expect(db.scritture[1].riga).toMatchObject({ title: "Richiamare Edil Uno", assigned_to: "admin", task_type: "follow_up", due_date: format(addDays(new Date(), 3), "yyyy-MM-dd") });
  });
});

describe("Le mie viste", () => {
  const mostra = (indirizzo: string) => {
    const onSalva = vi.fn();
    render(<VisteSalvate viste={[{ name: "Bonifico da sentire", params: "status=active&plan=p1" }]} params={new URLSearchParams(indirizzo)} onApri={vi.fn()} onSalva={onSalva} onElimina={vi.fn()} />);
    return onSalva;
  };
  it("riconosce la vista aperta anche con i filtri in un altro ordine", () => {
    mostra("plan=p1&status=active");
    expect(screen.getByRole("button", { name: "Le mie viste, scelta: Bonifico da sentire" })).toBeInTheDocument();
  });
  it("senza filtri spiega cosa fare e non lascia salvare una vista vuota", () => {
    mostra(""); fireEvent.click(screen.getByRole("button", { name: "Le mie viste" }));
    expect(screen.getByText(/imposta prima una ricerca/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  });
  it("salva col nome ripulito", () => {
    const onSalva = mostra("status=trial"); fireEvent.click(screen.getByRole("button", { name: "Le mie viste" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nome della vista aziende" }), { target: { value: "  Prove  " } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(onSalva).toHaveBeenCalledWith("Prove");
  });
});

describe("Confronto col mese scorso", () => {
  const oggi = new Date(2026, 11, 22, 10);
  const r = (data: string, euro: number, paganti: number) => ({ data, mrr_interno_cents: euro * 100, aziende_attive_interno: paganti });
  it("confronta due rilevazioni a un mese di distanza", () => {
    expect(confrontaMese([r("2026-11-22", 900, 9), r("2026-12-22", 1000, 8), r("2026-12-10", 5, 5)], oggi)).toEqual({ dal: "2026-11-22", canone: 100, paganti: -1 });
  });
  it("con storico assente, corto o fermo non inventa un confronto", () => {
    expect(confrontaMese([], oggi)).toBeNull();
    expect(confrontaMese([r("2026-12-22", 1000, 8), r("2026-12-01", 900, 9)], oggi)).toBeNull();
    expect(confrontaMese([r("2026-12-10", 1000, 8), r("2026-11-08", 900, 9)], oggi)).toBeNull();
  });
});
