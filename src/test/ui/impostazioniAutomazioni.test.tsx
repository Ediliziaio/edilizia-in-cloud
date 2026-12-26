/**
 * Impostazioni → Automazioni (15/11/2026): una sezione dedicata, una riga per automatismo con cosa fa,
 * acceso/spento e ultimo esito. Per ora c'è il collegamento automatico dei documenti.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";

const state = vi.hoisted(() => ({
  role: "company_admin" as string,
  acceso: false,
  letturaFallita: false,
  riprovato: 0,
  permessi: { canViewCosts: true } as Record<string, boolean>,
  salvati: [] as boolean[],
  esito: null as null | { quando: string | null; testo: string; tono: "neutro" | "ok" | "attenzione" | "errore"; frase?: string; valori?: Record<string, number>; attesa?: number },
  esitoTesoreria: null as null | { quando: string | null; testo: string; tono: "neutro" | "ok" | "attenzione" | "errore"; frase?: string; valori?: Record<string, number>; attesa?: number },
  esitoSubappalti: null as null | { quando: string | null; testo: string; tono: "neutro" | "ok" | "attenzione" | "errore"; frase?: string; valori?: Record<string, number>; attesa?: number },
  esitoBollette: null as null | { quando: string | null; testo: string; tono: "neutro" | "ok" | "attenzione" | "errore"; frase?: string; valori?: Record<string, number>; attesa?: number },
  esitoFornitori: null as null | { quando: string | null; testo: string; tono: "neutro" | "ok" | "attenzione" | "errore"; frase?: string; valori?: Record<string, number>; attesa?: number },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company-1" }, role: state.role, isImpersonating: false }) }));
// La misura ha il suo test (misuraAutomazioni.test.tsx).
vi.mock("@/components/settings/automazioni/MisuraAutomazioni", () => ({ MisuraAutomazioni: (): null => null }));
// «Cosa ha fatto da sola» ha il suo test (cosaHaFatto.test.tsx).
vi.mock("@/components/settings/automazioni/CosaHaFatto", () => ({ CosaHaFatto: () => <p>Ultime operazioni</p> }));
// Il riquadro «Da fare» ha il suo test (daFareAcquisti.test.tsx).
vi.mock("@/components/settings/automazioni/DaFareAcquisti", () => ({ DaFareAcquisti: ({ children }: { children?: React.ReactNode }) => <section aria-label="Da fare">{children}</section> }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => state.permessi }));
vi.mock("@/components/operazioni/EccezioniOperative", () => ({ EccezioniOperative: () => <p>Elenco delle verifiche</p> }));
vi.mock("@/hooks/useVerificaCollegamenti", () => ({
  useVerificaCollegamenti: () => ({ data: undefined as unknown, isLoading: false, error: null as Error | null }),
  useCambiaStatoCollegamenti: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useCollegamentoAutomatico", () => ({
  useCollegamentoAutomatico: () => ({ data: state.letturaFallita ? undefined : state.acceso, isLoading: false, isError: state.letturaFallita, refetch: () => { state.riprovato += 1; } }),
  useSalvaCollegamentoAutomatico: () => ({ mutate: (v: boolean) => state.salvati.push(v), isPending: false }),
}));
vi.mock("@/hooks/useUltimoCollegamento", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useUltimoCollegamento")>()),
  useUltimoCollegamento: () => state.esito,
}));

vi.mock("@/hooks/useUltimoEsitoTesoreria", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useUltimoEsitoTesoreria")>()),
  useUltimoEsitoTesoreria: () => state.esitoTesoreria,
}));
vi.mock("@/hooks/useUltimoCollegamentoSubappalti", () => ({ useUltimoCollegamentoSubappalti: () => state.esitoSubappalti }));
vi.mock("@/hooks/useUltimoEsitoFornitoriDalleFatture", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useUltimoEsitoFornitoriDalleFatture")>()),
  useUltimoEsitoFornitoriDalleFatture: () => state.esitoFornitori,
}));
vi.mock("@/hooks/useUltimoEsitoBollette", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useUltimoEsitoBollette")>()),
  useUltimoEsitoBollette: () => state.esitoBollette,
}));

import SettingsAutomazioni from "@/pages/azienda/settings/SettingsAutomazioni";
import { testoUltimoEsitoTesoreria, type StatoTesoreria } from "@/hooks/useUltimoEsitoTesoreria";
import { FRASI_ESITO } from "@/components/settings/automazioni/esito";
import { MOTIVI_BREVI } from "@/lib/acquisti/motiviRegistrazione";
import { AUTOMATISMI } from "@/components/settings/automazioni/registroAutomatismi";
import { testoUltimoCollegamento } from "@/hooks/useUltimoCollegamento";

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsAutomazioni /></QueryClientProvider></MemoryRouter>);
}
afterEach(() => {
  cleanup();
  state.role = "company_admin";
  state.acceso = false;
  state.letturaFallita = false;
  state.riprovato = 0;
  state.permessi = { canViewCosts: true };
  state.salvati = [];
  state.esito = null;
  state.esitoTesoreria = null;
  state.esitoSubappalti = null;
  state.esitoBollette = null;
  state.esitoFornitori = null;
});

describe("Impostazioni → Automazioni", () => {
  it("un riquadro per interruttore: cosa fa, spento di base, nessun esito ancora", () => {
    open();
    expect(screen.queryByRole("heading", { name: "Automazioni" })).toBeNull(); // il titolo è già nella testata;
    const riga = document.getElementById("collegamento-documenti")!;
    expect(within(riga).getByText("Collegamento automatico dei documenti")).toBeInTheDocument();
    expect(within(riga).getByText(/Quando un collegamento è certo/)).toBeInTheDocument();
    expect(within(riga).getByRole("switch", { name: "Collegamento automatico dei documenti" })).not.toBeChecked();
    expect(within(riga).getByText("Spento")).toBeInTheDocument();
    expect(within(riga).getByText("Nessun esito registrato")).toBeInTheDocument();
  });

  it("l'amministratore lo accende con un clic; l'ultimo esito si vede", () => {
    state.esito = { quando: new Date().toISOString(), testo: "2 collegamenti proposti aspettano la tua conferma", tono: "attenzione" };
    open();
    fireEvent.click(screen.getByRole("switch", { name: "Collegamento automatico dei documenti" }));
    expect(state.salvati).toEqual([true]);
    expect(screen.getByText("2 collegamenti proposti aspettano la tua conferma")).toBeInTheDocument();
  });

  it("«Da fare» sta sopra gli interruttori e le voci non ripetono quello che c'è già lì", () => {
    state.esito = { quando: null, testo: "2 collegamenti proposti aspettano la tua conferma", tono: "attenzione", attesa: 2 };
    open();
    const daFare = screen.getByRole("region", { name: "Da fare" });
    expect(daFare.compareDocumentPosition(screen.getAllByRole("switch")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const riga = document.getElementById("collegamento-documenti")!;
    expect(within(riga).getByText("Aspetta te: è in «Da fare»")).toBeInTheDocument();
    expect(within(riga).queryByText(/2 collegamenti proposti/)).toBeNull();
    cleanup();
    // Chi non ha «Da fare» in pagina continua a leggere l'esito qui.
    state.role = "company_staff";
    state.permessi = {};
    open();
    expect(screen.queryByRole("region", { name: "Da fare" })).toBeNull();
    expect(screen.getByText("2 collegamenti proposti aspettano la tua conferma")).toBeInTheDocument();
    expect(screen.queryByText(/Cosa ha fatto da sola/)).toBeNull();
  });

  it("dalla riga si aprono le proposte da confermare di tutta l'azienda", () => {
    open();
    const riga = document.getElementById("collegamento-documenti")!;
    fireEvent.click(within(riga).getByRole("button", { name: /Verifica collegamenti/ }));
    expect(screen.getByText(/I collegamenti fra documenti dell'azienda/)).toBeInTheDocument();
  });

  it("chi non amministra lo vede ma non lo cambia", () => {
    state.role = "staff";
    open();
    expect(screen.getByRole("switch", { name: "Collegamento automatico dei documenti" })).toBeDisabled();
    expect(screen.getByText(/Gli interruttori li cambia l'amministratore/)).toBeInTheDocument();
  });

  it("Subappalti: la riga della fattura del subappaltatore segue lo stesso interruttore e ha il suo esito", () => {
    state.acceso = true;
    state.esitoSubappalti = { quando: new Date().toISOString(), testo: "Ultimo collegamento fatto da solo", tono: "ok" };
    open();
    const riga = document.getElementById("subappalti-fattura-contratto-sal")!;
    expect(within(riga).getByText("Fattura del subappaltatore al suo contratto e SAL")).toBeInTheDocument();
    expect(within(riga).getByText(/senza AI/)).toBeInTheDocument();
    expect(within(riga).queryByRole("switch")).toBeNull();
    expect(within(riga).getByText("Ultimo collegamento fatto da solo")).toBeInTheDocument();
  });

  it("Bollette: la riga dice cosa fa, segue lo stesso interruttore e mostra cosa aspetta", () => {
    state.esitoBollette = { quando: null, testo: "2 bollette da decidere: possibili doppioni", tono: "attenzione" };
    open();
    const riga = document.getElementById("bollette-utenze")!;
    expect(within(riga).getByText(/dal POD o dal PDR/)).toBeInTheDocument();
    expect(within(riga).queryByRole("switch")).toBeNull();
    expect(within(riga).getByText("2 bollette da decidere: possibili doppioni")).toBeInTheDocument();
    expect(within(riga).getByRole("link", { name: "Utenze" })).toHaveAttribute("href", "/azienda/costi?tab=utenze");
  });

  it("testo dell'ultimo esito delle bollette: prima i doppioni, poi le utenze da collegare", async () => {
    const { testoUltimoEsitoBollette } = await import("@/hooks/useUltimoEsitoBollette");
    expect(testoUltimoEsitoBollette(1, 5, null)?.testo).toMatch(/doppione/);
    expect(testoUltimoEsitoBollette(2, 5, null)?.attesa).toBe(7); // «Da fare» le conta tutte
    expect(testoUltimoEsitoBollette(0, 5, null)?.testo).toMatch(/5 bollette con l'utenza da collegare/);
    expect(testoUltimoEsitoBollette(0, 0, "2026-11-15T10:00:00Z")).toMatchObject({ tono: "ok" });
    expect(testoUltimoEsitoBollette(0, 0, null)).toBeNull();
  });

  it("Fornitori dalle fatture: segue lo stesso interruttore, da spento rimanda a «Rivedi e crea»", () => {
    state.esitoFornitori = { quando: null, testo: "3 cedenti delle fatture non sono in rubrica: rivedili in Fornitori → «Rivedi e crea»", tono: "attenzione" };
    open();
    const riga = document.getElementById("fornitori-dalle-fatture")!;
    expect(within(riga).queryByRole("switch")).toBeNull();
    expect(within(riga).getByText(/Da spento non crea niente/)).toBeInTheDocument();
    expect(within(riga).getByText(/3 cedenti delle fatture/)).toBeInTheDocument();
    // Senza il permesso sui Fornitori niente collegamento verso una pagina vietata.
    expect(within(riga).queryByRole("link")).toBeNull();
    cleanup();
    state.permessi = { canViewCosts: true, canViewSettingsSuppliers: true };
    open();
    expect(screen.getByRole("link", { name: "Fornitori" })).toHaveAttribute("href", "/azienda/impostazioni/fornitori");
  });

  it("testo dell'ultimo esito dei fornitori: prima i cedenti che aspettano, poi quanti ne ha creati", async () => {
    const { testoUltimoEsitoFornitori } = await import("@/hooks/useUltimoEsitoFornitoriDalleFatture");
    expect(testoUltimoEsitoFornitori({ ultimo_creato: null, creati_30_giorni: 0, cedenti_mancanti: 1 })?.testo).toMatch(/^1 cedente/);
    expect(testoUltimoEsitoFornitori({ ultimo_creato: "2026-11-15T10:00:00Z", creati_30_giorni: 4, cedenti_mancanti: 0 })).toMatchObject({ tono: "ok", testo: "4 fornitori creati dalle fatture negli ultimi 30 giorni" });
    expect(testoUltimoEsitoFornitori({ ultimo_creato: null, creati_30_giorni: 0, cedenti_mancanti: 0 })).toBeNull();
  });

  it("ogni automatismo del registro ha un id unico e i testi che la riga mostra", () => {
    const ids = AUTOMATISMI.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of AUTOMATISMI) {
      expect(a.titolo && a.cosaFa && a.daSpento && a.area).toBeTruthy();
      expect(a.id).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it("un interruttore per ogni scelta vera: chi segue quello comune sta sotto, senza il suo", () => {
    open();
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    const comune = screen.getByRole("region", { name: "Collegamento automatico dei documenti" });
    for (const a of AUTOMATISMI.filter((x) => x.segue)) {
      const capo = AUTOMATISMI.find((x) => x.id === a.segue)!;
      expect(capo.segue).toBeUndefined();
      expect(a.useStato).toBe(capo.useStato);
      expect(comune).toContainElement(document.getElementById(a.id));
    }
    // Chi ha un interruttore suo non può essere lo stesso di un altro: sarebbe di nuovo un doppione.
    const veri = AUTOMATISMI.filter((x) => !x.segue).map((x) => x.useStato);
    expect(new Set(veri).size).toBe(veri.length);
  });

  it("se lo stato non si legge non dice «Spento»: lo ammette, blocca l'interruttore e fa riprovare", () => {
    state.letturaFallita = true;
    open();
    const riga = document.getElementById("collegamento-documenti")!;
    expect(within(riga).queryByText("Spento")).toBeNull();
    expect(within(riga).getByRole("switch")).toBeDisabled();
    fireEvent.click(within(riga).getByRole("button", { name: "Riprova" }));
    expect(state.riprovato).toBe(1);
  });

  it("il lavoro da fare sta in Attività; chi non ha quella scheda lo apre qui", () => {
    open(); // amministratore
    expect(screen.getByRole("link", { name: "Fatture e materiali da verificare" })).toHaveAttribute("href", "/azienda/attivita?tab=eccezioni");
    cleanup();
    state.role = "company_staff";
    open(); // solo i costi: in Attività la scheda Eccezioni non c'è
    expect(screen.queryByRole("link", { name: "Fatture e materiali da verificare" })).toBeNull();
    expect(screen.queryByText("Elenco delle verifiche")).toBeNull();
    const riquadro = screen.getByText("Fatture e materiali da verificare").closest("details")!;
    riquadro.open = true;
    fireEvent(riquadro, new Event("toggle"));
    expect(screen.getByText("Elenco delle verifiche")).toBeInTheDocument();
  });

  it("il commercialista esterno vede le commesse ma in Attività non ha le Eccezioni: l'elenco resta qui", () => {
    state.role = "accountant";
    state.permessi = { canViewCosts: true, canViewOrders: true };
    open();
    expect(screen.queryByRole("link", { name: "Fatture e materiali da verificare" })).toBeNull();
    expect(screen.getByText("Fatture e materiali da verificare").closest("details")).not.toBeNull();
    // La regola dei ruoli è una copia di AttivitaRouter: se cambia là, deve cambiare qui.
    const lista = /\["company_admin", "company_staff", "salesperson", "call_center", "employee", "subcontractor"\]/;
    expect(readFileSync("src/routes/companyRoutes.tsx", "utf8")).toMatch(lista);
    expect(readFileSync("src/pages/azienda/settings/SettingsAutomazioni.tsx", "utf8")).toMatch(lista);
  });

  it("ogni testo del registro è tradotto in tutte le lingue", () => {
    for (const lingua of ["ro", "sq", "arMA", "arEG", "de", "fr", "en", "es"]) {
      const dizionario = readFileSync(`src/lib/campo/lingua/dizionari/${lingua}.ts`, "utf8");
      for (const a of AUTOMATISMI)
        for (const testo of [a.titolo, a.inBreve, a.cosaFa, a.daSpento, a.dove?.etichetta])
          if (testo) expect(dizionario.includes(`${JSON.stringify(testo)}:`), `${lingua}: ${testo}`).toBe(true);
    }
  });

  it("ogni esito e ogni motivo breve è tradotto in tutte le lingue, coi segnaposto al loro posto", () => {
    const testi = [...FRASI_ESITO, ...MOTIVI_BREVI.map(([, b]) => b.testo)];
    for (const lingua of ["ro", "sq", "arMA", "arEG", "de", "fr", "en", "es"]) {
      const dizionario = readFileSync(`src/lib/campo/lingua/dizionari/${lingua}.ts`, "utf8");
      for (const testo of testi) expect(dizionario.includes(`${JSON.stringify(testo)}:`), `${lingua}: ${testo}`).toBe(true);
    }
  });

  it("la rotta, il menu e la ricerca ci sono; l'interruttore non sta più fra le Approvazioni", () => {
    expect(readFileSync("src/routes/companyRoutes.tsx", "utf8")).toContain('<Route path="automazioni" element={withCompanyPermission("canViewCosts", <SettingsAutomazioni />)} />');
    expect(readFileSync("src/lib/impostazioni/navigazioneImpostazioni.tsx", "utf8")).toContain('{ label: GRUPPO_AVANZATE, sezioni: ["automazioni", ');
    expect(readFileSync("src/lib/impostazioni/indiceImpostazioni.ts", "utf8")).toContain("url: `${BASE}/automazioni`");
    expect(readFileSync("src/pages/azienda/settings/SettingsApprovazioni.tsx", "utf8")).not.toContain("Collegamento");
  });
});

describe("ultimo esito del collegamento automatico", () => {
  it("prima le proposte in attesa, poi l'ultimo collegamento", () => {
    expect(testoUltimoCollegamento(0, null)).toBeNull();
    expect(testoUltimoCollegamento(1, null)).toMatchObject({ testo: "1 collegamento proposto aspetta la tua conferma", tono: "attenzione" });
    expect(testoUltimoCollegamento(0, { stato: "collegato", esito: "automatico", updated_at: "2026-11-15T10:00:00Z" })).toMatchObject({ testo: "Ultimo collegamento fatto da solo", tono: "ok" });
    expect(testoUltimoCollegamento(0, { stato: "annullato", esito: "automatico", updated_at: "2026-11-15T10:00:00Z" })).toMatchObject({ testo: expect.stringMatching(/annullato/), tono: "neutro" });
  });
});

describe("Tesoreria: incassi e giroconti dalla banca", () => {
  it("ha la sua riga, segue lo stesso interruttore e mostra il suo ultimo esito", () => {
    state.acceso = true;
    state.esitoTesoreria = { quando: "2026-11-15T10:00:00Z", testo: "2 movimenti certi aspettano la conferma", tono: "attenzione" };
    open();
    const riga = document.getElementById("incassi-giroconti-banca")!;
    expect(within(riga).getByText("Incassi e giroconti dalla banca")).toBeInTheDocument();
    expect(within(riga).getByText(/registra l'incasso da solo/)).toBeInTheDocument();
    expect(within(riga).getByText("2 movimenti certi aspettano la conferma")).toBeInTheDocument();
    expect(within(riga).queryByRole("switch")).toBeNull();
    const a = AUTOMATISMI.find((x) => x.id === "incassi-giroconti-banca")!;
    expect(a.useStato).toBe(AUTOMATISMI.find((x) => x.id === "collegamento-documenti")!.useStato);
  });

  it("ultimo esito: prima l'errore, poi chi aspetta, poi l'ultima conferma", () => {
    const base: StatoTesoreria = { in_attesa: 0, ultima_conferma_il: null, ultima_conferma: null, ultimo_errore_il: null, ultimo_errore: null };
    expect(testoUltimoEsitoTesoreria(null)).toBeNull();
    expect(testoUltimoEsitoTesoreria({ ...base })).toBeNull();
    expect(testoUltimoEsitoTesoreria({ ...base, ultimo_errore_il: "2026-11-15T10:00:00Z", ultimo_errore: "x", in_attesa: 3 })).toMatchObject({ tono: "errore" });
    expect(testoUltimoEsitoTesoreria({ ...base, in_attesa: 1 })).toMatchObject({ testo: "1 movimento certo aspetta la conferma", tono: "attenzione" });
    expect(testoUltimoEsitoTesoreria({ ...base, ultima_conferma_il: "2026-11-15T10:00:00Z", ultima_conferma: "confermato_auto" })).toMatchObject({ testo: "Ultimo movimento collegato da solo", tono: "ok" });
    expect(testoUltimoEsitoTesoreria({ ...base, ultima_conferma_il: "2026-11-15T10:00:00Z", ultima_conferma: "confermato_clic" })).toMatchObject({ testo: "Ultimo movimento confermato con un clic" });
  });
});
