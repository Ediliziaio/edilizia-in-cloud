import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HrMensileWorkspace } from "@/components/personale/HrMensileWorkspace";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import type { OstacoloHrMensile } from "@/hooks/useHrMensile";
import type { OreMensiliDownloadProps } from "@/components/personale/OreMensiliDownload";

const state = vi.hoisted(() => ({ larghezza: 1280, costi: false, scarica: vi.fn(), ostacoli: [] as OstacoloHrMensile[], admin: true, pending: false, senzaTimbrature: false, allowed: true, cantieriAllowed: true, storico: false, incomplete: false, secretTeam: false, serverReady: false, serverFetching: false, serverFailure: false, missingRoster: false }));
const matrix = vi.hoisted(() => vi.fn());
vi.mock("@/components/personale/OreMensiliDownload", () => ({ OreMensiliDownload: (p: OreMensiliDownloadProps) =>
  <section aria-label="Download diretto delle ore mensili"><p>{p.label}</p><button disabled={p.disabled}
    onClick={() => matrix(p.prepara("xlsx", "Demo"))}>Scarica ore del mese</button>
    {p.azioniAggiuntive?.map(a => <button key={a.id} disabled={a.disabled} onClick={a.onSelect}>{a.label}</button>)}
  </section> }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.larghezza < 768 }));
vi.mock("@/lib/csvExport", () => ({ exportToCSV: state.scarica }));
vi.mock("@/components/personale/HrMonthClosure", () => ({ HrMonthClosure: ({ ready }: { ready: boolean }) => <button disabled={!ready}>Chiudi mese</button> }));
vi.mock("@/components/personale/HrMensileRettifica", () => ({
  HrMensileRettifica: () => <button>Rettifica giornata HR</button>,
}));
vi.mock("@/hooks/useHrMonthClosure", () => ({
  useHrMonthClosure: () => ({ query: { data: { stato: "aperto", revisione: 2 } } }),
}));

const giorno = "2026-10-10";
const query = <T,>(data: T) => ({ data, isSuccess: true, isPending: false, isError: false, isFetching: false, isStale: false });
const giornata = {
  id: "g1", company_id: "demo", profilo_id: "p1", data: giorno, stato: "permesso", ore_lavorate: 4, ore_straordinario: 0, ore_previste: 8,
  anomalia: true, anomalia_motivo: "Timbrature presenti su giornata con richiesta HR approvata",
  prima_entrata: "08:00:00", ultima_uscita: "12:00:00", source: "hr_richiesta",
} as unknown as GiornataWithProfilo;
const ore: DailyHoursLine = {
  key: "linea", reportId: "rapporto", employeeId: "emp", orderId: "commessa", day: giorno,
  hours: 4, cost: 938, pending: false, office: false, updatedAt: "", note: null,
  activity: "Posa", team: { id: "s1", name: "Squadra 1" },
};
vi.mock("@/hooks/useHrMensile", () => ({
  useHrMensile: () => ({
    companyId: "demo", allowed: state.allowed, permissionsLoading: false,
    persone: query([
      { id: "p1", employee_id: "emp", nome: "Anna", cognome: "Rossi", attivo: true, sede_id: "sede-a", data_assunzione: "2020-01-01", data_cessazione: state.storico ? "2026-10-15" : null },
      { id: "p2", employee_id: state.storico ? "emp" : null, nome: "Mario", cognome: "Verdi", attivo: true, sede_id: "sede-b", data_assunzione: state.storico ? "2026-10-16" : "2020-01-01" },
    ].filter(() => !state.missingRoster)),
    sedi: query([{ id: "sede-a", nome: "Sede A" }, { id: "sede-b", nome: "Sede B" }]),
    giornate: query([giornata]),
    timbrature: query(state.senzaTimbrature ? [] : [{ profilo_id: "p1", id: "t1", tipo: "entrata", data_evento: "2026-10-09", ora_evento: "08:30:00" }]),
    richieste: query([{ id: "rq", profilo_id: "p1", stato: "approvata", tipo: "permesso", ore_richieste: 4, data_inizio: giorno, data_fine: giorno }]),
    cantiere: { allowed: state.cantieriAllowed, showCosts: state.costi, canEdit: true, data: {
      people: [{ id: "emp", name: "Anna Rossi" }], orders: [{ id: "commessa", name: "Cant. Rossi" }], lines: state.storico ? [{ ...ore, key: "a", hours: 3 }, { ...ore, key: "b", reportId: "rp-b", day: "2026-10-20", hours: 5 }] : [{ ...ore, pending: state.pending, team: state.secretTeam ? { id: "riservata", name: "Squadra riservata" } : undefined }],
    } },
    verifiche: { ...query({ companyId: "demo", mese: "2026-10", mese_concluso: true, giornate: 1, pronto: state.serverReady, totale: state.incomplete ? 100 : state.ostacoli.length, ostacoli: state.ostacoli }), isFetching: state.serverFetching, isError: state.serverFailure },
    isAdmin: state.admin,
    puoRettificare: true,
  }),
}));

function apri() {
  render(<MemoryRouter><HrMensileWorkspace mese="2026-10" oggi="2026-11-02" /></MemoryRouter>);
  if (state.allowed) {
    fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
  }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  state.scarica.mockClear();
  matrix.mockClear();
  state.larghezza = 1280;
  state.costi = false;
  state.admin = true; state.pending = false; state.senzaTimbrature = false;
  state.allowed = true; state.cantieriAllowed = true; state.storico = false; state.incomplete = false; state.secretTeam = false;
  state.serverReady = false; state.serverFetching = false; state.serverFailure = false; state.missingRoster = false;
  state.ostacoli = [{ tipo: "timbratura_orfana", profilo_id: "p1", data: "2026-10-09", record_id: "t1" }];
});
afterEach(cleanup);

it("lo stato per il consulente è globale e un filtro personale non nasconde i controlli", () => {
  apri();
  fireEvent.change(screen.getByRole("textbox", { name: "Cerca persona nel prospetto" }), { target: { value: "Mario" } });
  const stato = screen.getByRole("button", { name: "Da verificare" });
  expect(stato).toHaveAttribute("aria-haspopup", "dialog");
  expect(screen.getByText("1 controlli sull’intero mese")).toBeVisible();
});

it("Pronto viene dal controllo server e gli scostamenti non diventano errori di consegna", () => {
  state.serverReady = true; state.ostacoli = []; state.senzaTimbrature = true; apri();
  expect(screen.getByRole("button", { name: "Pronto per il consulente" })).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "Controllo mensile" })).toBeNull();
  fireEvent.click(screen.getByText("Confronto ore"));
  fireEvent.click(screen.getByText("Come leggere il confronto"));
  expect(screen.getByText("HR meno previste").nextElementSibling).toHaveTextContent("-4 h");
  fireEvent.click(screen.getByRole("button", { name: "Pronto per il consulente" }));
  expect(screen.getByRole("button", { name: "Chiudi mese" })).toBeEnabled();
});

it.each(["serverFetching", "serverFailure"] as const)("sospende Pronto quando il controllo è %s", flag => {
  state.serverReady = true; state.ostacoli = []; state[flag] = true; apri();
  expect(screen.queryByRole("button", { name: "Pronto per il consulente" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Non verificato" })).toBeVisible();
});

it("il confronto è richiudibile e non riusa ore di cantiere dopo revoca", () => {
  state.cantieriAllowed = false; apri();
  const dettaglio = screen.getByLabelText("Confronto delle ore del mese");
  expect(dettaglio).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("Confronto ore"));
  expect(screen.getByText("Le ore dei cantieri non sono disponibili con i permessi attuali.")).toBeVisible();
  expect(screen.queryByText("Cantiere sulle giornate abbinate")).not.toBeInTheDocument();
});

it("il download diretto segue i filtri personali e contiene solo ore HR con tutti i giorni del mese", () => {
  apri();
  fireEvent.change(screen.getByRole("textbox", { name: "Cerca persona nel prospetto" }), { target: { value: "Anna" } });
  fireEvent.click(screen.getByRole("button", { name: "Scarica ore del mese" }));
  const pack = matrix.mock.calls[0][0];
  expect(pack).toMatchObject({ month: "2026-10", companyName: "Demo", state: "Aperto", revision: 2 });
  const table = pack.tables.find((x: { name: string }) => x.name === "Ore HR");
  expect(table.rows).toHaveLength(1);
  expect(table.rows[0]).toMatchObject({ persona: "Anna Rossi", "2026-10-10": 4, "2026-10-01": "—", totale: 4, extra: 0 });
  expect(table.columns).toHaveLength(34);
  expect(JSON.stringify(pack)).not.toContain("938");
  expect(JSON.stringify(pack)).not.toContain("Mario Verdi");
});

it("sospende anche il download diretto quando il filtro verifiche è incompleto", () => {
  state.incomplete = true; apri();
  fireEvent.click(screen.getByRole("button", { name: "Solo da verificare" }));
  expect(screen.getByRole("button", { name: "Scarica ore del mese" })).toBeDisabled();
});

it.each([768, 1280])("usa tabella con intestazioni leggibili e apre la cella corretta a %s px", larghezza => {
  state.larghezza = larghezza;
  apri();
  expect(screen.getByRole("table", { name: "Ore e causali HR per persona e giorno" })).toBeVisible();
  expect(screen.getByRole("rowheader", { name: "Anna Rossi" })).toBeVisible();
  const cella = screen.getByRole("button", { name: /Anna Rossi · 2026-10-10 · Permesso · Ore HR 4 h · Ore di cantiere 4 h$/ });
  fireEvent.click(cella);
  const dlg = screen.getByRole("dialog", { name: "Anna Rossi" });
  expect(within(dlg).getByText("Permesso · 4 h")).toBeVisible();
  expect(within(dlg).getByRole("link", { name: "Permesso" })).toHaveAttribute("href", "/azienda/personale?tab=richieste&hr_richiesta=rq");
  expect(within(dlg).getByText("Posa")).toBeVisible();
  expect(within(dlg).getByRole("link", { name: "Cant. Rossi" })).toHaveAttribute("href", expect.stringContaining("rap_id=rapporto"));
  expect(within(dlg).getByRole("link", { name: "Registra ore di cantiere" })).toHaveAttribute("href", expect.stringContaining("ore_giorno=2026-10-10&ore_persona=emp"));
  expect(within(dlg).queryByText(/938|Costo/)).toBeNull();
});

it("a 375 px sfoglia i giorni e apre la timbratura orfana per la rettifica", () => {
  state.larghezza = 375;
  apri();
  expect(screen.queryByRole("table")).toBeNull();
  const nav = screen.getByRole("navigation", { name: "Giorni del prospetto" });
  fireEvent.click(within(nav).getByRole("button", { name: "Successivi" }));
  expect(screen.getByRole("button", { name: /Anna Rossi · 2026-10-10/ })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Da verificare" }));
  fireEvent.click(screen.getByRole("button", { name: "Apri giornata" }));
  const dlg = screen.getByRole("dialog", { name: "Anna Rossi" });
  expect(within(dlg).getByText("Timbratura senza giornata consolidata")).toBeVisible();
  expect(within(dlg).getByRole("button", { name: "Rettifica giornata HR" })).toBeVisible();
  expect(within(dlg).getByRole("link", { name: "Apri registro timbrature" })).toHaveAttribute("href", expect.stringContaining("hr_giorno=2026-10-09&hr_profilo=p1"));
});

it("scarica il mese e la revisione con due dati separati e nessun costo per chi non ha il permesso", () => {
  apri();
  expect(screen.queryByRole("button", { name: "CSV titolare" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "CSV consulente del lavoro" }));
  expect(state.scarica.mock.calls[0][0]).toHaveLength(2);
  expect(state.scarica.mock.calls[0][0]).toEqual(expect.arrayContaining([
    expect.objectContaining({ periodo: "2026-10", revisione: "2", statoPeriodo: "Aperto", totale: "4", oreCausale: "4", cantiere: "4", verifica: "" }),
    expect.objectContaining({ data: "2026-10-09", totale: "", verifica: "Giornata HR da consolidare" }),
  ]));
  fireEvent.click(screen.getByRole("button", { name: "CSV responsabile di cantiere" }));
  expect(state.scarica.mock.calls[1][0]).toEqual([expect.objectContaining({ periodo: "2026-10", ore: "4", attivita: "Posa" })]);
  expect(JSON.stringify(state.scarica.mock.calls)).not.toContain("938");
  fireEvent.click(screen.getByRole("button", { name: "Da verificare" }));
  expect(screen.getByRole("button", { name: "Chiudi mese" })).toBeDisabled();
});

it("il filtro considera anche una verifica server sul profilo senza anomalie nelle celle", () => {
  state.ostacoli = [{ tipo: "calendario", profilo_id: "p2", data: "2026-10-01", record_id: "p2" }];
  apri();
  fireEvent.click(screen.getByRole("button", { name: "Solo da verificare" }));
  expect(screen.getByRole("rowheader", { name: "Mario Verdi" })).toBeVisible();
  // Anna mantiene una timbratura orfana: anche le anomalie di cella rimangono nel filtro.
  expect(screen.getByRole("rowheader", { name: "Anna Rossi" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Solo da verificare" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
  expect(screen.getByRole("button", { name: "Solo da verificare" })).toHaveAttribute("aria-pressed", "false");
});

it("le verifiche si filtrano per tipo conservando il totale globale della chiusura", async () => {
  state.ostacoli.push({ tipo: "calendario", profilo_id: "p2", data: "2026-10-01", record_id: "p2" });
  apri();
  fireEvent.click(screen.getByRole("button", { name: "Da verificare" }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Tipo di verifica" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "Calendario o data di assunzione da completare" }));
  expect(screen.getByText("2 elementi da verificare")).toBeVisible();
  expect(screen.getByRole("link", { name: "Apri profilo" })).toHaveAttribute("href", expect.stringContaining("hr_profilo=p2"));
  expect(screen.queryByRole("button", { name: "Apri giornata" })).not.toBeInTheDocument();
});

it("un rapportino nominativo in attesa resta nel filtro anche senza profilo nella risposta server", () => {
  state.pending = true; state.senzaTimbrature = true;
  state.ostacoli = [{ tipo: "rapportino_attesa", profilo_id: null, data: giorno, record_id: "rapporto", order_id: "commessa" }];
  apri();fireEvent.click(screen.getByRole("button", { name: "Solo da verificare" }));
  expect(screen.getByRole("rowheader", { name: "Anna Rossi" })).toBeVisible();
  expect(screen.queryByRole("rowheader", { name: "Mario Verdi" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Da verificare" }));
  expect(screen.getByText("Anna Rossi · sabato 10 ottobre · Cant. Rossi")).toBeVisible();
});

it("dopo revoca amministrativa il filtro ignora gli ostacoli ancora nella cache", () => {
  state.admin = false;
  state.ostacoli = [{ tipo: "calendario", profilo_id: "p2", data: "2026-10-01", record_id: "p2" }];
  apri();fireEvent.click(screen.getByRole("button", { name: "Solo da verificare" }));
  expect(screen.getByRole("rowheader", { name: "Anna Rossi" })).toBeVisible();
  expect(screen.queryByRole("rowheader", { name: "Mario Verdi" })).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Tipo di verifica" })).not.toBeInTheDocument();
});

it("un filtro per sede usa le quote già attribuite allo specifico profilo storico", async () => {
  state.storico = true;apri();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Sede del profilo" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "Sede A" }));
  expect(screen.getByRole("rowheader", { name: "Anna Rossi" })).toBeVisible();
  expect(screen.queryByRole("rowheader", { name: "Mario Verdi" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "CSV responsabile di cantiere" }));
  expect(state.scarica.mock.calls[0][0]).toEqual([expect.objectContaining({ ore: "3" })]);
});
it("il filtro incompleto avverte e sospende i CSV, senza disabilitare l'export completo", () => {
  state.incomplete = true;apri();fireEvent.click(screen.getByRole("button", { name: "Solo da verificare" }));
  expect(screen.getByText(/Il controllo completo delle verifiche non è disponibile/)).toBeVisible();
  expect(screen.getByRole("button", { name: "CSV consulente del lavoro" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "CSV responsabile di cantiere" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
  expect(screen.getByRole("button", { name: "CSV consulente del lavoro" })).toBeEnabled();
});
it("la revoca cantieri non lascia nomi di squadre o ore dalla cache", () => {
  state.cantieriAllowed = false;state.secretTeam = true;apri();
  expect(screen.queryByText("Squadra riservata")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Commessa del prospetto" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "CSV responsabile di cantiere" })).not.toBeInTheDocument();
});
it("la revoca HR nasconde anche le anagrafiche già caricate", () => {
  state.allowed = false;apri();
  expect(screen.getByText("Prospetto non disponibile con i permessi attuali.")).toBeVisible();
  expect(screen.queryByText("Anna Rossi")).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});


it("non dichiara Pronto se le giornate non si possono collegare alle anagrafiche caricate", () => {
  state.serverReady = true; state.ostacoli = []; state.missingRoster = true; apri();
  expect(screen.queryByRole("button", { name: "Pronto per il consulente" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Non verificato" })).toBeVisible();
});


it("lo stato apre un pannello e le verifiche non occupano il fondo della tabella", () => {
  apri();
  expect(screen.queryByRole("dialog", { name: "Controllo mensile" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Controllo e chiusura mensile" })).toBeNull();
  expect(screen.queryByText("Formati aggiuntivi CSV")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Da verificare" }));
  const dialog = screen.getByRole("dialog", { name: "Controllo mensile" });
  expect(within(dialog).getByRole("button", { name: "Chiudi mese" })).toBeDisabled();
  expect(within(dialog).getByRole("link", { name: "Rapportini del periodo e documenti PDF" })).toHaveAttribute("href", expect.stringContaining("rap_mese=2026-10"));
});

it("un non amministratore può ancora consultare lo stato di chiusura del mese", () => {
  state.admin = false; apri();
  fireEvent.click(screen.getByRole("button", { name: /giornate segnalate. Apri stato del mese/ }));
  const dialog = screen.getByRole("dialog", { name: "Controllo mensile" });
  expect(within(dialog).queryByRole("button", { name: "Ricontrolla" })).toBeNull();
  expect(within(dialog).queryByRole("combobox", { name: "Tipo di verifica" })).toBeNull();
  expect(within(dialog).getByRole("button", { name: "Chiudi mese" })).toBeDisabled();
});
