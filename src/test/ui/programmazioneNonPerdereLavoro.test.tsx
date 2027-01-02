/**
 * Programmazione: quello che si prepara non si perde (PRG-04, 09, 11, 12 — 24/12/2026).
 *
 * L'hook è quello vero. Sotto c'è un database finto che si può rompere un pezzo alla volta: una fonte che non
 * risponde, la rete che cade prima o dopo la scrittura, un collega che arriva in mezzo.
 */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Intervento } from "@/lib/programmazione/giornata";

type Riga = { versione: number; completa: boolean; stato: string; interventi: Intervento[] };
type Errore = { message: string; code?: string };
const finto = vi.hoisted(() => ({
  giorni: new Map<string, unknown>(),
  righe: {} as Record<string, unknown[]>,
  /** Tabella o funzione → l'errore che dà. */
  rotte: {} as Record<string, unknown>,
  /** La prossima scrittura arriva al database, ma la risposta si perde per strada. */
  perdiRisposta: false,
  chiamate: [] as { nome: string; args: Record<string, unknown> }[],
}));
const RETE: Errore = { message: "TypeError: Failed to fetch", code: "" };
const SERVER: Errore = { message: "Internal Server Error", code: "500" };
const PERMESSO: Errore = { message: "Non hai il permesso di modificare la programmazione.", code: "42501" };

vi.mock("@/contexts/AuthContext", () => {
  const auth = { user: { id: "admin" }, effectiveCompany: { id: "azienda" }, role: "company_admin" };
  return { useAuth: () => auth };
});
vi.mock("@/hooks/usePermissions", () => {
  const permessi = { canViewOrders: true, canEditOrders: true, isLoading: false, loadError: null as Error | null, solaLettura: false };
  return { usePermissions: () => permessi };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/integrations/supabase/client", () => {
  const rispondi = async (nome: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => {
    finto.chiamate.push({ nome, args });
    if (finto.rotte[nome]) return { data: null, error: finto.rotte[nome] };
    const giorno = String(args.p_giorno ?? "");
    const riga = finto.giorni.get(giorno) as Riga | undefined;
    if (nome === "programmazione_modalita") return { data: { attiva: false }, error: null };
    if (nome === "programmazione_leggi") return { data: { giorno, esiste: !!riga, versione: riga?.versione ?? 0, stato: riga?.stato ?? "bozza", completa: riga?.completa ?? true, interventi: riga?.interventi ?? [], utenti: {}, pubblicata_at: null, modificata_dopo: false }, error: null };
    if (nome === "programmazione_salva") {
      if (args.p_versione !== (riga?.versione ?? 0)) return { data: null, error: { code: "PT409", message: "La giornata è stata cambiata da un altro." } };
      const versione = (riga?.versione ?? 0) + 1;
      finto.giorni.set(giorno, { versione, completa: args.p_completa, stato: "bozza", interventi: JSON.parse(JSON.stringify(args.p_interventi)) });
      if (finto.perdiRisposta) { finto.perdiRisposta = false; return { data: null, error: { message: "TypeError: Failed to fetch", code: "" } }; }
      return { data: versione, error: null };
    }
    if (nome === "programmazione_pubblica") return { data: { accessi: 0, avvisati: 0, tolti: 0, senza_app: 0, persone: 0 }, error: null };
    return { data: finto.righe[nome] ?? [], error: null };
  };
  const costruttore = (esito: () => Promise<{ data: unknown; error: unknown }>) => {
    const b: Record<string, unknown> = new Proxy({}, {
      get: (_x, k) => k === "then" ? (ok: (x: unknown) => unknown, no: (x: unknown) => unknown) => esito().then(ok, no) : () => b,
    });
    return b;
  };
  return { supabase: {
    rpc: (nome: string, args: Record<string, unknown> = {}) => { const esito = rispondi(nome, args); return costruttore(() => esito); },
    from: (tabella: string) => costruttore(async () => finto.rotte[tabella] ? { data: null, error: finto.rotte[tabella] } : { data: finto.righe[tabella] ?? [], error: null }),
  } };
});

import { useBozzaGiornata } from "@/hooks/useProgrammazioneGiornata";
import { TurniLavorazione } from "@/components/orders/TurniLavorazione";
import { aggiungiUsciteMancanti } from "@/lib/programmazione/giornata";

const G = "2027-01-12";
const ALTRO = "2027-01-13";
const lavoro = (titolo: string): Intervento => ({ id: titolo, tipo: "altro", orderId: null, codice: null, titolo, indirizzo: null, faseId: null, inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null });
const CANTIERE = { id: "tigli", order_code: "C-1", description: "Via Tigli", status: "in_progress", client_name: "Rossi", work_start_date: "2027-01-01", work_end_date: "2027-01-31" };
const SOPRALLUOGO = { id: "sop-1", code: "S-1", address: "Via Olmi", address_number: "3", city: "Milano", latitude: null as number | null, longitude: null as number | null, scheduled_at: `${G}T09:00:00Z`, duration_minutes: 60, notes: null as string | null, order_id: null as string | null, technician_id: null as string | null, order: null as unknown, survey_assignees: [] as unknown[] };

const riga = (giorno: string) => finto.giorni.get(giorno) as Riga | undefined;
const chiamate = (nome: string) => finto.chiamate.filter((c) => c.nome === nome);
const salvataggi = () => chiamate("programmazione_salva");
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

async function apri(giorno = G) {
  const hook = renderHook(({ giorno: g }) => useBozzaGiornata(g), { initialProps: { giorno }, wrapper });
  await waitFor(() => expect(hook.result.current.giornata?.giorno).toBe(giorno));
  return hook;
}
type Hook = Awaited<ReturnType<typeof apri>>;
/** Una modifica qualunque, lasciata partire da sola dopo i 700 ms. */
const scrivi = (hook: Hook, titolo: string) => act(() => hook.result.current.cambia((g) => ({ ...g, interventi: [...g.interventi, lavoro(titolo)] })));
const finche = (hook: Hook, stato: string) => waitFor(() => expect(hook.result.current.salvataggio).toBe(stato), { timeout: 4000 });
const tornaLaRete = () => act(() => { window.dispatchEvent(new Event("online")); });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  finto.giorni.clear(); finto.righe = { orders: [CANTIERE] }; finto.rotte = {}; finto.perdiRisposta = false; finto.chiamate = [];
  // La lettura della giornata ritenta due volte da sé: qui senza le pause.
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1 }, mutations: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); });

describe("una fonte che non risponde si dice, e la giornata non passa per completa", () => {
  it("fonte ferma: avviso visibile e completa = falso", async () => {
    finto.rotte = { surveys: RETE };
    const hook = await apri();
    expect(hook.result.current.errore).toBeNull();
    expect(hook.result.current.fontiFerme).toEqual(["sopralluoghi"]);
    expect(hook.result.current.usciteNonLette).toBe(true);
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "salvato");
    await waitFor(() => expect(riga(G)).toMatchObject({ versione: 1, completa: false }));
    expect(hook.result.current.server?.completa).toBe(false);
  });

  it.each([
    ["surveys", "sopralluoghi"], ["tickets", "assistenze"], ["external_teams", "subappaltatori"], ["purchase_orders", "merce in arrivo"],
    ["order_campo_assignments", "capicantiere"], ["programmazione_persone_extra", "abilitazioni"], ["manodopera_persone", "elenco del personale"],
  ])("%s ferma: la pagina si apre lo stesso e nomina «%s»", async (fonte, nome) => {
    finto.rotte = { [fonte]: SERVER };
    const hook = await apri();
    await waitFor(() => expect(hook.result.current.fontiFerme).toEqual([nome]));
    expect(hook.result.current.errore).toBeNull();
    expect(hook.result.current.usciteNonLette).toBe(["surveys", "tickets"].includes(fonte));
  });

  it("una fonte che questa persona non può vedere non è ferma, e non lascia la giornata a metà", async () => {
    finto.rotte = { surveys: { message: "permission denied for table surveys", code: "42501" } };
    const hook = await apri();
    expect(hook.result.current.fontiFerme).toEqual([]);
    scrivi(hook, "Pulizia magazzino");
    await waitFor(() => expect(riga(G)).toMatchObject({ versione: 1, completa: true }), { timeout: 4000 });
  });

  it("una giornata già salvata intera resta intera", async () => {
    finto.giorni.set(G, { versione: 4, completa: true, stato: "bozza", interventi: [lavoro("Rasatura")] });
    finto.rotte = { surveys: RETE };
    const hook = await apri();
    scrivi(hook, "Pulizia magazzino");
    await waitFor(() => expect(riga(G)).toMatchObject({ versione: 5, completa: true }), { timeout: 4000 });
  });

  it("la fonte torna mentre si lavora: niente sparisce, e aggiungendo l'uscita la giornata è completa", async () => {
    finto.righe.surveys = [SOPRALLUOGO];
    finto.rotte = { surveys: RETE };
    const hook = await apri();
    scrivi(hook, "Pulizia magazzino");
    await waitFor(() => expect(riga(G)?.completa).toBe(false), { timeout: 4000 });
    finto.rotte = {};
    act(() => hook.result.current.riprovaLetture());
    await waitFor(() => expect(hook.result.current.fontiFerme).toEqual([]));
    expect(hook.result.current.uscite.map((u) => u.id)).toEqual(["sop-1"]);
    // Il lavoro fatto resta com'è: l'uscita si propone, non si infila da sola.
    expect(hook.result.current.giornata?.interventi.some((i) => i.fonteId === "sop-1")).toBe(false);
    expect(hook.result.current.modificata).toBe(true);
    act(() => hook.result.current.cambia((g) => aggiungiUsciteMancanti(g, hook.result.current.uscite)));
    await waitFor(() => expect(riga(G)).toMatchObject({ versione: 2, completa: true }), { timeout: 4000 });
    expect(riga(G)?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
    expect(riga(G)?.interventi.some((i) => i.fonteId === "sop-1")).toBe(true);
  });

  it("persone o cantieri mai arrivati: errore di rete, non di permesso; «Riprova» riapre la pagina", async () => {
    finto.rotte = { orders: RETE };
    const hook = renderHook(() => useBozzaGiornata(G), { wrapper });
    await waitFor(() => expect(hook.result.current.errore).toBeTruthy());
    expect(hook.result.current.errore).toMatchObject({ message: "TypeError: Failed to fetch" });
    finto.rotte = {};
    act(() => hook.result.current.riprovaLetture());
    await waitFor(() => expect(hook.result.current.errore).toBeNull());
    await waitFor(() => expect(hook.result.current.giornata?.interventi.map((i) => i.orderId)).toEqual(["tigli"]));
  });

  it("una rilettura che fallisce lascia a schermo quello che c'era, e lo dichiara", async () => {
    const hook = await apri();
    finto.rotte = { orders: RETE };
    await act(async () => { await client.refetchQueries({ queryKey: ["programmazione", "commesse"] }); });
    await waitFor(() => expect(hook.result.current.fontiFerme).toEqual(["cantieri"]));
    expect(hook.result.current.errore).toBeNull();
    expect(hook.result.current.giornata?.interventi.map((i) => i.orderId)).toEqual(["tigli"]);
  });
});

describe("la rete cade mentre si salva", () => {
  it("rete tornata: salvataggio riuscito senza toccare niente", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: RETE };
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    expect(hook.result.current.erroreSalvataggio).toMatchObject({ message: "TypeError: Failed to fetch" });
    expect(riga(G)).toBeUndefined();
    finto.rotte = {};
    tornaLaRete();
    await finche(hook, "salvato");
    expect(riga(G)).toMatchObject({ versione: 1, completa: true });
    expect(riga(G)?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
    expect(localStorage.getItem(`programmazione:azienda:${G}:in-attesa`)).toBeNull();
  });

  it("anche se il telefono non si accorge che la rete è tornata: riprova da solo ogni venti secondi", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: SERVER };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      scrivi(hook, "Pulizia magazzino");
      await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
      expect(hook.result.current.salvataggio).toBe("errore");
      const prima = salvataggi().length;
      await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
      expect(salvataggi().length).toBe(prima + 1);
      // Mentre ritenta non lampeggia «Salvo…»: finché non riesce resta scritto che non è salvata.
      expect(hook.result.current.salvataggio).toBe("errore");
      finto.rotte = {};
      await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
      expect(hook.result.current.salvataggio).toBe("salvato");
      expect(riga(G)?.versione).toBe(1);
      const dopo = salvataggi().length;
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(salvataggi().length).toBe(dopo);
    } finally { vi.useRealTimers(); }
  });

  it("«Riprova ora» manda subito la stessa giornata", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: RETE };
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    await act(async () => { await hook.result.current.riprova(); });
    expect(hook.result.current.salvataggio).toBe("errore");
    finto.rotte = {};
    await act(async () => { await hook.result.current.riprova(); });
    expect(hook.result.current.salvataggio).toBe("salvato");
    expect(riga(G)?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
  });

  it("la risposta si perde ma il database ha già scritto: nessun conflitto con sé stessi, una sola scrittura", async () => {
    const hook = await apri();
    finto.perdiRisposta = true;
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    expect(riga(G)?.versione).toBe(1);
    tornaLaRete();
    await finche(hook, "salvato");
    expect(riga(G)?.versione).toBe(1);
    expect(hook.result.current.server?.versione).toBe(1);
  });

  it("la risposta si perde e intanto si continua a scrivere: arriva l'ultima versione", async () => {
    const hook = await apri();
    finto.perdiRisposta = true;
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    scrivi(hook, "Ritiro porte");
    await finche(hook, "salvato");
    expect(riga(G)?.versione).toBe(2);
    expect(riga(G)?.interventi.map((i) => i.titolo)).toEqual(expect.arrayContaining(["Pulizia magazzino", "Ritiro porte"]));
  });

  it("un collega è passato in mezzo: conflitto vero, la sua giornata non si tocca e non si insiste", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: RETE };
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    finto.giorni.set(G, { versione: 1, completa: true, stato: "bozza", interventi: [lavoro("Del collega")] });
    finto.rotte = {};
    tornaLaRete();
    await finche(hook, "conflitto");
    expect(riga(G)?.interventi.map((i) => i.titolo)).toEqual(["Del collega"]);
    const prima = salvataggi().length;
    tornaLaRete();
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)); });
    expect(salvataggi().length).toBe(prima);
    expect(hook.result.current.giornata?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
  });

  it("un permesso che manca non si ritenta, e il messaggio è quello del server", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: PERMESSO };
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    const prima = salvataggi().length;
    tornaLaRete();
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)); });
    expect(salvataggi().length).toBe(prima);
    expect(hook.result.current.erroreSalvataggio).toMatchObject({ code: "42501" });
  });

  it("si cambia giorno prima che la rete torni: l'errore resta sul suo giorno e quel giorno si salva lo stesso", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: RETE };
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    hook.rerender({ giorno: ALTRO });
    await waitFor(() => expect(hook.result.current.giornata?.giorno).toBe(ALTRO));
    expect(hook.result.current.salvataggio).toBe("salvato");
    expect(hook.result.current.erroreSalvataggio).toBeNull();
    finto.rotte = {};
    tornaLaRete();
    await waitFor(() => expect(riga(G)?.versione).toBe(1));
    hook.rerender({ giorno: G });
    await finche(hook, "salvato");
    expect(hook.result.current.giornata?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
  });

  it("«Pubblica» dopo un salvataggio andato male ritenta da solo, senza dover toccare la giornata", async () => {
    const hook = await apri();
    finto.rotte = { programmazione_salva: RETE };
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    finto.rotte = {};
    await act(async () => { await hook.result.current.pubblica(); });
    expect(riga(G)?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
    expect(chiamate("programmazione_pubblica")).toHaveLength(1);
  });

  it("modifiche rimaste da una visita precedente: si vedono, e «Salva ora» le manda", async () => {
    const primo = await apri();
    finto.rotte = { programmazione_salva: RETE };
    scrivi(primo, "Pulizia magazzino");
    await finche(primo, "errore");
    primo.unmount(); client.clear();
    finto.rotte = {};
    const secondo = await apri();
    expect(secondo.result.current.giornata?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
    expect(secondo.result.current.salvataggio).toBe("errore");
    expect(secondo.result.current.erroreSalvataggio).toBeNull();
    await act(async () => { await secondo.result.current.riprova(); });
    expect(secondo.result.current.salvataggio).toBe("salvato");
    expect(riga(G)?.versione).toBe(1);
  });
});

describe("la giornata salvata non si riesce a leggere", () => {
  it("quello che si prepara parte lo stesso, e se il giorno era vuoto si salva", async () => {
    finto.rotte = { programmazione_leggi: SERVER };
    const hook = await apri();
    expect(hook.result.current.erroreServer).toBeTruthy();
    expect(hook.result.current.nelDatabase).toBe(false);
    finto.rotte = {};
    scrivi(hook, "Pulizia magazzino");
    await waitFor(() => expect(riga(G)?.versione).toBe(1), { timeout: 4000 });
    await waitFor(() => expect(hook.result.current.erroreServer).toBeNull());
    expect(hook.result.current.salvataggio).toBe("salvato");
  });

  it("se il giorno era già preparato non lo si sovrascrive: si sceglie", async () => {
    finto.giorni.set(G, { versione: 3, completa: true, stato: "bozza", interventi: [lavoro("Già preparata")] });
    finto.rotte = { programmazione_leggi: SERVER };
    const hook = await apri();
    finto.rotte = {};
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "conflitto");
    expect(riga(G)).toMatchObject({ versione: 3 });
    expect(riga(G)?.interventi.map((i) => i.titolo)).toEqual(["Già preparata"]);
  });

  it("«Riprova» sulla lettura non butta le modifiche", async () => {
    finto.rotte = { programmazione_leggi: SERVER, programmazione_salva: SERVER };
    const hook = await apri();
    scrivi(hook, "Pulizia magazzino");
    await finche(hook, "errore");
    await act(async () => { await hook.result.current.rileggi(); });
    expect(hook.result.current.giornata?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
    finto.rotte = {};
    await act(async () => { await hook.result.current.rileggi(); });
    await waitFor(() => expect(hook.result.current.erroreServer).toBeNull());
    expect(hook.result.current.giornata?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
    tornaLaRete();
    await finche(hook, "salvato");
    expect(riga(G)?.interventi.map((i) => i.titolo)).toContain("Pulizia magazzino");
  });

  it("un altro giorno che non si legge è un errore, non la vecchia copia di questo browser", async () => {
    localStorage.setItem(`programmazione:azienda:${ALTRO}`, JSON.stringify({ giorno: ALTRO, interventi: [lavoro("Vecchia copia")] }));
    finto.giorni.set(ALTRO, { versione: 7, completa: true, stato: "bozza", interventi: [lavoro("Del server")] });
    const hook = await apri();
    expect(await hook.result.current.leggiGiorno(ALTRO)).toMatchObject({ versione: 7, interventi: [{ titolo: "Del server" }] });
    finto.rotte = { programmazione_leggi: RETE };
    await expect(hook.result.current.leggiGiorno(ALTRO)).rejects.toMatchObject({ message: "TypeError: Failed to fetch" });
  });
});

/** «Programma turni» nella scheda commessa scrive nella stessa giornata, con lo stesso salvataggio. */
describe("anche i turni messi dalla scheda commessa", () => {
  async function aggiungiTurno() {
    Element.prototype.scrollIntoView ??= vi.fn();
    finto.righe.manodopera_persone = [{ id: "marco", nome: "Marco", cognome: "Bianchi", operaio: true }];
    render(<TurniLavorazione orderId="tigli" faseId="posa" titolo="Posa" lavorativo={() => true} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /Programma turni/ }));
    fireEvent.change(screen.getByLabelText("Giorno del turno"), { target: { value: G } });
    fireEvent.click(await screen.findByRole("button", { name: "Continua con questa proposta" }));
    fireEvent.keyDown(screen.getByRole("combobox",{ name:"Operaio del turno" }), {key:"ArrowDown"});
    fireEvent.click(await screen.findByRole("option",{ name:/Marco Bianchi/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla bozza" }));
  }
  const turno = () => riga(G)?.interventi.find((i) => i.faseId === "posa");

  it("se una fonte è ferma il turno si salva, e la giornata resta da completare", async () => {
    finto.rotte = { surveys: RETE };
    await aggiungiTurno();
    await waitFor(() => expect(turno()).toMatchObject({ orderId: "tigli", persone: ["marco"], inizio: "08:00", fine: "12:00" }), { timeout: 4000 });
    expect(riga(G)).toMatchObject({ versione: 1, completa: false });
  });

  it("se cade la rete lo dice, e quando torna il turno arriva senza rifarlo", async () => {
    finto.rotte = { programmazione_salva: RETE };
    await aggiungiTurno();
    expect(await screen.findByText("Apri Programmazione per verificare la giornata prima di modificarla.", undefined, { timeout: 4000 })).toBeVisible();
    expect(riga(G)).toBeUndefined();
    finto.rotte = {};
    tornaLaRete();
    await waitFor(() => expect(turno()).toMatchObject({ persone: ["marco"] }), { timeout: 4000 });
    expect(await screen.findByText("Pubblica i turni da Programmazione.")).toBeVisible();
    expect(riga(G)).toMatchObject({ versione: 1, completa: true });
  });
});
