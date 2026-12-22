import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ChiudiMeseDialog } from "@/components/personale/ChiudiMeseDialog";
import { leggiControlloHrMese } from "@/lib/personale/hrConsegnaMensile";
import { vociDaCantiere } from "@/lib/personale/chiusuraMese";

const m = vi.hoisted(() => ({ dati: {} as Record<string, unknown>, inBlocco: true, chiuso: false, sistema: vi.fn(), cambia: vi.fn(), scarica: vi.fn(), linee: [] as unknown[] }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: ["1", "2"].map((n) => ({ id: `p${n}`, employee_id: `e${n}`, nome: "Persona", cognome: n })), isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useHrMonthClosure", () => ({ useHrMonthClosure: () => ({ query: { data: m.chiuso ? { stato: "chiuso", revisione: 1 } : null, isPending: false, isError: false }, history: { data: [] as never[], isError: false }, canEdit: true, change: { mutate: m.cambia, isPending: false } }) }));
vi.mock("@/hooks/useChiusuraMese", () => ({ useChiusuraMese: () => ({ controllo: { data: leggiControlloHrMese(m.dati, "az", "2026-11"), isFetching: false, isError: false, refetch: vi.fn() }, inBlocco: m.inBlocco,
  cantiere: { allowed: true, error: null as string | null, data: { lines: m.linee } }, sistema: { mutate: m.sistema, isPending: false } }) }));
vi.mock("@/components/personale/OreDiverseMese", () => ({ OreDiverseMese: (): null => null }));
vi.mock("@/components/hr/DatiConsulente", () => ({ DatiConsulente: () => <button type="button">Compila in fila</button> }));
vi.mock("@/components/hr/AssegnaOrario", () => ({ AssegnaOrario: () => <button type="button">Assegna un orario</button> }));
vi.mock("@/components/orders/ApprovaPerSettimana", () => ({ ApprovaPerSettimana: ({ dal }: { dal?: string }) => <button type="button">Approva dal {dal}</button> }));
const o = (tipo: string, profilo_id: string | null, giorno: number, record_id: string | null = null) => ({ tipo, profilo_id, data: `2026-11-${String(giorno).padStart(2, "0")}`, record_id });
const dati = (ostacoli: ReturnType<typeof o>[], extra = {}) => ({ ostacoli, totale: ostacoli.length, giornate: 20, mese_concluso: true, pronto: !ostacoli.length, ...extra });
const mostra = () => render(<MemoryRouter><ChiudiMeseDialog mese="2026-11" onClose={vi.fn()} onScarica={m.scarica} /></MemoryRouter>);
beforeEach(() => { vi.clearAllMocks(); Object.assign(m, { inBlocco: true, chiuso: false, linee: [] }); });
afterEach(cleanup);

it("mostra il conto completo anche oltre i primi 250 e segna presente solo chi si sceglie", () => {
  m.dati = dati([o("giornata_mancante", "p1", 2)], { totale: 320, riepilogo: [
    { tipo: "giornata_mancante", profilo_id: "p1", n: 300, dal: "2026-11-02", al: "2026-11-30" }, { tipo: "giornata_mancante", profilo_id: "p2", n: 20, dal: "2026-11-03", al: "2026-11-28" }] });
  mostra();
  expect(screen.getByText("4 passi su 5 a posto")).toBeTruthy();
  expect(screen.getByText("320 da sistemare")).toBeTruthy();
  const segna = screen.getByRole("button", { name: /^Segna presenti/ }) as HTMLButtonElement;
  expect(segna.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Persona 2" }));
  fireEvent.click(screen.getByRole("button", { name: "Segna presenti secondo l'orario · 20 giorni" }));
  expect(m.sistema.mock.calls[0][0]).toEqual({ tipo: "giornata_mancante", voci: [{ profilo: "p2" }] });
  expect((screen.getByRole("button", { name: "Chiudi mese HR" }) as HTMLButtonElement).disabled).toBe(true);
});

it("senza la novità del database mostra le prime cose, lo dice, e non offre correzioni in blocco", () => {
  m.inBlocco = false;
  m.dati = dati([o("richiesta", "p1", 3, "r1"), o("giornata_mancante", "p2", 4), o("giornata_mancante", "p2", 5)], { totale: 900 });
  mostra();
  expect(screen.getByText(/ci sono le prime 3/)).toBeTruthy();
  expect(screen.queryByText("A posto")).toBeNull(); // non si promette quello che non si sa
  expect(screen.getByRole("link", { name: "Apri: Persona 1" }).getAttribute("href")).toBe("/azienda/personale?tab=richieste&hr_richiesta=r1");
  fireEvent.click(screen.getByRole("button", { name: /Giorni senza niente/ }));
  expect(screen.getByRole("link", { name: "Apri: Persona 2" }).getAttribute("href")).toContain("presenze_giorno=2026-11-04");
  expect(screen.queryByRole("checkbox")).toBeNull(); expect(screen.queryByRole("button", { name: /^Segna presenti/ })).toBeNull();
});

it("a posto: si chiude col motivo già scritto e si scarica; chiuso: si scarica soltanto", () => {
  m.dati = dati([], { riepilogo: [] });
  mostra();
  expect(screen.getByText("Tutto a posto.")).toBeTruthy(); expect(screen.getAllByText("A posto")).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Chiudi mese HR" }));
  expect(m.cambia).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Conferma chiusura" }));
  expect(m.cambia.mock.calls[0][0]).toEqual({ state: "chiuso", reason: "Controllo di novembre 2026 completato" });
  cleanup(); m.chiuso = true; mostra();
  expect(screen.queryByText("Dati delle persone")).toBeNull();
  expect(screen.getByRole("button", { name: "Riapri mese HR" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Scarica per il consulente" })); expect(m.scarica).toHaveBeenCalled();
});

it("porta nelle presenze solo ore approvate, sommate per giorno", () => {
  const l = (employeeId: string, day: string, hours: number, pending = false) => ({ employeeId, day, hours, pending });
  const linee = [l("e1", "2026-11-02", 4), l("e1", "2026-11-02", 4.5), l("e1", "2026-11-03", 8), l("e1", "2026-11-03", 2, true), l("e2", "2026-11-02", 8), l("e3", "2026-11-02", 8)];
  const profili = [{ id: "p1", employee_id: "e1" }, { id: "p2", employee_id: "e2" }, { id: "p3", employee_id: "e3" }, { id: "p4", employee_id: "e3" }];
  expect(vociDaCantiere(linee, profili, new Set(["p1", "p3", "p4"]))).toEqual([{ profilo: "p1", data: "2026-11-02", ore: 8.5 }]);
  m.linee = linee;
  m.dati = dati([o("rapportino_da_consolidare", "p1", 2)], { riepilogo: [{ tipo: "rapportino_da_consolidare", profilo_id: "p1", n: 1, dal: "2026-11-02", al: "2026-11-02" }] });
  mostra();
  fireEvent.click(within(screen.getByRole("region", { name: "Ore approvate da riportare nelle presenze" })).getByRole("button", { name: "Riporta le ore nelle presenze" }));
  expect(m.sistema.mock.calls[0][0]).toEqual({ tipo: "rapportino_da_consolidare", voci: [{ profilo: "p1", data: "2026-11-02", ore: 8.5 }] });
});

it("un riepilogo che non torna col totale non si usa", () => {
  expect(leggiControlloHrMese(dati([o("richiesta", "p1", 3)], { riepilogo: [{ tipo: "richiesta", profilo_id: "p1", n: 9, dal: null, al: null }] }), "az", "2026-11").riepilogo).toBeUndefined();
});

it("dati, orari e rapportini si sistemano da qui, accanto al gruppo giusto", () => {
  m.dati = dati([o("calendario", "p1", 1), o("rapportino_attesa", "p2", 3, "r1")]);
  mostra();
  const persone = within(screen.getByRole("region", { name: "Senza data di assunzione o giorni di lavoro" }));
  expect(persone.getByRole("button", { name: "Compila in fila" })).toBeTruthy();
  expect(persone.getByRole("button", { name: "Assegna un orario" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Ore di cantiere/ }));
  // Si parte dal mese che si sta chiudendo, non dalla settimana più vecchia.
  expect(within(screen.getByRole("region", { name: "Rapportini da approvare" })).getByRole("button", { name: "Approva dal 2026-11-01" })).toBeTruthy();
});
