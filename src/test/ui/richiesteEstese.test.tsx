import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const s = vi.hoisted(() => ({
  rpc: vi.fn(), upload: vi.fn(), upsert: vi.fn(), inserite: [] as Record<string, unknown>[],
  regole: { data: null as unknown, error: null as unknown }, righe: [] as unknown[], daDecidere: [] as unknown[],
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/useHrFestivita", () => ({ useHrFestivita: () => ({ data: [] as unknown[] }) }));
vi.mock("@/components/personale/SaldoRichiestaBox", () => ({ SaldoRichiestaBox: (): null => null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, profile: { company_id: "c1" }, role: "salesperson" }) }));
vi.mock("@/hooks/useTimbratura", () => ({ useMyHrProfilo: () => ({ data: { id: "p1", company_id: "c1" }, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (fn: string, args: unknown) => fn === "hr_richieste_da_decidere" ? Promise.resolve({ data: s.daDecidere, error: null }) : s.rpc(fn, args),
  storage: { from: () => ({ upload: s.upload }) },
  from: (tabella: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "or", "gte", "neq"]) q[m] = () => q;
    q.order = () => q;
    q.lte = () => q;
    q.insert = (r: Record<string, unknown>) => { s.inserite.push(r); return Promise.resolve({ error: null }); };
    q.upsert = s.upsert;
    q.maybeSingle = () => Promise.resolve(tabella === "hr_richieste_regole" ? s.regole : { data: { id: "p1", giorni_lavorativi: [] }, error: null });
    q.limit = () => Promise.resolve({ data: s.righe, error: null });
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabella === "hr_richieste" ? s.righe : [], error: null }).then(ok);
    return q;
  },
} }));

import { RichiesteHrPersonali } from "@/components/hr/RichiesteHrPersonali";
import { ChiApprovaDialog } from "@/components/personale/richieste/ChiApprovaDialog";
import { DettaglioRichiesta } from "@/components/personale/richieste/DettaglioRichiesta";
import { siPuoAllegare } from "@/components/personale/richieste/DocumentoRichiesta";
import { allegaDocumento } from "@/hooks/useRichiesteEstese";
import { chiMancaPerGiorno } from "@/lib/personale/richieste";
import FeriePersonali from "@/pages/azienda/FeriePersonali";
import CampoFerie from "@/pages/campo/CampoFerie";

const mostra = (nodo: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{nodo}</QueryClientProvider></MemoryRouter>);
const riga = (altro: object = {}) => ({
  id: "r1", company_id: "c1", profilo_id: "p1", tipo: "ferie", stato: "in_attesa", data_inizio: "2099-04-06", data_fine: "2099-04-10",
  ore_richieste: null as number | null, motivo: null as string | null, note_risposta: null as string | null, allegato_url: null as string | null, approvata_il: null as string | null, created_at: "2026-12-01T10:00:00Z", ...altro,
});
const proposta = { proposta_stato: "in_attesa", proposta_inizio: "2099-05-04", proposta_fine: "2099-05-08", proposta_nota: "Siamo scoperti" };
const persona = { id: "p1", user_id: "u1", nome: "Anna", cognome: "Verdi", attivo: true };
const dettaglio = (altro: object = {}, assenti = [] as { nome: string; dal: string; al: string }[]) =>
  mostra(<DettaglioRichiesta richiesta={riga({ profilo: persona, ...altro }) as never} profili={[persona] as never} assenti={assenti} puoDecidere onDecisa={() => {}} />);

beforeEach(() => {
  s.rpc.mockReset().mockResolvedValue({ data: null, error: null }); s.upload.mockReset().mockResolvedValue({ error: null }); s.upsert.mockReset().mockResolvedValue({ error: null });
  s.inserite = []; s.righe = []; s.daDecidere = []; s.regole = { data: null, error: null };
});

it("chi manca: i giorni di fila con le stesse persone stanno in una riga", () => {
  const assenti = [{ nome: "Luca", dal: "2099-04-01", al: "2099-04-07" }, { nome: "Sara", dal: "2099-04-07", al: "2099-04-07" }];
  expect(chiMancaPerGiorno("2099-04-06", "2099-04-10", assenti).map((r) => [r.dal.slice(8), r.al.slice(8), r.nomi.join("+")])).toEqual([["06", "06", "Luca"], ["07", "07", "Luca+Sara"], ["08", "10", ""]]);
  expect(chiMancaPerGiorno("2099-04-06", "2099-04-10", assenti, ["2099-04-06", "2099-04-10"])).toHaveLength(2);
});

describe("chi decide", () => {
  it("vede chi manca giorno per giorno e propone altre date", async () => {
    dettaglio({}, [{ nome: "Luca Rossi", dal: "2099-04-06", al: "2099-04-07" }]);
    expect(screen.getByText("Chi manca, giorno per giorno")).toBeTruthy();
    expect(screen.getByText("Nessuno")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Proponi altre date" }));
    const invia = screen.getByRole("button", { name: "Invia proposta" }) as HTMLButtonElement;
    expect(invia.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2099-04-06" } });
    fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2099-04-10" } });
    expect(invia.disabled).toBe(true); // le stesse date
    fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2099-04-09" } });
    fireEvent.click(invia);
    await waitFor(() => expect(s.rpc).toHaveBeenCalledWith("hr_richiesta_proponi_date", { p_id: "r1", p_dal: "2099-04-06", p_al: "2099-04-09", p_nota: null }));
  });
  it("prima dell'aggiornamento del database i comandi nuovi non ci sono", async () => {
    s.regole = { data: null, error: { code: "PGRST205", message: "x" } };
    dettaglio();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("Proponi altre date")).toBeNull();
    expect(screen.getByRole("button", { name: "Approva" })).toBeTruthy();
  });
  it("per una malattia non propone altri giorni, ma apre e aggiunge il certificato", async () => {
    dettaglio({ tipo: "malattia" });
    expect(await screen.findByRole("button", { name: "Aggiungi documento" })).toBeTruthy();
    expect(screen.queryByText("Proponi altre date")).toBeNull();
  });
  it("una rettifica con gli orari dice che la timbratura si corregge da sola", () => {
    dettaglio({ tipo: "rettifica_timbratura", data_fine: "2099-04-06", rettifica_entrata: "08:00:00", rettifica_uscita: "17:30:00" });
    expect(screen.getByText("Entrata 08:00 · Uscita 17:30")).toBeTruthy();
    expect(screen.getByText(/si corregge da sola/)).toBeTruthy();
  });
  it("«Chi approva» parte spento e salva la scelta dell'azienda", async () => {
    const chiudi = vi.fn();
    mostra(<ChiApprovaDialog companyId="c1" regole={{ responsabile_ufficio: false, responsabile_squadra: false }} onClose={chiudi} />);
    const [ufficio, squadra] = screen.getAllByRole("switch");
    expect([ufficio.getAttribute("aria-checked"), squadra.getAttribute("aria-checked")]).toEqual(["false", "false"]);
    fireEvent.click(squadra);
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(chiudi).toHaveBeenCalled());
    expect(s.upsert.mock.calls[0][0]).toMatchObject({ company_id: "c1", responsabile_ufficio: false, responsabile_squadra: true });
  });
});

describe.each([["telefono", CampoFerie], ["ufficio", FeriePersonali]])("dalla pagina ferie (%s)", (_n, Pagina) => {
  it("si accettano le date proposte con un tocco", async () => {
    s.righe = [riga(proposta)];
    mostra(<Pagina />);
    expect(await screen.findByText("Siamo scoperti")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accetta" }));
    await waitFor(() => expect(s.rpc).toHaveBeenCalledWith("hr_richiesta_rispondi_proposta", { p_id: "r1", p_accetta: true, p_dal: "2099-05-04", p_al: "2099-05-08" }));
  });
  it("il responsabile decide le richieste dei suoi", async () => {
    s.daDecidere = [{ ...riga({ tipo: "malattia" }), nome: "Luca Rossi", riservato: true, assenti: [] }];
    mostra(<Pagina />);
    expect(await screen.findByText("Il motivo lo vede solo l'ufficio.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approva" }));
    await waitFor(() => expect(s.rpc).toHaveBeenCalledWith("hr_update_richiesta_stato", { p_richiesta_id: "r1", p_stato: "approvata", p_note_risposta: null }));
  });
});

it("dal telefono il certificato parte insieme alla richiesta", async () => {
  mostra(<CampoFerie />);
  fireEvent.click(screen.getByRole("button", { name: /Nuova/ }));
  fireEvent.click(screen.getByRole("button", { name: "Malattia" }));
  fireEvent.change(await screen.findByLabelText("Aggiungi documento"), { target: { files: [new File(["x"], "certificato.pdf", { type: "application/pdf" })] } });
  fireEvent.click(screen.getByRole("button", { name: "Invia richiesta" }));
  await waitFor(() => expect(s.rpc).toHaveBeenCalled());
  const [fn, args] = s.rpc.mock.calls[0];
  expect(fn).toBe("hr_richiesta_allega");
  expect(args.p_id).toBe(s.inserite[0].id);
  expect(args.p_percorso).toMatch(/^c1\/p1\/[0-9a-f-]+\.pdf$/);
});

it("documenti: niente file strani, e su una richiesta chiusa o vecchia non si aggiungono", async () => {
  await expect(allegaDocumento({ id: "r1", company_id: "c1", profilo_id: "p1" }, new File(["x"], "a.exe", { type: "application/x-msdownload" }))).rejects.toThrow("foto o un PDF");
  expect(s.upload).not.toHaveBeenCalled();
  const m = (altro: object) => siPuoAllegare(riga({ tipo: "malattia", data_fine: "2026-12-10", ...altro }) as never, new Date("2026-12-22T12:00:00Z"));
  expect([m({}), m({ stato: "approvata" }), m({ stato: "rifiutata" }), m({ data_fine: "2026-08-01" }), m({ tipo: "ferie" })]).toEqual([true, true, false, false, false]);
});

it("rettifica: bastano gli orari giusti, senza spiegazione; un'uscita prima dell'entrata non parte", async () => {
  mostra(<RichiesteHrPersonali companyId="c1" profiloId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: /Nuova/ }));
  fireEvent.change(await screen.findByLabelText("Entrata giusta"), { target: { value: "17:00" } });
  fireEvent.change(screen.getByLabelText("Uscita giusta"), { target: { value: "08:00" } });
  fireEvent.change(screen.getByLabelText("Giorno da correggere"), { target: { value: "2026-12-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Invia richiesta" }));
  expect(s.inserite).toHaveLength(0);
  fireEvent.change(screen.getByLabelText("Entrata giusta"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Invia richiesta" }));
  await waitFor(() => expect(s.inserite).toHaveLength(1));
  expect(s.inserite[0]).toMatchObject({ tipo: "rettifica_timbratura", rettifica_entrata: null, rettifica_uscita: "08:00", motivo: null });
});
