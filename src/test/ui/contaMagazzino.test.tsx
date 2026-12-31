// Conta di un magazzino, stampa delle rimanenze a una data (31/12/2026).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>, risposte: {} as Record<string, (a: Record<string, unknown>) => unknown>, scrive: true }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az", name: "Edile Prova" }, user: { id: "u" } }) }));
vi.mock("@/hooks/useMagazzinoAuthorization", () => ({ useMagazzinoAuthorization: () => ({ rettifica: m.scrive }) }));
vi.mock("@/hooks/useWarehouseSections", () => ({ useWarehouseSections: () => ({ sections: [{ id: "z1", name: "Scaffale A", warehouse_id: "m1" }, { id: "z2", name: "Altrove", warehouse_id: "m2" }] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "not"]) q[k] = () => q; q.then = (r: (x: unknown) => unknown) => Promise.resolve({ data: [], error: null as null }).then(r); return q; },
  rpc: async (fn: string, args: Record<string, unknown>) => {
    m.rpc.push({ fn, args });
    try { return { data: m.risposte[fn]?.(args) ?? null, error: null as null }; } catch (error) { return { data: null as null, error }; }
  },
} }));

import ContaMagazzino from "@/components/warehouse/ContaMagazzino";
import RimanenzeAllaData from "@/components/warehouse/RimanenzeAllaData";
import { excelRimanenze, pdfTavola, tavolaFoglioConta, tavolaRimanenze, type RigaRimanenza, type Rimanenze } from "@/lib/magazzino/stampaRimanenze";

const base: Record<string, unknown> = { barcode: null, zona: "Scaffale A", unita: "pz", matricole: false, impronta: "i1", contata: null, matricole_contate: null, matricole_attese: null, differenza: null, valore: null, data_applicabile: null };
const conta = (righe: Record<string, unknown>[], piu = {}): Record<string, unknown> => ({ id: "c1", warehouse_id: "m1", magazzino: "Centrale", ambito: null, data_competenza: "2025-12-31", nascondi_attesa: true, stato: "aperta", created_at: "2026-01-05T08:00:00Z", costi_visibili: true, righe, ...piu });
const rimanenze = (piu: Partial<Rimanenze> = {}): Rimanenze => ({ data: "2025-12-31", costi_visibili: true, parziale: false, articoli: 2, valore: 30, senza_costo: 1, righe: [
  { id: "a", nome: "Cavo", codice: "CV1", warehouse_id: "m1", magazzino: "Centrale", quantita: 10, unita: "m", costo: 3, valore: 30, senza_costo: false },
  { id: "b", nome: "=Silicone", codice: null, warehouse_id: "m1", magazzino: "Centrale", quantita: 4, unita: "pz", costo: 0, valore: 0, senza_costo: true },
], ...piu });
const disegna = (nodo: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{nodo}</QueryClientProvider>);
const apriConta = () => disegna(<ContaMagazzino companyId="az" magazzini={[{ id: "m1", name: "Centrale" }]} onClose={vi.fn()} />);
const chiamate = (fn: string) => m.rpc.filter((c) => c.fn === fn);

beforeEach(() => { m.rpc = []; m.scrive = true; sessionStorage.clear(); m.risposte = { magazzino_conte_elenco: () => [], magazzino_conta_apri: () => ({ id: "c1", ripresa: false }) }; });
afterEach(cleanup);

it("apre la conta di una zona al 31/12, al buio, e salva una riga alla volta", async () => {
  m.risposte.magazzino_conta_leggi = () => conta([{ ...base, id: "r1", stock_item_id: "a", nome: "Cavo", codice: "CV1", stato: "da_contare", attesa: null }, { ...base, id: "r2", stock_item_id: "b", nome: "Viti", codice: "VT1", stato: "da_contare", attesa: null }]);
  m.risposte.magazzino_conta_salva = () => ({ id: "r1", contata: 7.5 });
  apriConta();
  fireEvent.change(await screen.findByLabelText("Vale per il giorno"), { target: { value: "2025-12-31" } });
  expect(screen.queryByText("Altrove")).toBeNull();
  fireEvent.change(screen.getByLabelText("Zona"), { target: { value: "z1" } });
  fireEvent.click(screen.getByLabelText("Nascondi la quantità attesa"));
  fireEvent.click(screen.getByRole("button", { name: "Inizia la conta" }));
  await screen.findByText("0 di 2 contati");
  expect(chiamate("magazzino_conta_apri")[0].args).toMatchObject({ p_warehouse: "m1", p_section: "z1", p_family: null, p_data: "2025-12-31", p_nascondi: true });
  expect(screen.queryByText(/attesa/)).toBeNull();
  const campo = screen.getByLabelText("Quantità contata di Cavo");
  fireEvent.change(campo, { target: { value: "7,5" } });
  fireEvent.keyDown(campo, { key: "Enter" });
  await screen.findByText("1 di 2 contati");
  expect(chiamate("magazzino_conta_salva")[0].args).toMatchObject({ p_riga: "r1", p_quantita: 7.5, p_matricole: null, p_impronta: "i1" });
});

it("se la rete cade, il nuovo tentativo della riga usa la stessa chiave e la cifra resta scritta", async () => {
  m.risposte.magazzino_conte_elenco = (): Record<string, unknown>[] => [{ id: "c1", magazzino: "Centrale", ambito: null, data_competenza: null, stato: "aperta", created_at: "2026-01-05T08:00:00Z", chiusa_il: null, righe: 1, contate: 0 }];
  m.risposte.magazzino_conta_leggi = () => conta([{ ...base, id: "r1", stock_item_id: "a", nome: "Cavo", codice: "CV1", stato: "da_contare", attesa: 9 }]);
  let volte = 0;
  m.risposte.magazzino_conta_salva = () => { if (++volte === 1) throw { message: "Failed to fetch" }; return { id: "r1", contata: 0 }; };
  apriConta();
  fireEvent.click(await screen.findByRole("button", { name: "Riprendi" }));
  const campo = await screen.findByLabelText("Quantità contata di Cavo") as HTMLInputElement;
  fireEvent.change(campo, { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva Cavo" }));
  await screen.findByText("Failed to fetch");
  expect(campo.value).toBe("0");
  fireEvent.click(screen.getByRole("button", { name: "Salva Cavo" }));
  await screen.findByText("1 di 1 contati");
  const [a, b] = chiamate("magazzino_conta_salva");
  expect(b.args.p_request_id).toBe(a.args.p_request_id);
});

it("toccare un altro campo salva la cifra; un campo svuotato non diventa zero; il riepilogo aspetta i salvataggi", async () => {
  m.risposte.magazzino_conte_elenco = (): Record<string, unknown>[] => [{ id: "c1", magazzino: "Centrale", ambito: null, data_competenza: null, stato: "aperta", created_at: "2026-01-05T08:00:00Z", chiusa_il: null, righe: 2, contate: 0 }];
  m.risposte.magazzino_conta_leggi = () => conta([{ ...base, id: "r1", stock_item_id: "a", nome: "Cavo", codice: null, stato: "da_contare", attesa: 9 }, { ...base, id: "r2", stock_item_id: "b", nome: "Motore", codice: null, stato: "da_contare", attesa: 2, matricole: true, matricole_attese: ["S1", "S2"] }]);
  m.risposte.magazzino_conta_salva = (a) => ({ id: a.p_riga, contata: a.p_quantita });
  apriConta();
  fireEvent.click(await screen.findByRole("button", { name: "Riprendi" }));
  const campo = await screen.findByLabelText("Quantità contata di Cavo");
  fireEvent.change(campo, { target: { value: "5" } });
  fireEvent.change(campo, { target: { value: "" } });
  fireEvent.blur(campo);
  expect(chiamate("magazzino_conta_salva")).toHaveLength(0);
  fireEvent.change(campo, { target: { value: "5" } });
  fireEvent.blur(campo);
  await screen.findByText("1 di 2 contati");
  fireEvent.click(screen.getByRole("button", { name: "Ci sono tutte" }));
  await screen.findByText("2 di 2 contati");
  expect(chiamate("magazzino_conta_salva")[1].args).toMatchObject({ p_riga: "r2", p_quantita: 2, p_matricole: ["S1", "S2"] });
  // Una cifra che il server rifiuta non sparisce passando al riepilogo.
  m.risposte.magazzino_conta_salva = () => { throw { code: "23514", message: "Meno del prenotato" }; };
  fireEvent.change(campo, { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Vedi il riepilogo" }));
  await screen.findByText("Meno del prenotato");
  expect(screen.queryByRole("button", { name: "Applica la conta" })).toBeNull();
});

it("il riepilogo mostra le differenze e applica solo con la spunta se manca qualcosa", async () => {
  const righe = [{ ...base, id: "r1", stock_item_id: "a", nome: "Cavo", codice: "CV1", stato: "contata", attesa: 10, contata: 7, differenza: -3, valore: -9, data_applicabile: false }, { ...base, id: "r2", stock_item_id: "b", nome: "Viti", codice: "VT1", stato: "da_contare", attesa: 5 }];
  m.risposte.magazzino_conte_elenco = (): Record<string, unknown>[] => [{ id: "c1", magazzino: "Centrale", ambito: null, data_competenza: "2025-12-31", stato: "aperta", created_at: "2026-01-05T08:00:00Z", chiusa_il: null, righe: 2, contate: 1 }];
  m.risposte.magazzino_conta_leggi = () => conta(righe);
  m.risposte.magazzino_conta_applica = () => ({ id: "c1", contate: 1, rettifiche: 1, non_contate: 1 });
  apriConta();
  fireEvent.click(await screen.findByRole("button", { name: "Riprendi" }));
  fireEvent.click(await screen.findByRole("button", { name: "Vedi il riepilogo" }));
  expect(await screen.findByText("-3 pz")).toBeTruthy();
  expect(screen.getByText(/La loro differenza varrà da oggi/)).toBeTruthy();
  const applica = screen.getByRole("button", { name: "Applica la conta" });
  expect(applica).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByLabelText(/Applica solo gli articoli contati/));
  fireEvent.click(applica);
  await waitFor(() => expect(chiamate("magazzino_conta_applica")).toHaveLength(1));
  expect(chiamate("magazzino_conta_applica")[0].args).toMatchObject({ p_conta: "c1", p_anche_parziale: true });
});

it("una riga da ricontare ferma l'applicazione", async () => {
  m.risposte.magazzino_conte_elenco = (): Record<string, unknown>[] => [{ id: "c1", magazzino: "Centrale", ambito: null, data_competenza: null, stato: "aperta", created_at: "2026-01-05T08:00:00Z", chiusa_il: null, righe: 2, contate: 2 }];
  m.risposte.magazzino_conta_leggi = () => conta([{ ...base, id: "r1", stock_item_id: "a", nome: "Cavo", codice: null, stato: "da_ricontare", attesa: 9, contata: 7, differenza: -2 }, { ...base, id: "r2", stock_item_id: "b", nome: "Viti", codice: null, stato: "contata", attesa: 5, contata: 5, differenza: 0 }]);
  apriConta();
  fireEvent.click(await screen.findByRole("button", { name: "Riprendi" }));
  fireEvent.click(await screen.findByRole("button", { name: "Vedi il riepilogo" }));
  expect((await screen.findByText(/Da ricontare, perché/)).textContent).toContain("Cavo");
  expect(screen.getByRole("button", { name: "Applica la conta" })).toHaveProperty("disabled", true);
});

it("chi guarda soltanto non apre né scrive conte", async () => {
  m.scrive = false;
  apriConta();
  await screen.findByText("Nessuna conta fatta finora.");
  expect(screen.queryByRole("button", { name: "Inizia la conta" })).toBeNull();
});

it("rimanenze a una data: il totale è quello del server, chi non vede i costi trova il trattino", async () => {
  m.risposte.magazzino_rimanenze_al = (a) => rimanenze({ data: String(a.p_data) });
  disegna(<RimanenzeAllaData companyId="az" dataIniziale="2025-12-31" onClose={vi.fn()} />);
  await screen.findByText("Cavo");
  expect(chiamate("magazzino_rimanenze_al")[0].args).toEqual({ p_company: "az", p_data: "2025-12-31", p_warehouse: null });
  expect(screen.getByText(/Articoli senza costo: 1/)).toBeTruthy();
  cleanup();
  m.risposte.magazzino_rimanenze_al = (a) => rimanenze({ data: String(a.p_data), costi_visibili: false, valore: null, senza_costo: null, righe: rimanenze().righe.map((r): RigaRimanenza => ({ ...r, costo: null, valore: null, senza_costo: null })) });
  disegna(<RimanenzeAllaData companyId="az" dataIniziale="2025-12-31" onClose={vi.fn()} />);
  await screen.findByText("Cavo");
  expect(document.body.textContent).not.toContain("€");
  expect(screen.getByText("Importi non visibili con i tuoi permessi")).toBeTruthy();
});

it("PDF ed Excel portano le stesse cifre, e senza permesso nessun importo", async () => {
  const t = tavolaRimanenze(rimanenze(), "Edile Prova", null);
  expect(t.totale?.at(-1)?.replace(/\s/g, " ")).toMatch(/30,00/);
  expect(t.coda?.righe).toHaveLength(1);
  const lunghe = { ...rimanenze(), righe: Array.from({ length: 120 }, (_, i) => ({ ...rimanenze().righe[0], id: String(i) })) };
  expect((await pdfTavola(tavolaRimanenze(lunghe, "Edile Prova", null))).getNumberOfPages()).toBeGreaterThan(2);
  for (const tavola of [t, tavolaFoglioConta([{ nome: "Cavo", codice: null, zona: null, unita: "m", attesa: 3 }], { azienda: "A", magazzino: "B", ambito: null, data: null, stampato: "oggi" })])
    expect(tavola.colonne.reduce((s, c) => s + c.larghezza, 0)).toBeLessThanOrEqual(273);
  const wb = await excelRimanenze(rimanenze(), "Edile Prova", null);
  const ws = wb.getWorksheet("Rimanenze")!;
  expect(ws.lastRow!.getCell(7).value).toMatchObject({ result: 30 });
  expect(wb.getWorksheet("Senza costo")!.getCell("A2").value).toBe("'=Silicone");
  const cieco = await excelRimanenze(rimanenze({ costi_visibili: false, valore: null, senza_costo: null }), "Edile Prova", null);
  expect(cieco.getWorksheet("Senza costo")).toBeUndefined();
  expect(cieco.getWorksheet("Rimanenze")!.getColumn(6).values.filter(Boolean)).toHaveLength(0);
});

it("il foglio di conta al buio non ha la colonna dell'attesa", () => {
  const testata: Parameters<typeof tavolaFoglioConta>[1] = { azienda: "A", magazzino: "B", ambito: null, data: "2025-12-31", stampato: "oggi" };
  expect(tavolaFoglioConta([{ nome: "Cavo", codice: null, zona: null, unita: "m", attesa: null }], testata).colonne.map((c) => c.titolo)).not.toContain("Attesa");
});
