import { describe, expect, it, vi } from "vitest";
import { chiaveIncasso } from "@/lib/fatturazione/richiestaIncasso";

describe("chiave di un incasso", () => {
  it("conserva la chiave dopo una risposta persa e la rinnova dopo la conferma", () => {
    const dati = { azienda: "qa-idem", fattura: "f-qa-idem", importo: 30 };
    const prima = chiaveIncasso(dati);
    expect(chiaveIncasso(dati).id).toBe(prima.id);
    prima.completa();
    const successiva = chiaveIncasso(dati);
    expect(successiva.id).not.toBe(prima.id);
    successiva.completa();
  });
  it("separa richieste con importi diversi", () => {
    const prima = chiaveIncasso({ fattura: "f-qa", importo: 30 });
    const seconda = chiaveIncasso({ fattura: "f-qa", importo: 40 });
    expect(prima.id).not.toBe(seconda.id);
    prima.completa(); seconda.completa();
  });
});

describe("recupero di un incasso pendente", () => {
  it("recupera l'esito prima di accettare un importo diverso", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    const recupera = vi.fn().mockResolvedValue({ data: "registrato", error: null });
    const prima = await preparaChiaveIncasso("qa", "doc-recupero", { importo: 30 }, recupera);
    expect((await preparaChiaveIncasso("qa", "doc-recupero", { importo: 30 }, recupera)).id).toBe(prima.id);
    await expect(preparaChiaveIncasso("qa", "doc-recupero", { importo: 40 }, recupera)).rejects.toThrow("è stato registrato");
    expect(recupera).toHaveBeenCalledWith({ p_company: "qa", p_doc: "doc-recupero", p_key: prima.id }, JSON.stringify({ importo: 30 }));
  });
  it("non procede se non riesce a recuperare l'esito", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    const recupera = vi.fn().mockResolvedValue({ data: null, error: { message: "Non disponibile" } });
    const prima = await preparaChiaveIncasso("qa", "doc-errore", { importo: 30 }, recupera);
    await expect(preparaChiaveIncasso("qa", "doc-errore", { importo: 40 }, recupera)).rejects.toThrow("Non disponibile");
    expect((await preparaChiaveIncasso("qa", "doc-errore", { importo: 30 }, recupera)).id).toBe(prima.id);
    prima.completa();
  });
  it("usa una nuova chiave dopo aver sigillato un invio mai registrato", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    const recupera = vi.fn().mockResolvedValue({ data: "non_registrato", error: null });
    const prima = await preparaChiaveIncasso("qa", "doc-sigillato", { importo: 30 }, recupera);
    const seconda = await preparaChiaveIncasso("qa", "doc-sigillato", { importo: 40 }, recupera);
    expect(seconda.id).not.toBe(prima.id);
    seconda.completa();
  });
});

it("dopo il ricaricamento recupera la richiesta precedente prima di cambiare i dati", async () => {
  const first = await import("@/lib/fatturazione/richiestaIncasso");
  const recupera = vi.fn().mockResolvedValue({ data: "non_registrato", error: null });
  const precedente = await first.preparaChiaveIncasso("qa", "doc-ricarica", { importo: 30 }, recupera);
  vi.resetModules();
  const ricaricato = await import("@/lib/fatturazione/richiestaIncasso");
  const successivo = await ricaricato.preparaChiaveIncasso("qa", "doc-ricarica", { importo: 40 }, recupera);
  expect(recupera).toHaveBeenCalledWith({ p_company: "qa", p_doc: "doc-ricarica", p_key: precedente.id }, JSON.stringify({ importo: 30 }));
  expect(successivo.id).not.toBe(precedente.id);
  successivo.completa();
});

it("dopo una risposta persa non registra un importo cambiato senza recuperare l’esito", async () => {
  const { registraIncassi } = await import("@/lib/fatturazione/incassi");
  const rpc = vi.fn()
    .mockRejectedValueOnce(new Error("Risposta persa"))
    .mockResolvedValueOnce({ data: "registrato", error: null });
  const prima = await registraIncassi({ rpc }, "qa", [{ id: "doc-risposta-persa", numero: "QA", residuo: 30 }], { metodo: "bonifico", data: "2026-01-01" });
  expect(prima.falliti).toHaveLength(1);
  vi.resetModules();
  const ricaricato = await import("@/lib/fatturazione/incassi");
  const dopo = await ricaricato.registraIncassi({ rpc }, "qa", [{ id: "doc-risposta-persa", numero: "QA", residuo: 40 }], { metodo: "bonifico", data: "2026-01-01" });
  expect(dopo.falliti[0].motivo).toContain("è stato registrato");
  expect(rpc.mock.calls.map(call => call[0])).toEqual(["registra_incasso_singolo_idempotente", "recupera_incasso_pendente"]);
});


describe("tentativi concorrenti dopo un recupero lento", () => {
  it("riusa una sola richiesta sostitutiva per due invii uguali", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    let termina!: (v: { data: string; error: null }) => void;
    const recupera = vi.fn(() => new Promise<{ data: string; error: null }>(resolve => { termina = resolve; }));
    const prima = await preparaChiaveIncasso("qa", "concorrenza-incasso", { importo: 15 }, recupera);
    const a = preparaChiaveIncasso("qa", "concorrenza-incasso", { importo: 20 }, recupera);
    const b = preparaChiaveIncasso("qa", "concorrenza-incasso", { importo: 20 }, recupera);
    await vi.waitFor(() => expect(recupera).toHaveBeenCalledTimes(1));
    termina({ data: "non_registrato", error: null });
    const [uno, due] = await Promise.all([a, b]);
    expect(uno.id).toBe(due.id);
    expect(uno.id).not.toBe(prima.id);
    prima.completa();
    expect((await preparaChiaveIncasso("qa", "concorrenza-incasso", { importo: 20 }, recupera)).id).toBe(uno.id);
    uno.completa();
  });
  it("serializza anche banca, effetti e prima nota e si riprende dopo un errore", async () => {
    const { preparaChiaveOperazione } = await import("@/lib/fatturazione/richiestaIncasso");
    const contesto = ["qa", "prima-nota-concorrente"];
    const recupera = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({ data: "non_registrato", error: null });
    const prima = await preparaChiaveOperazione(contesto, { importo: 15 }, recupera);
    await expect(preparaChiaveOperazione(contesto, { importo: 20 }, recupera)).rejects.toThrow("Offline");
    const a = preparaChiaveOperazione(contesto, { importo: 20 }, recupera);
    const b = preparaChiaveOperazione(contesto, { importo: 20 }, recupera);
    const [uno, due] = await Promise.all([a, b]);
    expect(uno.id).toBe(due.id);
    prima.completa();
    expect((await preparaChiaveOperazione(contesto, { importo: 20 }, recupera)).id).toBe(uno.id);
    uno.completa();
  });
});


it("dopo un recupero già registrato respinge tutti gli invii simultanei dello stesso importo", async () => {
  const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
  const recupera = vi.fn().mockResolvedValue({ data: "registrato", error: null });
  await preparaChiaveIncasso("qa", "gia-registrato-concorrente", { importo: 15 }, recupera);
  const risultati = await Promise.allSettled([
    preparaChiaveIncasso("qa", "gia-registrato-concorrente", { importo: 20 }, recupera),
    preparaChiaveIncasso("qa", "gia-registrato-concorrente", { importo: 20 }, recupera),
  ]);
  expect(risultati.map(r => r.status)).toEqual(["rejected", "rejected"]);
  expect(recupera).toHaveBeenCalledTimes(1);
});

it("dopo il recupero di un incasso confermato ferma anche importi diversi già in coda", async () => {
  const { registraIncassi } = await import("@/lib/fatturazione/incassi");
  const invii: number[] = [];
  let termina!: (v: { data: string; error: null }) => void;
  const rpc = vi.fn(async (nome: string, args: Record<string, unknown>) => {
    if (nome === "recupera_incasso_pendente") return new Promise<{ data: string; error: null }>(resolve => { termina = resolve; });
    invii.push(args.p_amount as number);
    if (invii.length === 1) throw new Error("Registrato, risposta persa");
    return { data: null, error: null };
  });
  const registra = (residuo: number) => registraIncassi({ rpc }, "qa", [{ id: "diversi-concorrenti", numero: "QA", residuo }], { metodo: "bonifico", data: "2026-03-01" });
  await registra(15);
  const a = registra(20), b = registra(25);
  await vi.waitFor(() => expect(termina).toBeTypeOf("function"));
  termina({ data: "registrato", error: null });
  const risultati = await Promise.all([a, b]);
  expect(invii).toEqual([15]);
  expect(risultati.every(r => r.falliti.length === 1)).toBe(true);
});

it("prima nota ed effetti non preparano altri importi dopo un recupero confermato in coda", async () => {
  const { preparaChiaveOperazione, OperazioneGiaRegistrata } = await import("@/lib/fatturazione/richiestaIncasso");
  let termina!: (v: { data: string; error: null }) => void;
  const recupera = vi.fn(() => new Promise<{ data: string; error: null }>(resolve => { termina = resolve; }));
  const contesto = ["qa", "diversi-operazione-concorrente"];
  await preparaChiaveOperazione(contesto, { importo: 15 }, recupera);
  const a = preparaChiaveOperazione(contesto, { importo: 20 }, recupera);
  const b = preparaChiaveOperazione(contesto, { importo: 25 }, recupera);
  const attesi = Promise.allSettled([a, b]);
  await vi.waitFor(() => expect(termina).toBeTypeOf("function"));
  termina({ data: "registrato", error: null });
  expect((await attesi).every(r => r.status === "rejected" && r.reason instanceof OperazioneGiaRegistrata)).toBe(true);
  expect(recupera).toHaveBeenCalledTimes(1);
});
