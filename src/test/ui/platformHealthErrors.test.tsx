import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const tabelle = vi.hoisted(() => ({ righe: {} as Record<string, unknown[]>, errori: {} as Record<string, Error>, erroreVecchi: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from: (tabella: string) => {
  let righe = (tabelle.righe[tabella] ?? []) as Array<Record<string, unknown>>;
  let pagina: [number, number] | null = null;
  let tetto = 1000;
  let indietro = false;
  const catena: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => {
    const error = tabelle.errori[tabella] ?? (indietro && tabelle.erroreVecchi ? new Error("lettura vecchia") : null);
    // Come PostgREST: mai più di mille righe per risposta, il conteggio resta quello vero.
    const data = error ? null : pagina ? righe.slice(pagina[0], Math.min(pagina[1] + 1, pagina[0] + 1000)) : righe.slice(0, tetto);
    return Promise.resolve({ data, error, count: righe.length }).then(ok);
  } };
  for (const passo of ["select", "order"]) catena[passo] = () => catena;
  catena.limit = (n: number) => { tetto = Math.min(n, 1000); return catena; };
  const filtra = (campo: string, tiene: (v: unknown) => boolean) => { righe = righe.filter((r) => !(campo in r) || tiene(r[campo])); return catena; };
  const istante = (v: unknown) => Date.parse(String(v));
  catena.gte = (campo: string, valore: string) => filtra(campo, (v) => istante(v) >= istante(valore));
  catena.lte = (campo: string, valore: string) => filtra(campo, (v) => istante(v) <= istante(valore));
  catena.gt = (campo: string, valore: string) => filtra(campo, (v) => istante(v) > istante(valore));
  catena.is = (campo: string, valore: unknown) => campo === "chiuso_il" ? catena : filtra(campo, (v) => v === valore);
  catena.not = (campo: string, _come: string, modello: string) => filtra(campo, (v) => v != null && !String(v).toLowerCase().includes(modello.replaceAll("%", "")));
  catena.eq = (campo: string, valore: unknown) => filtra(campo, (v) => v === valore);
  catena.in = (campo: string, valori: unknown[]) => filtra(campo, (v) => valori.includes(v));
  catena.neq = (campo: string, valore: unknown) => filtra(campo, (v) => v !== valore);
  catena.lt = (campo: string, valore: string) => { indietro = true; return filtra(campo, (v) => istante(v) < istante(valore)); };
  catena.range = (da: number, a: number) => { pagina = [da, a]; return catena; };
  return catena;
} } }));
const permesso = vi.hoisted(() => ({ super_admin: false }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_view_platform_stats: true, ...permesso } }) }));
vi.mock("@/components/admin/RenderAiChiavi", () => ({ RenderAiChiavi: (): null => null }));
import PlatformHealthPage, { ErroriRecenti } from "@/pages/admin/PlatformHealthPage";
afterEach(() => { permesso.super_admin = false; cleanup(); rpc.mockReset(); tabelle.righe = {}; tabelle.errori = {}; tabelle.erroreVecchi = false; });
function open() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
    <ErroriRecenti />
  </QueryClientProvider>);
}
describe("Registro salute raggruppato", () => {
  it("mostra conteggio e causa dei blocchi senza confonderli con un guasto tecnico", async () => {
    const base = { avvenuto_il: new Date().toISOString(), primo_evento: new Date().toISOString(), azienda_nome: null as string | null, gravita: "avviso", origine: "cron", componente: "chiamata pianificata" };
    rpc.mockResolvedValue({ data: [
      { ...base, id: "credito", categoria: "azione_richiesta", numero_eventi: 1919, messaggio: "Crediti AI esauriti", codice: 402 },
      { ...base, id: "guasto", categoria: "errore_tecnico", numero_eventi: 3, messaggio: "Servizio non disponibile", codice: 503 },
    ], error: null });
    open();
    expect(await screen.findByText("1919")).toBeInTheDocument();
    expect(screen.getByText("Azione richiesta")).toBeInTheDocument();
    expect(screen.getByText("Errore tecnico")).toBeInTheDocument();
    expect(screen.getByText("Servizio non disponibile")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("admin_errori_raggruppati", { p_ore: 48, p_limit: 100 });
  });
  it("un errore di lettura non diventa 'Nessun errore' e permette di riprovare", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error("DB non raggiungibile") })
      .mockResolvedValue({ data: [], error: null });
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a caricare le segnalazioni");
    expect(screen.queryByText(/Nessun errore registrato/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(screen.getByText(/Nessun errore registrato/)).toBeInTheDocument());
  });
  it("cerca per codice HTTP e limita l’elenco alla categoria scelta", async () => {
    const dataEvento = "2026-11-21T12:14:00Z";
    const base = { origine: "edge", avvenuto_il: dataEvento, primo_evento: dataEvento, azienda_nome: "Demo", gravita: "avviso", numero_eventi: 1 };
    rpc.mockResolvedValue({ data: [
      { ...base, id: "pagamento", componente: "render-ai", messaggio: "Credito terminato", codice: 402, categoria: "azione_richiesta" },
      { ...base, id: "tecnico", componente: "mail", messaggio: "Connessione interrotta", codice: 503, categoria: "errore_tecnico" },
    ], error: null });
    open();
    expect(await screen.findByText("Connessione interrotta")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Tipo di segnalazione" }), { target: { value: "azione_richiesta" } });
    fireEvent.change(screen.getByRole("searchbox", { name: /Cerca componente/ }), { target: { value: "HTTP 402" } });
    expect(screen.getByText("Credito terminato")).toBeInTheDocument();
    expect(screen.queryByText("Connessione interrotta")).not.toBeInTheDocument();
  });
});

describe("Salute piattaforma", () => {
  const now = "2026-11-21T13:00:00Z";
  const riga = { job: "job-regolare", attivo: true, schedule: "*/5 * * * *", ultima: "2026-11-21T12:55:00Z", esecuzioni: 30, falliti: 0, ultimo_esito: "succeeded", ultimo_errore: null as string | null };
  const salute = {
    riepilogo: {
      job_totali: 1, job_attivi: 1, job_con_errori: 0, job_singhiozzi: 0, errori_edge_24h: 0, funzioni_strumentate: 30, funzioni_totali_stimate: 100,
      disponibilita_24h_pct: 100, aziende_attive_24h: 4, trial_scaduti_da_gestire: 0, insoluti_aperti: 0, aziende_cancellate_in_attesa: 0, segreti_cron_in_chiaro: 0,
    },
    job: [riga], job_falliti: [] as unknown[], funzioni: [] as unknown[],
    battito: { stato: { ultimo_esito: "ok", ultimo_controllo: now, ultima_durata_ms: null as number | null, falliti_di_fila: 0, controlli_24h: 720, falliti_24h: 0 }, interruzioni: [] as unknown[] },
    calcolato_il: now,
  };
  const apri = (dati: object, indirizzo = "/admin/salute") => {
    rpc.mockImplementation((nome: string) => Promise.resolve({ data: nome === "admin_platform_health" ? dati : [], error: null }));
    return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter initialEntries={[indirizzo]}><PlatformHealthPage /></MemoryRouter>
    </QueryClientProvider>);
  };

  it("riserva Continuità al super admin anche con indirizzo diretto", async () => {
    apri(salute, "/admin/salute?tab=continuita");
    expect(await screen.findByRole("tab", { name: /Panoramica/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: /Continuità/ })).toBeNull();
    expect(screen.queryByText("Prova con A e B")).toBeNull();
  });

  it("isola i budget di esempio e ricalcola solo il consumo variabile", async () => {
    permesso.super_admin = true;
    apri(salute, "/admin/salute?tab=continuita");
    fireEvent.click(await screen.findByRole("button", {name:"Prova con A e B"}));
    expect(screen.getByText("B · OCR")).toBeVisible();
    expect(screen.getByText("Prezzo mancante")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox",{name:/Azienda/}),{target:{value:"A"}});
    expect(screen.queryByText("B · OCR")).toBeNull();
    expect(screen.getByText("Soglia 50% raggiunta")).toBeVisible();
    expect(screen.getByText("Soglia 80% raggiunta")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"3×"}));
    expect(screen.getAllByText("Soglia 100% raggiunta")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button",{name:"Svuota"}));
    expect(screen.queryByText("A · AI")).toBeNull();
    expect(rpc.mock.calls.filter(([name])=>name==="admin_platform_health")).toHaveLength(1);
  });

  it("chi non è super admin non apre le connessioni, nemmeno dall'indirizzo", async () => {
    apri(salute, "/admin/salute?tab=connessioni");
    expect(await screen.findByRole("tab", { name: /Panoramica/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Connessioni" })).toBeNull();
    expect(rpc).not.toHaveBeenCalledWith("admin_stato_connessioni");
  });

  it("mostra la sonda fallita e apre direttamente i lavori che falliscono", async () => {
    const guasto = { ...riga, job: "job-con-errori-ripetuti", falliti: 4, ultimo_errore: "Errore di prova" };
    apri({ ...salute, job: [guasto, riga], job_falliti: [{ ...guasto, guasto: true }],
      battito: { ...salute.battito, stato: { ...salute.battito.stato, ultimo_esito: "fallito", falliti_di_fila: 1 } } });
    expect(await screen.findByRole("heading", { name: "1 problema urgente, 1 da sistemare" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /L’app non risponde al controllo esterno/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vedi: Un lavoro automatico fallisce" }));
    expect(screen.getByRole("tab", { name: "Lavori automatici", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Stato dei lavori" })).toHaveValue("guasti");
    expect(screen.getByText("job-con-errori-ripetuti")).toBeInTheDocument();
    expect(screen.queryByText("job-regolare")).not.toBeInTheDocument();
  });

  it("dice che va tutto bene solo quando ha letto tutto", async () => {
    apri(salute);
    expect(await screen.findByRole("heading", { name: "Nessun problema da sistemare" })).toBeInTheDocument();
    cleanup();
    tabelle.errori.ai_allarmi = new Error("negato");
    apri(salute);
    expect(await screen.findByRole("heading", { name: "Controllo incompleto" })).toBeInTheDocument();
    expect(screen.getByText(/Non riesco a leggere: allarmi AI/)).toBeInTheDocument();
  });

  it("porta in evidenza il credito AI finito e le schermate bloccate", async () => {
    tabelle.righe.ai_allarmi = [{ provider: "openrouter", motivo: "credito_esaurito", aperto_il: now, ultima_vista: now, conteggio: 3, funzioni: { sonda: 3 } }];
    tabelle.righe.system_health_metrics = [{ id: "s", error_message: "TypeError: guasto", recorded_at: new Date(Date.now() - 3_600_000).toISOString(),
      metadata: { url: "https://app.test/azienda/ordini/0f8fad5b-d9cb-469f-a165-70867728950e" } }];
    apri(salute);
    expect(await screen.findByRole("heading", { name: /Credito OpenRouter esaurito/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Apri OpenRouter/ })).toHaveAttribute("href", "https://openrouter.ai/settings/credits");
    fireEvent.click(screen.getByRole("button", { name: "Vedi: Una schermata si è bloccata a un utente" }));
    expect(screen.getByRole("searchbox")).toHaveValue("/azienda/ordini/…");
    expect(screen.getByText("TypeError: guasto")).toBeInTheDocument();
  });
});

describe("Salute piattaforma: email", () => {
  // La finestra delle 48 ore è calcolata sull'ora vera: le righe di prova stanno a distanza da adesso.
  const fa = (ore: number) => new Date(Date.now() - ore * 3_600_000).toISOString();
  const now = fa(1);
  const salute = {
    riepilogo: { job_totali: 0, job_attivi: 0, job_con_errori: 0, funzioni_strumentate: 0, funzioni_totali_stimate: 0, errori_edge_24h: 0, disponibilita_24h_pct: 100,
      aziende_attive_24h: 0, trial_scaduti_da_gestire: 0, insoluti_aperti: 0, aziende_cancellate_in_attesa: 0, segreti_cron_in_chiaro: 0 },
    job: [] as unknown[], job_falliti: [] as unknown[], funzioni: [] as unknown[],
    battito: { stato: { ultimo_esito: "ok", ultimo_controllo: now, falliti_di_fila: 0, controlli_24h: 720, falliti_24h: 0 }, interruzioni: [] as unknown[] },
    calcolato_il: now,
  };
  const invio = (dati: object) => ({ status: "failed", provider: "elastic_email", stream: "marketing", sent_at: now, company_id: "a", recipient: "mario.rossi@example.it",
    error_message: '{"Error":"Your plan expired. Renew your account\'s plan to continue sending email.","MessageID":"plan_expired_for_campaign"}', ...dati });
  const apri = (indirizzo = "/admin/salute") => {
    rpc.mockImplementation((nome: string) => Promise.resolve({ data: nome === "admin_platform_health" ? salute : [], error: null }));
    return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter initialEntries={[indirizzo]}><PlatformHealthPage /></MemoryRouter>
    </QueryClientProvider>);
  };

  it("un piano scaduto è urgente, senza indirizzi in pagina, e «Vedi» apre la scheda", async () => {
    tabelle.righe.email_delivery_log = [invio({}), invio({ recipient: "anna@example.it" })];
    apri();
    expect(await screen.findByRole("heading", { name: /Le email di marketing con Elastic non partono/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Apri Elastic/ })).toHaveAttribute("href", "https://app.elasticemail.com/");
    expect(screen.getByRole("button", { name: /Email.*Non partono.*2 non partite/ })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("mario.rossi@");
    fireEvent.click(screen.getByRole("button", { name: "Vedi: Le email di marketing con Elastic non partono" }));
    expect(screen.getByRole("tab", { name: "Email", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /^Elastic Non partono 0 2 / })).toBeInTheDocument();
    expect(screen.queryByText(/Your plan expired/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dettagli: Piano scaduto" }));
    expect(screen.getByText(/Your plan expired/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Cause da mostrare" }), { target: { value: "normali" } });
    expect(screen.getByText("Nessuna causa corrisponde al filtro.")).toBeInTheDocument();
  });

  it("conta oltre le mille righe", async () => {
    tabelle.righe.email_delivery_log = [
      ...Array.from({ length: 1500 }, () => invio({ status: "sent", error_message: null })),
      ...Array.from({ length: 1200 }, (_, i) => invio({ recipient: i + "@example.it", sent_at: fa(2) })),
    ];
    apri("/admin/salute?tab=email");
    expect(await screen.findByRole("row", { name: /^Elastic .* 1500 1200 / })).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("se non riesce a leggere gli invii lo dice e non resta verde", async () => {
    tabelle.errori.email_delivery_log = new Error("negato");
    apri();
    expect(await screen.findByRole("heading", { name: "Controllo incompleto" })).toBeInTheDocument();
    expect(screen.getByText(/Non riesco a leggere: email/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Email.*Non verificato.*Non letta/ }));
    expect(await screen.findByText(/Non riesco a leggere gli invii email/)).toBeInTheDocument();
    expect(screen.queryByText(/Nessuna email inviata/)).not.toBeInTheDocument();
  });

  it("senza invii lo dice, e «Aggiorna» rilegge anche le email", async () => {
    apri("/admin/salute?tab=email");
    expect(await screen.findByText("Nessuna email inviata o tentata nelle ultime 48 ore.")).toBeInTheDocument();
    tabelle.righe.email_delivery_log = [invio({ status: "sent", error_message: null })];
    await waitFor(() => expect(screen.getByRole("button", { name: "Aggiorna" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Aggiorna" }));
    expect(await screen.findByRole("row", { name: /^Elastic Nessun blocco 1 0 / })).toBeInTheDocument();
  });

  it("un guasto più vecchio di 48 ore resta urgente anche se nessuno spedisce più", async () => {
    tabelle.righe.email_delivery_log = [invio({ status: "sent", error_message: null, sent_at: fa(240) }), invio({ sent_at: fa(120) })];
    apri();
    expect(await screen.findByRole("heading", { name: /Le email di marketing con Elastic non partono/ })).toBeInTheDocument();
    expect(screen.getByText(/Non risultano invii riusciti dal .*; nelle ultime 48 ore nessuno ha provato a spedire\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Email.*Non partono.*0 non partite in 48 ore/ }));
    expect(screen.getByRole("row", { name: /^Elastic Non partono 0 0 / })).toBeInTheDocument();
    expect(screen.getByText("Nessuna email inviata o tentata nelle ultime 48 ore.")).toBeInTheDocument();
    expect(screen.queryByText("Tutte le email sono partite.")).not.toBeInTheDocument();
  });

  it("un servizio lasciato senza errori, o fermo da oltre 30 giorni, non genera niente", async () => {
    tabelle.righe.email_delivery_log = [
      invio({ sent_at: fa(300) }), invio({ status: "sent", error_message: null, sent_at: fa(200) }),
      invio({ provider: "resend", sent_at: fa(31 * 24) }),
    ];
    apri();
    expect(await screen.findByRole("heading", { name: "Nessun problema da sistemare" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Email.*Nessun invio/ })).toBeInTheDocument();
  });

  it("se non riesce a guardare indietro non resta verde", async () => {
    tabelle.erroreVecchi = true;
    apri();
    expect(await screen.findByRole("heading", { name: "Controllo incompleto" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Email.*Non verificato.*Non letta/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("lo stato non è completo");
  });

  it("sotto i servizi elenca le persone senza email, con ricerca e filtro", async () => {
    tabelle.righe.email_delivery_log = [
      invio({ contatto: "c1", template_type: "automation_send", subject: "Novità" }),
      invio({ recipient: "luca@example.it", stream: "transactional", template_type: "invoice_send", subject: "Fattura 12" }),
    ];
    tabelle.righe.marketing_contacts = [{ id: "c1", first_name: "Mario", last_name: "Rossi", phone: "+39 333 000111", deleted_at: null }];
    tabelle.righe.companies = [{ id: "a", name: "Edil Uno" }];
    apri("/admin/salute?tab=email");
    expect(await screen.findByText("Mario Rossi")).toBeInTheDocument();
    expect(screen.getByText("2 persone · 2 email non arrivate")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+39 333 000111" })).toHaveAttribute("href", "tel:+39333000111");
    expect(screen.getByRole("columnheader", { name: "Appuntamento" })).toBeInTheDocument();
    // Si apre toccando la riga, ma non toccando il numero di telefono.
    fireEvent.click(screen.getByRole("link", { name: "+39 333 000111" }));
    expect(screen.queryByRole("link", { name: "Scrivi" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Mario Rossi"));
    expect(screen.getByRole("link", { name: "Scrivi" })).toHaveAttribute("href", "mailto:mario.rossi@example.it");
    expect(screen.getByRole("button", { name: "Dettagli: Mario Rossi" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(screen.getByRole("combobox", { name: "Tipo di email" }), { target: { value: "servizio" } });
    expect(screen.queryByText("Mario Rossi")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Cerca persona o azienda" }), { target: { value: "nessuno" } });
    expect(screen.getByText("Nessuna persona corrisponde alla ricerca.")).toBeInTheDocument();
  });

  it("se i nomi non si leggono lo dice, senza far credere che non manchi nessuno", async () => {
    tabelle.righe.email_delivery_log = [invio({})];
    tabelle.errori.companies = new Error("negato");
    apri("/admin/salute?tab=email");
    expect(await screen.findByText("Non riesco a leggere l’elenco delle persone.")).toBeInTheDocument();
    expect(screen.queryByText(/Nessuno è rimasto senza email/)).not.toBeInTheDocument();
  });
});

it.each([["segnalazioni","piattaforma"],["segnalazioni","schermate"],["email","email"]])(
  "Salute usa un solo osservatore per %s / %s e lo rilascia alla chiusura",
  async (tab, area) => {
    const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
    rpc.mockResolvedValue({data:[],error:null});
    const page = render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/admin/salute?tab="+tab]}><PlatformHealthPage /></MemoryRouter>
    </QueryClientProvider>);
    const query = client.getQueryCache().find({queryKey:["admin-errori-raggruppati",area]});
    expect(query?.getObserversCount()).toBe(1);
    page.unmount();
    expect(query?.getObserversCount()).toBe(0);
    client.clear();
  }
);
