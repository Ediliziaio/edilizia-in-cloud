import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegistraGiornata } from "@/components/campo/RegistraGiornata";
import { chiaveVoceInAttesa } from "@/lib/campo/voceInAttesa";

const state = vi.hoisted(() => ({
  user: "u1", company: "A", online: true, readError: false, writeError: false, process: vi.fn(), data: new Map<string, unknown>(), remove: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: state.user }, profile: { company_id: "A" }, effectiveCompany: { id: state.company } }) }));
vi.mock("@/hooks/campo/useNetworkStatus", () => ({ useNetworkStatus: () => state.online }));
vi.mock("@/hooks/campo/useRapportinoVocale", () => ({ useRapportinoVocale: () => ({ processAudio: state.process, error: null as Error | null, draft: null as unknown }) }));
vi.mock("idb-keyval", () => ({ createStore: () => ({}), get: async (key: string) => { if (state.readError) throw new Error("indexedDB unavailable"); return state.data.get(key); }, set: async (key: string, value: unknown) => { if(state.writeError)throw new Error("quota exceeded");state.data.set(key, value); }, del: async (key: string) => { state.remove(key); state.data.delete(key); } }));
const contesto = { companyId: "A", userId: "u1", orderId: "o1", workDay: "2026-12-03" };
const voce = () => ({ ...contesto, versione: 2, blob: new Blob(["audio"], { type: "audio/webm" }), durata: 10, tipo: "audio/webm" });
const props = () => ({ orderId: "o1", workDay: "2026-12-03", onCompilato: vi.fn() });
beforeEach(() => { state.data.clear(); state.user = "u1"; state.company = "A"; state.online = true; state.readError = false; state.writeError = false; state.process.mockReset(); state.remove.mockReset(); });
const mediaDevicesBefore = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); if (mediaDevicesBefore) Object.defineProperty(navigator, "mediaDevices", mediaDevicesBefore); else delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices; });

describe("Recupero audio del registratore canonico", () => {
  it("recupera l'originale senza trascriverlo automaticamente al riavvio o ritorno online", async () => {
    state.data.set(chiaveVoceInAttesa(contesto), voce()); state.online = false;
    const p = props(); const view = render(<RegistraGiornata {...p} />);
    expect(await screen.findByText("Registrazione da trascrivere")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Riprendi trascrizione" })).toBeDisabled();
    state.online = true; view.rerender(<RegistraGiornata {...p} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Riprendi trascrizione" })).toBeEnabled());
    expect(state.process).not.toHaveBeenCalled();
  });

  it("una bozza di altra persona o azienda non viene mostrata né inviata", async () => {
    state.data.set(chiaveVoceInAttesa(contesto), voce());
    const p = props(); const view = render(<RegistraGiornata {...p} />);
    await screen.findByText("Registrazione da trascrivere");
    state.company = "B"; view.rerender(<RegistraGiornata {...p} />);
    await waitFor(() => expect(screen.queryByText("Registrazione da trascrivere")).toBeNull());
    state.company = "A"; state.user = "u2"; view.rerender(<RegistraGiornata {...p} />);
    await waitFor(() => expect(screen.queryByText("Registrazione da trascrivere")).toBeNull());
    expect(state.process).not.toHaveBeenCalled();
    expect(state.data.has(chiaveVoceInAttesa(contesto))).toBe(true);
  });

  it("non recupera una registrazione legacy senza proprietario verificabile", async () => {
    state.data.set("o1:2026-12-03", { blob: voce().blob, durata: 10, tipo: "audio/webm" });
    render(<RegistraGiornata {...props()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Racconta la giornata a voce" })).toBeEnabled());
    expect(screen.queryByText("Registrazione da trascrivere")).toBeNull();
    expect(state.data.has("o1:2026-12-03")).toBe(true);
  });

  it("errore di trascrizione conserva l'originale e richiede un altro comando esplicito", async () => {
    const v = voce(); const key = chiaveVoceInAttesa(contesto); state.data.set(key, v); state.process.mockResolvedValue(null);
    const p = props(); render(<RegistraGiornata {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Riprendi trascrizione" }));
    await waitFor(() => expect(state.process).toHaveBeenCalledTimes(1));
    await screen.findByRole("button", { name: "Riprendi trascrizione" });
    expect(state.data.get(key)).toMatchObject({ ...v, operationId: expect.any(String) }); expect(state.remove).not.toHaveBeenCalled(); expect(p.onCompilato).not.toHaveBeenCalled();
  });

  it("un risultato tardivo non modifica il rapportino nel nuovo contesto", async () => {
    state.data.set(chiaveVoceInAttesa(contesto), voce());
    let resolve!: (value: unknown) => void; state.process.mockImplementation(() => new Promise(r => { resolve = r; }));
    const p = props(); const view = render(<RegistraGiornata {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Riprendi trascrizione" }));
    await waitFor(() => expect(state.process).toHaveBeenCalledTimes(1));
    state.company = "B"; view.rerender(<RegistraGiornata {...p} />);
    resolve({ trascrizione: "Lavoro A", dati_estratti: { lavorazione: "Lavoro A" }, audio_duration_sec: 10 });
    await waitFor(() => expect(screen.queryByText("Sto compilando il rapportino…")).toBeNull());
    expect(p.onCompilato).not.toHaveBeenCalled(); expect(state.remove).not.toHaveBeenCalled();
  });

  it("dopo successo confermato applica la proposta una sola volta e rimuove la bozza", async () => {
    const key = chiaveVoceInAttesa(contesto); state.data.set(key, voce());
    const draft = { trascrizione: "Posa", dati_estratti: { lavorazione: "Posa" }, audio_duration_sec: 10 }; state.process.mockResolvedValue(draft);
    const p = props(); render(<RegistraGiornata {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Riprendi trascrizione" }));
    await waitFor(() => expect(p.onCompilato).toHaveBeenCalledExactlyOnceWith(draft));
    expect(state.data.has(key)).toBe(false); expect(state.remove).toHaveBeenCalledExactlyOnceWith(key);
  });

  it("un errore dell'archivio non permette di sovrascrivere l'audio precedente", async () => {
    state.readError = true; const key = chiaveVoceInAttesa(contesto); state.data.set(key, voce());
    render(<RegistraGiornata {...props()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("non sovrascrivere un audio");
    expect(screen.getByRole("button", { name: "Racconta la giornata a voce" })).toBeDisabled();
    state.readError = false; fireEvent.click(screen.getByRole("button", { name: "Riprova accesso all’archivio" }));
    await screen.findByText("Registrazione da trascrivere"); expect(state.process).not.toHaveBeenCalled();
  });

  it("registra online ma salva l'originale prima di un parsing che può fallire", async () => {
    class Recorder {
      static isTypeSupported = () => true;
      state = "inactive"; mimeType = "audio/webm";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["audio"], { type: "audio/webm" }) }); this.onstop?.(); }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    const key = chiaveVoceInAttesa(contesto);
    state.process.mockImplementation(async () => { expect(state.data.get(key)).toMatchObject({ ...contesto, versione: 2, durata: 4 }); return null; });
    render(<RegistraGiornata {...props()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Racconta la giornata a voce" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Racconta la giornata a voce" }));
    await screen.findByRole("button", { name: "Ferma e compila il rapportino" });
    now.mockReturnValue(5000); fireEvent.click(screen.getByRole("button", { name: "Ferma e compila il rapportino" }));
    await waitFor(() => expect(state.process).toHaveBeenCalledTimes(1));
    await screen.findByText("Registrazione da trascrivere"); expect(state.data.has(key)).toBe(true);
  });

  it("Riprendi con UUID già presente ritenta la persistenza prima del provider",async()=>{
    const operationId="d2000000-0000-4000-a000-000000000091",key=chiaveVoceInAttesa(contesto);
    state.data.set(key,{...voce(),operationId});state.writeError=true;state.process.mockResolvedValue(null);
    render(<RegistraGiornata {...props()}/>);
    fireEvent.click(await screen.findByRole("button",{name:"Riprendi trascrizione"}));
    await screen.findByText(/Non riesco a salvare l’identità/);expect(state.process).not.toHaveBeenCalled();expect(state.remove).not.toHaveBeenCalled();
    state.writeError=false;fireEvent.click(screen.getByRole("button",{name:"Riprendi trascrizione"}));
    await waitFor(()=>expect(state.process).toHaveBeenCalledTimes(1));expect(state.process.mock.calls[0][5]).toBe(operationId);expect(state.data.get(key)).toMatchObject({operationId});
  });

});
