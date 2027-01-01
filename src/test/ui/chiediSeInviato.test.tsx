/** Dopo lo scarico del PDF si chiede se va al cliente (01/01/2027): fase «Inviato» e promemoria, senza insistere. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const finto = vi.hoisted(() => ({
  fase: null as string | null,
  permessi: { canEditPreventivi: true, solaLettura: false },
  impersona: false,
  faseSalvata: [] as unknown[],
  attivita: [] as Record<string, unknown>[],
  erroreAttivita: null as unknown,
  erroreFase: null as unknown,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => finto.permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, isImpersonating: finto.impersona }) }));
vi.mock("@/lib/attivita/workspace", () => ({ taskToday: () => "2027-01-06" })); // mercoledì
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ error: null as null }),
    from: (tabella: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      q.range = async () => ({ data: finto.fase ? [{ documento_id: "p1", fase: finto.fase }] : [], error: null as null });
      q.maybeSingle = async () => ({ data: { contact_id: "c1", opportunity_id: "o1" }, error: null as null });
      let errore: unknown = null;
      q.insert = (riga: Record<string, unknown>) => {
        if (tabella === "tasks") { errore = finto.erroreAttivita; finto.attivita.push(riga); }
        else { errore = finto.erroreFase; finto.faseSalvata.push(riga); if (!errore) finto.fase = String(riga.fase); }
        return q;
      };
      q.single = async () => ({ data: errore ? null : { id: "t1", title: "x", fase: "inviato" }, error: errore });
      return q;
    },
  },
}));

import { ChiediSeInviato } from "@/components/moduli/ChiediSeInviato";
import { daChiedereSeInviato } from "@/lib/preventivi/faseCommerciale";
import { giornoRichiamo } from "@/lib/preventivi/richiamoPreventivo";

const TITOLO = "Lo stai mandando al cliente?";
const disegna = (scaricato = 1, statoDocumento = "bozza") => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const vista = (n: number) => <QueryClientProvider client={client}>
    <ChiediSeInviato companyId="a1" id="p1" modulo="sr" statoDocumento={statoDocumento} cliente="Mario Rossi" titolo="Preventivo SF-1" scaricato={n} />
  </QueryClientProvider>;
  const r = render(vista(scaricato));
  return { scarica: (n: number) => r.rerender(vista(n)) };
};
const attendi = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => {
  Object.assign(finto, { fase: null, impersona: false, faseSalvata: [], attivita: [], erroreAttivita: null, erroreFase: null, permessi: { canEditPreventivi: true, solaLettura: false } });
  Object.values(toast).forEach((f) => f.mockClear());
});
afterEach(cleanup);

describe("ChiediSeInviato", () => {
  it("segna inviato e crea il promemoria per chi l'ha mandato, legato a contatto e trattativa", async () => {
    disegna();
    fireEvent.click(await screen.findByRole("button", { name: "Sì, segna inviato" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(finto.faseSalvata).toEqual([expect.objectContaining({ company_id: "a1", sr_id: "p1", quote_id: null, computo_id: null, fase: "inviato" })]);
    // Mercoledì 6 + 3 = sabato 9: si richiama lunedì 11.
    expect(finto.attivita).toEqual([expect.objectContaining({
      title: "Richiama Mario Rossi: Preventivo SF-1", due_date: "2027-01-11", assigned_to: "u1", created_by: "u1", contact_id: "c1", opportunity_id: "o1",
    })]);
    await waitFor(() => expect(screen.queryByText(TITOLO)).toBeNull());
  });

  it("con «No» segna solo inviato", async () => {
    disegna();
    fireEvent.click(await screen.findByRole("radio", { name: "No" }));
    fireEvent.click(screen.getByRole("button", { name: "Sì, segna inviato" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(finto.attivita).toEqual([]);
  });

  it("«Non ancora» non scrive niente e richiede solo al prossimo scarico", async () => {
    const { scarica } = disegna();
    fireEvent.click(await screen.findByRole("button", { name: "Non ancora" }));
    await waitFor(() => expect(screen.queryByText(TITOLO)).toBeNull());
    expect(finto.faseSalvata).toEqual([]);
    scarica(2);
    expect(await screen.findByText(TITOLO)).toBeTruthy();
  });

  it("non chiede se non si è scaricato, se risulta già mandato o senza permesso", async () => {
    disegna(0); await attendi(); expect(screen.queryByText(TITOLO)).toBeNull(); cleanup();
    finto.fase = "trattativa"; disegna(); await attendi(); expect(screen.queryByText(TITOLO)).toBeNull(); cleanup();
    finto.fase = null; disegna(1, "inviata"); await attendi(); expect(screen.queryByText(TITOLO)).toBeNull(); cleanup();
    finto.permessi = { canEditPreventivi: false, solaLettura: false }; disegna(); await attendi(); expect(screen.queryByText(TITOLO)).toBeNull();
  });

  it("se la fase non si salva resta aperta e non crea il promemoria", async () => {
    finto.erroreFase = { message: "no" }; disegna();
    fireEvent.click(await screen.findByRole("button", { name: "Sì, segna inviato" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByText(TITOLO)).toBeTruthy();
    expect(finto.attivita).toEqual([]);
  });

  it("se fallisce solo il promemoria lo dice, e lo stato resta salvato", async () => {
    finto.erroreAttivita = { message: "no" }; disegna();
    fireEvent.click(await screen.findByRole("button", { name: "Sì, segna inviato" }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(finto.fase).toBe("inviato");
  });

  it("chi è entrato nell'azienda di un altro non ci lascia promemoria", async () => {
    finto.impersona = true; disegna();
    expect(await screen.findByText(TITOLO)).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
});

describe("regole", () => {
  it("si chiede solo finché è aperto e non mandato", () => {
    for (const s of ["bozza", "da_consegnare", "in_corso"]) expect(daChiedereSeInviato(s), s).toBe(true);
    for (const s of ["inviata", "visualizzata", "accettata", "convertita", "rifiutata", "scaduta"]) expect(daChiedereSeInviato(s), s).toBe(false);
    expect(daChiedereSeInviato("bozza", "pronto")).toBe(true);
    expect(daChiedereSeInviato("bozza", "attesa")).toBe(false);
  });
  it("il richiamo non cade nel fine settimana", () => {
    expect(giornoRichiamo("2027-01-04", 3)).toBe("2027-01-07");
    expect(giornoRichiamo("2027-01-06", 3)).toBe("2027-01-11");
    expect(giornoRichiamo("2027-01-07", 3)).toBe("2027-01-11");
    expect(giornoRichiamo("2026-12-30", 7)).toBe("2027-01-06");
  });
});
