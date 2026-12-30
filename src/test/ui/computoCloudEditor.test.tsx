import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ read: vi.fn(), hydrate: vi.fn(), save: vi.fn(), backup: vi.fn() }));
vi.mock("@/lib/computo/cloudComputo", () => ({
  leggiComputoCloud: mocks.read, preparaAllegatiCloud: mocks.hydrate, salvaComputoCloud: mocks.save,
  improntaComputo: async (b: unknown) => JSON.stringify(b),
  ConflittoComputoCloud: class extends Error { constructor() { super("Il computo è stato modificato da un altro dispositivo."); } },
}));
vi.mock("@/lib/computo/backupComputo", () => ({ creaBackupComputo: mocks.backup }));
// L'editor vero è grande: qui basta che faccia quello che fa lui verso l'involucro. Appena
// montato ripete la bozza com'è (senza modifiche), poi segnala ogni modifica.
vi.mock("@/components/computo/ComputoNativoEditor", async () => {
  const { useEffect } = await import("react");
  return { default: function EditorFinto({ storageKey, cloud }: { storageKey: string; cloud: { status: string; onChange: (b: unknown) => void } }) {
    const leggi = () => JSON.parse(localStorage.getItem(storageKey) ?? JSON.stringify({ titolo: "Nuovo computo metrico" }));
    useEffect(() => { cloud.onChange(leggi()); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- come l'editor: una volta, al montaggio
    return <div>
      <p>{leggi().titolo}</p><p data-testid="stato">{cloud.status}</p>
      <input aria-label="Campo dell'editor" />
      <button onClick={() => cloud.onChange({ ...leggi(), titolo: "Modificato" })}>Modifica test</button>
      <button onClick={()=>cloud.onChange(Object.fromEntries(Object.entries(leggi()).reverse()))}>Riordina proprietà</button>
    </div>;
  } };
});
import ComputoCloudEditor from "@/components/computo/ComputoCloudEditor";
import { ConflittoComputoCloud } from "@/lib/computo/cloudComputo";
import { bozzaVuota, voceVuota, type BozzaComputo } from "@/lib/computo/editorNativo";
const remote = { id: "draft", revision: 2, bozza: { ...bozzaVuota(), titolo: "Titolo remoto" }, updatedAt: "oggi" };
const props = { storageKey: "test-cloud-ui", companyId: "demo2", draftId: "draft" };
const stato = () => screen.getByTestId("stato");
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); mocks.hydrate.mockResolvedValue(undefined); mocks.read.mockResolvedValue(remote);
  mocks.save.mockImplementation(async (_c: string, _id: string, _s: string, bozza: unknown, revision: number) => ({ id: "draft", revision: revision + 1, bozza, updatedAt: "ora" }));
});
afterEach(cleanup);

describe("apertura del computo salvato nel gestionale", () => {
  it("su un dispositivo vuoto recupera prima gli allegati, poi apre la bozza", async () => {
    render(<ComputoCloudEditor {...props} />);
    await screen.findByText("Titolo remoto"); expect(mocks.hydrate).toHaveBeenCalledWith("demo2", "draft", props.storageKey, remote.bozza);
    expect(JSON.parse(localStorage.getItem(props.storageKey)!)).toEqual(remote.bozza);
    expect(stato()).toHaveTextContent("Salvato");
  });
  it("non rende sporca una bozza equivalente con proprietà in ordine diverso",async()=>{
    render(<ComputoCloudEditor {...props}/>);
    await screen.findByText('Titolo remoto');
    fireEvent.click(screen.getByRole('button',{name:'Riordina proprietà'}));
    await new Promise(resolve=>setTimeout(resolve,1700));
    expect(stato()).toHaveTextContent('Salvato');
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("non sostituisce una copia locale modificata senza conferma, e non la salva", async () => {
    const local = { ...bozzaVuota(), titolo: "Lavoro locale" }; localStorage.setItem(props.storageKey, JSON.stringify(local));
    render(<ComputoCloudEditor {...props} />);
    await screen.findByText(/versione del computo diversa/); expect(screen.getByText("Lavoro locale")).toBeVisible();
    expect(mocks.hydrate).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(props.storageKey)!)).toEqual(local);
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await new Promise(r => setTimeout(r, 1800));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(stato()).toHaveTextContent("Salvataggio fermo");
  });
  it("aggiorna una cache non modificata quando il server ha una revisione nuova", async () => {
    const old = { ...bozzaVuota(), titolo: "Vecchia revisione" };
    localStorage.setItem(props.storageKey, JSON.stringify(old)); localStorage.setItem(`${props.storageKey}:supabase`, JSON.stringify({ revision: 1, digest: JSON.stringify(old) }));
    render(<ComputoCloudEditor {...props} />); await screen.findByText("Titolo remoto"); expect(screen.queryByText("Vecchia revisione")).not.toBeInTheDocument();
  });
  it("riapre modifiche locali non inviate se la revisione remota non è cambiata, e alla prima modifica le salva", async () => {
    localStorage.setItem(props.storageKey, JSON.stringify({ ...remote.bozza, titolo: "Modifica ancora locale" }));
    localStorage.setItem(`${props.storageKey}:supabase`, JSON.stringify({ revision: remote.revision, digest: JSON.stringify(remote.bozza) }));
    render(<ComputoCloudEditor {...props} />); await screen.findByText("Modifica ancora locale");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mocks.save.mock.calls[0][4]).toBe(remote.revision);
  });
  it("un errore allegati mantiene intatta la copia locale e consente un nuovo tentativo", async () => {
    mocks.hydrate.mockRejectedValueOnce(new Error("Allegato non disponibile"));
    const old = { ...bozzaVuota(), titolo: "Vecchia revisione" };
    localStorage.setItem(props.storageKey, JSON.stringify(old)); localStorage.setItem(`${props.storageKey}:supabase`, JSON.stringify({ digest: JSON.stringify(old) }));
    render(<ComputoCloudEditor {...props} />); await screen.findByRole("alert");
    expect(JSON.parse(localStorage.getItem(props.storageKey)!)).toEqual(old);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" })); await screen.findByText("Titolo remoto");
  });
  it("se il gestionale non risponde non salva con una revisione ignota", async () => {
    mocks.read.mockRejectedValue(new Error("Offline"));
    render(<ComputoCloudEditor {...props} />); await screen.findByRole("alert"); fireEvent.click(screen.getByText("Continua con la copia su questo computer"));
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await new Promise(r => setTimeout(r, 1800));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(stato()).toHaveTextContent("Non collegato al gestionale");
  });
});

describe("salvataggio automatico", () => {
  it("riprende l’invio di una nuova bozza locale con righe, interrotta prima del primo salvataggio", async () => {
    mocks.read.mockResolvedValue(null);
    const locale = { ...bozzaVuota(), voci: [{ ...voceVuota(), descrizione: "Cappotto da simulazione", quantita: "88,8", prezzo: "" }] };
    localStorage.setItem(props.storageKey, JSON.stringify(locale));
    render(<ComputoCloudEditor {...props} />);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mocks.save.mock.calls[0][3]).toMatchObject({ voci: [{ quantita: "88,8", prezzo: "" }] });
    expect(mocks.save.mock.calls[0][4]).toBe(0);
    await waitFor(() => expect(stato()).toHaveTextContent(/^Salvato/));
  });

  it("un computo nuovo non toccato non lascia righe vuote nel gestionale; alla prima modifica si salva", async () => {
    mocks.read.mockResolvedValue(null);
    render(<ComputoCloudEditor {...props} />);
    await waitFor(() => expect(stato()).toHaveTextContent("Si salva da solo alla prima modifica"));
    await new Promise(r => setTimeout(r, 1800));
    expect(mocks.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mocks.save.mock.calls[0][4]).toBe(0);
  });
  it("salva da solo dopo una pausa, senza pulsanti, e dice a che ora", async () => {
    render(<ComputoCloudEditor {...props} />); await screen.findByText("Titolo remoto");
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    expect(mocks.save).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mocks.save.mock.calls[0][3]).toMatchObject({ titolo: "Modificato" });
    await waitFor(() => expect(stato()).toHaveTextContent(/^Salvato alle \d{2}:\d{2}$/));
  });
  it("mentre salva l'editor resta scrivibile", async () => {
    let finisci: () => void = () => {};
    mocks.save.mockImplementationOnce((_c: string, _id: string, _s: string, bozza: unknown, revision: number) =>
      new Promise(r => { finisci = () => r({ id: "draft", revision: revision + 1, bozza, updatedAt: "ora" }); }));
    render(<ComputoCloudEditor {...props} />); await screen.findByText("Titolo remoto");
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await waitFor(() => expect(stato()).toHaveTextContent("Salvataggio…"), { timeout: 3000 });
    expect(screen.getByLabelText("Campo dell'editor")).toBeEnabled();
    finisci();
    await waitFor(() => expect(stato()).toHaveTextContent("Salvato alle"));
  });
  it("se un altro dispositivo ha salvato nel frattempo, si ferma invece di sovrascrivere", async () => {
    mocks.save.mockRejectedValueOnce(new ConflittoComputoCloud());
    render(<ComputoCloudEditor {...props} />); await screen.findByText("Titolo remoto");
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await screen.findByText(/modificato da un altro dispositivo/, {}, { timeout: 3000 });
    expect(stato()).toHaveTextContent("Salvataggio fermo");
    expect(screen.getByRole("button", { name: "Scarica la mia copia e riapri quella salvata" })).toBeEnabled();
  });
  it("un errore di rete non perde niente e lo dice", async () => {
    mocks.save.mockRejectedValueOnce(new Error("Salvataggio non riuscito. Dati e allegati restano su questo computer."));
    render(<ComputoCloudEditor {...props} />); await screen.findByText("Titolo remoto");
    fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));
    await waitFor(() => expect(stato()).toHaveTextContent(/^Non salvato: Salvataggio non riuscito/), { timeout: 3000 });
  });
});


it("completa una vecchia bozza dalla planimetria e la riapre senza una seconda scrittura", async () => {
  const fontePlanimetria = { planimetriaId: "5d43fbcf-e05b-46a1-a424-cf36a490b337", varianteId: "A", versione: 2 };
  const iniziale = { ...remote, bozza: { ...remote.bozza, fontePlanimetria } };
  let salvata = iniziale;
  mocks.read.mockImplementation(async () => salvata);
  mocks.save.mockImplementation(async (_c, _id, _key, bozza, revision) => {
    salvata = { ...iniziale, bozza, revision: revision + 1 };
    return salvata;
  });
  const completa = vi.fn(async (bozza: BozzaComputo) => ({ ...bozza, committente: "Cliente dalla pianta", contestoPiantaAcquisito: true as const }));
  const primo = render(<ComputoCloudEditor {...props} completaDatiPianta={completa} />);
  await waitFor(() => expect(salvata.revision).toBe(3), { timeout: 4000 });
  expect(salvata.bozza.committente).toBe("Cliente dalla pianta");
  primo.unmount();
  render(<ComputoCloudEditor {...props} completaDatiPianta={completa} />);
  await screen.findByText("Titolo remoto");
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(completa).toHaveBeenCalledOnce();
});

/** 14/12/2026: cinque lavorazioni perse dopo un'ora di salvataggi falliti, detti solo in grigio, e un ricaricamento. */
describe("quando il salvataggio si ferma", () => {
  const chiave = `${props.storageKey}:nonsalvato`;
  const copie = () => JSON.parse(localStorage.getItem(chiave) ?? "[]") as { id: string; bozza: string; revisione: number | null }[];
  const interrotto = (titolo: string, revisione: number | null = remote.revision) =>
    localStorage.setItem(chiave, JSON.stringify([{ id: "interrotta", alle: "2026-12-14T10:36:00Z", revisione, bozza: JSON.stringify({ ...remote.bozza, titolo }) }]));
  const avvisoRipresa = /lavoro non salvato del/;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.backup.mockResolvedValue(new Blob(["copia"]));
    URL.createObjectURL = vi.fn(() => "blob:copia"); URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const apri = async () => { render(<ComputoCloudEditor {...props} />); await screen.findByText("Titolo remoto"); };
  const modifica = () => fireEvent.click(screen.getByRole("button", { name: "Modifica test" }));

  it("tiene una copia del lavoro non salvato e la toglie quando il salvataggio riesce", async () => {
    mocks.save.mockRejectedValueOnce(new Error("Rete assente."));
    await apri(); modifica();
    await vi.advanceTimersByTimeAsync(2000);
    expect(copie()).toHaveLength(1); expect(copie()[0]).toMatchObject({ revisione: 2, bozza: expect.stringContaining("Modificato") });
    await vi.advanceTimersByTimeAsync(11000);
    expect(mocks.save).toHaveBeenCalledTimes(2); expect(localStorage.getItem(chiave)).toBeNull();
    expect(stato()).toHaveTextContent("Salvato alle");
  });

  it("riprova da solo con calma e dopo 45 secondi avvisa col motivo, senza raffiche", async () => {
    mocks.save.mockRejectedValue(new Error("File locale mancante o non coerente: foto.jpg."));
    await apri(); modifica();
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.save).toHaveBeenCalledTimes(1); expect(screen.queryByText(/non si sta salvando/)).not.toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(55000);
    expect(screen.getByRole("alert")).toHaveTextContent(/non si sta salvando.*foto\.jpg/);
    expect(mocks.save.mock.calls.length).toBeGreaterThan(1); expect(mocks.save.mock.calls.length).toBeLessThan(5);
    mocks.save.mockImplementation(async (_c: string, _i: string, _s: string, bozza: unknown, revision: number) => ({ revision: revision + 1, bozza }));
    fireEvent.click(screen.getByRole("button", { name: "Riprova adesso" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("un salvataggio che non risponde e poi fallisce non riparte a raffica", async () => {
    mocks.save.mockImplementation(() => new Promise((_ok, no) => setTimeout(() => no(new Error("Tempo scaduto.")), 5000)));
    await apri(); modifica();
    await vi.advanceTimersByTimeAsync(9000);
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it("scarica una copia anche se manca un allegato", async () => {
    mocks.save.mockRejectedValue(new Error("Rete assente.")); mocks.backup.mockRejectedValue(new Error("manca foto"));
    await apri(); modifica(); await vi.advanceTimersByTimeAsync(56000);
    fireEvent.click(screen.getByRole("button", { name: "Scarica una copia" }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledOnce());
  });

  it("all'apertura propone il lavoro interrotto e, ripreso, lo salva", async () => {
    interrotto("Dieci lavorazioni"); await apri();
    await screen.findByText(avvisoRipresa);
    fireEvent.click(screen.getByRole("button", { name: "Riprendi questo lavoro" }));
    await screen.findByText("Dieci lavorazioni");
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.save.mock.calls[0][3]).toMatchObject({ titolo: "Dieci lavorazioni" });
    expect(localStorage.getItem(chiave)).toBeNull(); expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("se nel frattempo qualcuno ha salvato lo dice, e scarica la versione di adesso prima di sostituirla", async () => {
    interrotto("Dieci lavorazioni", 1); await apri();
    await screen.findByText(/salvato di nuovo/);
    fireEvent.click(screen.getByRole("button", { name: "Riprendi questo lavoro" }));
    await screen.findByText("Dieci lavorazioni");
    expect(mocks.backup).toHaveBeenCalledWith(props.storageKey, expect.objectContaining({ titolo: "Titolo remoto" }));
  });

  it("una modifica nuova, salvata, non cancella il lavoro interrotto: si toglie solo scegliendo", async () => {
    interrotto("Dieci lavorazioni"); await apri(); modifica();
    await vi.advanceTimersByTimeAsync(2500);
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(copie().map(c => c.id)).toEqual(["interrotta"]); expect(screen.getByText(avvisoRipresa)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Butta via" }));
    expect(localStorage.getItem(chiave)).toBeNull(); expect(screen.queryByText(avvisoRipresa)).not.toBeInTheDocument();
  });

  it("un lavoro che era già arrivato nel gestionale non si propone", async () => {
    interrotto(remote.bozza.titolo); await apri();
    await waitFor(() => expect(localStorage.getItem(chiave)).toBeNull());
    expect(screen.queryByText(avvisoRipresa)).not.toBeInTheDocument();
  });

  it("un lavoro illeggibile non si perde: resta e si può scaricare", async () => {
    localStorage.setItem(chiave, JSON.stringify([{ id: "rotta", alle: "2026-12-14T10:36:00Z", revisione: 2, bozza: '{"voci":3}' }])); await apri();
    fireEvent.click(await screen.findByRole("button", { name: "Riprendi questo lavoro" }));
    await screen.findByText(/mandalo all'assistenza/); expect(copie()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Scarica il file" })); expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });
});
