import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HrMensileRettifica } from "@/components/personale/HrMensileRettifica";
import { anomalieCella, type CellaMensile } from "@/lib/personale/hrMensile";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";

const m = vi.hoisted(() => ({ rpc: vi.fn(), previste: 8 as number | null, errore: null as { message: string } | null }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "ditta" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const giorno = "2026-12-10";
const giornata = (ore: number, straordinario = 0, extra: object = {}) => ({ id: "g", profilo_id: "a", data: giorno, stato: "presente", ore_previste: 8, ore_lavorate: ore, ore_straordinario: straordinario, updated_at: "v1", ...extra }) as unknown as GiornataWithProfilo;
const riga = (key: string, hours: number, extra: Partial<DailyHoursLine> = {}): DailyHoursLine => ({ key, reportId: `r-${key}`, employeeId: "e", orderId: `c-${key}`, day: giorno, hours, cost: null, pending: false, office: false, updatedAt: `v-${key}`, note: null, ...extra });
const cella = (g: GiornataWithProfilo | undefined, ...oreCantiere: DailyHoursLine[]): CellaMensile => ({ giornata: g, oreCantiere, timbrature: [], richieste: [] });
const mostra = (c: CellaMensile, modificabili = true) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
  <HrMensileRettifica profiloId="a" giorno={giorno} cella={c} inizialmenteAperto cantieri={{ nomi: new Map([["c-x", "Villa Rossi"], ["c-y", "Condominio Sole"]]), modificabili }} /></QueryClientProvider>);
const campo = (nome: string) => screen.getByLabelText(nome) as HTMLInputElement;
const scrivi = (nome: string, value: string) => changeFormControl(campo(nome), { target: { value } });
const salva = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Salva giornata HR" }));
  const scritture = () => m.rpc.mock.calls.filter(c => c[0] !== "hr_contesto_assenza_presenze");
  await waitFor(() => expect(scritture()).toHaveLength(1));
  return scritture()[0] as [string, Record<string, unknown>];
};
beforeEach(() => { vi.clearAllMocks(); m.previste = 8; m.errore = null;
  m.rpc.mockImplementation(async (nome: string) => nome === "hr_contesto_assenza_presenze" ? { data: { orePreviste: m.previste }, error: null } : { data: "g", error: m.errore }); });
afterEach(cleanup);

it("più ore: straordinario, cantiere e motivo si aggiornano da soli, in un salvataggio solo", async () => {
  mostra(cella(giornata(8), riga("x", 8)));
  expect(screen.queryByText("Usa le ore del cantiere")).toBeNull();
  scrivi("Ore lavorate totali", "10");
  expect(campo("Ore straordinarie incluse").value).toBe("2");
  expect(campo("Villa Rossi").value).toBe("10");
  expect(campo("Motivo della rettifica").value).toBe("Ore effettive: da 8 a 10");
  const [nome, dati] = await salva();
  expect(nome).toBe("hr_correggi_ore_giorno");
  expect(dati).toMatchObject({ p_profilo: "a", p_data: giorno, p_versione: "v1", p_ore: 10, p_straordinario: 2, p_motivo: "Ore effettive: da 8 a 10", p_cantieri: [{ id: "r-x", versione: "v-x", ore: 10 }] });
});

it("meno ore: lo straordinario sparisce e si vede quanto manca", () => {
  mostra(cella(giornata(10, 2), riga("x", 10)));
  scrivi("Villa Rossi", "6");
  expect(campo("Ore lavorate totali").value).toBe("6");
  expect(campo("Ore straordinarie incluse").value).toBe("0");
  expect(screen.getByText("Ore previste: 8 h")).toBeTruthy(); expect(screen.getByText("Ore mancanti: 2 h")).toBeTruthy();
});

it("due ore in magazzino: la presenza scritta a mano non viene più toccata dal cantiere", async () => {
  mostra(cella(giornata(8), riga("x", 8)));
  scrivi("Ore lavorate totali", "9");
  scrivi("Villa Rossi", "7");
  expect(campo("Ore lavorate totali").value).toBe("9");
  expect(screen.getByText(/In presenza 9 h, sui cantieri 7 h/)).toBeTruthy();
  expect((await salva())[1]).toMatchObject({ p_ore: 9, p_straordinario: 1, p_cantieri: [{ id: "r-x", ore: 7 }] });
});

it("due cantieri: il totale segue la somma, e si salva solo quello cambiato", async () => {
  mostra(cella(giornata(8), riga("x", 4), riga("y", 4)));
  scrivi("Condominio Sole", "5.5");
  expect(campo("Ore lavorate totali").value).toBe("9.5");
  const [, dati] = await salva();
  expect(dati).toMatchObject({ p_ore: 9.5, p_straordinario: 1.5, p_cantieri: [{ id: "r-y", ore: 5.5 }] });
  expect(dati.p_cantieri).toHaveLength(1);
});

it("già diverse: restano come sono, e con un tocco si sceglie quale vale", async () => {
  mostra(cella(giornata(8), riga("x", 9)));
  expect(campo("Ore lavorate totali").value).toBe("8"); expect(campo("Villa Rossi").value).toBe("9");
  fireEvent.click(screen.getByRole("button", { name: "Usa le ore della presenza" }));
  expect(campo("Villa Rossi").value).toBe("8");
  expect(campo("Motivo della rettifica").value).toBe("Ore di cantiere: da 9 a 8");
  cleanup();
  mostra(cella(giornata(8), riga("x", 9)));
  fireEvent.click(screen.getByRole("button", { name: "Usa le ore del cantiere" }));
  expect(campo("Ore straordinarie incluse").value).toBe("1");
  expect((await salva())[0]).toBe("hr_rettifica_giornata");
});

it("chi non può correggere le commesse vede le ore del cantiere ma cambia solo la presenza", async () => {
  mostra(cella(giornata(8), riga("x", 8)), false);
  expect(within(screen.getByRole("group", { name: "Ore di cantiere" })).queryByRole("spinbutton")).toBeNull();
  scrivi("Ore lavorate totali", "6");
  expect(screen.getByText(/In presenza 6 h, sui cantieri 8 h/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Usa le ore della presenza" })).toBeNull();
  expect((await salva())[0]).toBe("hr_rettifica_giornata");
});

it("giorno ancora vuoto di sabato: tutte le ore sono straordinario; i rapportini in attesa non contano", async () => {
  m.previste = 0;
  mostra(cella(undefined, riga("x", 5), riga("y", 3, { pending: true })));
  expect(campo("Ore lavorate totali").value).toBe("5");
  await waitFor(() => expect(campo("Ore straordinarie incluse").value).toBe("5"));
  const [nome, dati] = await salva();
  expect(nome).toBe("hr_rettifica_giornata");
  expect(dati).toMatchObject({ p_versione: null, p_ore: 5, p_straordinario: 5, p_motivo: "Ore del cantiere confermate" });
});

it("assente azzera ore e orari, e un rifiuto si legge senza perdere quello che si è scritto", async () => {
  m.errore = { message: "È in un rendiconto confermato: riaprilo prima di correggere le ore." };
  mostra(cella(giornata(8, 0, { prima_entrata: "08:00:00", ultima_uscita: "17:00:00" }), riga("x", 8)));
  scrivi("Ore lavorate totali", "7");
  scrivi("Stato della giornata", "assente");
  expect(campo("Ore lavorate totali").value).toBe("0"); expect(campo("Villa Rossi").value).toBe("0");
  scrivi("Stato della giornata", "presente");
  expect(campo("Ore lavorate totali").value).toBe("7");
  await salva();
  expect((await screen.findByRole("alert")).textContent).toContain("rendiconto confermato");
  expect(campo("Ore lavorate totali").value).toBe("7");
});

it("segnala solo più ore in cantiere che in presenza: il contrario è normale", () => {
  const avviso = "Più ore sul cantiere che in presenza";
  expect(anomalieCella(cella(giornata(8), riga("x", 9)), giorno)).toContain(avviso);
  expect(anomalieCella(cella(giornata(8), riga("x", 6)), giorno)).not.toContain(avviso);
  expect(anomalieCella(cella(giornata(8), riga("x", 8.25)), giorno)).not.toContain(avviso);
  expect(anomalieCella(cella(giornata(8), riga("x", 8), riga("y", 4, { pending: true })), giorno)).not.toContain(avviso);
});
