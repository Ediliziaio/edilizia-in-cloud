/** Impostazioni → Automazioni: «Abbina per fornitore» e «Cosa ha fatto da sola». */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ rpc: [] as Array<[string, Record<string, unknown>]>, tabelle: {} as Record<string, unknown[]>, filtri: [] as unknown[][], permessi: { canViewTesoreria: true, canViewCosts: true } as Record<string, boolean> }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => state.permessi }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: Record<string, unknown>) => { state.rpc.push([fn, args]); return Promise.resolve({ data: 1, error: null }); },
    from: (tabella: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "not", "like", "or", "order", "limit", "range"]) q[m] = (...a: unknown[]) => { state.filtri.push([tabella, m, ...a]); return q; };
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: state.tabelle[tabella] ?? [], error: null }).then(ok);
      return q;
    },
  },
}));

import { AbbinaPerFornitoreDialog } from "@/components/acquisti/AbbinaPerFornitoreDialog";
import { CosaHaFatto } from "@/components/settings/automazioni/CosaHaFatto";

function mostra(nodo: ReactNode) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);
}
afterEach(() => { cleanup(); state.rpc = []; state.tabelle = {}; state.filtri = []; state.permessi = { canViewTesoreria: true, canViewCosts: true }; });

describe("Abbina per fornitore", () => {
  const fattura = (id: string, nome: string) => ({ id, cedente_ragione_sociale: nome, cedente_piva: null as string | null, cedente_cf: null as string | null, data_fattura: "2026-01-02", totale_documento: 100 });
  it("propone l'omonimo ma non seleziona né scrive niente da solo; poi assegna solo i gruppi scelti", async () => {
    state.tabelle = {
      fatture_ricevute: [fattura("f1", "Alfa srl"), fattura("f2", "ALFA SRL"), fattura("f3", "Ignota"), fattura("f4", "")],
      suppliers: [{ id: "s1", name: "Alfa srl", email: null, vat_number: null, is_active: true }],
    };
    mostra(<AbbinaPerFornitoreDialog companyId="c1" trigger={<button type="button">Apri</button>} />);
    expect(state.filtri).toEqual([]); // chiuso non legge
    fireEvent.click(screen.getByRole("button", { name: "Apri" }));
    const alfa = await screen.findByRole("checkbox", { name: "Seleziona Alfa srl" });
    expect(alfa).not.toBeChecked();
    expect(screen.getByText(/Fatture anche senza nome: 1/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Seleziona Ignota" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Assegna" })).toBeDisabled();
    fireEvent.click(alfa);
    fireEvent.click(screen.getByRole("button", { name: "Assegna 2 fatture" }));
    await vi.waitFor(() => expect(state.rpc).toEqual([["collega_fornitore_ricevute", { p_company_id: "c1", p_invoice_ids: ["f1", "f2"], p_supplier_id: "s1" }]]));
  });
});

describe("Cosa ha fatto da sola", () => {
  const riga = (id: string, x: object) => ({ id, da_tipo: "fattura_ricevuta", da_id: `da-${id}`, a_tipo: "ddt", a_id: `a-${id}`, regola: "xml_ddt_numero_data_fornitore", esito: "automatico", stato: "collegato", prove: [] as unknown[], importo: null as number | null, created_at: "2026-11-20T10:00:00Z", updated_at: "2026-11-20T10:00:00Z", ...x });
  const righe = [
    riga("1", {}),
    riga("2", { regola: "registrazione_automatica", a_tipo: "costo" }),
    riga("3", { regola: "tesoreria:R-DOC", da_tipo: "movimento_banca", a_tipo: "fattura_emessa" }),
    riga("4", { stato: "annullato" }),
  ];
  it("ogni operazione si annulla per la sua strada, col motivo; quella già annullata lo dice", async () => {
    state.tabelle = { acquisti_collegamenti: righe };
    mostra(<CosaHaFatto companyId="c1" puoModificare />);
    const voci = await screen.findAllByRole("listitem");
    expect(within(voci[1]).getByRole("button", { name: /^Disfa: / })).toBeInTheDocument();
    expect(within(voci[2]).getByRole("link", { name: "Si annulla in Tesoreria" })).toHaveAttribute("href", "/azienda/tesoreria");
    expect(within(voci[3]).getByText("Annullato")).toBeInTheDocument();
    expect(within(voci[3]).queryByRole("button")).toBeNull();
    fireEvent.click(within(voci[0]).getByRole("button", { name: /^Annulla: / }));
    expect(state.rpc).toEqual([]); // prima chiede perché
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "bolla sbagliata" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^(Conferma|Annulla)$/ }).at(-1)!);
    await vi.waitFor(() => expect(state.rpc[0]).toEqual(["acquisti_collegamento_cambia_stato", expect.objectContaining({ p_id: "1", p_stato: "annullato", p_motivo: "bolla sbagliata" })]));
    expect(state.filtri).toContainEqual(["acquisti_collegamenti", "eq", "company_id", "c1"]);
  });
  it("chi non vede i costi non trova un «Disfa» che verrebbe rifiutato", async () => {
    state.tabelle = { acquisti_collegamenti: righe };
    state.permessi = { canManagePurchasing: true };
    mostra(<CosaHaFatto companyId="c1" puoModificare />);
    const voci = await screen.findAllByRole("listitem");
    expect(within(voci[0]).getByRole("button", { name: /^Annulla: / })).toBeInTheDocument();
    expect(within(voci[1]).queryByRole("button")).toBeNull();
  });
  it("chi non può modificare vede l'elenco senza pulsanti", async () => {
    state.tabelle = { acquisti_collegamenti: righe };
    state.permessi = {};
    mostra(<CosaHaFatto companyId="c1" puoModificare={false} />);
    await screen.findAllByRole("listitem");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
