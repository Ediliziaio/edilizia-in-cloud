import "fake-indexeddb/auto";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampoReso } from "@/components/campo/CampoReso";
import { ResiInCoda } from "@/components/campo/CampoPrelievi";
import { inviaResoInCoda, type ResoInCoda } from "@/lib/campo/resoInCoda";
import { syncOperationId, syncQueue } from "@/lib/campo/sync-queue";
import { changeFormControl } from "@/test/helpers/changeFormControl";

const state = vi.hoisted(() => ({ online: true, giaUsato: 0, bolle: [] as unknown[], rpc: vi.fn(), errore: null as null | { code: string; message: string } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "operaio" } }) }));
vi.mock("@/hooks/useOnlineStatus", () => ({ useOnlineStatus: () => state.online }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (nome: string, args: Record<string, unknown>) => {
  state.rpc(nome, args);
  const risposta = nome === "campo_magazzino_da_rendere"
    ? { data: [{ stock_item_id: "tubo", nome: "Tubo corrugato", unita_misura: "m", magazzino: "Deposito nord", warehouse_id: "d", rendibile: 7.5, gia_usato: state.giaUsato, conferma: true }, ...state.bolle], error: null as null }
    : { data: state.errore ? null : { id: args.p_richiesta_id, stato: "richiesto" }, error: state.errore };
  return Object.assign(Promise.resolve(risposta), { abortSignal: async () => risposta });
} } }));

let scollega = () => {};
beforeEach(async () => {
  for (const voce of await syncQueue.getAll()) await syncQueue.remove(voce.id);
  state.online = true; state.errore = null; state.giaUsato = 0; state.bolle = []; state.rpc.mockClear();
  syncQueue.registerProcessor(async voce => inviaResoInCoda(voce.payload as ResoInCoda, await syncOperationId(voce)));
  scollega = syncQueue.on("enqueued", () => { if (state.online) void syncQueue.processQueue(); });
});
afterEach(() => { scollega(); cleanup(); });

function apri() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CampoReso companyId="azienda" userId="operaio" orderId="C1" nomeCantiere="C-1 · Via Roma" conferma />
    <ResiInCoda companyId="azienda" userId="operaio" />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Riporta in magazzino" }));
}
const inviati = () => state.rpc.mock.calls.filter(([nome]) => nome === "campo_magazzino_rendi").map(([, args]) => args);

describe("Reso dal cantiere", () => {
  it("invia solo il materiale scelto, mai più di quello rimasto", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Riporta Tubo corrugato" }));
    const campo = screen.getByRole("textbox", { name: "Quantità di Tubo corrugato" });
    changeFormControl(campo, { target: { value: "8" } });
    expect(screen.getByText("In cantiere ne restano 7,5 m.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invia il reso" })).toBeDisabled();
    changeFormControl(campo, { target: { value: "7,5" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia il reso" }));
    await waitFor(() => expect(inviati()).toHaveLength(1));
    expect(inviati()[0]).toMatchObject({ p_azienda: "azienda", p_cantiere: "C1", p_note: null, p_righe: [{ stock_item_id: "tubo", quantita: 7.5 }] });
    await waitFor(async () => expect(await syncQueue.getAll()).toEqual([]));
  });

  it("un tocco scrive già l'avanzo, senza ciò che è dichiarato usato nei rapportini da approvare", async () => {
    state.giaUsato = 3;
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Riporta Tubo corrugato" }));
    expect(screen.getByRole("textbox", { name: "Quantità di Tubo corrugato" })).toHaveValue("4,5");
    expect(screen.getByText(/3 m già usati, da approvare/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riporta Tubo corrugato" }));
    expect(screen.getByRole("button", { name: "Invia il reso" })).toBeDisabled();
  });

  it("senza rete resta in coda, e la stessa quantità non si riporta due volte", async () => {
    state.online = false;
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Riporta Tubo corrugato" }));
    fireEvent.click(screen.getByRole("button", { name: "Metti in coda" }));
    expect(await screen.findByRole("list", { name: "Resi in coda" })).toHaveTextContent("Tubo corrugato7,5 m");
    expect(inviati()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Riporta in magazzino" }));
    expect(await screen.findByText("Non c’è materiale da riportare per questo cantiere.")).toBeInTheDocument();
  });

  it("riporta anche ciò che è arrivato dal fornitore e ciò che nessuno aveva registrato, senza inventare quantità", async () => {
    const arrivato = (n: number, gia_usato = 0) => ({ stock_item_id: null as null, chiave: `b:${n}`, origine: "cantiere", nome: `Collante ${n}`, unita_misura: "sacchi", magazzino: null as null, rendibile: 40, gia_usato, conferma: true });
    state.bolle = [arrivato(1, 30), ...Array.from({ length: 8 }, (_, i) => arrivato(i + 2))];
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Riporta Collante 1" }));
    expect(screen.getByRole("textbox", { name: "Quantità di Collante 1" })).toHaveValue("10"); // 30 dichiarati usati
    expect(screen.queryByRole("button", { name: "Riporta Collante 9" })).toBeNull();
    changeFormControl(screen.getByRole("searchbox", { name: "Cerca materiale" }), { target: { value: "collante 9" } });
    fireEvent.click(screen.getByRole("button", { name: "Riporta Collante 9" }));
    expect(screen.getByRole("textbox", { name: "Quantità di Collante 9" })).toHaveValue(""); // non si sa: lo scrive chi lo vede
    expect(screen.getByRole("button", { name: "Invia il reso" })).toBeDisabled();
    changeFormControl(screen.getByRole("textbox", { name: "Quantità di Collante 9" }), { target: { value: "3" } });

    fireEvent.click(screen.getByRole("button", { name: "Altro materiale non in elenco" }));
    changeFormControl(screen.getByRole("textbox", { name: "Nome del materiale" }), { target: { value: " Assi  da ponteggio " } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    fireEvent.click(screen.getByRole("button", { name: "Aumenta quantità di Assi da ponteggio" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia il reso" }));
    await waitFor(() => expect(inviati()).toHaveLength(1));
    expect(inviati()[0].p_righe).toEqual([{ chiave: "b:1", quantita: 10 }, { chiave: "b:9", quantita: 3 }, { nome: "Assi da ponteggio", unita: "pz", quantita: 1 }]);
  });

  it("un reso respinto dal server si può togliere", async () => {
    state.errore = { code: "22023", message: "Controlla le quantità: puoi riportare solo il materiale rimasto in cantiere" };
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Riporta Tubo corrugato" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia il reso" }));
    expect(await screen.findByText(state.errore.message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Togli" }));
    await waitFor(async () => expect(await syncQueue.getAll()).toEqual([]));
  });
});
