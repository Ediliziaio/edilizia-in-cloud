import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { TabCedolini } from "@/pages/azienda/personale/tabs/TabCedolini";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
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
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  rpc.mockResolvedValue({data: 1, error: null});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  try {
    render(<QueryClientProvider client={client}><TabCedolini annoIniziale="2026" meseIniziale="4" /></QueryClientProvider>);
    const busta = await screen.findByLabelText("Scarica · Busta paga · Nome00");
    const presenze = screen.getByLabelText("Scarica · Foglio presenze · Nome00");
    expect(busta.closest("tr")).toBe(presenze.closest("tr"));
    expect(busta.closest("td")).not.toBe(presenze.closest("td"));
    fireEvent.click(await screen.findByText("Successivi"));
    fireEvent.click(screen.getByText("Pubblica ora"));
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Pubblica ora"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("hr_pubblica_selezione_paghe", {
      p_anno: 2026, p_mese: 4, p_company: "azienda", p_documenti: ["doc20"],
    }));
    fireEvent.change(screen.getByPlaceholderText("Cerca dipendente"), {target:{value:"nome02"}});
    fireEvent.click(await screen.findByText("Pubblica ora"));
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("hr_pubblica_selezione_paghe",
      expect.objectContaining({p_documenti: ["doc2"]})));
  } finally { confirm.mockRestore(); client.clear(); }
});
