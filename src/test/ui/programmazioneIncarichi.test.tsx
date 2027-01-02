import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useNavigate } from "react-router-dom";
import VistaCantieriAperti from "@/components/programmazione/VistaCantieriAperti";
import type { ComponentProps } from "react";
import type { ElencoCantieri, CantiereOperativo } from "@/lib/programmazione/assegnazioni";
const stato = vi.hoisted(() => ({ company: "demo", actor: "admin", modifica: true, errore: false, malformato: false, paginaFallita: false, attesa: null as Promise<void> | null, richieste: [] as { nome: string; args: Record<string, unknown> }[] }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.company }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: stato.actor }, effectiveCompany: { id: stato.company }, role: "admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrders: true, isLoading: false, loadError: null as Error | null, canEditOrders: stato.modifica, solaLettura: !stato.modifica }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (nome: string, args: Record<string, unknown>) => {
 const work = async (): Promise<{ data: unknown; error: { code?: string; message: string } | null }> => {
  stato.richieste.push({ nome, args });
  if (stato.errore) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
  if (nome === "programmazione_cantieri_elenco") {
    if (Number(args.p_offset) > 0 && stato.attesa) await stato.attesa;
    if (stato.malformato) return { data: { cantieri: [] }, error: null };
    if (stato.paginaFallita && Number(args.p_offset) > 0) return { data: null, error: { message: "Connessione interrotta" } };
    const filtri = args.p_filtri as Record<string, string>;
    const all = cantieri().filter(c => !filtri.ricerca || c.codice?.includes(filtri.ricerca));
    return { data: { ...elenco(all), cantieri: all.slice(Number(args.p_offset), Number(args.p_offset) + 50) }, error: null };
  }
  return { data: { versione: "versione-verificata", cantieri: (args.p_cantieri as string[]).length, persone: 1, squadre: 0, modifiche: 52, gia_presenti: 0, applicata: !args.p_anteprima, senza_account: 0 }, error: null };
 };
 let signal: AbortSignal | undefined;
 const builder = {
   setHeader: (name: string, value: string) => { expect(name).toBe("x-azienda-scheda"); expect(value).toBe(stato.company); return builder; },
   abortSignal: (value: AbortSignal) => { signal = value; return builder; },
   then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => { signal?.throwIfAborted(); return work().then(value => { signal?.throwIfAborted(); return value; }).then(resolve, reject); },
 };
 return builder;
} } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
function cantieri(): CantiereOperativo[] { return Array.from({ length: 52 }, (_, i): CantiereOperativo => ({ id: `c${i}`, codice: `C-${i}`, cliente: "Cliente " + i, descrizione: null, indirizzo: "Via Test", stato: "in_corso", aperta: true, avanzamento: 20, fine_prevista: null, prossima_attivita: null, ultimo_rapportino: null, incarichi: [] })); }
function elenco(c: CantiereOperativo[]): ElencoCantieri { return { cantieri: c, totale: c.length, indicatori: { aperti: 52, senza_personale: 52, senza_responsabile: 52, senza_programmazione: 52 }, persone: [{ id: "mario", nome: "Mario", cognome: "Rossi", user_id: "u1", attivo: true }, { id: "luca", nome: "Luca", cognome: "Verdi", user_id: null, attivo: true }], squadre: [{ id: "s", nome: "Squadra A", componenti: ["mario", "luca"] }], ruoli: [{ id: "responsabile", nome: "Responsabile" }, { id: "tecnico", nome: "Tecnico" }] }; }
const clients: QueryClient[] = [];
function Storia() { const n = useNavigate(); return <button onClick={() => n(-1)}>Indietro nei filtri</button>; }
function app(onProgramma = vi.fn(), extra: Partial<ComponentProps<typeof VistaCantieriAperti>> = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); clients.push(client); const tree = () => <QueryClientProvider client={client}><MemoryRouter><Storia /><VistaCantieriAperti onProgramma={onProgramma} {...extra} /></MemoryRouter></QueryClientProvider>; return { ...render(tree()), tree, onProgramma, client }; }
async function pronto() { await screen.findByText("Cliente 0"); }
async function scegliUno() { fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona C-0" })); fireEvent.click(screen.getByRole("button", { name: "Gestisci incarichi" })); fireEvent.click(screen.getByRole("checkbox", { name: "Mario Rossi" })); }
beforeEach(() => { stato.company = "demo"; stato.actor = "admin"; stato.modifica = true; stato.errore = false; stato.malformato = false; stato.paginaFallita = false; stato.attesa = null; stato.richieste.length = 0; });
afterEach(() => { cleanup(); for (const c of clients.splice(0)) c.clear(); });
it("seleziona tutti i52 risultati e conferma solo la versione dell’anteprima", async () => {
  app(); await pronto();
  fireEvent.click(screen.getByRole("button", { name: "Seleziona tutti i 52 risultati" })); await screen.findByText("52 selezionati");
  fireEvent.click(screen.getByRole("button", { name: "Gestisci incarichi" })); fireEvent.click(screen.getByRole("checkbox", { name: "Mario Rossi" }));
  fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" })); await screen.findByLabelText("Anteprima modifiche");
  let writes = stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione"); expect(writes).toHaveLength(1); expect(writes[0].args.p_anteprima).toBe(true); expect(writes[0].args.p_cantieri).toHaveLength(52);
  fireEvent.click(screen.getByRole("button", { name: "Conferma modifiche" })); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  writes = stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione"); expect(writes).toHaveLength(2); expect(writes[1].args).toMatchObject({ p_versione: "versione-verificata", p_anteprima: false });
});
it("una modifica dei dati rende inutilizzabile l’anteprima precedente", async () => {
  app(); await pronto(); await scegliUno(); fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" })); await screen.findByLabelText("Anteprima modifiche");
  Element.prototype.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole("combobox", { name: "Ruolo nel cantiere" }));
  fireEvent.click(screen.getByRole("option", { name: /tecnico/i }));
  expect(screen.getByRole("combobox", { name: "Ruolo nel cantiere" })).toHaveValue("tecnico");
  expect(screen.queryByRole("button", { name: "Conferma modifiche" })).toBeNull(); expect(screen.getByRole("button", { name: "Vedi anteprima" })).toBeVisible();
  expect(stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione" && !r.args.p_anteprima)).toHaveLength(0);
});
it("la programmazione giornaliera usa la bozza esistente e non crea incarichi", async () => {
  const { onProgramma } = app(); await pronto(); await scegliUno(); fireEvent.click(screen.getByRole("button", { name: "Programma una giornata" }));
  fireEvent.click(screen.getByRole("button", { name: /Prepara nella giornata/ })); expect(onProgramma).toHaveBeenCalledWith([expect.objectContaining({ id: "c0" })], ["mario"]);
  expect(stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione")).toHaveLength(0);
});
it("il cambio azienda chiude il pannello e cancella le selezioni", async () => {
  const { rerender, tree } = app(); await pronto(); await scegliUno(); expect(screen.getByRole("dialog")).toBeVisible();
  stato.company = "altra"; rerender(tree()); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByText("1 selezionati")).toBeNull();
});
it("la selezione completa interrotta non finge di aver selezionato tutto", async () => {
  app(); await pronto(); stato.paginaFallita = true; fireEvent.click(screen.getByRole("button", { name: "Seleziona tutti i 52 risultati" }));
  await waitFor(() => expect(stato.richieste.some(r => r.args.p_offset === 50)).toBe(true)); expect(screen.queryByText("52 selezionati")).toBeNull();
});
it("deselezionare durante il caricamento annulla anche la selezione di tutte le pagine", async () => {
  let libera: () => void = () => {};
  stato.attesa = new Promise<void>(resolve => { libera = resolve; });
  app(); await pronto(); fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona C-0" }));
  fireEvent.click(screen.getByRole("button", { name: "Seleziona tutti i 52 risultati" }));
  await waitFor(() => expect(stato.richieste.some(r => r.args.p_offset === 50)).toBe(true));
  fireEvent.click(screen.getByRole("button", { name: "Deseleziona" }));
  await act(async () => { libera(); });
  expect(screen.queryByText("52 selezionati")).toBeNull(); expect(screen.queryByText("1 selezionati")).toBeNull();
});
it("in sola lettura nessuna assegnazione è disponibile", async () => {
  stato.modifica = false; app(); await pronto(); expect(screen.getByRole("button", { name: "Assegna personale" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona C-0" })); expect(screen.getByRole("button", { name: "Gestisci incarichi" })).toBeDisabled();
});
it("Indietro ripristina i filtri dell’URL invece di riscriverli con lo stato precedente", async () => {
  app(); await pronto(); fireEvent.click(screen.getByText("Altri filtri", { exact: true }));
  fireEvent.change(screen.getByRole("combobox", { name: "Criticità cantieri" }), { target: { value: "senza_responsabile" } });
  await waitFor(() => expect(stato.richieste.some(r => (r.args.p_filtri as Record<string, string>)?.solo === "senza_responsabile")).toBe(true));
  fireEvent.change(screen.getByRole("combobox", { name: "Criticità cantieri" }), { target: { value: "senza_programmazione" } });
  fireEvent.click(screen.getByRole("button", { name: "Indietro nei filtri" }));
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Criticità cantieri" })).toHaveValue("senza_responsabile"));
});
it("servizio non aggiornato segnala il limite senza simulare un salvataggio", async () => {
  stato.errore = true; app(); await screen.findByRole("alert"); expect(screen.getByRole("alert")).toHaveTextContent("Nessuna modifica è stata eseguita");
  expect(screen.getByRole("button", { name: "Assegna personale" })).toBeDisabled();
});
it("una risposta incompleta del servizio diventa errore visibile e non una pagina rotta", async () => {
  stato.malformato = true; app(); expect(await screen.findByRole("alert")).toHaveTextContent("Elenco cantieri non valido");
  expect(screen.getByRole("button", { name: "Assegna personale" })).toBeDisabled();
});
it("un comando rapido prepara persone e ruolo ma richiede ancora l’anteprima", async () => {
  app(); await pronto(); fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona C-0" }));
  fireEvent.click(screen.getByText("Comando rapido", { exact: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Comando rapido cantieri" }), { target: { value: "Assegna Mario Rossi ai cantieri selezionati come responsabile" } });
  fireEvent.click(screen.getByRole("button", { name: "Prepara anteprima" })); await screen.findByRole("dialog");
  expect(screen.getByRole("checkbox", { name: "Mario Rossi" })).toBeChecked(); expect(screen.getByRole("button", { name: "Vedi anteprima" })).toBeVisible();
  expect(stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione")).toHaveLength(0);
});
it("il pannello può scegliere più cantieri anche senza preselezione nella tabella", async () => {
  app(); await pronto(); fireEvent.click(screen.getByRole("button", { name: "Assegna personale" }));
  const dialogo = screen.getByRole("dialog"); fireEvent.click(within(dialogo).getByRole("checkbox", { name: "Includi C-0" })); fireEvent.click(within(dialogo).getByRole("checkbox", { name: "Includi C-1" }));
  expect(within(dialogo).getByText("2 cantieri selezionati")).toBeVisible();
});

it("un comando senza ruolo richiede una scelta esplicita", async()=>{
 app();await pronto();fireEvent.click(screen.getByRole("checkbox",{name:"Seleziona C-0"}));fireEvent.click(screen.getByText("Comando rapido",{exact:true}));
 fireEvent.change(screen.getByRole("textbox",{name:"Comando rapido cantieri"}),{target:{value:"Assegna Mario Rossi ai cantieri selezionati"}});fireEvent.click(screen.getByRole("button",{name:"Prepara anteprima"}));await screen.findByRole("dialog");
 expect(screen.getByRole("combobox",{name:"Ruolo nel cantiere"})).toHaveValue("");fireEvent.click(screen.getByRole("button",{name:"Vedi anteprima"}));expect(stato.richieste.filter(r=>r.nome==="programmazione_incarichi_operazione")).toHaveLength(0);
});
it("un comando sulle attività passa al periodo senza mutazioni",async({ onTestFinished })=>{
 // Di domenica "domani" coincide con lunedì. Simuliamo un mercoledì a mezzogiorno.
 vi.useFakeTimers({ toFake: ["Date"] });
 onTestFinished(() => { vi.useRealTimers(); });
 vi.setSystemTime(new Date(2026, 11, 9, 12));
 const onComandoPeriodo=vi.fn();app(vi.fn(),{onComandoPeriodo});await pronto();fireEvent.click(screen.getByText("Comando rapido",{exact:true}));
 fireEvent.change(screen.getByRole("textbox",{name:"Comando rapido cantieri"}),{target:{value:"Sposta tutte le attività di domani di Mario a lunedì"}});fireEvent.click(screen.getByRole("button",{name:"Prepara anteprima"}));
 expect(onComandoPeriodo).toHaveBeenCalledWith(expect.objectContaining({tipo:"periodo",azione:"sposta",personaId:"mario"}));expect(stato.richieste.filter(r=>r.nome==="programmazione_incarichi_operazione")).toHaveLength(0);
});
it("le anomalie documentali aprono il riepilogo verificabile",async()=>{
 const onFiltroAnomalia=vi.fn();app(vi.fn(),{onFiltroAnomalia});await pronto();fireEvent.click(screen.getByText("Comando rapido",{exact:true}));fireEvent.change(screen.getByRole("textbox",{name:"Comando rapido cantieri"}),{target:{value:"Mostrami tutti i cantieri in attesa di materiali"}});fireEvent.click(screen.getByRole("button",{name:"Prepara anteprima"}));expect(onFiltroAnomalia).toHaveBeenCalledWith("materiali_mancanti");
});


it("il cambio attore nella stessa azienda elimina pannello, selezioni e anteprima", async () => {
  const { rerender, tree } = app(); await pronto(); await scegliUno();
  fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" })); await screen.findByLabelText("Anteprima modifiche");
  stato.actor = "altro-admin"; rerender(tree());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await pronto(); expect(screen.queryByText("1 selezionati")).toBeNull();
  expect(stato.richieste.filter(r => r.nome === "programmazione_incarichi_operazione" && !r.args.p_anteprima)).toHaveLength(0);
});
it("un cambio ai permessi azzera l'anteprima anche senza cambiare azienda", async () => {
  const { rerender, tree } = app(); await pronto(); await scegliUno();
  fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" })); await screen.findByLabelText("Anteprima modifiche");
  stato.modifica = false; rerender(tree());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await pronto(); expect(screen.queryByText("1 selezionati")).toBeNull();
  expect(screen.getByRole("button", { name: "Assegna personale" })).toBeDisabled();
});
it("mantiene ricerca e riepiloghi compatti davanti alle funzioni avanzate", async () => {
  app(); await pronto();
  expect(screen.getByRole("group", { name: "Situazione dei cantieri aperti" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Cerca cantieri" })).toBeVisible();
  expect(screen.getByText("Altri filtri", { exact: true }).closest("details")).not.toHaveAttribute("open");
  expect(screen.getByText("Comando rapido", { exact: true }).closest("details")).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("Altri filtri", { exact: true }));
  expect(screen.getByRole("combobox", { name: "Cantieri della persona" })).toBeVisible();
});


it("conserva la selezione attraverso le pagine senza mostrare il pannello nel caricamento", async () => {
 app(); await pronto(); fireEvent.click(screen.getByRole("checkbox",{name:"Seleziona C-0"}));
 fireEvent.click(screen.getByRole("button",{name:"Pagina successiva"}));
 await screen.findByRole("checkbox",{name:"Seleziona C-50"});
 fireEvent.click(screen.getByRole("checkbox",{name:"Seleziona C-50"}));
 expect(screen.getByText("2 selezionati")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Gestisci incarichi"}));
 expect(screen.getByRole("dialog")).toHaveTextContent("2 cantieri selezionati");
});


it("dopo errore e recupero non riapre selezioni e anteprime precedenti", async () => {
 const { client } = app(); await pronto(); await scegliUno();
 fireEvent.click(screen.getByRole("button", { name: "Vedi anteprima" })); await screen.findByLabelText("Anteprima modifiche");
 stato.errore = true;
 await act(async () => { await client.invalidateQueries({queryKey:["programmazione-incarichi"]}); });
 await screen.findByRole("alert"); expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.queryByText("1 selezionati")).toBeNull();
 stato.errore = false; fireEvent.click(screen.getByRole("button",{name:"Riprova"})); await pronto();
 expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.queryByText("1 selezionati")).toBeNull();
});
it("un'apertura richiesta dal vecchio attore non si ripete dopo cambio identità", async () => {
 const { rerender, tree } = app(vi.fn(), {apriAssegnazione:1}); await pronto(); await screen.findByRole("dialog");
 stato.actor = "nuovo-admin"; rerender(tree());
 await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull()); await pronto();
 expect(screen.queryByRole("dialog")).toBeNull();
});


it("un comando per indirizzo prepara una proposta senza riscrivere i filtri della tabella", async () => {
 app(); await pronto();
 fireEvent.change(screen.getByRole("textbox",{name:"Cerca cantieri"}), {target:{value:"C-0"}});
 await waitFor(()=>expect(stato.richieste.some(r=>(r.args.p_filtri as Record<string,string>)?.ricerca === "C-0")).toBe(true));
 fireEvent.click(screen.getByText("Comando rapido",{exact:true}));
 fireEvent.change(screen.getByRole("textbox",{name:"Comando rapido cantieri"}), {target:{value:"Assegna Mario Rossi ai cantieri di Via Test come responsabile"}});
 fireEvent.click(screen.getByRole("button",{name:"Prepara anteprima"}));
 const dialog = await screen.findByRole("dialog");
 expect(dialog).toHaveTextContent("52 cantieri selezionati");
 expect(screen.getByRole("checkbox",{name:"Mario Rossi"})).toBeChecked();
 expect(screen.getByLabelText("Cerca cantieri")).toHaveValue("C-0");
 expect(dialog).toHaveTextContent("Cantieri con indirizzo: via test");
 expect(stato.richieste.filter(r=>r.nome === "programmazione_incarichi_operazione")).toHaveLength(0);
});
