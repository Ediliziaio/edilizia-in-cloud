import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useNavigate } from "react-router-dom";
import VistaCantieriAperti from "@/components/programmazione/VistaCantieriAperti";
import type { ComponentProps } from "react";
import type { ElencoCantieri, CantiereOperativo } from "@/lib/programmazione/assegnazioni";
const stato = vi.hoisted(() => ({ company: "demo", actor: "admin", modifica: true, errore: false, malformato: false, paginaFallita: false, attesa: null as Promise<void> | null, richieste: [] as { nome: string; args: Record<string, unknown> }[] }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.company }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: stato.actor }, effectiveCompany: { id: stato.company }, role: "admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrders: true, isLoading: false, loadError: null as Error | null, canEditOrders: stato.modifica, solaLettura: !stato.modifica }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (nome: string, args: Record<string, unknown>) => {
 const work = async (): Promise<{ data: unknown; error: { code?: string; message: string } | null }> => {
  stato.richieste.push({ nome, args });
  if (stato.errore) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
  if (nome === "programmazione_cantieri_elenco") {
    if (Number(args.p_offset) > 0 && stato.attesa) await stato.attesa;
    if (stato.malformato) return { data: { cantieri: [] }, error: null };
    if (stato.paginaFallita && Number(args.p_offset) > 0) return { data: null, error: { message: "Connessione interrotta" } };
    const filtri = args.p_filtri as Record<string, string>;
    const all = cantieri().filter(c => !filtri.ricerca || (c.codice?.includes(filtri.ricerca) || c.indirizzo?.toLowerCase().includes(filtri.ricerca.toLowerCase())));
    return { data: { ...elenco(all), cantieri: all.slice(Number(args.p_offset), Number(args.p_offset) + 50) }, error: null };
  }
  return { data: { versione: "versione-verificata", cantieri: (args.p_cantieri as string[]).length, persone: 1, squadre: 0, modifiche: 52, gia_presenti: 0, applicata: !args.p_anteprima, senza_account: 0 }, error: null };
 };
 let signal: AbortSignal | undefined;
 const builder = {
   setHeader: (name: string, value: string) => { expect(name).toBe("x-azienda-scheda"); expect(value).toBe(stato.company); return builder; },
   abortSignal: (value: AbortSignal) => { signal = value; return builder; },
   then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => { signal?.throwIfAborted(); return work().then(value => { signal?.throwIfAborted(); return value; }).then(resolve, reject); },
 };
 return builder;
} } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
function cantieri(): CantiereOperativo[] { return Array.from({ length: 52 }, (_, i): CantiereOperativo => ({ id: `c${i}`, codice: `C-${i}`, cliente: "Cliente " + i, descrizione: null, indirizzo: "Via Test", stato: "in_corso", aperta: true, avanzamento: 20, fine_prevista: null, prossima_attivita: null, ultimo_rapportino: null, incarichi: [] })); }
function elenco(c: CantiereOperativo[]): ElencoCantieri { return { cantieri: c, totale: c.length, indicatori: { aperti: 52, senza_personale: 52, senza_responsabile: 52, senza_programmazione: 52 }, persone: [{ id: "mario", nome: "Mario", cognome: "Rossi", user_id: "u1", attivo: true }, { id: "luca", nome: "Luca", cognome: "Verdi", user_id: null, attivo: true }], squadre: [{ id: "s", nome: "Squadra A", componenti: ["mario", "luca"] }], ruoli: [{ id: "responsabile", nome: "Responsabile" }, { id: "tecnico", nome: "Tecnico" }] }; }
const clients: QueryClient[] = [];
function Storia() { const n = useNavigate(); return <button onClick={() => n(-1)}>Indietro nei filtri</button>; }
function app(onProgramma = vi.fn(), extra: Partial<ComponentProps<typeof VistaCantieriAperti>> = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); clients.push(client); const tree = () => <QueryClientProvider client={client}><MemoryRouter><Storia /><VistaCantieriAperti onProgramma={onProgramma} {...extra} /></MemoryRouter></QueryClientProvider>; return { ...render(tree()), tree, onProgramma, client }; }
async function pronto() { await screen.findByText("Cliente 0"); }
beforeEach(() => { stato.company = "demo"; stato.actor = "admin"; stato.modifica = true; stato.errore = false; stato.malformato = false; stato.paginaFallita = false; stato.attesa = null; stato.richieste.length = 0; });
afterEach(() => { cleanup(); for (const c of clients.splice(0)) c.clear(); });
it("comando su indirizzo conserva la proposta dopo il rinnovo autorizzato del filtro", async () => {
  const { client } = app(); await pronto();
  fireEvent.click(screen.getByText("Comando rapido", { exact: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Comando rapido cantieri" }), { target: { value: "Assegna Mario Rossi ai cantieri di Via Test come responsabile" } });
  fireEvent.click(screen.getByRole("button", { name: "Prepara anteprima" }));
  await screen.findByRole("dialog");
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.getByRole("dialog")).toHaveTextContent("52 cantieri selezionati");
  expect(screen.getByRole("checkbox", { name: "Mario Rossi" })).toBeChecked();
  expect(stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione")).toHaveLength(0);
});
