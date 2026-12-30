import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AssegnaPersonaleCommesse from "@/components/orders/AssegnaPersonaleCommesse";

const stato = vi.hoisted(() => ({ aperti: 3, vuoti: 0, errore: false, richieste: [] as { nome: string; args: Record<string, unknown> }[] }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin" }, effectiveCompany: { id: "demo" }, role: "admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrders: true, isLoading: false, loadError: null as unknown, canEditOrders: true, solaLettura: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (nome: string, args: Record<string, unknown>) => {
  const esito = async () => {
    stato.richieste.push({ nome, args });
    if (nome === "programmazione_cantieri_elenco") {
      if (stato.errore) return { data: null as unknown, error: { message: "Connessione interrotta" } };
      const tutti = Array.from({ length: stato.aperti }, (_, i) => ({ id: `o${i + 1}`, codice: `C-${i + 1}`, cliente: `Cliente ${i + 1}`, descrizione: null as unknown, indirizzo: null as unknown, stato: "In corso", aperta: true, avanzamento: null as unknown, fine_prevista: null as unknown, prossima_attivita: null as unknown, ultimo_rapportino: null as unknown, incarichi: [] as unknown[] }));
      if ((args.p_filtri as { solo: string }).solo === "senza_personale") tutti.splice(0, tutti.length - stato.vuoti);
      const da = Number(args.p_offset);
      return { data: { cantieri: tutti.slice(da, da + Number(args.p_limit)), totale: tutti.length, indicatori: { aperti: tutti.length, senza_personale: stato.vuoti, senza_responsabile: 0, senza_programmazione: 0 }, persone: [{ id: "p1", nome: "Mario", cognome: "Prova", user_id: "u1", attivo: true }], squadre: [], ruoli: [{ id: "operativo", nome: "Operativo" }] }, error: null };
    }
    const n = (args.p_cantieri as string[]).length;
    return { data: { versione: "v1", cantieri: n, persone: 1, squadre: 0, modifiche: n, gia_presenti: 0, applicata: !args.p_anteprima, senza_account: 0 }, error: null };
  };
  const b = { setHeader: () => b, abortSignal: () => b, then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => esito().then(ok, ko) };
  return b;
} } }));

const apri = (commesse: string[]) => {
  const onChiudi = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><AssegnaPersonaleCommesse commesse={commesse} onChiudi={onChiudi} /></QueryClientProvider>);
  return onChiudi;
};
const operazioni = () => stato.richieste.filter((r) => r.nome === "programmazione_incarichi_operazione").map((r) => r.args);
beforeEach(() => { Object.assign(stato, { aperti: 3, vuoti: 0, errore: false, richieste: [] }); });
afterEach(cleanup);

it("assegna la persona alle commesse scelte, con anteprima e conferma, e poi si chiude", async () => {
  const onChiudi = apri(["o1", "o3"]);
  expect(await screen.findByText("2 cantieri selezionati")).toBeTruthy();
  expect(screen.queryByText("Programma una giornata")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Mario Prova" }));
  fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" }));
  fireEvent.click(await screen.findByRole("button", { name: "Conferma modifiche" }));
  await waitFor(() => expect(onChiudi).toHaveBeenCalled());
  expect(operazioni().map((a) => [a.p_anteprima, a.p_versione])).toEqual([[true, null], [false, "v1"]]);
  expect(operazioni()[1]).toMatchObject({ p_cantieri: ["o1", "o3"], p_persone: ["p1"], p_fino_chiusura: true });
});

it("le commesse chiuse restano fuori e lo dice", async () => {
  apri(["o1", "chiusa"]);
  expect(await screen.findByText("1 cantiere selezionato")).toBeTruthy();
  expect(screen.getByText(/1 commessa scelta è chiusa o non accessibile/)).toBeTruthy();
});

it("oltre 200 cantieri li legge tutti ma non li fa scegliere in un colpo", async () => {
  stato.aperti = 201;
  apri(["o201"]);
  expect(await screen.findByText("1 cantiere selezionato")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Scegli tutti i 201 cantieri aperti" }) as HTMLButtonElement).disabled).toBe(true);
});

it("da una commessa si passa a tutti i cantieri aperti", async () => {
  stato.aperti = 91;
  apri(["o1"]);
  fireEvent.click(await screen.findByRole("button", { name: "Scegli tutti i 91 cantieri aperti" }));
  expect(screen.getByText("91 cantieri selezionati")).toBeTruthy();
});

it("se l'elenco non si legge lo dice e fa riprovare", async () => {
  stato.errore = true;
  apri(["o1"]);
  expect((await screen.findByRole("alert")).textContent).toContain("Connessione interrotta");
  stato.errore = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("1 cantiere selezionato")).toBeTruthy();
});

it("sceglie in un clic i cantieri senza personale, come li conta il server", async () => {
  stato.vuoti = 2;
  apri(["o1"]);
  fireEvent.click(await screen.findByRole("button", { name: "Scegli quelli senza personale (2)" }));
  expect(await screen.findByText("2 cantieri selezionati")).toBeTruthy();
  expect(screen.getByText("C-2")).toBeTruthy();
  expect(screen.queryByText("C-1")).toBeNull();
});

it("da telefono parte senza preselezione e mantiene aperta la lista per più cantieri", async () => {
  apri([]);
  const primo = await screen.findByRole("checkbox", { name: "Includi C-1" });
  fireEvent.click(primo);
  expect(primo.closest("details")).toHaveAttribute("open");
  fireEvent.click(screen.getByRole("checkbox", { name: "Includi C-3" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Mario Prova" }));
  expect(operazioni()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" }));
  await screen.findByRole("button", { name: "Conferma modifiche" });
  expect(operazioni()).toHaveLength(1);
  expect(operazioni()[0]).toMatchObject({ p_anteprima: true, p_cantieri: ["o1", "o3"] });
});
