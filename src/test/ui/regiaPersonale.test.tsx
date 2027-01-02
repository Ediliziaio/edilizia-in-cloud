import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { TabRegiaHr } from "@/pages/azienda/personale/tabs/TabRegiaHr";
import { UsciteDimenticate } from "@/components/personale/UsciteDimenticate";
import { rapportiniSenzaPresenza } from "@/lib/personale/rapportiniSenzaPresenza";
import { istanteRoma, usciteDimenticate } from "@/lib/personale/usciteDimenticate";
import { easterSunday } from "@/lib/personale/calendarioLavorativo";

const m = vi.hoisted(() => ({
  profili: [] as Record<string, unknown>[], uscite: [] as unknown[], documenti: [] as unknown[], richieste: [] as unknown[],
  regole: { presenze_da_orario_dal: null as string | null, presenze_esclusi: [] as string[], contratti_giorni_preavviso: 30, presenze_da_rapportini: true },
  fermi: undefined as unknown, approva: false,
  attesi: [] as unknown[], disponibile: true, salva: vi.fn(), aggiungi: vi.fn(), sola: false,
}));
const q = (data: unknown) => ({ data, isLoading: false, isError: false, refetch: vi.fn() });
vi.mock("@/hooks/useOperai", () => ({ oggiRoma: () => "2026-12-22" }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, profile: { company_id: "az" }, effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canEditPersone: true, solaLettura: m.sola }) }));
vi.mock("@/hooks/usePuoApprovareRapportini", () => ({ usePuoApprovareRapportini: () => ({ canApprove: m.approva, puoDecidereSu: () => m.approva }) }));
vi.mock("@/components/orders/RapportiniPerSettimana", () => ({ RapportiniPerSettimana: () => <p>Settimane</p> }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => q(m.profili) }));
vi.mock("@/hooks/useRichieste", () => ({ useRichieste: () => q(m.richieste) }));
vi.mock("@/hooks/useTimbratura", () => ({ useLiveStatus: () => q([]) }));
vi.mock("@/hooks/useHrDocumenti", () => ({ useHrScadenzeAzienda: () => q(m.documenti) }));
vi.mock("@/hooks/useDatiRichiesti", () => ({ useDatiRichiesti: () => ({ richiesti: [] as string[] }) }));
vi.mock("@/hooks/useUsciteDimenticate", () => ({ useUsciteDimenticate: () => ({ uscite: m.uscite, isLoading: false, isError: false, refetch: vi.fn() }), useAggiungiUscita: () => ({ mutate: m.aggiungi, isPending: false }) }));
vi.mock("@/hooks/useAttesiOggi", () => ({ useAttesiOggi: () => ({ persone: m.attesi, isLoading: false, isError: false, refetch: vi.fn() }), useGiornateDiOggi: () => q([]) }));
vi.mock("@/hooks/useRapportiniSenzaPresenza", () => ({ useRapportiniSenzaPresenza: () => q(m.fermi) }));
vi.mock("@/hooks/useRegolePersonale", () => ({ useRegolePersonale: () => ({ disponibile: m.disponibile, regole: m.regole, salva: { mutate: m.salva, isPending: false } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const b: Record<string, unknown> = {};
  for (const k of ["select", "eq", "gte", "lt", "lte", "in", "is", "not", "order", "range", "or", "limit"]) b[k] = () => b;
  b.abortSignal = () => b; b.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r);
  const rpc = (_n: string, a: { _company: string; _purpose: string }) => { const r: Record<string, unknown> = {}; r.abortSignal = () => r;
    r.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: { company_id: a._company, purpose: a._purpose, rows: [] }, error: null }).then(ok); return r; };
  return { supabase: { from: () => b, rpc } };
});

const persona = (id: string, extra = {}) => ({ id, nome: "Persona", cognome: id, attivo: true, tipo_contratto: "indeterminato", data_assunzione: "2020-01-01", data_cessazione: null as string | null, ore_giornaliere: 8, giorni_lavorativi: ["Lun"], sede_id: null as string | null, ...extra });
const vai = vi.fn();
const mostra = (el: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m, { profili: [persona("A")], uscite: [], attesi: [], documenti: [], richieste: [], disponibile: true, sola: false, regole: { presenze_da_orario_dal: null, presenze_esclusi: [], contratti_giorni_preavviso: 30, presenze_da_rapportini: true }, fermi: undefined, approva: false });
});
afterEach(cleanup);

it("dice che cosa fare, a chi tocca, e apre solo quelle persone", async () => {
  m.profili = [persona("A", { data_assunzione: null }), persona("B", { tipo_contratto: "determinato", data_cessazione: "2027-01-10" }), persona("C", { tipo_contratto: "determinato" }), persona("D", { tipo_contratto: "determinato", data_cessazione: "2027-06-30" }), persona("E", { attivo: false, data_assunzione: null, data_cessazione: "2026-12-01" })];
  m.documenti = [{ persona: "Persona A", stato: "scaduto", attivo: true }, { persona: "Persona E", stato: "scaduto", attivo: false }];
  m.attesi = [{ id: "A", nome: "Persona", cognome: "A", gruppo: "manca" }, { id: "B", nome: "Persona", cognome: "B", gruppo: "riposo" }];
  mostra(<TabRegiaHr onNavigate={vai} />);
  // Chi manca oggi sta già nel riquadro accanto: non si ripete fra le cose da fare.
  expect(await screen.findByRole("button", { name: /Mancano\s*1/ })).toBeTruthy();
  expect(screen.queryByText("Attesi, non hanno ancora timbrato")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Apri: Contratti in scadenza" }));
  expect(vai).toHaveBeenLastCalledWith("profili", { filtro: "contratti" });
  const riga = screen.getByText("Contratti in scadenza").closest("li")!;
  expect(within(riga).getByText("1")).toBeTruthy(); expect(within(riga).getByText("Persona B")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Apri: Senza data di assunzione" }));
  expect(vai).toHaveBeenLastCalledWith("profili", { filtro: "senzaAssunzione" });
  fireEvent.click(screen.getByRole("button", { name: "Apri: Documenti scaduti" }));
  expect(vai).toHaveBeenLastCalledWith("documenti", { filtro: "scaduto" });
  expect(within(screen.getByText("Documenti scaduti").closest("li")!).getByText("1")).toBeTruthy();
  expect(screen.getByText("Contratti a termine senza la data di fine")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\/100|alta|media/);
});

it("senza niente da fare lo dice; senza la migrazione o in sola lettura le regole non si vedono", async () => {
  mostra(<TabRegiaHr onNavigate={vai} />);
  expect(await screen.findByText("Niente da fare oggi.")).toBeTruthy();
  expect(screen.getByText("Regole dell'azienda")).toBeTruthy();
  cleanup(); m.disponibile = false; mostra(<TabRegiaHr />);
  await screen.findByText("Niente da fare oggi."); expect(screen.queryByText("Regole dell'azienda")).toBeNull();
  cleanup(); m.disponibile = true; m.sola = true; mostra(<TabRegiaHr />);
  await screen.findByText("Niente da fare oggi."); expect(screen.queryByText("Regole dell'azienda")).toBeNull();
});

it("accende le presenze di chi non timbra, lasciando fuori chi si toglie", async () => {
  m.profili = [persona("A"), persona("B", { ore_giornaliere: null }), persona("C", { tipo_contratto: "partita_iva" })];
  mostra(<TabRegiaHr />);
  fireEvent.click(await screen.findByRole("button", { name: "Accendi" }));
  const d = await screen.findByRole("dialog");
  fireEvent.click(within(d).getByRole("switch", { name: "Segna le presenze da solo" }));
  expect(within(d).getByText(/1 persona non ha l'orario scritto/)).toBeTruthy();
  expect(within(d).queryByText("Persona C")).toBeNull();
  fireEvent.click(within(d).getByRole("checkbox", { name: "Persona A" }));
  fireEvent.click(within(d).getByRole("button", { name: "Salva" }));
  expect(m.salva.mock.calls[0][0]).toEqual({ presenze_da_orario_dal: "2026-12-22", presenze_esclusi: ["A"], presenze_da_rapportini: true });
});

it("l'uscita dimenticata si corregge sulla riga, mai prima dell'ultima timbratura", async () => {
  m.uscite = [{ profiloId: "A", nome: "Persona A", giorno: "2026-12-21", entrata: "08:00", ultima: "13:00", proposta: "17:00" }];
  mostra(<UsciteDimenticate />);
  expect(screen.queryByLabelText(/Uscita di Persona A/)).toBeNull(); // chiuso: solo il pulsante
  fireEvent.click(screen.getByRole("button", { name: "Uscite non timbrate · 1" }));
  const ora = screen.getByLabelText(/Uscita di Persona A/) as HTMLInputElement;
  expect(ora.value).toBe("17:00");
  fireEvent.change(ora, { target: { value: "12:00" } });
  expect((screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(ora, { target: { value: "17:30" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.aggiungi.mock.calls[0][0]).toMatchObject({ ora: "17:30", uscita: { giorno: "2026-12-21" } }));
  cleanup(); m.sola = true; mostra(<UsciteDimenticate aperte />);
  expect(screen.getByText("Persona A")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
});

it("riconosce le uscite dimenticate: secondo turno sì; oggi, notte, corrette e mesi chiusi no", () => {
  const r = (chi: string, giorno: string, ora: string, tipo: string) => ({ profilo_id: chi, data_evento: giorno, ora_evento: `${ora}:00`, tipo, nome: chi, orarioFine: "17:00:00" });
  const esito = usciteDimenticate([
    r("A", "2026-12-21", "08:00", "entrata"), r("A", "2026-12-21", "12:00", "uscita"), r("A", "2026-12-21", "13:00", "entrata"),
    r("B", "2026-12-21", "08:00", "entrata"), r("B", "2026-12-21", "17:00", "uscita"),
    r("C", "2026-12-22", "08:00", "entrata"),
    r("D", "2026-12-20", "22:00", "entrata"), r("D", "2026-12-21", "06:00", "uscita"),
    r("E", "2026-12-21", "08:00", "entrata"), r("F", "2026-11-30", "08:00", "entrata"), r("G", "2026-12-19", "18:00", "entrata"),
  ], "2026-12-22", new Set(["E|2026-12-21"]), new Set(["2026-11"]));
  expect(esito.map((e) => `${e.profiloId} ${e.entrata} ${e.ultima} ${e.proposta}`)).toEqual(["A 08:00 13:00 17:00", "G 18:00 18:00 "]);
  expect(istanteRoma("2026-12-21", "17:30")).toBe("2026-12-21T16:30:00.000Z");
  expect(istanteRoma("2026-07-21", "17:30")).toBe("2026-07-21T15:30:00.000Z");
  expect(easterSunday(2026)).toBe("2026-04-05");
});

it("mostra i rapportini che tengono ferme le ore, con le persone, e li apre", async () => {
  const r = (id: string, extra = {}) => ({ id, data_lavoro: "2026-12-10", stato: "inviato", role_type: "employee", presenze: null as unknown, ore_lavorate: 0, ore_straordinario: 0, ...extra });
  const fermi = rapportiniSenzaPresenza([
    r("tre", { presenze: [{ nome: "Mario", ore: 8 }, { nome: "Luca", ore: "8,5" }, { nome: "Ditta", ore: 8, subappaltatore_id: "s" }] }), r("solo", { ore_lavorate: 8 }),
    r("vuoto"), r("approvatoVuoto", { stato: "approvato", presenze: [] }), r("approvato", { stato: "approvato", ore_lavorate: 8 }), r("ditta", { role_type: "subcontractor" })]);
  expect(fermi.daApprovare.map((x) => x.id)).toEqual(["tre", "solo"]); expect(fermi.nomi).toEqual(["Mario", "Luca"]);
  expect(fermi.senzaOre.map((x) => x.id)).toEqual(["vuoto", "approvatoVuoto"]);
  m.fermi = fermi;
  const Dove = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output>; };
  mostra(<><TabRegiaHr onNavigate={vai} /><Dove /></>);
  const riga = (await screen.findByText("Rapportini da approvare: ore non ancora in Presenze")).closest("li")!;
  expect(within(riga).getByText("2")).toBeTruthy(); expect(within(riga).getByText("Mario, Luca")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Apri: Rapportini da approvare: ore non ancora in Presenze" }));
  expect(screen.getByRole("status").textContent).toBe("/azienda/ordini?tab=rapportini&rap_periodo=personalizzato&rap_da=2026-12-10&rap_a=2026-12-22&rap_stato=inviato");
  fireEvent.click(screen.getByRole("button", { name: "Completa: Rapportini senza le ore delle persone" }));
  expect(screen.getByRole("status").textContent).toContain("rap_mese=2026-12&rap_id=vuoto");
  expect(vai).not.toHaveBeenCalled();
  // Chi può approvare resta qui: la stessa riga apre i rapportini settimana per settimana.
  cleanup(); m.approva = true; mostra(<><TabRegiaHr onNavigate={vai} /><Dove /></>);
  fireEvent.click(await screen.findByRole("button", { name: "Approva: Rapportini da approvare: ore non ancora in Presenze" }));
  expect(await screen.findByText("Settimane")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("/");
});

it("chi è senza orario si vede sempre, e la riga porta dove si assegna a tutti insieme", async () => {
  m.profili = [persona("A", { ore_giornaliere: null, giorni_lavorativi: null }), persona("B")];
  mostra(<TabRegiaHr onNavigate={vai} />);
  fireEvent.click(await screen.findByRole("button", { name: "Apri: Senza orario di lavoro" }));
  expect(vai).toHaveBeenLastCalledWith("profili", { filtro: "senzaOrario" });
  // Se le presenze nascono dall'orario, la stessa riga dice anche che cosa succede.
  cleanup(); m.regole = { ...m.regole, presenze_da_orario_dal: "2026-12-01" };
  mostra(<TabRegiaHr onNavigate={vai} />);
  expect(await screen.findByText("Senza orario di lavoro: non risultano presenti")).toBeTruthy();
});

it("monta il registro e il suo caricamento solo quando si aprono le ultime modifiche", async () => {
  mostra(<TabRegiaHr />);
  const summary = screen.getByText("Ultime modifiche");
  const pannello = summary.closest("details")!;
  expect(pannello.childElementCount).toBe(1);
  fireEvent.click(summary);
  await within(pannello).findByText("Nessuna modifica registrata.");
  fireEvent.click(summary);
  await waitFor(() => expect(pannello.childElementCount).toBe(1));
});
