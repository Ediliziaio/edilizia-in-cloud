import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BozzaComputo, VoceEditor } from "@/lib/computo/editorNativo";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { progressioneIniziale, progressionePubblica } from "@/lib/preventivi/progressioneVoce";
import { memorizzaComputoPendente } from "@/lib/silvio/computoDaChat";
import ComputoDaChatSilvio from "@/components/silvio/ComputoDaChatSilvio";

type PropsChat = { onApply: (voci: VoceEditor[], titolo?: string) => Promise<void>; initialInput: string; draftId: string; presentation: string; fileIniziale?: File; fileIniziali?: File[]; bozza: BozzaComputo };
type Remoto = { id: string; revision: number; bozza: BozzaComputo; updatedAt: string };
const id = "a1000000-0000-4000-a000-000000000099";
const stato = vi.hoisted(() => ({ company: "c", user: "u", puo: true, costi: false, props: null as PropsChat | null,
  remoto: null as Remoto | null, salva: vi.fn(), leggi: vi.fn(), impronta: vi.fn(async (b: unknown) => JSON.stringify(b)) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: stato.company, name: "Demo" }, user: { id: stato.user } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canViewPreventivi: stato.puo, canEditPreventivi: stato.puo, canViewCosts: stato.costi, solaLettura: false }) }));
vi.mock("@/components/computo/ComputoSilvioAi", () => ({ default: (props: PropsChat) => { stato.props = props; return <p>Workspace inline</p>; } }));
vi.mock("@/lib/computo/cloudComputo", () => ({ salvaComputoCloud: (...args: unknown[]) => stato.salva(...args), leggiComputoCloud: (...args: unknown[]) => stato.leggi(...args), improntaComputo: (b: unknown) => stato.impronta(b) }));
const riga = () => ({ ...voceVuota(), descrizione: "Posa pavimento bagno", quantita: "6", prezzo: "" });
function Posizione() { return <p data-testid="posizione">{useLocation().pathname}</p>; }
function frame(onCreated: (id: string) => void, client: QueryClient, extra: Partial<ComponentProps<typeof ComputoDaChatSilvio>> = {}) {
  return <QueryClientProvider client={client}><MemoryRouter initialEntries={["/azienda/silvio-ai"]}><Posizione />
    <ComputoDaChatSilvio companyId="c" userId="u" draftId={id} initialInput="Bagno6mq" autoStart onClose={vi.fn()} onCreated={onCreated} {...extra} />
  </MemoryRouter></QueryClientProvider>;
}
async function monta() {
  const onCreated = vi.fn(); const client = new QueryClient(); const vista = render(frame(onCreated, client));
  await waitFor(() => expect(stato.props).not.toBeNull());
  return { ...vista, onCreated, client };
}
const result = (bozza: BozzaComputo, revision: number): Remoto => ({ id, bozza, revision, updatedAt: "2026-12-02T15:00:00Z" });
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); stato.company = "c"; stato.user = "u"; stato.puo = true; stato.costi = false; stato.props = null; stato.remoto = null;
  stato.leggi.mockReset().mockImplementation(async () => stato.remoto);
  stato.salva.mockReset().mockImplementation(async (_company: string, _id: string, _scope: string, bozza: BozzaComputo, revision: number) => {
    stato.remoto = result(bozza, revision + 1); return stato.remoto;
  });
});
afterEach(cleanup);

describe("Preventivo nella chat principale", () => {
  it("usa il titolo provvisorio riconosciuto dall’AI solo per un documento nuovo senza descrizione", async () => {
    render(frame(vi.fn(), new QueryClient(), {initialInput:""}));
    await waitFor(() => expect(stato.props?.bozza.titolo).toBe("Preventivo in composizione"));
    expect(stato.salva).not.toHaveBeenCalled();
  });
  it("trasferisce tutti gli allegati senza sostituire la planimetria del progetto", async () => {
    const photo = new File(["photo"], "stato-attuale.jpg", {type:"image/jpeg"});
    const plan = new File(["plan"], "disegno.pdf", {type:"application/pdf"});
    const files = [photo, plan];
    render(frame(vi.fn(), new QueryClient(), {initialFiles:files}));
    await waitFor(() => expect(stato.props?.fileIniziali).toEqual(files));
    expect(stato.props?.fileIniziale).toBeUndefined();
    expect(stato.salva).not.toHaveBeenCalled();
  });
  it("usa il workspace inline e salva senza navigare automaticamente", async () => {
    const ui = await monta(); expect(stato.salva).not.toHaveBeenCalled();
    expect(stato.props).toMatchObject({ initialInput: "Bagno6mq", presentation: "main-chat", bozza: expect.objectContaining({titolo:"Bagno6mq"}) });
    await act(async () => { await stato.props!.onApply([riga()], "Bagno demo"); });
    const b = stato.salva.mock.calls[0][3] as BozzaComputo;
    expect(b.titolo).toBe("Bagno demo"); expect(b.voci[0].prezzo).toBe("");
    expect(ui.onCreated).toHaveBeenCalledWith(id, "Bagno demo");
    expect(screen.getByTestId("posizione")).toHaveTextContent("/azienda/silvio-ai");
    expect(screen.getByRole("status")).toHaveTextContent("Ultima versione salvata");
    expect(screen.getByRole("link", { name: "Apri preventivo" })).toHaveAttribute("href", expect.stringContaining(id));
    expect(screen.getByText("Workspace inline")).toBeInTheDocument();
  });
  it("aggiorna lo stesso ID con la revisione successiva e preserva l’intestazione", async () => {
    await monta(); const voci = [riga()]; const baseline = stato.props!.bozza;
    await act(async () => { await stato.props!.onApply(voci, "Bagno"); });
    await act(async () => { await stato.props!.onApply([{ ...voci[0], prezzo: "80" }]); });
    expect(stato.salva.mock.calls.map(c => [c[1], c[4]])).toEqual([[id, 0], [id, 1]]);
    expect(stato.remoto?.bozza.titolo).toBe("Bagno");
    expect(stato.props!.bozza).toBe(baseline);
    expect(stato.remoto?.revision).toBe(2);
  });
  it("non salva un documento vuoto o senza permesso", async () => {
    const ui = await monta(); await expect(stato.props!.onApply([])).rejects.toThrow("almeno una");
    stato.puo = false; ui.rerender(frame(ui.onCreated, ui.client));
    await expect(stato.props!.onApply([riga()])).rejects.toThrow("permessi cambiati"); expect(stato.salva).not.toHaveBeenCalled();
  });
  it("blocca doppi clic durante il salvataggio", async () => {
    let termina!: (v: Remoto) => void;
    stato.salva.mockImplementation(() => new Promise<Remoto>(resolve => { termina = resolve; }));
    const ui = await monta(); const voci = [riga()]; const prima = stato.props!.onApply(voci);
    await expect(stato.props!.onApply(voci)).rejects.toThrow("già in corso");
    await waitFor(() => expect(termina).toBeTypeOf("function"));
    await act(async () => { termina(result(stato.salva.mock.calls[0][3] as BozzaComputo, 1)); await prima; });
    expect(stato.salva).toHaveBeenCalledOnce(); expect(ui.onCreated).toHaveBeenCalledOnce();
  });
  it.each(["azienda", "smontaggio"])("non aggiorna la chat dopo cambio di %s durante la richiesta", async cambio => {
    let termina!: (v: Remoto) => void;
    stato.salva.mockImplementation(() => new Promise<Remoto>(resolve => { termina = resolve; }));
    const ui = await monta(); const prima = stato.props!.onApply([riga()]);
    await waitFor(() => expect(termina).toBeTypeOf("function"));
    if (cambio === "smontaggio") ui.unmount();
    else { stato.company = "altra"; ui.rerender(frame(ui.onCreated, ui.client)); }
    termina(result(stato.salva.mock.calls[0][3] as BozzaComputo, 1));
    await expect(prima).rejects.toThrow("cambiati"); expect(ui.onCreated).not.toHaveBeenCalled();
  });
  it("dopo risposta persa recupera lo stesso ID senza creare due preventivi", async () => {
    stato.salva.mockImplementationOnce(async (_c: string, _i: string, _s: string, b: BozzaComputo) => { stato.remoto = result(b, 1); throw new Error("Risposta persa"); });
    const ui = await monta(); const voci = [riga()];
    await expect(stato.props!.onApply(voci, "Bagno")).rejects.toThrow("Risposta persa");
    await act(async () => { await stato.props!.onApply(voci, "Bagno"); });
    expect(stato.salva).toHaveBeenCalledOnce(); expect(ui.onCreated).toHaveBeenCalledOnce();
  });
  it("non ignora nuove modifiche dopo il recupero di una risposta persa", async () => {
    stato.salva.mockImplementationOnce(async (_c: string, _i: string, _s: string, b: BozzaComputo) => { stato.remoto = result(b, 1); throw new Error("Risposta persa"); });
    await monta(); const voci = [riga()];
    await expect(stato.props!.onApply(voci)).rejects.toThrow();
    await act(async () => { await stato.props!.onApply([{ ...voci[0], prezzo: "80" }]); });
    expect(stato.salva.mock.calls.map(c => c[4])).toEqual([0, 1]);
    expect(stato.remoto?.bozza.voci[0].prezzo).toBe("80");
  });
  it("rifiuta un cambiamento fatto nell’editor dopo l’apertura della chat", async () => {
    await monta(); const voci = [riga()];
    await act(async () => { await stato.props!.onApply(voci); });
    stato.remoto = result({ ...stato.remoto!.bozza, committente: "Modificato in editor" }, 2);
    await expect(stato.props!.onApply(voci)).rejects.toThrow("cambiato nell’editor");
    expect(stato.salva).toHaveBeenCalledOnce();
  });
  it("alla ripresa blocca la chat se la revisione salvata è cambiata fuori", async () => {
    stato.remoto = result(bozzaVuota(), 2);
    memorizzaComputoPendente("c", "u", null, { id, revision: 1, hash: "vecchio" });
    const client = new QueryClient(); render(frame(vi.fn(), client));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("cambiato nell’editor"));
    expect(stato.props).toBeNull(); expect(stato.salva).not.toHaveBeenCalled();
  });
  it("non scrive costi privati senza il relativo permesso", async () => {
    await monta(); await act(async () => { await stato.props!.onApply([{ ...riga(), costo: "20", progressione_dati: progressioneIniziale({ quantita: 6, vendita: null, costo: 20 }) }]); });
    const b = stato.salva.mock.calls[0][3] as BozzaComputo;
    expect(b.voci[0].costo).toBe(""); expect(b.voci[0].progressione_dati).not.toHaveProperty("costo");
  });
  it("recupera costi riservati confrontando la stessa proiezione pubblica", async () => {
    stato.costi = true;
    stato.salva.mockImplementationOnce(async (_c: string, _i: string, _s: string, b: BozzaComputo) => {
      stato.remoto = result({ ...b, voci: b.voci.map(v => ({ ...v, costo: "", progressione_dati: progressionePubblica(v.progressione_dati) })) }, 1);
      throw new Error("Risposta persa");
    });
    await monta(); const voci = [{ ...riga(), costo: "20", progressione_dati: progressioneIniziale({ quantita: 6, vendita: null, costo: 20 }) }];
    await expect(stato.props!.onApply(voci)).rejects.toThrow();
    await act(async () => { await stato.props!.onApply(voci); });
    expect(stato.salva).toHaveBeenCalledOnce();
  });
  it("preserva dati cliente, IVA e condizioni native negli aggiornamenti della chat", async () => {
    stato.remoto = result({ ...bozzaVuota(), titolo: "Appartamento", committente: "Cliente inventato", ivaModalita: "applicata", ivaAliquota: "10", condizioni: "Condizioni concordate" }, 1);
    await monta(); await act(async () => { await stato.props!.onApply([riga()]); });
    expect(stato.salva.mock.calls[0][4]).toBe(1);
    expect(stato.remoto?.bozza).toMatchObject({ committente: "Cliente inventato", ivaAliquota: "10", condizioni: "Condizioni concordate" });
  });
  it("su errore di lettura non offre un link a un documento mai verificato e consente di riprovare", async () => {
    stato.leggi.mockRejectedValueOnce(new Error("Connessione assente"));
    render(frame(vi.fn(), new QueryClient()));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Connessione assente"));
    expect(screen.queryByRole("link", { name: "Apri preventivo salvato" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(screen.getByText("Workspace inline")).toBeInTheDocument());
  });
  it.each(["lettura in corso", "errore di lettura"])("permette Torna alla chat generale durante %s", async statoLettura => {
    if (statoLettura === "lettura in corso") stato.leggi.mockImplementationOnce(() => new Promise<null>(() => {}));
    else stato.leggi.mockRejectedValueOnce(new Error("Offline"));
    const close = vi.fn(); const client = new QueryClient(); const saved = vi.fn();
    const ui = render(frame(saved, client, { onClose: close }));
    if (statoLettura === "errore di lettura") await screen.findByRole("alert");
    ui.rerender(frame(saved, client, { onClose: close, chiediChiusura: 1 }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(stato.salva).not.toHaveBeenCalled(); expect(saved).not.toHaveBeenCalled();
  });
});
