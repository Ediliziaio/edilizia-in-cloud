import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import sorgentePagina from "@/pages/azienda/fatturazione/FattureRicevutePage.tsx?raw";

// «L'ho pagata» sulle fatture dei fornitori: un clic, e si annulla dal messaggio.
const s = vi.hoisted(() => ({ chiamate: [] as unknown[][], toast: [] as string[], annulla: undefined as (() => void) | undefined }));
// Le tabelle che la finestra legge: un solo conto corrente, rate pagate con RiBa.
const tabelle: Record<string, unknown[]> = {
  bank_accounts_operativi: [{ id: "b1", display_name: "Conto Intesa", iban: "IT00X0000000000000000001234", currency: "EUR" }],
  contabilita_conti: [],
  rate_fornitori: [{ metodo: "riba" }],
};
const lettura = (righe: unknown[]): unknown => new Proxy({}, {
  get: (_o, k) => k === "then" ? (ok: (v: unknown) => void) => ok({ data: righe, error: null }) : () => lettura(righe),
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (...a: unknown[]) => { s.chiamate.push(a); return { data: String(a[0]).startsWith("registra_saldo_fattura_ricevuta") ? { annullamento: "saldo-appena-registrato" } : true, error: null as null }; },
    from: (tabella: string) => lettura(tabelle[tabella] ?? []),
  },
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az1" }));
vi.mock("sonner", () => ({ toast: { success: (m: string, opzioni?: { action?: { onClick: () => void } }) => { s.toast.push(m); s.annulla = opzioni?.action?.onClick; }, error: (m: string) => s.toast.push(m) } }));

import sorgenteRiepilogo from "@/components/fatturazione/RiepilogoFatturaRicevuta.tsx?raw";
import { PagamentoRicevutaCella, TogliSaldoRicevuta, etichettaTipoRicevuta, isNotaCreditoRicevuta } from "@/components/fatturazione/PagamentoRicevuta";

const monta = (pagataIl: string | null, tipo = "expense", forma: "chip" | "icona" | "pulsante" = "pulsante") => render(
  <QueryClientProvider client={new QueryClient()}>
    <PagamentoRicevutaCella id="r1" numero="611" tipo={tipo} pagataIl={pagataIl} forma={forma} />
  </QueryClientProvider>,
);

beforeEach(() => { s.chiamate = []; s.toast = []; s.annulla = undefined; });
afterEach(cleanup);

describe("Pagamento delle fatture ricevute", () => {
  // 11/12/2026: «Segna pagata» chiede con cosa. Il metodo viene dalla rata, l'unico conto è già scelto.
  it("«Segna pagata» chiede metodo e conto e li manda al database", async () => {
    monta(null);
    fireEvent.click(screen.getByRole("button", { name: /Segna pagata/ }));
    const finestra = await screen.findByRole("dialog");
    await waitFor(() => expect(within(finestra).getByRole("button", { name: "Segna pagata" })).toBeEnabled());
    expect(within(finestra).getByText(/La RiBa la chiude la distinta/)).toBeInTheDocument();
    fireEvent.click(within(finestra).getByRole("button", { name: "Segna pagata" }));
    await waitFor(() => expect(s.chiamate).toHaveLength(1));
    expect(s.chiamate[0]).toEqual(["registra_saldo_fattura_ricevuta_con_conto", {
      p_id: "r1", p_richiesta: expect.any(String), p_data: new Date().toLocaleDateString("en-CA"),
      p_metodo: "riba", p_conto_banca: "b1", p_conto_liquidita: null,
    }]);
    await waitFor(() => expect(s.toast[0]).toContain("pagata"));
    s.annulla?.();
    await waitFor(() => expect(s.chiamate[1]).toEqual(["annulla_saldo_fattura_ricevuta_con_banca", {
      p_id: "r1", p_richiesta: "saldo-appena-registrato",
    }]));
  });

  it("nell'elenco: da pagare solo un'icona tra le azioni, pagata solo il chip nello stato", () => {
    monta(null, "expense", "icona");
    expect(screen.getByRole("button", { name: "Segna pagata: fattura 611" })).not.toHaveTextContent(/\w/);
    cleanup();
    monta(null, "expense", "chip");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    cleanup();
    monta("2026-10-15", "expense", "icona");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("pagata: mostra il giorno e un clic la riporta da pagare", async () => {
    monta("2026-10-15");
    const badge = screen.getByRole("button", { name: /Pagata/ });
    fireEvent.click(badge);
    await waitFor(() => expect(s.chiamate[0]).toEqual(["annulla_saldo_fattura_ricevuta_con_banca", { p_id: "r1", p_richiesta: null }]));
  });

  it("una nota di credito del fornitore non si paga", () => {
    monta(null, "passive_credit_note");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(isNotaCreditoRicevuta("TD04")).toBe(true);
  });

  it("i tipi in parole, non le sigle dei gestionali", () => {
    expect(etichettaTipoRicevuta("expense")).toBe("Fattura");
    expect(etichettaTipoRicevuta("passive_credit_note")).toBe("Nota di credito");
    expect(etichettaTipoRicevuta("TD24")).toBe("Fattura differita");
  });

  // 30/11/2026: «risulta saldata ma non compare nessun movimento». Il comando dentro il pannello.
  it("nel pannello della fattura: un clic toglie il saldo che non ha nessun movimento dietro", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TogliSaldoRicevuta id="r1" numero="611" tipo="expense" />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Togli il pagamento/ }));
    await waitFor(() => expect(s.chiamate[0]).toEqual(["annulla_saldo_fattura_ricevuta_con_banca", { p_id: "r1", p_richiesta: null }]));
  });

  it("una nota di credito non ha niente da togliere", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TogliSaldoRicevuta id="r1" numero="611" tipo="TD04" />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("il pannello lo mostra solo quando la tabella dei movimenti è vuota, e a chi vede i costi", () => {
    expect(sorgenteRiepilogo).toContain("<TogliSaldoRicevuta");
    expect(sorgenteRiepilogo).toContain("statoPagamento.movimenti.length === 0");
    expect(sorgenteRiepilogo).toContain("permessi.canViewCosts && !permessi.solaLettura");
    expect(sorgenteRiepilogo).toContain("Risulta pagata, ma nessun pagamento è registrato.");
  });

  it("la pagina ha il filtro «Da pagare» e il pagamento nella colonna Stato", () => {
    expect(sorgentePagina).toContain("Da pagare");
    expect(sorgentePagina).toContain("<PagamentoRicevutaCella");
    expect(sorgentePagina).not.toContain('<span className="text-xs font-mono">{f.tipo_documento}</span>');
  });
});
