import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { CercaVoceRendiconto } from "@/components/orders/CercaVoceRendiconto";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/components/orders/CercaNelListino", () => ({ COLORE_FONTE: {} }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
afterEach(() => { cleanup(); rpc.mockReset(); });

const base = { tariffa_id: "t", descrizione: "Posa", unita: "m", prezzo: 50, fonte: "generale" };
const voce = { ...base, collegata: true, appalto_tariffa_id: "at", prezzo: 35, fonte: "cantiere" };
function avvia() {
  const client = new QueryClient();
  const scegli = vi.fn();
  const vista = (id: string) => <QueryClientProvider client={client}>
    <CercaVoceRendiconto orderId={id} data="2026-12-11" conProdotti onScegliCommittente={scegli} onScegliGenerale={vi.fn()} />
  </QueryClientProvider>;
  const { rerender } = render(vista("A"));
  const cerca = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });
  cerca("Posa");
  return { scegli, cerca, cambia: () => rerender(vista("B")) };
}

it("attende il committente, elimina la voce doppia e mostra la fonte del cantiere", async () => {
  let rispondi!: (v: unknown) => void;
  const lenta = new Promise(resolve => { rispondi = resolve; });
  rpc.mockImplementation(f => f === "commessa_listino_cerca" ? { data: [base] } : lenta);
  const { scegli } = avvia();
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button")).toBeNull();
  rispondi({ data: [voce] });
  fireEvent.click(await screen.findByRole("button", { name: /Prezzo di cantiere/ }));
  expect(scegli).toHaveBeenCalledWith(voce);
});

it("cambia prezzo tra commesse e nasconde subito la ricerca superata", async () => {
  rpc.mockImplementation((f, a) => ({ data: f === "commessa_listino_cerca" ? [base] :
    [{ ...voce, fonte: "committente", prezzo: a.p_order_id === "A" ? 39 : 42 }] }));
  const { cerca, cambia } = avvia();
  expect(await screen.findByRole("button")).toHaveTextContent("39,00");
  cambia();
  expect(screen.queryByText(/39,00/)).toBeNull();
  expect(await screen.findByRole("button")).toHaveTextContent("42,00");
  cerca("Cavo");
  expect(screen.queryByRole("button")).toBeNull();
  expect(rpc).toHaveBeenCalledWith("commessa_listino_cerca", expect.objectContaining({ p_order_id: "B", p_data: "2026-12-11", p_con_prodotti: true }));
});

it("non offre il prezzo generale in caso di errore e riprova solo il listino fallito", async () => {
  let errore = true;
  rpc.mockImplementation(f => f === "commessa_listino_cerca" ? { data: [base] } :
    errore ? { error: new Error("Non disponibile") } : { data: [voce] });
  avvia();
  const riprova = await screen.findByRole("button", { name: "Riprova" });
  expect(screen.queryByText(/50,00/)).toBeNull();
  errore = false;
  fireEvent.click(riprova);
  expect(await screen.findByText(/35,00/)).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(3);
});

const prodotto = { origine: "prodotto", articolo_id: "p", codice: "C12", descrizione: "Cavo", unita: "m", prezzo: 9, fonte: "generale" };
const materiale = { ...voce, codice: "C12", tipo: "materiale", descrizione: "Cavo a contratto" };

it("cerca la tariffa materiale per codice e usa il riferimento contrattuale solo dopo conferma", async () => {
  rpc.mockImplementation((f,a) => ({ data: f === "commessa_listino_cerca" ? [prodotto] :
    a.p_testo === "C12" ? [materiale, { ...materiale, tipo: "nolo" }, { ...materiale, codice: "C123" }] : [] }));
  const { cerca, scegli } = avvia();
  cerca("Cavo");
  fireEvent.click(await screen.findByRole("button", { name: /Cavo/ }));
  const tariffa = await screen.findByRole("button", { name: /Prezzo di cantiere/ });
  expect(scegli).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /Listino prodotti/ })).toHaveTextContent("9,00");
  fireEvent.click(tariffa);
  expect(scegli).toHaveBeenCalledWith(materiale);
  expect(rpc).toHaveBeenCalledWith("rendiconto_listino_committente", expect.objectContaining({ p_order_id:"A", p_data:"2026-12-11", p_testo:"C12" }));
});

it("non applica al metro una tariffa per bobina e non riutilizza il confronto su un’altra commessa", async () => {
  rpc.mockImplementation((f,a) => ({ data: f === "commessa_listino_cerca" ? [prodotto] :
    a.p_testo === "C12" ? [{ ...materiale, unita: "bobina" }] : [] }));
  const { cambia } = avvia();
  fireEvent.click(await screen.findByRole("button", { name: /Cavo/ }));
  expect(await screen.findByRole("button", { name: /bobina/ })).toBeDisabled();
  cambia();
  expect(screen.queryByText(/bobina/)).toBeNull();
});
