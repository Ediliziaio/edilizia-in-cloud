import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { TabCedolini } from "@/pages/azienda/personale/tabs/TabCedolini";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, userRoles: [] as string[] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, intlCampo: () => "it-IT" }));
vi.mock("@/pages/azienda/personale/tabs/CaricaBustePagaDialog", () => ({ CaricaBustePagaDialog: (): null => null }));
vi.mock("@/components/shared/PrintPreviewModal", () => ({ PrintPreviewModal: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc,
  from(table: string) {
    const data = table === "hr_paghe_documenti" ? Array.from({length: 24}, (_, index) => ({
      id: "doc" + index, tipo: "cedolino", anno: 2026, mese: index === 23 ? 5 : 4,
      per_dipendente: index !== 22, pubblicato_at: index === 21 ? "2026-04-04" : null,
      caricamento_id: "stesso", hr_profilo_id: "p" + index, nome_letto: "Nome" + String(index).padStart(2, "0"),
    })) : [];
    if (data.length) data.push({...data[0], id: "pres0", tipo: "presenze", per_dipendente: false});
    return {
      select() { return this; }, eq() { return this; }, is() { return this; }, order() { return this; },
      range() { return this; }, abortSignal() { return Promise.resolve({ data, error: null }); },
    };
  },
} }));

it("pubblica solo le bozze della pagina confermata rispettando mese, ricerca e annullamento", async () => {
  const conferma = async (risposta: "Annulla" | "Pubblica") => {
    fireEvent.click(await screen.findByRole("button", { name: /^Pubblica ora/ }));
    const domanda = await screen.findByRole("alertdialog");
    fireEvent.click(within(domanda).getByRole("button", { name: risposta }));
    return domanda.textContent;
  };
  rpc.mockResolvedValue({data: 1, error: null});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  try {
    render(<MemoryRouter><QueryClientProvider client={client}><TabCedolini annoIniziale="2026" meseIniziale="4" /></QueryClientProvider></MemoryRouter>);
    const busta = await screen.findByLabelText("Scarica · Busta paga · Nome00");
    const presenze = screen.getByLabelText("Scarica · Foglio presenze · Nome00");
    expect(busta.closest("tr")).toBe(presenze.closest("tr"));
    expect(busta.closest("td")).not.toBe(presenze.closest("td"));
    fireEvent.click(await screen.findByText("Successivi"));
    // Prima di pubblicare si legge a chi arriva.
    expect(await conferma("Annulla")).toContain("Nome20");
    expect(rpc).not.toHaveBeenCalled();
    await conferma("Pubblica");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("hr_pubblica_selezione_paghe", {
      p_anno: 2026, p_mese: 4, p_company: "azienda", p_documenti: ["doc20"],
    }));
    fireEvent.change(screen.getByPlaceholderText("Cerca dipendente"), {target:{value:"nome02"}});
    await conferma("Pubblica");
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("hr_pubblica_selezione_paghe",
      expect.objectContaining({p_documenti: ["doc2"]})));
  } finally { client.clear(); }
});

it("passando da Senza cedolino a Totale non lascia un filtro invisibile", async () => {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const vista = render(<MemoryRouter><QueryClientProvider client={client}><TabCedolini annoIniziale="2026" meseIniziale="4" /></QueryClientProvider></MemoryRouter>);
  try {
    await screen.findByLabelText("Scarica · Busta paga · Nome00");
    fireEvent.click(screen.getByRole("button", {name: /Senza cedolino/}));
    expect(screen.queryByLabelText("Scarica · Busta paga · Nome00")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: /^Totale ·/}));
    expect(screen.getByLabelText("Scarica · Busta paga · Nome00")).toBeInTheDocument();
  } finally { vista.unmount(); client.clear(); }
});
