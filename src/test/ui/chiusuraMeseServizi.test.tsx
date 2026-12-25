import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const stato = vi.hoisted(() => ({ tabelle: {} as Record<string, unknown[]>, scritture: [] as { tipo: string; dati: unknown; filtri: unknown[][] }[], righeToccate: 1 }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabella: string) => {
    let scrittura: { tipo: string; dati: unknown; filtri: unknown[][] } | null = null;
    const filtri: unknown[][] = [];
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "range"]) q[m] = () => q;
    q.eq = (...a: unknown[]) => { filtri.push(a); return q; };
    for (const tipo of ["insert", "update"]) q[tipo] = (dati: unknown) => { scrittura = { tipo, dati, filtri }; stato.scritture.push(scrittura); return q; };
    q.then = (ok: (r: unknown) => unknown) => Promise.resolve(scrittura
      ? { data: Array.from({ length: stato.righeToccate }, () => ({ id: "x" })), error: null }
      : { data: stato.tabelle[tabella] ?? [], error: null }).then(ok);
    return q;
  };
  return { supabase: { from, rpc: async () => ({ data: [] as unknown[], error: null as unknown }) } };
});
import { toast } from "sonner";
import { ChiusuraMeseDialog } from "@/components/admin/settings/ChiusuraMeseDialog";

const cliente = (id: string, x: Record<string, unknown> = {}): Record<string, unknown> => ({ id, cliente_nome: `Cliente ${id}`, billing_model: "retainer_fisso", importo: 700, ricorrenza: "mensile", commerciale: "Anna", stato: "attivo", data_inizio: "2020-01-01", product_line_id: "l", provvigione_scaglioni: null, ...x });
const incasso = (id: string, x: Record<string, unknown> = {}): Record<string, unknown> => ({ service_client_id: id, periodo: "2020-02-01", importo_dovuto: 700, importo_incassato: 0, righe_provvigione: [], ...x });
const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ChiusuraMeseDialog open onOpenChange={() => {}} nomiServizi={new Map([["l", "Servizio"]])} />
  </QueryClientProvider>,
);

describe("chiusura del mese", () => {
  beforeEach(() => { stato.tabelle = {}; stato.scritture = []; stato.righeToccate = 1; vi.clearAllMocks(); });

  it("registra solo i contratti nuovi e non riscrive quelli già registrati", async () => {
    stato.tabelle = { aedix_service_clients: [cliente("a"), cliente("b")], aedix_service_billings: [incasso("a", { importo_incassato: 300 })] };
    apri();
    fireEvent.click(await screen.findByRole("button", { name: /^Registra un contratto/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(stato.scritture).toHaveLength(1);
    expect(stato.scritture[0].tipo).toBe("insert");
    expect(stato.scritture[0].dati).toMatchObject([{ service_client_id: "b", importo_dovuto: 700, stato: "dovuto" }]);
  });

  it("correggendo un mese registrato tiene commerciale e incassato", async () => {
    stato.tabelle = { aedix_service_clients: [cliente("a")], aedix_service_billings: [incasso("a", { importo_incassato: 300 })] };
    apri();
    fireEvent.change(await screen.findByLabelText("Importo di Cliente a"), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: /^Registra un contratto/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [s] = stato.scritture;
    expect(s.tipo).toBe("update");
    expect(Object.keys(s.dati as object).sort()).toEqual(["importo_dovuto", "stato", "updated_at"]);
    expect(s.dati).toMatchObject({ importo_dovuto: 300, stato: "incassato" });
    expect(s.filtri).toContainEqual(["importo_incassato", 300]);
  });

  it("se intanto è entrato un pagamento si ferma e lo dice", async () => {
    stato.righeToccate = 0;
    stato.tabelle = { aedix_service_clients: [cliente("a")], aedix_service_billings: [incasso("a")] };
    apri();
    fireEvent.change(await screen.findByLabelText("Importo di Cliente a"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /^Registra un contratto/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Chiusura non riuscita", { description: expect.stringContaining("modificato nel frattempo") }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("una provvigione registrata a mano mostra l'importo scritto, non uno ricalcolato", async () => {
    stato.tabelle = { aedix_service_clients: [cliente("p", { billing_model: "provvigione", provvigione_scaglioni: [{ da: 0, a: null, pct: 3 }] })], aedix_service_billings: [incasso("p", { importo_dovuto: 1234 })] };
    apri();
    await screen.findByText("già registrato");
    expect(screen.getByText(/1\.234/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Niente da registrare" })).toHaveProperty("disabled", true);
  });
});
