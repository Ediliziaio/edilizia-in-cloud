/**
 * Programmazione: si propongono solo i lavori ancora aperti, e si dice quanti ne restano fuori
 * (PRG-06, 16, 26 — 24/12/2026).
 *
 * L'hook è quello vero e sotto c'è un PostgREST in memoria che esegue i filtri: una commessa «Completata» sparisce
 * dalla proposta solo se la richiesta la esclude davvero, non perché la prova risponde un elenco già pulito.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => {
  const auth = { user: { id: "admin" }, effectiveCompany: { id: "azienda" }, role: "company_admin" };
  return { useAuth: () => auth };
});
vi.mock("@/hooks/usePermissions", () => {
  const permessi = { canViewOrders: true, canEditOrders: true, canViewCustomers: true, isLoading: false, loadError: null as Error | null, solaLettura: false };
  return { usePermissions: () => permessi };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/helpers/postgrestFinto")).postgrestFinto.client }));

import { postgrestFinto as db, type RigaFinta } from "@/test/helpers/postgrestFinto";
import { useBozzaGiornata, useCercaCommesse, useProposteGiorni, usePuntiCommesse } from "@/hooks/useProgrammazioneGiornata";
import { spostaGiorno } from "@/lib/programmazione/giornata";

const G = "2027-01-12";
/** Le fasi dell'azienda: l'ultima operativa e quelle di supporto chiudono il cantiere, come nella funzione `commessa_aperta`. */
const FASI = [
  { id: "da-iniziare", company_id: "azienda", name: "Da iniziare", position: 1, is_support_phase: false },
  { id: "in-corso", company_id: "azienda", name: "In corso", position: 2, is_support_phase: false },
  { id: "completata", company_id: "azienda", name: "Completata", position: 3, is_support_phase: false },
  { id: "assistenza", company_id: "azienda", name: "Assistenza", position: 4, is_support_phase: true },
  // Un'altra azienda: la sua ultima fase non c'entra.
  { id: "altra", company_id: "altra-azienda", name: "Consegnata", position: 99, is_support_phase: false },
];
const commessa = (id: string, x: RigaFinta = {}): RigaFinta => ({
  id, company_id: "azienda", deleted_at: null, order_code: `C-${id}`, status: "confermato", current_status_id: "in-corso", fulfillment_status: "not_started",
  client_name: `Cliente ${id}`, work_start_date: "2027-01-04", work_end_date: "2027-01-31", work_start_time: null, created_at: "2026-12-01T08:00:00Z", ...x,
});
const senzaFine = (id: string, dal: string, x: RigaFinta = {}) => commessa(id, { work_start_date: dal, work_end_date: null, ...x });
const persona = (id: string, previsto: string | null): RigaFinta => ({ profilo_id: id, nome: id, cognome: "Demo", colore_avatar: null, mansione: "Muratore", squadra_id: null, previsto_id: previsto, stato: "presente", assenza: null });
const ticket = (id: string, status: string): RigaFinta => ({ id, company_id: "azienda", subject: id, status, data_intervento_prevista: `${G}T08:00:00Z`, tipo: "ordinaria" });
const sopralluogo = (x: RigaFinta = {}): RigaFinta => ({ id: "sop-1", company_id: "azienda", deleted_at: null, code: "S-1", status: "scheduled", scheduled_at: `${G}T09:00:00Z`, city: "Milano", ...x });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const accoda = (id: string, n: number) => `${id}-${String(n).padStart(3, "0")}`;

async function apri(giorno = G) {
  const hook = renderHook(() => useBozzaGiornata(giorno), { wrapper });
  await waitFor(() => expect(hook.result.current.caricamento).toBe(false), { timeout: 5000 });
  return hook;
}
type Hook = Awaited<ReturnType<typeof apri>>;
const interventi = (hook: Hook) => hook.result.current.giornata?.interventi ?? [];
const proposte = (hook: Hook) => interventi(hook).filter((i) => i.tipo === "commessa").map((i) => i.orderId);

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  db.azzera();
  db.tabelle = { order_statuses: FASI, orders: [commessa("aperta")] };
  db.funzioni = {
    programmazione_modalita: { attiva: false },
    programmazione_leggi: (x: Record<string, unknown>): RigaFinta => ({ giorno: x.p_giorno, esiste: false, versione: 0, stato: "bozza", completa: true, interventi: [], utenti: {}, pubblicata_at: null, modificata_dopo: false }),
  };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1 }, mutations: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); });

describe("si propongono solo le commesse aperte (PRG-06)", () => {
  it("dopo «Completata» la commessa non è più proposta, nemmeno a chi ci era previsto", async () => {
    db.tabelle.orders = [commessa("aperta"), commessa("finita", { current_status_id: "completata" })];
    db.funzioni.manodopera_oggi = [persona("Luca", "aperta"), persona("Mario", "finita")];
    const hook = await apri();
    expect(proposte(hook)).toEqual(["aperta"]);
    expect(interventi(hook).flatMap((i) => i.persone)).toEqual(["Luca"]);
    // Chi era previsto là resta disponibile, non sparisce dall'elenco.
    expect(hook.result.current.persone.map((p) => p.id)).toEqual(["Luca", "Mario"]);
  });

  it.each<[string, RigaFinta]>([
    ["passata al dopo-vendita", { current_status_id: "assistenza" }],
    ["chiusa dal vecchio stato", { status: "chiuso" }],
    ["annullata", { status: "annullato" }],
    ["annullata dal gestionale inglese", { status: "cancelled" }],
    ["completata dal vecchio stato", { status: "completato" }],
    ["evasa, in un'azienda che non usa le fasi", { current_status_id: null, fulfillment_status: "completed" }],
  ])("%s: non è proposta", async (_nome, x) => {
    db.tabelle.orders = [commessa("aperta"), commessa("finita", x)];
    db.funzioni.manodopera_oggi = [persona("Mario", "finita")];
    const hook = await apri();
    expect(proposte(hook)).toEqual(["aperta"]);
    expect(interventi(hook).flatMap((i) => i.persone)).toEqual([]);
  });

  it.each<[string, RigaFinta]>([
    ["con lo stato mai scritto", { status: null }],
    ["in corso ma già consegnata al cliente: decide la fase", { fulfillment_status: "completed" }],
    ["nata da un'automazione, con il vecchio stato «bozza»", { status: "bozza" }],
  ])("%s: resta proposta", async (_nome, x) => {
    db.tabelle.orders = [commessa("lavoro", x)];
    expect(proposte(await apri())).toEqual(["lavoro"]);
  });

  it("le fasi non si leggono: i cantieri risultano fermi, e non si propone per sbaglio un lavoro finito", async () => {
    db.tabelle.orders = [commessa("aperta"), commessa("finita", { current_status_id: "completata" })];
    db.rotte.order_statuses = "rete";
    const hook = await apri();
    expect(hook.result.current.fontiFerme).toEqual(["cantieri"]);
    expect(hook.result.current.errore).not.toBeNull();
    // Tornate le fasi, la pagina si riprende da sé.
    db.rotte = {};
    act(() => hook.result.current.riprovaLetture());
    await waitFor(() => expect(hook.result.current.errore).toBeNull());
    expect(proposte(hook)).toEqual(["aperta"]);
  });

  it("chi non può leggere le fasi lavora con il vecchio stato, come prima", async () => {
    db.tabelle.orders = [commessa("aperta"), commessa("finita", { status: "completato" })];
    db.rotte.order_statuses = { status: 403, code: "42501", message: "permission denied for table order_statuses" };
    const hook = await apri();
    expect(hook.result.current.errore).toBeNull();
    expect(proposte(hook)).toEqual(["aperta"]);
  });

  it("le assistenze annullate, rifiutate o già eseguite non si propongono", async () => {
    db.tabelle.tickets = ["aperto", "programmato", "da_riprogrammare", "annullato", "preventivo_rifiutato", "risolto", "chiuso", "da_fatturare"].map((x) => ticket(x, x));
    const hook = await apri();
    expect(hook.result.current.uscite.map((u) => u.titolo).sort()).toEqual(["aperto", "da_riprogrammare", "programmato"]);
  });
});

describe("i cantieri che non comparivano (PRG-16)", () => {
  it("iniziato due giorni fa e senza data di fine: è proposto finché è aperto", async () => {
    db.tabelle.orders = [senzaFine("lungo", spostaGiorno(G, -2)), senzaFine("oggi", G), senzaFine("domani", spostaGiorno(G, 1)), senzaFine("finito", spostaGiorno(G, -2), { current_status_id: "completata" })];
    const hook = await apri();
    expect(proposte(hook).sort()).toEqual(["lungo", "oggi"]);
    expect(hook.result.current.cantieriFuori).toBeNull();
  });

  // Fino a 300 righe si sa già dalla lettura chi resta fuori; oltre lo si va a contare.
  it.each([[236, 35, false], [340, 139, true]])("%i cantieri: 200 nella giornata più quello con una persona, e la pagina sa che ne mancano %i", async (tanti, fuori, contati) => {
    db.tabelle.orders = [
      ...Array.from({ length: tanti }, (_, n) => commessa(accoda("cal", n))),
      ...Array.from({ length: 9 }, (_, n) => commessa(accoda("fin", n), { current_status_id: "completata", work_end_date: G })),
    ];
    // Quello con una persona prevista non manca mai, nemmeno se sta oltre i 200.
    const ultimo = accoda("cal", tanti - 1);
    db.funzioni.manodopera_oggi = [persona("Luca", ultimo)];
    const hook = await apri();
    expect(proposte(hook)).toHaveLength(201);
    expect(proposte(hook)).toContain(ultimo);
    expect(hook.result.current.cantieriFuori).toEqual({ quanti: fuori });
    expect(db.lette("orders").some((r) => r.metodo === "HEAD")).toBe(contati);
  });

  it("esattamente 200: nessuno manca, e per saperlo basta una lettura", async () => {
    db.tabelle.orders = Array.from({ length: 200 }, (_, n) => commessa(accoda("cal", n)));
    const hook = await apri();
    expect(proposte(hook)).toHaveLength(200);
    expect(hook.result.current.cantieriFuori).toBeNull();
    expect(db.lette("orders")).toHaveLength(1);
  });

  it("oltre il tetto restano dentro quelli che finiscono prima, in ordine di orario", async () => {
    db.tabelle.orders = [
      ...Array.from({ length: 200 }, (_, n) => commessa(accoda("lungo", n), { work_end_date: "2027-06-30" })),
      commessa("scade-oggi", { work_end_date: G, work_start_time: "14:00:00" }), commessa("scade-domani", { work_end_date: spostaGiorno(G, 1), work_start_time: "07:30:00" }),
    ];
    const hook = await apri();
    expect(proposte(hook).slice(0, 2)).toEqual(["scade-domani", "scade-oggi"]);
    expect(hook.result.current.cantieriFuori).toEqual({ quanti: 2 });
  });

  it("tanti cantieri senza fine: i venti iniziati per ultimi, quelli con persone sempre, e gli altri si contano", async () => {
    db.tabelle.orders = [commessa("aperta"), ...Array.from({ length: 26 }, (_, n) => senzaFine(accoda("sf", n), spostaGiorno("2026-11-01", n)))];
    db.funzioni.manodopera_oggi = [persona("Luca", "sf-000")];
    const hook = await apri();
    const viste = proposte(hook);
    // In testa quello con le date, poi chi ha già qualcuno, poi i venti più recenti.
    expect(viste).toEqual(["aperta", "sf-000", ...Array.from({ length: 20 }, (_, n) => accoda("sf", 25 - n))]);
    expect(hook.result.current.cantieriFuori).toEqual({ quanti: 5 });
  });

  it("il conteggio non riesce: si dice lo stesso che ne mancano, senza inventare quanti", async () => {
    db.tabelle.orders = Array.from({ length: 305 }, (_, n) => commessa(accoda("cal", n)));
    db.rotte.orders = (r) => r.metodo === "HEAD" ? { status: 500, code: "57014", message: "canceling statement due to statement timeout" } : null;
    const hook = await apri();
    expect(hook.result.current.errore).toBeNull();
    expect(proposte(hook)).toHaveLength(200);
    expect(hook.result.current.cantieriFuori).toEqual({ quanti: null });
  });
});

describe("chi non si propone perché è concluso si dice, non sparisce", () => {
  beforeEach(() => {
    db.tabelle.orders = [
      commessa("aperta"), commessa("finita", { current_status_id: "completata" }), commessa("annullata", { status: "annullato" }),
      // Fuori dal calendario, ma ci era previsto qualcuno.
      commessa("assegnata", { work_start_date: null, work_end_date: null, current_status_id: "completata" }),
      // Conclusi che quel giorno nessuno si aspetta: uno finito a dicembre e uno che una fine non l'ha mai avuta.
      commessa("vecchia", { work_end_date: "2026-12-20", work_start_date: "2026-12-01", current_status_id: "completata" }), senzaFine("mai-chiusa", "2026-03-01", { current_status_id: "completata" }),
    ];
    db.funzioni.manodopera_oggi = [persona("Mario", "assegnata")];
  });

  it("per nome: quelli ancora in calendario e quelli dove ci andava qualcuno", async () => {
    const hook = await apri();
    expect(proposte(hook)).toEqual(["aperta"]);
    expect([...hook.result.current.cantieriConclusi].sort()).toEqual(["Cliente annullata", "Cliente assegnata", "Cliente finita"]);
  });

  it("si dice finché si lavora sulla proposta, non su una giornata già preparata", async () => {
    const hook = await apri();
    act(() => hook.result.current.cambia((g) => ({ ...g, interventi: g.interventi.map((i) => ({ ...i, note: "Portare la scala" })) })));
    expect(hook.result.current.cantieriConclusi).toHaveLength(3);
    act(() => hook.result.current.annulla());
    expect(hook.result.current.cantieriConclusi).toHaveLength(3);
    hook.unmount();
    localStorage.clear(); client.clear();
    db.funzioni.programmazione_leggi = (x: Record<string, unknown>): RigaFinta => ({ giorno: x.p_giorno, esiste: true, versione: 3, stato: "bozza", completa: true, interventi: [], utenti: {}, pubblicata_at: null, modificata_dopo: false });
    const domani = await apri();
    expect(domani.result.current.cantieriConclusi).toEqual([]);
    // Chi riparte dalla proposta torna a lavorarci sopra.
    act(() => domani.result.current.ricominciaDallaProposta());
    expect(domani.result.current.cantieriConclusi).toHaveLength(3);
  });

  it("chi prepara a mano non riceve proposte, quindi nemmeno l'elenco di chi ne resta fuori", async () => {
    db.funzioni.programmazione_modalita = { attiva: true, origine: "manuale", vista: "lavagna", versione: 1, disponibile: true, ai: false, admin: true };
    const hook = await apri();
    await waitFor(() => expect(hook.result.current.config?.origine).toBe("manuale"));
    expect(interventi(hook)).toEqual([]);
    expect(hook.result.current.cantieriConclusi).toEqual([]);
    expect(hook.result.current.cantieriFuori).toBeNull();
  });
});

describe("il contatore dei giorni dice quello che si trova aprendo il giorno", () => {
  it("stesso numero, giorno per giorno", async () => {
    db.tabelle = {
      order_statuses: FASI,
      orders: [
        commessa("aperta"), commessa("vuota", { status: null }), commessa("finita", { current_status_id: "completata" }),
        commessa("breve", { work_end_date: spostaGiorno(G, 1) }), senzaFine("lungo", spostaGiorno(G, -30)), senzaFine("dopo", spostaGiorno(G, 3)),
        // Incarico su una commessa senza date: aperta la prima, finita la seconda.
        commessa("incarico", { work_start_date: null, work_end_date: null }), commessa("incarico-finito", { work_start_date: null, work_end_date: null, current_status_id: "completata" }),
        ...Array.from({ length: 24 }, (_, n) => senzaFine(accoda("sf", n), spostaGiorno("2026-11-01", n))),
      ],
      order_campo_assignments: ["incarico", "incarico-finito", "finita"].map((order_id): RigaFinta => ({ order_id, company_id: "azienda", data_inizio: null, data_fine_prevista: null, is_capocantiere: false })),
      surveys: [sopralluogo()],
      tickets: [ticket("aperto", "aperto"), ticket("annullato", "annullato"), ticket("da_fatturare", "da_fatturare")],
    };
    db.funzioni.manodopera_oggi = [persona("Luca", "incarico"), persona("Mario", "incarico-finito"), persona("Anna", "finita")];
    const conta = renderHook(() => useProposteGiorni("azienda", G, spostaGiorno(G, 13)), { wrapper });
    await waitFor(() => expect(conta.result.current.data).toBeDefined());
    for (const giorno of [G, spostaGiorno(G, 2), spostaGiorno(G, 5)]) {
      const hook = await apri(giorno);
      expect([giorno, conta.result.current.data![giorno].n]).toEqual([giorno, interventi(hook).length]);
      expect([...conta.result.current.data![giorno].commesse].sort()).toEqual([...proposte(hook)].sort());
      hook.unmount();
    }
  });
});

describe("la ricerca e le commesse già in giornata", () => {
  beforeEach(() => { db.tabelle.orders = [commessa("aperta"), commessa("finita", { current_status_id: "completata" }), commessa("vuota", { status: null })]; });

  it.each([["", 1], ["Cliente", 1]])("«Aperti» (testo «%s») lascia fuori anche quelle finite per fase; «Tutti» le mostra e le segna", async (testo, _n) => {
    const aperti = renderHook(() => useCercaCommesse(testo, { stato: "aperti" }), { wrapper });
    await waitFor(() => expect(aperti.result.current.data).toBeDefined());
    expect(aperti.result.current.data!.map((c) => c.id).sort()).toEqual(["aperta", "vuota"]);
    const tutti = renderHook(() => useCercaCommesse(testo, { stato: "tutti" }), { wrapper });
    await waitFor(() => expect(tutti.result.current.data).toBeDefined());
    expect(tutti.result.current.data!.filter((c) => c.chiusa).map((c) => c.id)).toEqual(["finita"]);
    expect(tutti.result.current.data).toHaveLength(3);
  });

  it("una commessa già in giornata tiene le sue informazioni anche dopo la chiusura, e si sa che è chiusa", async () => {
    const hook = renderHook(() => usePuntiCommesse("azienda", ["finita", "aperta"]), { wrapper });
    await waitFor(() => expect(hook.result.current.data).toBeDefined());
    expect(hook.result.current.data!.get("finita")).toMatchObject({ codice: "C-finita", cliente: "Cliente finita", al: "2027-01-31", chiusa: true });
    expect(hook.result.current.data!.get("aperta")).toMatchObject({ chiusa: false });
  });
});

describe("il sopralluogo porta il nome del cliente (PRG-26)", () => {
  const titolo = async () => (await apri()).result.current.uscite.find((u) => u.tipo === "sopralluogo")?.titolo;
  beforeEach(() => {
    db.tabelle.marketing_contacts = [
      { id: "anna", company_id: "azienda", first_name: "Anna", last_name: "Verdi", company_name: null },
      { id: "impresa", company_id: "azienda", first_name: null, last_name: null, company_name: "Immobiliare Olmi" },
    ];
    db.tabelle.profiles = [{ id: "cliente", first_name: "Piero", last_name: "Neri", business_name: null }];
  });

  it.each<[string, RigaFinta, string]>([
    ["il contatto del CRM", { contact_id: "anna" }, "Anna Verdi"],
    ["l'impresa, se il contatto non ha un nome", { contact_id: "impresa" }, "Immobiliare Olmi"],
    ["il cliente già in anagrafica", { client_id: "cliente" }, "Piero Neri"],
    ["il cliente della commessa collegata", { order_id: "lavoro" }, "Piero Neri"],
    ["nessuno: resta il tipo di uscita", {}, "Sopralluogo"],
  ])("%s", async (_nome, x, atteso) => {
    db.tabelle.orders = [commessa("lavoro", { client_name: null, client_company: null, customer_id: "cliente" })];
    db.tabelle.surveys = [sopralluogo(x)];
    expect(await titolo()).toBe(atteso);
  });

  it("i contatti non si leggono: il sopralluogo resta in giornata col titolo di sempre", async () => {
    db.tabelle.surveys = [sopralluogo({ contact_id: "anna" })];
    db.rotte.marketing_contacts = { status: 403, code: "42501", message: "permission denied" };
    const hook = await apri();
    expect(hook.result.current.uscite.map((u) => u.titolo)).toEqual(["Sopralluogo"]);
    expect(hook.result.current.fontiFerme).toEqual([]);
  });
});
