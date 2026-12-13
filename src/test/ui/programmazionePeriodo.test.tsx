import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Giornata, Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";
import type { AnteprimaGiornate, OpzioniSalvaGiornate } from "@/lib/programmazione/salvataggi";
import type { ComandoPeriodo } from "@/lib/programmazione/periodo";
import ProgrammazionePeriodo from "@/components/programmazione/ProgrammazionePeriodo";
const stato = vi.hoisted(() => ({ giornate: {} as Record<string, Giornata>, versioni: {} as Record<string, number>, letture: [] as string[][], errore: false, conflitto: false, assenza: false, fine: null as string | null, filtri: [] as Array<[string, unknown]>, canEditOrders: true, solaLettura: false }));
vi.mock("@/hooks/useCruscottoProgrammazione",()=>({useCruscottoProgrammazione:()=>({data:{hr_visibile:true,persone:[{id:"mario",nome:"Mario",ore_previste:32,disponibilita_ore:8,capacita_ore:40,giorni:[{giorno:"2026-12-07",capacita:0,previste:0}]}]}})}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: stato.canEditOrders, solaLettura: stato.solaLettura }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => { const q = { select: () => q, eq: (k: string, v: unknown) => { stato.filtri.push([k, v]); return q; }, is: () => q, maybeSingle: async (): Promise<{ data: { id: string; company_id: string; work_end_date: string | null }; error: null }> => ({ data: { id: "c1", company_id: "azienda", work_end_date: stato.fine }, error: null }) }; return q; } } }));
vi.mock("@/hooks/useOperai", () => ({ oggiRoma: () => "2026-12-02" }));
vi.mock("@/hooks/useProgrammazioneGiornata", () => ({ useGiornatePreparate: (_c: string, giorni: string[]) => {
  stato.letture.push([...giorni]); return giorni.map(g => ({ giorno: g, giornata: stato.giornate[g] ?? null, versione: stato.versioni[g] ?? 0, caricamento: false, errore: stato.errore ? new Error("rete") : null }));
} }));
const i = (id: string, extra: Partial<Intervento> = {}): Intervento => ({ id, tipo: "commessa", orderId: "c1", codice: "C1", titolo: "Posa", indirizzo: null, faseId: null, inizio: "08:00", fine: "12:00", persone: ["mario"], capoId: null, mezzi: [], note: null, ...extra });
const p = (id: string): PersonaGiorno => ({ id, nome: id, cognome: "Demo", operaio: true, ruolo: "operaio", colore: null, mansione: null, squadraId: null, previstoOrderId: null, assenza: null });
const verifica = async (giornate: Giornata[]): Promise<AnteprimaGiornate> => ({
  versioni: Object.fromEntries(giornate.map(g => [g.giorno, (stato.versioni[g.giorno] ?? 0) + (stato.conflitto ? 1 : 0)])),
  precedenti: Object.fromEntries(giornate.map(g => [g.giorno, JSON.parse(JSON.stringify(stato.giornate[g.giorno] ?? { giorno: g.giorno, interventi: [] as Intervento[], parziale: true })) as Giornata])),
  problemi: stato.assenza && giornate.some(g => g.interventi.length) ? [{ giorno: giornate[0].giorno, tipo: "assenza", bloccante: true }] : [],
});
const crea = (comando?: ComandoPeriodo,modo?:"settimana"|"mese") => {
  const controllo = vi.fn(verifica), consuma = vi.fn();
  const salva = vi.fn(async (giornate: Giornata[], opzioni?: OpzioniSalvaGiornate) => {
    const versioni: Record<string, number> = {};
    for (const g of giornate) { stato.giornate[g.giorno] = g; versioni[g.giorno] = (opzioni?.versioni?.[g.giorno] ?? 0) + 1; stato.versioni[g.giorno] = versioni[g.giorno]; }
    return { versioni, giaApplicata: false };
  });
  render(<ProgrammazionePeriodo modo={modo} cambiaData={vi.fn()} companyId="azienda" giorno="2026-12-07" nelDatabase persone={[p("mario"), p("luca")]} squadraDellaPersona={new Map()} onApriGiorno={vi.fn()} onVerificaGiorni={controllo} onSalvaGiorni={salva} comando={comando} onComandoConsumato={consuma} />);
  return { controllo, salva, consuma };
};
beforeEach(() => {
  stato.giornate = { "2026-12-07": { giorno: "2026-12-07", interventi: [i("a")] }, "2026-12-08": { giorno: "2026-12-08", interventi: [i("preservata", { titolo: "Da conservare", persone: ["luca"] })] } };
  stato.versioni = { "2026-12-07": 2, "2026-12-08": 4 }; stato.letture = []; stato.errore = false; stato.conflitto = false; stato.assenza = false;
  stato.fine = null; stato.filtri = [];
  stato.canEditOrders = true; stato.solaLettura = false;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const seleziona = () => fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona Posa del 2026-12-07" }));
describe("periodo: letture limitate e selezione", () => {
  it("legge solo7giorni visibili, pagina avanti senza chiedere tutto il periodo", () => {
    crea(); expect(stato.letture[0]).toHaveLength(7); expect(stato.letture[0][0]).toBe("2026-12-07");
    fireEvent.click(screen.getByRole("button", { name: "Giorni successivi del periodo" }));
    expect(stato.letture.at(-1)).toHaveLength(7); expect(stato.letture.at(-1)?.[0]).toBe("2026-12-14");
    expect(stato.letture.every(g => g.length <= 7)).toBe(true);
  });
  it("rifiuta intervalli oltre62giorni senza ampliare le letture", () => {
    crea(); fireEvent.change(screen.getByLabelText("Periodo al"), { target: { value: "2027-03-01" } }); fireEvent.click(screen.getByRole("button", { name: "Mostra periodo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("62"); expect(stato.letture.every(g => g.length <= 7)).toBe(true);
  });
  it("disegna50attività per pagina e conserva selezioni quando cambia pagina", () => {
    stato.giornate["2026-12-07"].interventi = Array.from({ length: 60 }, (_, n) => i(`i${n}`, { titolo: `Attività ${n}` })); crea();
    expect(screen.getAllByRole("checkbox")).toHaveLength(51); fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona attività visibili" }));
    expect(screen.getByText(/50 attività selezionate/)).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Altre attività" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(12); expect(screen.getByText(/50 attività selezionate/)).toBeInTheDocument();
  });
  it("l'errore di una giornata non permette selezioni da dati obsoleti", () => {
    stato.errore = true; crea(); expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a leggere tutte le giornate"); expect(screen.queryByRole("checkbox", { name: "Seleziona attività visibili" })).not.toBeInTheDocument();
  });
  it.each(["sola_lettura", "esterno"])("l’accesso %s conserva lettura e navigazione ma non consente di preparare un comando", async ruolo => {
    stato.solaLettura = ruolo === "sola_lettura"; stato.canEditOrders = ruolo !== "esterno";
    const { controllo, salva } = crea({ id: `cmd-${ruolo}`, azione: "sposta", personaId: "mario", dal: "2026-12-07", al: "2026-12-07", destinazione: "2026-12-08" });
    await screen.findByRole("alert"); expect(screen.getByRole("checkbox", { name: "Seleziona attività visibili" })).toBeDisabled(); expect(screen.getByRole("button", { name: "Giorni successivi del periodo" })).toBeEnabled();
    expect(controllo).not.toHaveBeenCalled(); expect(salva).not.toHaveBeenCalled(); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
describe("periodo: operazioni con conferma e undo", () => {
  it("prima mostra la proposta e dopo conferma sposta solo la selezione conservando la destinazione", async () => {
    const { controllo, salva } = crea(); seleziona(); fireEvent.click(screen.getByRole("button", { name: "Prepara modifiche" }));
    await screen.findByRole("dialog"); expect(salva).not.toHaveBeenCalled(); expect(controllo).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Conferma operazione del periodo" })); await waitFor(() => expect(salva).toHaveBeenCalledOnce());
    const giornate = salva.mock.calls[0][0]; expect(giornate.find(g => g.giorno === "2026-12-07")?.interventi).toEqual([]);
    expect(giornate.find(g => g.giorno === "2026-12-08")?.interventi.map(x => x.titolo)).toEqual(["Da conservare", "Posa"]);
    expect(salva.mock.calls[0][1]?.versioni).toEqual({ "2026-12-07": 2, "2026-12-08": 4 });
  });
  it("l'annullamento usa le versioni risultanti e ripristina le attività precedenti", async () => {
    const { salva } = crea(); seleziona(); fireEvent.click(screen.getByRole("button", { name: "Prepara modifiche" })); await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Conferma operazione del periodo" })); fireEvent.click(await screen.findByRole("button", { name: "Annulla ultima operazione del periodo" }));
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(2)); expect(salva.mock.calls[1][1]?.versioni).toEqual({ "2026-12-07": 3, "2026-12-08": 5 });
    expect(stato.giornate["2026-12-07"].interventi[0].id).toBe("a"); expect(stato.giornate["2026-12-08"].interventi.map(x => x.id)).toEqual(["preservata"]);
  });
  it("il sostituto cambia soltanto la presenza operativa selezionata", async () => {
    const { salva } = crea(); seleziona(); fireEvent.change(screen.getByLabelText("Operazione sulle attività"), { target: { value: "sostituisci" } });
    fireEvent.change(screen.getByLabelText("Persona da sostituire"), { target: { value: "mario" } }); fireEvent.change(screen.getByLabelText("Persona sostitutiva"), { target: { value: "luca" } });
    fireEvent.click(screen.getByRole("button", { name: "Prepara modifiche" })); await screen.findByRole("dialog"); expect(salva).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Conferma operazione del periodo" }));
    await waitFor(() => expect(salva).toHaveBeenCalledOnce()); expect(salva.mock.calls[0][0][0].interventi[0].persone).toEqual(["luca"]);
  });
  it("un'assenza futura bloccante rimane nell'anteprima e non consente l'applicazione", async () => {
    const { salva } = crea(); stato.assenza = true; seleziona(); fireEvent.click(screen.getByRole("button", { name: "Prepara modifiche" })); await screen.findByRole("dialog");
    expect(screen.getByRole("button", { name: "Conferma operazione del periodo" })).toBeDisabled(); expect(salva).not.toHaveBeenCalled();
  });
  it("non sostituisce la selezione con una versione più recente letta durante il preflight", async () => {
    const { salva } = crea(); seleziona(); stato.conflitto = true; fireEvent.click(screen.getByRole("button", { name: "Prepara modifiche" }));
    await screen.findByRole("alert"); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(salva).not.toHaveBeenCalled();
  });
  it("i preset ricorrenti scelgono esplicitamente lunedì oppure lun–ven", () => {
    crea(); seleziona(); fireEvent.change(screen.getByLabelText("Operazione sulle attività"), { target: { value: "ripeti" } }); fireEvent.click(screen.getByRole("button", { name: "Ogni lunedì" }));
    expect(screen.getByLabelText("Lun")).toBeChecked(); expect(screen.getByLabelText("Mar")).not.toBeChecked(); expect(screen.getByLabelText("Sab")).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Dal lunedì al venerdì" })); expect(screen.getByLabelText("Ven")).toBeChecked(); expect(screen.getByLabelText("Dom")).not.toBeChecked();
  });
  it("il termine previsto proviene dal cantiere aziendale e non viene inventato quando manca", async () => {
    crea(); seleziona(); fireEvent.change(screen.getByLabelText("Operazione sulle attività"), { target: { value: "ripeti" } });
    fireEvent.click(screen.getByRole("button", { name: "Fino alla fine prevista del cantiere" })); await screen.findByRole("alert"); expect(screen.getByRole("alert")).toHaveTextContent("Scegli una data esplicita");
    stato.fine = "2026-12-31"; fireEvent.click(screen.getByRole("button", { name: "Fino alla fine prevista del cantiere" })); await waitFor(() => expect(screen.getByLabelText("Ripetizione fino al")).toHaveValue("2026-12-31"));
    expect(stato.filtri).toContainEqual(["company_id", "azienda"]); expect(stato.filtri).toContainEqual(["id", "c1"]);
  });
});
describe("comandi deterministici verso lo stesso flusso", () => {
  it("un comando prepara solo fonti esistenti e richiede sempre conferma", async () => {
    const { salva, consuma } = crea({ id: "cmd1", azione: "sposta", personaId: "mario", dal: "2026-12-07", al: "2026-12-07", destinazione: "2026-12-08" });
    await screen.findByRole("dialog"); expect(salva).not.toHaveBeenCalled(); expect(consuma).toHaveBeenCalledOnce(); fireEvent.click(screen.getByRole("button", { name: "Conferma operazione del periodo" }));
    await waitFor(() => expect(salva).toHaveBeenCalledOnce());
  });
  it("un comando senza attività compatibili non inventa un piano", async () => {
    const { salva, consuma } = crea({ id: "cmd2", azione: "sostituisci", personaId: "inesistente", sostitutoId: "luca", dal: "2026-12-07", al: "2026-12-07" });
    await screen.findByRole("alert"); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(salva).not.toHaveBeenCalled(); expect(consuma).toHaveBeenCalledOnce();
  });
  it("un comando ripeti utilizza la giornata corrente come fonte e i weekday del periodo come destinazioni", async () => {
    const { salva } = crea({ id: "cmd3", azione: "ripeti", personaId: "mario", dal: "2026-12-09", al: "2026-12-11", giorniSettimana: [3, 5] });
    await screen.findByRole("dialog"); expect(salva).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Conferma operazione del periodo" }));
    await waitFor(() => expect(salva).toHaveBeenCalledOnce()); expect(salva.mock.calls[0][0].map(g => g.giorno)).toEqual(["2026-12-09", "2026-12-11"]);
  });
});

describe("Calendario operativo",()=>{
 it("trasferisce Mario senza muovere gli altri operai o la scheda e permette di annullare",async()=>{
   stato.giornate["2026-12-07"].interventi[0].capoId="mario";
   const {salva}=crea(undefined,"settimana");
   expect(stato.letture[0]).toHaveLength(7);
   fireEvent.click(screen.getByLabelText("Posa 2026-12-07 08:00"));
   fireEvent.change(screen.getByLabelText("Cosa spostare"),{target:{value:"mario"}});
   fireEvent.click(screen.getByLabelText("Da conservare 2026-12-08 08:00"));
   await screen.findByRole("dialog");
   expect(salva).not.toHaveBeenCalled();
   fireEvent.click(screen.getByText("Conferma operazione del periodo"));
   await waitFor(()=>expect(salva).toHaveBeenCalledOnce());
   expect(stato.giornate["2026-12-07"].interventi[0]).toMatchObject({persone:[],capoId:null});
   expect(stato.giornate["2026-12-08"].interventi[0].persone).toEqual(["luca","mario"]);
   fireEvent.click(await screen.findByText("Annulla ultima operazione del periodo"));
   await waitFor(()=>expect(salva).toHaveBeenCalledTimes(2));
   expect(stato.giornate["2026-12-07"].interventi[0].capoId).toBe("mario");
 });
 it("copia senza cancellare la sorgente e blocca una data con assenza",async()=>{
  stato.assenza=true;
  const {salva}=crea(undefined,"settimana");
  fireEvent.click(screen.getByLabelText("Posa 2026-12-07 08:00"));
  fireEvent.click(screen.getByLabelText("Copia"));
  fireEvent.click(screen.getByRole("button",{name:"Mer 09"}));
  expect(await screen.findByText("Conferma operazione del periodo")).toBeDisabled();
  expect(salva).not.toHaveBeenCalled();
 });
 it("mese di dicembre e ricerca per operaio",()=>{
  crea(undefined,"mese");
  expect(stato.letture[0]).toHaveLength(31);
  fireEvent.change(screen.getByLabelText("Cerca nel calendario"),{target:{value:"mario"}});
  expect(screen.getByLabelText(/7 dic, 1 attività/)).toBeTruthy();
  expect(screen.getByLabelText(/^8 dic, 0 attività/)).toBeTruthy();
 });
 it("non espone comandi di modifica in sola lettura",()=>{
   stato.solaLettura=true;crea(undefined,"settimana");
   const job=screen.getByLabelText("Posa 2026-12-07 08:00");
   expect(job).toHaveAttribute("draggable","false");
   fireEvent.click(job);expect(screen.queryByLabelText("Cosa spostare")).toBeNull();
 });
});
it("mostra giorni indisponibili e residuo HR solo su richiesta",()=>{
 crea(undefined,"settimana");
 expect(screen.queryByText(/8 h residue/)).toBeNull();
 fireEvent.click(screen.getByText("Ore e disponibilità per persona"));
 fireEvent.change(screen.getByLabelText("Verifica disponibilità"),{target:{value:"mario"}});
 expect(screen.getByText(/8 h residue/)).toBeVisible();
 expect(screen.getByText(/Non disponibile/)).toBeVisible();
});
it("non cancella la sorgente se l'attività esiste già a destinazione",async()=>{
 stato.giornate["2026-12-08"].interventi=[i("altro")];
 const {salva}=crea(undefined,"settimana");
 fireEvent.click(screen.getByLabelText("Posa 2026-12-07 08:00"));
 fireEvent.click(screen.getByRole("button",{name:"Mar 08"}));
 expect(await screen.findByRole("alert")).toHaveTextContent("già questa attività");
 expect(salva).not.toHaveBeenCalled();
});
