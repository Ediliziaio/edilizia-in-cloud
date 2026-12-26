/**
 * Dominio email: pulsanti attivi solo per chi può davvero usarli (09/10/2026).
 *
 * Registrare, controllare e togliere un dominio lo può fare chi amministra l'azienda o chi ha «Email Marketing» e non è in
 * «sola lettura» (policy «Permesso email: dominio …» e funzione `manage-email-domain`). Per gli altri «Continua», «Controlla adesso»,
 * il cestino e «Aggiungi un altro dominio» sono spenti, con la riga che dice cosa serve. Mandare un'email di prova a sé non cambia
 * niente: resta per tutti.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, permessi, toast } = vi.hoisted(() => ({
  invoke: vi.fn(),
  permessi: { isAdmin: true, canViewMarketingEmail: true, solaLettura: false, isLoading: false },
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn(), info: vi.fn() },
}));
const actions = vi.hoisted(() => ({values:{} as Record<string,boolean>}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/contexts/ActionPermissionsContext", () => ({useActionPermissions:()=>({decide:(id:string,legacy:boolean)=>({allowed:actions.values[id]??legacy,reason:"legacy"})})}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    effectiveCompany: { id: "azienda-1" },
    user: { id: "utente-1", email: "titolare@rossi.it" },
  }),
}));

import SettingsEmailDomain from "@/pages/azienda/settings/SettingsEmailDomain";

const dominio = (): Record<string, unknown> => ({
  id: "dominio-1",
  domain: "rossi.it",
  from_email: "noreply",
  from_name: null,
  ee_domain_added: true,
  ee_spf_verified: true,
  ee_dkim_verified: false,
  ee_tracking_verified: false,
  sg_domain_id: null,
  sg_cname_1_host: null, sg_cname_1_value: null, sg_cname_1_valid: false,
  sg_cname_2_host: null, sg_cname_2_value: null, sg_cname_2_valid: false,
  sg_cname_3_host: null, sg_cname_3_value: null, sg_cname_3_valid: false,
  resend_domain_id: "re_1",
  resend_status: "pending",
  resend_region: "eu-west-1",
  is_verified: false,
  is_active: false,
  verified_at: null,
  dns_records: [
    { type: "TXT", host: "rossi.it", value: "v=spf1 include:spf.example.net ~all", provider: "elastic_email", purpose: "SPF marketing", verified: true },
    { type: "CNAME", host: "api._domainkey.rossi.it", value: "api.dkim.example.net", provider: "elastic_email", purpose: "DKIM marketing", verified: false },
  ],
});

function mostra(domini: unknown[], letturaFallita = false) {
  invoke.mockImplementation(async (nome: string, args: { body: { action: string } }) => {
    if (nome === "manage-email-domain" && args.body.action === "get_status") {
      if (letturaFallita) return { data: null, error: { message: "non-2xx", context: { json: async () => ({error:"Accesso al dominio non consentito"}) } } };
      return { data: { success: true, domains: domini, mittenti: {} }, error: null as unknown };
    }
    return { data: { success: true }, error: null as unknown };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/azienda/impostazioni/dominio-email"]}>
        <SettingsEmailDomain />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const SOLO_LETTURA = /Stai solo consultando: per registrare o cambiare il dominio serve il permesso «Email Marketing»/;

beforeEach(() => {
  actions.values={};
  Object.assign(permessi, { isAdmin: true, canViewMarketingEmail: true, solaLettura: false, isLoading: false });
  Object.values(toast).forEach((f) => f.mockReset());
});

afterEach(() => {
  cleanup();
  invoke.mockReset();
});

describe("senza nessun dominio", () => {
  it("il grant DNS apre il comando mirato senza marketing",async()=>{
    Object.assign(permessi,{isAdmin:false,canViewMarketingEmail:false});
    actions.values["email_caselle.5"]=true;
    mostra([]);
    expect(await screen.findByLabelText("Il tuo dominio")).not.toBeDisabled();
    expect(permessi.canViewMarketingEmail).toBe(false);
  });
  it("un errore di lettura non mostra il modulo per un dominio inesistente", async () => {
    mostra([],true);
    expect(await screen.findByText("Dominio email non caricato")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Accesso al dominio non consentito");
    expect(screen.getByRole("button",{name:"Riprova"})).toBeTruthy();
    expect(screen.queryByLabelText("Il tuo dominio")).toBeNull();
    expect(screen.queryByText("Le email funzionano già.")).toBeNull();
  });
  it("chi amministra può registrarlo", async () => {
    mostra([]);
    const campo = await screen.findByLabelText("Il tuo dominio");
    expect((campo as HTMLInputElement).disabled).toBe(false);
    fireEvent.change(campo, { target: { value: "rossi.it" } });
    expect((screen.getByRole("button", { name: "Continua" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(SOLO_LETTURA)).toBeNull();
  });

  it("chi può solo consultare non lo registra: campo e pulsante spenti, e dice cosa serve", async () => {
    Object.assign(permessi, { isAdmin: false, solaLettura: true });
    mostra([]);
    const campo = (await screen.findByLabelText("Il tuo dominio")) as HTMLInputElement;
    expect(campo.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Continua" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(SOLO_LETTURA)).toBeTruthy();
    // La prova a sé non cambia niente: resta attiva.
    expect((screen.getByRole("button", { name: /Invia una prova/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("chi ha «Email Marketing» e non è in sola lettura può registrarlo anche senza essere amministratore", async () => {
    Object.assign(permessi, { isAdmin: false, canViewMarketingEmail: true, solaLettura: false });
    mostra([]);
    expect(((await screen.findByLabelText("Il tuo dominio")) as HTMLInputElement).disabled).toBe(false);
  });

  it("mentre i permessi si caricano non li dà per buoni", async () => {
    Object.assign(permessi, { isAdmin: true, isLoading: true });
    mostra([]);
    expect(((await screen.findByLabelText("Il tuo dominio")) as HTMLInputElement).disabled).toBe(true);
  });
});

describe("con un dominio registrato", () => {
  it("chi può solo consultare non verifica, non toglie e non aggiunge altri domini", async () => {
    Object.assign(permessi, { isAdmin: false, solaLettura: true });
    mostra([dominio()]);
    expect(await screen.findByText(SOLO_LETTURA)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Controlla adesso" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Rimuovi il dominio rossi.it" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Aggiungi un altro dominio/ }) as HTMLButtonElement).disabled).toBe(true);
    // Copiare le righe resta possibile.
    expect((screen.getByRole("button", { name: /^Copia il valore: Firma/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("chi amministra ha tutti i pulsanti attivi", async () => {
    mostra([dominio()]);
    await screen.findByRole("button", { name: "Controlla adesso" });
    expect((screen.getByRole("button", { name: "Controlla adesso" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Rimuovi il dominio rossi.it" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: /Aggiungi un altro dominio/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(SOLO_LETTURA)).toBeNull();
  });

  it("se la rimozione fallisce mostra il motivo vero, non «non-2xx status code»", async () => {
    mostra([dominio()]);
    fireEvent.click(await screen.findByRole("button", { name: "Rimuovi il dominio rossi.it" }));
    invoke.mockImplementation(async (_nome: string, args: { body: { action: string } }) =>
      args.body.action === "remove_domain"
        ? {
            data: null as unknown,
            error: {
              message: "Edge Function returned a non-2xx status code",
              context: { json: async () => ({ error: "Non autorizzato" }) },
            },
          }
        : { data: { success: true, domains: [dominio()], mittenti: {} }, error: null as unknown },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Rimuovi" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Non autorizzato"));
  });

  it("un doppio clic controlla una volta sola", async () => {
    mostra([dominio()]);
    const pulsante = await screen.findByRole("button", { name: "Controlla adesso" });
    pulsante.click();
    pulsante.click();
    await screen.findByText(/^Controllato: manca ancora qualcosa/);
    expect(invoke.mock.calls.filter((c) => c[1]?.body?.action === "verify_domain")).toHaveLength(1);
  });

  it("mentre controlla si può rimuovere: l'azione non si perde", async () => {
    mostra([dominio()]);
    const controlla = await screen.findByRole("button", { name: "Controlla adesso" });
    const risposta = { data: { success: true, domains: [dominio()], mittenti: {} }, error: null as unknown };
    invoke.mockImplementation((_nome: string, args: { body: { action: string } }) =>
      args.body.action === "verify_domain" ? new Promise(() => undefined) : Promise.resolve(risposta));
    fireEvent.click(controlla);
    fireEvent.click(screen.getByRole("button", { name: /^Rimuovi il dominio/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Rimuovi" }));
    await waitFor(() => expect(invoke.mock.calls.some((c) => c[1]?.body?.action === "remove_domain")).toBe(true));
  });

  it("dopo «Annulla» il cursore torna su «Aggiungi un altro dominio»", async () => {
    mostra([dominio()]);
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi un altro dominio" }));
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Aggiungi un altro dominio" }));
  });

  it("se il controllo fallisce il motivo si legge anche a dominio attivo", async () => {
    const attivo = { ...dominio(), ee_dkim_verified: true, is_active: true };
    mostra([attivo]);
    fireEvent.click(await screen.findByRole("button", { name: "Vedi le righe del dominio" }));
    invoke.mockImplementation(async (_nome: string, args: { body: { action: string } }) =>
      args.body.action === "verify_domain"
        ? { data: null as unknown, error: { message: "non-2xx", context: { json: async () => ({ error: "Troppi controlli: riprova fra un'ora" }) } } }
        : { data: { success: true, domains: [attivo], mittenti: {} }, error: null as unknown });
    fireEvent.click(screen.getByRole("button", { name: "Controlla adesso" }));
    expect(await screen.findByText("Troppi controlli: riprova fra un'ora")).toBeTruthy();
  });

  it("l'«ok» del server sull'SPF non diventa «la riga c'è»: vale per qualunque testo sul dominio", async () => {
    const [spf, dkim] = dominio().dns_records as Record<string, unknown>[];
    const diagnosi = { stato: "ok", messaggio: "" };
    mostra([{ ...dominio(), dns_records: [{ ...spf, verified: false, diagnosi }, { ...dkim, diagnosi }] }]);
    // Una sola, quella della firma: lì il server confronta il valore.
    expect(await screen.findAllByText(/^La riga c'è: premi/)).toHaveLength(1);
    expect(screen.getByText("«@» vuol dire il dominio stesso, rossi.it.")).toBeTruthy();
  });

  it("le righe DNS si copiano con un pulsante che ha un nome", async () => {
    mostra([dominio()]);
    await screen.findByRole("button", { name: "Controlla adesso" });
    // Quella già a posto è chiusa: si apre premendola.
    expect(screen.queryByRole("button", { name: "Copia il nome: Autorizzazione a spedire" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Autorizzazione a spedire.*A posto/ }));
    expect(screen.getByRole("button", { name: "Copia il nome: Autorizzazione a spedire" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copia il valore: Firma di sicurezza delle email" })).toBeTruthy();
  });
});

describe("parole di tutti i giorni", () => {
  it("senza dominio: niente emoji, «Continua», «transazionali» e «deliverability» non compaiono", async () => {
    mostra([]);
    await screen.findByText("Le email funzionano già.");
    const testo = document.body.textContent ?? "";
    expect(testo).not.toContain("✅");
    expect(testo).not.toMatch(/transazional|deliverability|branding/i);
    expect(screen.getByText("Usa il tuo dominio (facoltativo)")).toBeTruthy();
  });

  it("dopo la registrazione: contano solo le righe che servono, e cosa fare dopo sta in una frase", async () => {
    const righe = [
      ...(dominio().dns_records as unknown[]),
      { type: "CNAME", host: "tracking.rossi.it", value: "api.example.net", provider: "elastic_email", purpose: "Tracking aperture e click (opzionale)", verified: false },
    ];
    mostra([{ ...dominio(), dns_records: righe }]);
    await screen.findByRole("button", { name: "Controlla adesso" });
    expect(screen.getByText("1 di 2 righe a posto")).toBeTruthy();
    expect(screen.getByText("Copia queste righe nel sito dove hai comprato il dominio")).toBeTruthy();
    expect(screen.getByText(/Poi torna qui e premi «Controlla adesso»\. Per attivarsi possono servire da pochi minuti a 48 ore\./)).toBeTruthy();
    // La facoltativa resta chiusa; l'interruttore «Controlla da solo» non c'è più: rileggeva soltanto.
    expect(screen.queryByText("Conteggio di chi apre e clicca")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mostra anche le righe facoltative" }));
    expect(screen.getByText("Conteggio di chi apre e clicca")).toBeTruthy();
  });

  it("a dominio attivo le righe sono chiuse, e si riaprono", async () => {
    mostra([{ ...dominio(), ee_dkim_verified: true, is_active: true }]);
    await screen.findByText("Attivo");
    expect(screen.queryByRole("button", { name: "Controlla adesso" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Vedi le righe del dominio" }));
    expect(screen.getByRole("button", { name: "Controlla adesso" })).toBeTruthy();
  });

  it("il perché di una riga che non va è detto senza «record» e «registrar»", async () => {
    const [spf, dkim] = dominio().dns_records as Record<string, unknown>[];
    mostra([{ ...dominio(), dns_records: [spf, { ...dkim, diagnosi: { stato: "nome_doppio", messaggio: "il registrar ci aggiunge già il record" } }] }]);
    expect(await screen.findByText("Il dominio nel nome è scritto due volte. Nel pannello lascia solo «api._domainkey».")).toBeTruthy();
    expect(screen.getByText("Da correggere")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/registrar /);
  });
});

describe("il dominio che si scrive", () => {
  async function scrivi(valore: string) {
    const campo = await screen.findByLabelText("Il tuo dominio");
    fireEvent.change(campo, { target: { value: valore } });
    return campo as HTMLInputElement;
  }
  const inviati = () => invoke.mock.calls.filter((c) => c[1]?.body?.action === "add_domain").map((c) => c[1].body.domain);

  it("un indirizzo incollato intero diventa il dominio, e Invio basta", async () => {
    mostra([]);
    const campo = await scrivi("https://www.Rossi.it/contatti");
    expect(screen.getByText("no-reply@rossi.it")).toBeTruthy();
    fireEvent.submit(campo.closest("form")!);
    await waitFor(() => expect(inviati()).toEqual(["rossi.it"]));
  });

  it("gmail.com e un dominio già collegato si fermano prima, col motivo sotto il campo", async () => {
    mostra([dominio()]);
    fireEvent.click(await screen.findByRole("button", { name: /Aggiungi un altro dominio/ }));
    await scrivi("mario@gmail.com");
    expect(screen.getByRole("alert").textContent).toContain("gmail.com non è un dominio tuo");
    const campo = await scrivi("www.rossi.it");
    expect(screen.getByRole("alert").textContent).toContain("Questo dominio c'è già.");
    fireEvent.submit(campo.closest("form")!);
    expect(inviati()).toEqual([]);
  });

  it("se la registrazione fallisce il motivo resta sotto il campo, con quello che si era scritto", async () => {
    mostra([]);
    const campo = await scrivi("rossi.it");
    invoke.mockResolvedValue({ data: null, error: { message: "non-2xx", context: { json: async () => ({ error: "Troppe richieste" }) } } });
    fireEvent.click(screen.getByRole("button", { name: "Continua" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Troppe richieste"));
    expect(campo.value).toBe("rossi.it");
  });
});
