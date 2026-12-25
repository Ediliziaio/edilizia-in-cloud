import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import RegistroGiornata from "@/components/attivita/RegistroGiornata";

type Op = { tabella: string; azione: "insert" | "update" | "delete"; numero: number; esempio: null };
const state = vi.hoisted(() => ({ role: "company_staff", calls: vi.fn(), download: vi.fn(), file: vi.fn(), denied: false, vuoto: false, grande: 0 }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" }, role: state.role }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false, isLoading: false }) }));
vi.mock("@/hooks/useRegistroRoster", () => ({ useRoster: () => [] as unknown[] }));
vi.mock("@/lib/csv", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/csv")>(), scaricaCsv: state.download,
}));
vi.mock("@/lib/attivita/reportRegistro", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/attivita/reportRegistro")>(), fileRegistro: state.file,
}));
vi.mock("@/components/attivita/Giornata", () => ({ default: ({ name }: { name: string }) => <p>Ore di {name}</p> }));
vi.mock("@/components/attivita/TaskById", () => ({ TaskById: ({ id, close }: { id: string; close: () => void }) => <button onClick={close}>Chiudi {id}</button> }));

const anna = "77777777-7777-4777-a777-777777777777";
const bruno = "88888888-8888-4888-a888-888888888888";
const op = (tabella: string, azione: Op["azione"], numero: number): Op => ({ tabella, azione, numero, esempio: null });
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (name: string, args: Record<string, unknown>) => ({ abortSignal: async () => {
    state.calls(name, args);
    if (state.denied) throw new Error("access denied");
    const prima = args.p_day === "2026-10-01";
    const righe = [
      { user_id: anna, persona: "Anna Rossi", operazioni: [op("tasks", "insert", prima ? 15 : 25), op("task_comments", "insert", 20), op("orders", "update", 8)] },
      { user_id: bruno, persona: "Bruno Verdi", operazioni: [op("orders", "update", 2)] },
    ].map(r => ({ ...r, operazioni: r.operazioni.filter(o => !args.p_area || (args.p_area === "cantieri") === (o.tabella === "orders")) }))
      .filter(r => r.operazioni.length && !state.vuoto && (!args.p_person || args.p_person === r.user_id));
    const conta = (azione?: string) => righe.flatMap(r => r.operazioni).filter(o => !azione || o.azione === azione).reduce((n, o) => n + o.numero, 0);
    const unGiorno = args.p_day === args.p_end;
    const eventi = [
      { id: "evt-" + args.p_offset, user_id: anna, persona: "Anna Rossi", tabella: "tasks", azione: "update", area: "attivita", etichetta: "Scheda prova", record_id: anna, campi: ["status", "city", "address"], created_at: "2026-10-12T10:00:00Z", commessa: "C-12 · Rossi" },
      { id: "altra-ora-" + args.p_offset, user_id: bruno, persona: "Bruno Verdi", tabella: "orders", azione: "update", area: "cantieri", etichetta: "Bagno Verdi", record_id: null, campi: [] as string[], created_at: "2026-10-12T09:00:00Z" },
    ].filter(e => !state.vuoto && (!args.p_person || args.p_person === e.user_id));
    return { data: {
      totale: args.p_limit ? state.grande || eventi.length : conta(), creazioni: conta("insert"), modifiche: conta("update"), eliminazioni: 0,
      persone: [{ id: anna, nome: "Anna Rossi" }, { id: bruno, nome: "Bruno Verdi" }], riepilogo: righe, eventi: args.p_limit && args.p_offset ? [] : eventi,
      andamento: state.vuoto ? [] : unGiorno
        ? [{ chiave: "12", creazioni: 50, modifiche: 0, eliminazioni: 0 }, { chiave: "15", creazioni: 3, modifiche: 0, eliminazioni: 0 }]
        : [{ chiave: "2026-10-12", creazioni: 45, modifiche: 0, eliminazioni: 0 }, { chiave: "2026-10-13", creazioni: 0, modifiche: 10, eliminazioni: 0 }],
    } };
  } }),
} }));

function Indirizzo() {
  return <output>{useLocation().search}</output>;
}
function mount(query = "periodo=7", team = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter initialEntries={["/azienda/attivita?tab=registro&giorno=2026-10-14&" + query]}>
    <QueryClientProvider client={client}><RegistroGiornata companyId="company" canOpenOrders={false} canOpenTeam={team} /><Indirizzo /></QueryClientProvider>
  </MemoryRouter>);
}
const chiesto = (args: Record<string, unknown>) => waitFor(() => expect(state.calls).toHaveBeenLastCalledWith("attivita_registro_periodo", expect.objectContaining(args)));
async function esporta(voce: string) {
  const menu = await screen.findByRole("button", { name: "Esporta" });
  await waitFor(() => expect(menu).toBeEnabled());
  fireEvent.keyDown(menu, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { denied: false, vuoto: false, grande: 0, role: "company_staff" });
  state.file.mockResolvedValue(new Blob(["x"]));
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

it("calcola su tutto il periodo, filtra dal riepilogo e scarica solo il filtrato", async () => {
  mount();
  const modules = await screen.findByRole("region", { name: "Moduli" });
  expect(within(modules).getByRole("button", { name: "Attività 45" })).toBeVisible();
  expect(state.calls).toHaveBeenCalledWith("attivita_registro_periodo", expect.objectContaining({ p_day: "2026-10-08", p_end: "2026-10-14" }));
  fireEvent.click(screen.getByRole("button", { name: "Successive" }));
  await chiesto({ p_offset: 40 });
  fireEvent.click(await screen.findByRole("button", { name: "Cantieri 10" }));
  expect(await screen.findByRole("heading", { name: /10 operazioni/ })).toBeVisible();
  expect(state.calls).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ p_area: "cantieri", p_offset: 0 }));
  fireEvent.click(await screen.findByRole("button", { name: "Anna Rossi 8" }));
  await chiesto({ p_person: anna, p_area: "cantieri" });
  await esporta("Riepilogo in CSV");
  const [file, csv] = state.download.mock.calls[0];
  expect(file).toBe("registro-2026-10-08-2026-10-14.csv");
  expect(csv).toContain("Anna Rossi;Cantieri");
  expect(csv).not.toContain("Attività");
});

it("limita le date personalizzate e permette di impostare il primo giorno", async () => {
  mount("periodo=custom&inizioRegistro=2020-01-01");
  await screen.findByRole("region", { name: "Moduli" });
  expect(state.calls).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ p_day: "2026-10-14" }));
  fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-09-10" } });
  await chiesto({ p_day: "2026-09-10" });
});

it("blocca il report quando il server nega l'accesso", async () => {
  state.denied = true;
  mount();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Esporta" })).toBeNull();
});

it("non interroga il registro con un ruolo non ammesso", () => {
  state.role = "customer";
  mount();
  expect(state.calls).not.toHaveBeenCalled();
});

it("confronta solo su richiesta con il periodo precedente di pari durata", async () => {
  mount();
  const button = await screen.findByRole("button", { name: "Confronta col periodo prima" });
  expect(state.calls).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  await chiesto({ p_company: "company", p_day: "2026-10-01", p_end: "2026-10-07", p_offset: 0 });
  expect(await screen.findByRole("button", { name: "Confronto con 1 – 7 ottobre 2026" })).toHaveAttribute("aria-pressed", "true");
  expect(await screen.findByRole("button", { name: /Anna Rossi 53.*Periodo precedente 43.*Variazione \+10/ })).toBeVisible();
  await esporta("Riepilogo in CSV");
  expect(state.download.mock.calls.at(-1)?.[1]).toContain("2026-10-01");
  fireEvent.click(screen.getByRole("button", { name: /Confronto con/ }));
  expect(await screen.findByRole("button", { name: "Anna Rossi 53" })).toBeVisible();
});

it("apre l’attività senza perdere periodo e confronto", async () => {
  mount("periodo=7", true);
  fireEvent.click(await screen.findByRole("button", { name: "30 giorni" }));
  await chiesto({ p_day: "2026-09-15" });
  fireEvent.click(await screen.findByRole("button", { name: "Confronta col periodo prima" }));
  fireEvent.click(await screen.findByRole("button", { name: "Scheda prova" }));
  fireEvent.click(await screen.findByText("Chiudi " + anna));
  expect(screen.getByRole("button", { name: "30 giorni" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /Confronto con/ })).toHaveAttribute("aria-pressed", "true");
});

it("le frecce spostano il periodo intero e dal grafico si apre un giorno", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Periodo precedente" }));
  await chiesto({ p_day: "2026-10-01", p_end: "2026-10-07" });
  fireEvent.click(screen.getByRole("button", { name: "Periodo successivo" }));
  await chiesto({ p_day: "2026-10-08", p_end: "2026-10-14" });
  fireEvent.click(await screen.findByRole("button", { name: /lunedì 12 ottobre.*Creazioni 45/i }));
  await chiesto({ p_day: "2026-10-12", p_end: "2026-10-12" });
  expect(screen.getByRole("status")).toHaveTextContent("periodo=1");
});

it("un'ora del grafico mostra solo le sue righe, pagina compresa", async () => {
  mount("periodo=1");
  const ora = await screen.findByRole("button", { name: /^12:00.*Creazioni 50/ });
  fireEvent.click(ora);
  // Prima delle 12 ci sono le 3 operazioni delle 15: l'elenco parte dalla più recente.
  await chiesto({ p_offset: 3 });
  const elenco = await screen.findByRole("table", { name: "Cronologia" });
  await waitFor(() => expect(within(elenco).queryByText("Bagno Verdi")).toBeNull());
  expect(within(elenco).getByText("Scheda prova")).toBeVisible();
  expect(screen.getByText("1–40 di 50")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Successive" }));
  await chiesto({ p_offset: 43 });
  // Cambiando filtro l'ora scelta non vale più.
  fireEvent.change(screen.getByLabelText("Modulo"), { target: { value: "cantieri" } });
  await chiesto({ p_area: "cantieri", p_offset: 0 });
});

it("scrive nel file ogni operazione, con la commessa e cosa è cambiato", async () => {
  mount();
  await esporta("Elenco in Excel");
  await waitFor(() => expect(state.file).toHaveBeenCalled());
  expect(state.calls).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ p_limit: 500, p_person: null, p_offset: 0 }));
  const [formato, , , colonne, righe] = state.file.mock.calls[0];
  expect(formato).toBe("xlsx");
  expect(colonne).toHaveLength(8);
  expect(righe[0]).toEqual(["12/10/2026", "12:00", "Anna Rossi", "Attività", "Attività modificata", "Scheda prova", "C-12 · Rossi", "Stato · Indirizzo"]);
});

it("non prepara un file con troppe righe", async () => {
  state.grande = 6000;
  mount();
  await esporta("Elenco in PDF");
  await waitFor(() => expect(state.calls).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ p_limit: 500 })));
  await waitFor(() => expect(screen.getByRole("button", { name: "Esporta" })).toBeEnabled());
  expect(state.file).not.toHaveBeenCalled();
});

it("senza operazioni propone gli ultimi 7 giorni", async () => {
  state.vuoto = true;
  mount("periodo=1");
  expect(await screen.findByText("Nessuna operazione registrata per questa selezione.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Esporta" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ultimi 7 giorni" }));
  await chiesto({ p_day: "2026-10-08" });
});

it("mostra la giornata solo con una persona e un giorno", async () => {
  mount("periodo=1&persona=" + anna);
  expect(await screen.findByText("Ore di Anna Rossi")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Confronta/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "7 giorni" }));
  await waitFor(() => expect(screen.queryByText("Ore di Anna Rossi")).toBeNull());
});
