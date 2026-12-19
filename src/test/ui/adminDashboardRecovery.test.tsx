import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminCompany, AdminMoney, AdminOutreach } from "@/lib/admin/dashboardPayloads";
import AdminDashboard from "@/pages/admin/AdminDashboard";
import { BriefingOperativo } from "@/components/admin/dashboard/BriefingOperativo";

const qa = vi.hoisted(() => ({
  user: "synthetic-admin" as string | null, superAdmin: true,
  values: {} as Record<string, unknown>, errors: new Set<string>(), calls: [] as string[],
  signals: [] as AbortSignal[], pending: false,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: qa.user ? { id: qa.user } : null, isLoading: false }) }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_view_platform_stats: true, super_admin: qa.superAdmin }, isLoading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (name: string) => ({ abortSignal: (signal: AbortSignal) => {
  qa.calls.push(name); qa.signals.push(signal);
  return qa.pending ? new Promise(() => {}) : Promise.resolve({ data: qa.values[name] ?? null, error: qa.errors.has(name) ? { code: "42501", message: "Synthetic read denied" } : null });
} }) } }));

const money: AdminMoney = { mrr_incassato: 125, aziende_paganti: 1, a_listino_non_fatturato: 0, aziende_comped: 0, insoluti_n: 0, insoluti_totale: 0, tool_a_costo_mese: 5, calcolato_il: "invalid-date" };
const company: AdminCompany = { id: "synthetic-company", nome: "Impresa di prova", stato: "active", piano: null, stripe: null, creata_il: "2026-01-01", ultimo_accesso: "invalid-date", utenti_totali: 2, utenti_attivi_7g: 1, ordini_30g: 3, preventivi_30g: 2, salute: null, insoluto: false, mrr_listino: 125, mrr_incassato: 125 };
const outreach: AdminOutreach = { whatsapp: { campagne_in_corso: 1, in_coda: 0, inviati_oggi: 2, risposte_oggi: 1, risposte_totali: 4, numeri_connessi: 1, numeri_totali: 1 }, email: { sequenze_attive: 1, in_coda: 0, inviati_oggi: 2, inviati_7g: 5, risposte_7g: 1, caselle_attive: 1, caselle_in_errore: 0, caselle_totali: 1 }, calcolato_il: "2026-01-01" };
beforeEach(() => {
  qa.user = "synthetic-admin"; qa.superAdmin = true; qa.calls = []; qa.signals = []; qa.errors.clear(); qa.pending = false;
  qa.values = { admin_home_soldi: { ...money }, admin_home_aziende: [{ ...company }], admin_home_outreach: outreach, admin_briefing_operativo: { giorno: "2026-01-01", voci: [], tutto_a_posto: true, calcolato_il: "2026-01-01" } };
});
afterEach(cleanup);
function show(element = <AdminDashboard />) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } } });
  return { client, ...render(<QueryClientProvider client={client}><MemoryRouter>{element}</MemoryRouter></QueryClientProvider>) };
}

describe("Dashboard: letture indipendenti e recuperabili", () => {
  it("un errore non lascia skeleton eterni e il retry ricarica solo la fonte interessata", async () => {
    qa.errors.add("admin_home_soldi"); show();
    await screen.findByRole("alert", { name: "Riepilogo economico non disponibile" });
    expect(await screen.findAllByText("Impresa di prova")).not.toHaveLength(0);
    expect(screen.queryByText("Ricavi ricorrenti mensili")).not.toBeInTheDocument();
    const otherReads = qa.calls.filter(name => name !== "admin_home_soldi").length;
    qa.errors.delete("admin_home_soldi"); fireEvent.click(screen.getByRole("button", { name: "Riprova riepilogo economico" }));
    await screen.findByText("Ricavi ricorrenti mensili");
    expect(qa.calls.filter(name => name !== "admin_home_soldi")).toHaveLength(otherReads);
  });
  it.each([null, {}, { ...money, aziende_paganti: -1 }])("un payload incompleto non diventa un totale zero: %j", async value => {
    qa.values.admin_home_soldi = value; show();
    await screen.findByRole("alert", { name: "Riepilogo economico non disponibile" });
    expect(screen.queryByText("Ricavi ricorrenti mensili")).not.toBeInTheDocument();
  });
  it("le date non valide non bloccano dashboard o aziende", async () => {
    show(); await screen.findByText("Ricavi ricorrenti mensili");
    expect(screen.queryByText(/Aggiornato alle/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Data non disponibile").length).toBeGreaterThan(0);
  });
  it("non propone Nuova azienda a un lettore statistiche", async () => {
    qa.superAdmin = false; qa.values.admin_home_aziende = []; show();
    await screen.findByText("Nessuna azienda cliente ancora.");
    expect(screen.queryByRole("link", { name: /Nuova azienda|Crea la prima/i })).not.toBeInTheDocument();
  });
  it("un aggiornamento fallito conserva i dati precedenti e li segnala", async () => {
    const { client } = show(); await screen.findByText("Ricavi ricorrenti mensili");
    qa.errors.add("admin_home_soldi");
    await act(async () => { await client.refetchQueries({ queryKey: ["admin-home-soldi"] }); });
    await screen.findByText("Sono mostrati gli ultimi dati disponibili.");
    expect(screen.getByText("Ricavi ricorrenti mensili")).toBeInTheDocument();
  });
  it("un errore di aggiornamento aziende conserva ricerca e dati e riprova soltanto quel pannello", async () => {
    const { client } = show();
    const search = await screen.findByRole("textbox", { name: "Cerca nell’utilizzo aziende" });
    fireEvent.change(search, { target: { value: "prova" } });
    qa.errors.add("admin_home_aziende");
    await act(async () => { await client.refetchQueries({ queryKey: ["admin-home-aziende"] }); });
    await screen.findByRole("alert", { name: "Attività aziende non disponibile" });
    expect(search).toHaveValue("prova");
    expect(screen.getByRole("link", { name: "Impresa di prova" })).toBeVisible();
    const otherReads = qa.calls.filter(name => name !== "admin_home_aziende").length;
    qa.errors.delete("admin_home_aziende");
    fireEvent.click(screen.getByRole("button", { name: "Riprova attività aziende" }));
    await waitFor(() => expect(screen.queryByRole("alert", { name: "Attività aziende non disponibile" })).not.toBeInTheDocument());
    expect(search).toHaveValue("prova");
    expect(qa.calls.filter(name => name !== "admin_home_aziende")).toHaveLength(otherReads);
  });
  it("il briefing in errore rimane visibile come indisponibile e può riprovare", async () => {
    qa.errors.add("admin_briefing_operativo"); show(<BriefingOperativo />);
    await screen.findByRole("alert", { name: "Riepilogo operativo non disponibile" });
    expect(screen.queryByText("Nessuna criticità rilevata dai controlli operativi.")).not.toBeInTheDocument();
    qa.errors.clear(); fireEvent.click(screen.getByRole("button", { name: "Riprova riepilogo operativo" }));
    await screen.findByText("Nessuna criticità rilevata dai controlli operativi.");
  });
  it("non accetta un briefing contraddittorio o link esterni", async () => {
    qa.values.admin_briefing_operativo = { giorno: "2026-01-01", tutto_a_posto: true, calcolato_il: "2026-01-01", voci: [{ urgenza: 1, tipo: "guasto", titolo: "Azione", dettaglio: null, dove: "https://example.test/" }] };
    show(<BriefingOperativo />); await screen.findByRole("alert");
    expect(screen.queryByText("Nessuna criticità rilevata dai controlli operativi.")).not.toBeInTheDocument();
  });
  it("anonimo non effettua letture e lo smontaggio annulla quelle pendenti", async () => {
    qa.user = null; const empty = show(); expect(qa.calls).toHaveLength(0); empty.unmount();
    qa.user = "synthetic-admin"; qa.pending = true; const pending = show();
    await waitFor(() => expect(qa.signals.length).toBeGreaterThan(0)); pending.unmount();
    expect(qa.signals.every(signal => signal.aborted)).toBe(true);
  });
});
