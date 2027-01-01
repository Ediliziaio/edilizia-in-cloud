import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import type { DocumentoAzienda } from "@/types/documentiAzienda";
import { toast } from "sonner";
const state = vi.hoisted(() => ({ save: vi.fn(), readError: false, retry: vi.fn(), documenti: null as DocumentoAzienda[] | null,
  carica: vi.fn(), togli: vi.fn(), leggi: vi.fn(), blocco: vi.fn() }));
const documento: DocumentoAzienda = {
  id: "documento-demo", company_id: "demo", categoria: "certificazioni", titolo: "Documento demo", ente: null, numero: null,
  sede_id: null, sede_nome: null, data_documento: "2026-01-01", data_scadenza: "2026-02-01", rinnovo_mesi: 12,
  alert_giorni_prima: 60, alert_destinatari: [], file_path: null, file_name: null, note: null, sostituisce_id: null,
  created_at: "2026-01-01", updated_at: "2026-01-01", stato: "scaduto", giorni_mancanti: -10, versioni_precedenti: 0,
};
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/hooks/useSediAnalytics", () => ({ useSediList: () => ({ data: [{ id: "sede-demo", nome: "Sede demo" }] }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/components/documentiAzienda/ConfermaDateLette", () => ({ default: (): null => null }));
vi.mock("@/hooks/useDocumentiAzienda", () => ({
  useDocumentiAzienda: () => ({ data: state.readError ? [] : state.documenti ?? [documento], isLoading: false, isError: state.readError, refetch: state.retry }),
  useElencoDiPartenzaDaMostrare: () => ({ data: false }),
  useStoricoDocumento: () => ({ data: [] as unknown[] }),
  useSalvaDocumentoAzienda: () => ({ mutateAsync: state.save }),
  useRinnovaDocumentoAzienda: () => ({ mutateAsync: state.save }),
  caricaFileDocumento: state.carica, rimuoviFileDocumento: state.togli,
  useAllegaFileInBlocco: () => ({ isPending: false, mutate: state.blocco }),
  useAllegaFileDocumento: () => ({ isPending: false, mutate: state.save }),
  useEliminaDocumentoAzienda: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/documentiAzienda/letturaAI", async (vero) => ({ ...(await vero<object>()), leggiCartaConAI: state.leggi }));
import { LETTURA_VUOTA } from "@/lib/documentiAzienda/letturaAI";
import SettingsDocumentiAzienda from "@/pages/azienda/settings/SettingsDocumentiAzienda";
beforeEach(() => { state.save.mockReset(); state.readError = false; state.documenti = null; state.retry.mockClear();
  for (const f of [state.carica, state.togli, state.leggi, state.blocco]) f.mockReset();
  state.carica.mockResolvedValue({ path: "demo/nuovo.pdf", name: "nuovo.pdf" }); state.togli.mockResolvedValue(undefined);
  state.leggi.mockResolvedValue(LETTURA_VUOTA); });
afterEach(cleanup);
function apri(mode: "nuovo" | "rinnovo") {
  render(<SettingsDocumentiAzienda />);
  expect(screen.getByRole("button", { name: "Modifica documento Documento demo" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Elimina documento Documento demo" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: mode === "nuovo" ? "Aggiungi documento" : "Rinnovato" }));
  if (mode === "nuovo") {
    fireEvent.change(screen.getByRole("textbox", { name: "Nome del documento" }), { target: { value: "Nuovo documento demo" } });
    for (const name of ["Dove lo metto", "Si rinnova", "Vale per"]) expect(screen.getByRole("combobox", { name })).toBeInTheDocument();
  }
  return screen.getByRole("button", { name: mode === "nuovo" ? "Salva" : "Registra il rinnovo" });
}
it.each(["nuovo", "rinnovo"] as const)("%s: blocca richieste ripetute, campi e chiusura fino al termine", async (mode) => {
  let resolve!: (value: string) => void;
  state.save.mockImplementation(() => new Promise<string>((r) => { resolve = r; }));
  const save = apri(mode);
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(screen.getByRole("group", { name: mode === "nuovo" ? "Dati del documento" : "Dati del rinnovo" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await act(async () => resolve("documento-salvato"));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
it.each(["nuovo", "rinnovo"] as const)("%s: conserva la bozza e permette un nuovo tentativo dopo errore", async (mode) => {
  state.save.mockRejectedValueOnce(new Error("Errore simulato")).mockResolvedValueOnce("documento-salvato");
  fireEvent.click(apri(mode));
  const name = mode === "nuovo" ? "Salva" : "Registra il rinnovo";
  await waitFor(() => expect(screen.getByRole("button", { name })).toBeEnabled());
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  if (mode === "nuovo") expect(screen.getByRole("textbox", { name: "Nome del documento" })).toHaveValue("Nuovo documento demo");
  fireEvent.click(screen.getByRole("button", { name }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(state.save).toHaveBeenCalledTimes(2);
});

it("una lettura fallita non viene presentata come primo documento da creare", () => {
  state.readError = true;
  render(<SettingsDocumentiAzienda />);
  expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare i documenti aziendali");
  expect(screen.queryByText("Non c’è ancora nessun documento")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Riprova caricamento" }));
  expect(state.retry).toHaveBeenCalledOnce();
});
it("il caricamento multiplo è un pulsante che apre il selettore file", () => {
  render(<SettingsDocumentiAzienda />);
  const input = document.querySelector<HTMLInputElement>("#carica-in-blocco")!;
  const click = vi.spyOn(input, "click").mockImplementation(() => {});
  fireEvent.click(screen.getByRole("button", { name: "Carica più file" }));
  expect(click).toHaveBeenCalledOnce();
});
it.each([["0", 0], ["365", 365], ["", 30]] as const)("preserva il preavviso %s nel payload", async (value, expected) => {
  state.save.mockResolvedValue("documento-salvato");
  const save = apri("nuovo");
  fireEvent.change(screen.getByLabelText("Scade il"), { target: { value: "2027-12-31" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Avvisami (giorni prima)" }), { target: { value } });
  fireEvent.click(save);
  await waitFor(() => expect(state.save).toHaveBeenCalledWith(expect.objectContaining({ dati: expect.objectContaining({ alert_giorni_prima: expected }) })));
});
it.each(["-1", "366", "2.5"])("ferma un preavviso non valido prima della richiesta: %s", (value) => {
  const save = apri("nuovo");
  fireEvent.change(screen.getByLabelText("Scade il"), { target: { value: "2027-12-31" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Avvisami (giorni prima)" }), { target: { value } });
  fireEvent.click(save);
  expect(state.save).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("una carta che si rinnova ma non ha la data non è «a posto»", () => {
  const senza = (n: number, rinnovo_mesi: number | null): DocumentoAzienda => ({ ...documento, id: `d${n}`, titolo: `Carta ${n}`, data_scadenza: null, giorni_mancanti: null, stato: "senza_scadenza", rinnovo_mesi });
  state.documenti = [...[1, 2, 3].map((n) => senza(n, 36)), ...[4, 5, 6, 7, 8].map((n) => senza(n, null))];
  render(<SettingsDocumentiAzienda />);
  expect(screen.getByRole("button", { name: /A posto/ })).toHaveTextContent("5");
  expect(screen.getByText(/A 3 carte manca la scadenza\./)).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Metti la scadenza" })).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Senza data 3" }));
  expect(screen.getByText("Carta 1")).toBeInTheDocument();
  expect(screen.queryByText("Carta 4")).not.toBeInTheDocument();
});
it("una scadenza scritta a mano non viene ricalcolata cambiando la data del documento", () => {
  apri("nuovo");
  fireEvent.change(screen.getByLabelText("Scade il"), { target: { value: "2027-12-31" } });
  fireEvent.change(screen.getByLabelText("Data del documento"), { target: { value: "2026-12-01" } });
  expect(screen.getByLabelText("Scade il")).toHaveValue("2027-12-31");
});
it("sostituire un file chiede prima se è il rinnovo", () => {
  state.documenti = [{ ...documento, file_path: "demo/a.pdf", file_name: "a.pdf" }];
  render(<SettingsDocumentiAzienda />);
  fireEvent.click(screen.getByRole("button", { name: /^Documento demo/ }));
  fireEvent.change(screen.getByLabelText("Carica il file", { selector: "input" }), { target: { files: [new File(["x"], "nuovo.pdf")] } });
  expect(state.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "È il rinnovo" }));
  expect(screen.getByRole("group", { name: "Dati del rinnovo" })).toBeInTheDocument();
  expect(screen.getByText("nuovo.pdf")).toBeInTheDocument();
});

const pdf = () => new File(["x"], "nuovo.pdf", { type: "application/pdf" });
const scegliNelRinnovo = () => fireEvent.change(document.getElementById("rin-file")!, { target: { files: [pdf()] } });
it("rinnovo: il file scelto si legge e riempie data, scadenza e numero; si salva quello stesso file", async () => {
  state.leggi.mockResolvedValue({ ...LETTURA_VUOTA, data_documento: "2026-12-10", data_scadenza: "2027-04-09", numero: "N-2" });
  const salva = apri("rinnovo");
  scegliNelRinnovo();
  expect(salva).toBeDisabled();
  await waitFor(() => expect(screen.getByLabelText("Nuova scadenza")).toHaveValue("2027-04-09"));
  expect(screen.getByLabelText("Rinnovato il")).toHaveValue("2026-12-10");
  expect(screen.getByLabelText("Numero nuovo")).toHaveValue("N-2");
  state.save.mockResolvedValue("ok");
  fireEvent.click(salva);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(state.save).toHaveBeenCalledWith(expect.objectContaining({ dataScadenza: "2027-04-09", numero: "N-2", filePath: "demo/nuovo.pdf" }));
  expect(state.carica).toHaveBeenCalledOnce();
  expect(state.togli).not.toHaveBeenCalled();
});
it("rinnovo: quello scritto a mano vince sul file, e annullando il file esce dall’archivio", async () => {
  state.leggi.mockResolvedValue({ ...LETTURA_VUOTA, data_scadenza: "2027-04-09", numero: "N-2" });
  apri("rinnovo");
  // Se la data coincide con quella suggerita, React non registra una modifica manuale.
  const campo = screen.getByLabelText<HTMLInputElement>("Nuova scadenza");
  const manuale = campo.value === "2028-01-01" ? "2028-01-02" : "2028-01-01";
  fireEvent.change(campo, { target: { value: manuale } });
  expect(campo).toHaveValue(manuale);
  scegliNelRinnovo();
  await waitFor(() => expect(screen.getByLabelText("Numero nuovo")).toHaveValue("N-2"));
  expect(screen.getByText("Non letta: ho messo oggi.")).toBeInTheDocument();
  expect(screen.getByLabelText("Nuova scadenza")).toHaveValue(manuale);
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  await waitFor(() => expect(state.togli).toHaveBeenCalledWith("demo/nuovo.pdf"));
});
it("rinnovo: con la risposta persa il file non si toglie; con un no certo sì, chiudendo", async () => {
  for (const [errore, tolti] of [[new Error("Failed to fetch"), 0], [Object.assign(new Error("no"), { code: "P0002" }), 1]] as const) {
    state.save.mockReset().mockRejectedValue(errore); state.togli.mockClear();
    const salva = apri("rinnovo");
    scegliNelRinnovo();
    await waitFor(() => expect(salva).toBeEnabled());
    fireEvent.click(salva);
    await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
    await waitFor(() => expect(salva).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await act(async () => { await Promise.resolve(); });
    expect(state.togli).toHaveBeenCalledTimes(tolti);
    cleanup();
  }
});
it("«Completa le carte»: date e file in una finestra sola, il file su una carta scaduta è un rinnovo", () => {
  const senza: DocumentoAzienda = { ...documento, id: "soa", titolo: "SOA", data_scadenza: null, giorni_mancanti: null, stato: "senza_scadenza", rinnovo_mesi: 36 };
  state.documenti = [documento, senza, { ...documento, id: "ok", titolo: "Completa", file_path: "demo/a.pdf", file_name: "a.pdf" }];
  render(<SettingsDocumentiAzienda />);
  fireEvent.click(screen.getByRole("button", { name: "Completa le carte" }));
  const finestra = screen.getByRole("group", { name: "Carte da completare" });
  expect(finestra).toHaveTextContent(/^SOA.*Documento demo/);
  expect(finestra).not.toHaveTextContent("Completa");
  expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Scadenza di SOA"), { target: { value: "2028-05-01" } });
  fireEvent.change(document.getElementById("completa-documento-demo")!, { target: { files: [pdf()] } });
  expect(screen.getByText("Di un file ti faccio confermare la data dopo.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Salva (2)" }));
  const righe = state.blocco.mock.calls[0][0].righe;
  expect(righe[0]).toMatchObject({ documento: { id: "soa" }, scadenza: "2028-05-01", file: undefined, rinnovo: false });
  expect(righe[1]).toMatchObject({ documento: { id: "documento-demo" }, scadenza: undefined, rinnovo: true });
});

it("«Sostituisci il file» dice che la scadenza resta quella di prima", async () => {
  const avviso = vi.spyOn(toast, "info");
  state.documenti = [{ ...documento, file_path: "demo/vecchio.pdf", file_name: "vecchio.pdf" }];
  state.save.mockImplementation((_v, opzioni) => opzioni.onSuccess({ path: "demo/nuovo.pdf" }));
  render(<SettingsDocumentiAzienda />);
  fireEvent.click(screen.getByText("Documento demo"));
  fireEvent.change(screen.getAllByLabelText("Carica il file")[0], { target: { files: [new File(["x"], "nuovo.pdf", { type: "application/pdf" })] } });
  fireEvent.click(await screen.findByRole("button", { name: "Sostituisci il file" }));
  expect(avviso).toHaveBeenCalledWith(expect.stringContaining("La scadenza resta il"), expect.anything());
});
