import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const s = vi.hoisted(() => ({
  imp: null as Record<string, unknown> | null,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  anno: [] as unknown[],
  riaperte: [] as unknown[],
  righi: {} as Record<string, unknown>,
  f24: [] as Record<string, unknown>[],
  admin: true, puoScrivere: false,
  erroreElenco: null as { code: string; message: string } | null,
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: s.admin, solaLettura: false }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: { partita_iva: "IT50000010152" } }) }));
vi.mock("@/hooks/useImpostazioniIVA", () => ({ useImpostazioniIVA: () => ({ impostazioni: s.imp, isLoading: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => { const b = { select: () => b, eq: () => b, neq: () => b, limit: async () => ({ data: s.f24, error: null as null }) }; return b; },
    rpc: (fn: string, args: Record<string, unknown>) => {
      s.rpc.push({ fn, args });
      if (fn === "liquidazioni_iva_anno") return Promise.resolve(s.erroreElenco ? { data: null, error: s.erroreElenco } : { data: s.anno, error: null });
      if (fn === "liquidazioni_iva_riaperte") return Promise.resolve({ data: s.riaperte, error: null });
      if (fn === "liquidazione_iva_righi") return Promise.resolve({ data: s.righi, error: null });
      if (fn === "contabilita_puo_scrivere") return Promise.resolve({ data: s.admin || s.puoScrivere, error: null });
      return Promise.resolve({ data: {}, error: null });
    },
  },
}));
import { LiquidazioniIVA } from "@/components/contabilita/LiquidazioniIVA";

const righi = { vp2: 1000, vp3: 500, vp4: 220, vp5: 110, vp6_debito: 110, vp6_credito: 0, vp7: 0, vp8: 0, vp9: 0, vp10: 0, vp11: 0, vp12: 1.1, vp13: 0, vp14_debito: 111.1, vp14_credito: 0 };
const imp = { periodicita: "trimestrale", cf_contribuente: "50000010152", cf_dichiarante: "RSSMRA80A01H501U", codice_carica: "1", cf_intermediario: null as string | null };
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T10:00:00Z"));
  s.imp = imp; s.rpc = []; s.anno = []; s.riaperte = []; s.f24 = []; s.admin = true; s.puoScrivere = false; s.erroreElenco = null; s.righi = { calcolabile: true, trimestre: 1, righi }; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("liquidazione IVA", () => {
  it("senza impostazioni manda a compilarle", () => {
    s.imp = null;
    const apri = vi.fn();
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={apri} />);
    fireEvent.click(screen.getByRole("button", { name: "Compila le impostazioni IVA" }));
    expect(apri).toHaveBeenCalled();
  });

  it("apre il periodo, passa gli importi a mano e conferma", async () => {
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    // Il primo periodo da confermare è già aperto.
    fireEvent.change(await screen.findByLabelText("Versamenti auto F24 elementi identificativi"), { target: { value: "12,50" } });
    await waitFor(() => expect(s.rpc.some((r) => r.fn === "liquidazione_iva_righi" && (r.args.p_manuali as { vp10?: number }).vp10 === 12.5)).toBe(true));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma liquidazione" }));
    await waitFor(() => expect(s.rpc.find((r) => r.fn === "liquidazione_iva_conferma")?.args).toMatchObject({ p_periodo: 1, p_manuali: { vp10: 12.5 } }));
  });

  it("lo studio con delega operativa conferma, quello in sola lettura guarda soltanto", async () => {
    s.admin = false;
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect((await screen.findAllByText("Versamenti auto F24 elementi identificativi")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Conferma liquidazione" })).toBeNull();
    cleanup();
    s.puoScrivere = true;
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Conferma liquidazione" })).toBeEnabled();
  });

  it("periodo non calcolabile: dice il motivo e non si conferma", async () => {
    s.righi = { calcolabile: false, motivo: "Conferma prima il periodo precedente." };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Conferma prima");
    expect(screen.queryByRole("button", { name: "Conferma liquidazione" })).toBeNull();
  });

  it("un periodo in corso si vede ma non si conferma", async () => {
    wrap(<LiquidazioniIVA anno={2099} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByText(/ancora in corso/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferma liquidazione" })).toBeDisabled();
  });

  // 22/12/2026: con la lettura rifiutata la tabella diceva «0 confermati» e «Da confermare» su mesi già confermati.
  it("se l'elenco delle confermate non si legge non dice che mancano", async () => {
    s.erroreElenco = { code: "42501", message: "Accesso negato" };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByText(/Impossibile leggere le liquidazioni confermate/)).toBeInTheDocument();
    expect(screen.queryByText("Da confermare")).toBeNull();
    expect(screen.queryByText(/periodi già finiti confermati/)).toBeNull();
  });
  it("un importo scritto male blocca la conferma", async () => {
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Versamenti auto F24 elementi identificativi"), { target: { value: "abc" } });
    expect(await screen.findByText(/importo valido/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferma liquidazione" })).toBeDisabled();
  });

  it("il file si scarica solo col trimestre confermato", async () => {
    s.anno = [{ id: "r1", dal: "2026-01-01", al: "2026-03-31", stato: "reviewed_commercialista", protocollo: null, dati: { calcolabile: true, trimestre: 1, righi } }];
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findAllByRole("button", { name: "Scarica XML" })).toHaveLength(1);
  });

  it("richiede data e tipo d'impegno per il trimestre da inviare tramite intermediario", async () => {
    s.imp = { ...imp, cf_intermediario: "50000020581" };
    s.anno = [{ id: "r1", dal: "2026-01-01", al: "2026-03-31", stato: "reviewed_commercialista", protocollo: null, dati: { calcolabile: true, trimestre: 1, righi } }];
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    const download = await screen.findByRole("button", { name: "Scarica XML" });
    expect(download).toBeDisabled();
    const scelta = screen.getByLabelText(/predisposta da/);
    fireEvent.change(document.getElementById(`${scelta.id}--native`)!, { target: { value: "2" } });
    expect(download).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Data dell'impegno/), { target: { value: "2026-05-20" } });
    expect(download).toBeEnabled();
  });

  it("per i corrispettivi richiede i quattro totali verificati", async () => {
    s.righi = { calcolabile: false, richiede_registro: true, motivo: "Il calcolo dalle fatture non include i corrispettivi." };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Inserisci i totali del registro IVA" }));
    fireEvent.change(screen.getByLabelText(/Operazioni attive/), { target: { value: "1200,00" } });
    fireEvent.change(screen.getByLabelText(/Operazioni passive/), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("IVA esigibile"), { target: { value: "264" } });
    fireEvent.change(screen.getByLabelText("IVA detratta"), { target: { value: "0" } });
    await waitFor(() => expect(s.rpc.at(-1)?.args.p_manuali).toEqual({ totali_registro: true, vp2: 1200, vp3: 0, vp4: 264, vp5: 0 }));
  });

  // P0-3 dell'audit del 30/11/2026: la via manuale disapplica i controlli, e
  // l'utente ci arrivava senza sapere che dei documenti erano stati scartati.
  it("prima della via manuale dice quanti documenti sono stati scartati e perché", async () => {
    s.righi = {
      calcolabile: false, richiede_registro: true,
      motivo: "Manca il riepilogo IVA di alcuni documenti.",
      anteprima: {
        vp2: 0, vp3: 0, vp4: 0, vp5: 0,
        documenti: {
          acquisti: 69, vendite: 3,
          acquisti_senza_riepilogo: 69, vendite_senza_riepilogo: 3,
          documenti_senza_importi: 72,
          acquisti_senza_data_ricezione: 526,
        },
      },
    };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    const avvisi = await screen.findAllByRole("alert");
    const testo = avvisi.map((a) => a.textContent).join(" ");
    expect(testo).toContain("72 documenti del periodo non entrano in questi numeri");
    expect(testo).toContain("72 documenti senza il riepilogo IVA per aliquota");
    expect(testo).toContain("526 acquisti senza data di ricezione certa");
    // E passando ai totali a mano, che i controlli automatici non si applicano.
    fireEvent.click(await screen.findByRole("button", { name: "Inserisci i totali del registro IVA" }));
    expect(screen.getAllByRole("alert").map((a) => a.textContent).join(" "))
      .toContain("i controlli automatici non si applicano");
  });

  it("un periodo in regola non mostra l'avviso dei documenti scartati", async () => {
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByText("Prospetto finale di liquidazione")).toBeInTheDocument();
    expect(screen.queryByText(/non entrano in questi numeri/)).toBeNull();
  });

  it("mostra il prospetto finale e lascia vuote le voci non compilate", async () => {
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByText("Riepilogo per attività")).toBeInTheDocument();
    expect(screen.getByText("Prospetto finale di liquidazione")).toBeInTheDocument();
    // IVA esigibile 220 − IVA detratta 110: il saldo del periodo è a debito.
    expect(screen.getByText("Imposta pagata su acquisti").closest("tr")).toHaveTextContent("110,00");
    // Saldo finale 110 + interessi 1,10 = 111,10, come il VP14.
    expect(screen.getByText("Importo da versare o a credito").closest("tr")).toHaveTextContent("111,10");
    // «Crediti diversi» non è compilato: la riga resta vuota, non a zero.
    expect(screen.getByText("Crediti infrannuali chiesti a rimborso").closest("tr")).not.toHaveTextContent("0,00");
    // Il blocco in coda al foglio dello studio c'è anche quando è tutto vuoto.
    expect(screen.getByText("Altri dati")).toBeInTheDocument();
    expect(screen.getByText("Debito IVA Intrattenimenti").parentElement).not.toHaveTextContent("0,00");
    expect(screen.getByText("Credito IVA annuale residuo per compensazione o detrazione")).toBeInTheDocument();
  });

  it("le voci nuove del prospetto arrivano nei manuali della conferma", async () => {
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("IVA già versata con F24"), { target: { value: "500,00" } });
    fireEvent.change(screen.getByLabelText("Crediti infrannuali chiesti a rimborso"), { target: { value: "10000,00" } });
    fireEvent.change(screen.getByLabelText("Credito acquisito da aziende del gruppo"), { target: { value: "300" } });
    fireEvent.change(screen.getByLabelText("Imposta subforniture periodo attuale"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Banca o Posta"), { target: { value: "Intesa Sanpaolo" } });
    fireEvent.change(screen.getByLabelText("Data del versamento"), { target: { value: "2026-11-16" } });
    await waitFor(() => expect(s.rpc.some((r) => r.fn === "liquidazione_iva_righi"
      && (r.args.p_manuali as { iva_versata_f24?: number }).iva_versata_f24 === 500)).toBe(true));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma liquidazione" }));
    await waitFor(() => expect(s.rpc.find((r) => r.fn === "liquidazione_iva_conferma")?.args.p_manuali).toEqual({
      iva_versata_f24: 500, credito_infrannuale_rimborso: 10000,
      gruppo_credito: 300, subforniture_periodo: 50,
      versamento_banca: "Intesa Sanpaolo", versamento_data: "2026-11-16",
    }));
    // Gli estremi non c'entrano col calcolo dei righi: non rifanno il conto.
    expect(s.rpc.some((r) => r.fn === "liquidazione_iva_righi"
      && (r.args.p_manuali as Record<string, unknown>).versamento_banca !== undefined)).toBe(false);
  });

  it("dati del frontespizio sbagliati: niente file e dice perché", async () => {
    // Un dichiarante che non è un codice fiscale valido. Fino al 30/11/2026 qui si provava
    // il dichiarante MANCANTE, ma il tracciato lo dà facoltativo (`minOccurs="0"`) e lo
    // studio di Edilizia Scavolo trasmette senza: una società senza dichiarante deve poter
    // scaricare il file, e il caso ha il suo test in `lipeStudioTrimestre`.
    s.imp = { ...imp, cf_dichiarante: "NONVALIDO00000X" };
    s.anno = [{ id: "r1", dal: "2026-01-01", al: "2026-03-31", stato: "reviewed_commercialista", protocollo: null, dati: { calcolabile: true, trimestre: 1, righi } }];
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByText(/codice fiscale di 16 caratteri della persona fisica dichiarante/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scarica XML" })).toBeDisabled();
  });

  it("una società senza dichiarante scarica il file lo stesso", async () => {
    s.imp = { ...imp, cf_dichiarante: null };
    s.anno = [{ id: "r1", dal: "2026-01-01", al: "2026-03-31", stato: "reviewed_commercialista", protocollo: null, dati: { calcolabile: true, trimestre: 1, righi } }];
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Scarica XML" })).toBeEnabled();
    expect(screen.queryByText(/Manca il codice fiscale di chi firma/)).not.toBeInTheDocument();
  });
});

describe("dopo la conferma", () => {
  const confermata = (r = righi, stato = "reviewed_commercialista") => ({ id: "r1", dal: "2026-01-01", al: "2026-03-31", stato, protocollo: null as string | null, dati: { calcolabile: true, trimestre: 1, righi: r } });

  it("avvisa se i documenti sono cambiati", async () => {
    s.anno = [confermata()];
    s.righi = { calcolabile: true, trimestre: 1, righi: { ...righi, vp4: 300 } };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /1° trimestre/ }));
    expect(await screen.findByText(/cambiati dopo la conferma/)).toBeInTheDocument();
  });

  it("ripropone le voci del prospetto scritte a mano", async () => {
    const manuali = { iva_versata_f24: 500, crediti_diversi: 1000, versamento_banca: "Intesa Sanpaolo" };
    s.anno = [{ ...confermata(), dati: { calcolabile: true, trimestre: 1, righi, manuali } }];
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /1° trimestre/ }));
    // Confermata: i numeri si leggono, non si riscrivono.
    expect((await screen.findByText("IVA già versata con F24")).closest("tr")).toHaveTextContent("500,00");
    expect(screen.getByText("Crediti diversi").closest("tr")).toHaveTextContent("1.000,00");
    expect(screen.getByText("Intesa Sanpaolo")).toBeInTheDocument();
    // Saldo finale 110 − 1.000 = −890 a credito, e con gli interessi −888,90.
    expect(screen.getByText("Saldo finale").closest("tr")).toHaveTextContent("890,00 € a credito");
    expect(screen.getByText("Importo da versare o a credito").closest("tr")).toHaveTextContent("1.388,90 € a credito");
  });

  // 22/12/2026, dal browser: riaperto marzo, i quattro totali scritti a mano erano spariti e andavano ribattuti.
  it("riaperto, si riparte dagli importi scritti a mano e si riconfermano quelli", async () => {
    const manuali = { totali_registro: true, vp2: 10300, vp3: 6740, vp4: 1030, vp5: 1042.8, vp10: 12.5, versamento_banca: "Intesa Sanpaolo" };
    s.riaperte = [{ dal: "2026-01-01", al: "2026-03-31", manuali, invii_annullati: [] }, { dal: "2026-04-01", al: "2026-04-30", manuali: { vp10: 99 }, invii_annullati: [] }];
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    expect(await screen.findByText(/Importi ripresi da prima della riapertura/)).toBeInTheDocument();
    expect(screen.getByLabelText("IVA detratta")).toHaveValue("1042,8");
    fireEvent.click(await screen.findByRole("button", { name: "Conferma liquidazione" }));
    await waitFor(() => expect(s.rpc.find((r) => r.fn === "liquidazione_iva_conferma")?.args).toMatchObject({ p_periodo: 1, p_manuali: manuali }));
    // Un mese salvato quando si liquidava ogni mese non riempie il trimestre.
    fireEvent.click(screen.getByRole("button", { name: /2° trimestre/ }));
    expect(await screen.findByLabelText("Versamenti auto F24 elementi identificativi")).toHaveValue("");
  });

  it("prima di scaricare verifica che i righi confermati siano ancora validi", async () => {
    s.anno = [confermata()];
    s.righi = { calcolabile: true, trimestre: 1, righi: { ...righi, vp2: 900 } };
    const { toast } = await import("sonner");
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Scarica XML" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("File non generato", { description: expect.stringContaining("cambiati dopo la conferma") }));
    expect(s.rpc.some((r) => r.fn === "liquidazione_iva_righi" && r.args.p_periodo === 1)).toBe(true);
  });

  it("scarica il file IVP18 dal trimestre confermato con il nome telematico", async () => {
    s.anno = [confermata()];
    const URLOriginale = URL;
    const creaUrl = vi.fn(() => "blob:lipe");
    vi.stubGlobal("URL", class extends URLOriginale {
      static createObjectURL = creaUrl;
      static revokeObjectURL = vi.fn();
    });
    const nomi: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      nomi.push(this.download);
    });
    try {
      wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Scarica XML" }));
      await waitFor(() => expect(nomi).toEqual([expect.stringMatching(/^IT50000010152_LI_[a-zA-Z0-9]{5}\.xml$/)]));
      expect(creaUrl).toHaveBeenCalledWith(expect.objectContaining({ type: "application/xml" }));
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("crea l'F24 solo se c'è da versare oltre 100 €", async () => {
    s.anno = [confermata()];
    s.righi = { calcolabile: true, trimestre: 1, righi };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /1° trimestre/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Crea F24 da questa liquidazione" }));
    await waitFor(() => expect(s.rpc.find((r) => r.fn === "liquidazione_iva_crea_f24")?.args).toEqual({ p_report: "r1" }));
  });

  // 22/12/2026: «Crea F24» restava lì anche dopo averlo creato, e il percorso guidato diceva ancora «0 periodi confermati».
  it("creato l'F24, al posto del pulsante c'è il versamento, e si apre nel registro", async () => {
    const conf = confermata();
    s.anno = [{ ...conf, dati: { ...conf.dati, versamento: { stato: "da_versare", codice: "6031", scadenza: "2026-05-18" } } }];
    s.righi = { calcolabile: true, trimestre: 1, righi };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }), rileggi = vi.spyOn(qc, "invalidateQueries"), apri = vi.fn();
    render(<QueryClientProvider client={qc}><LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} onApriF24={apri} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /1° trimestre/ }));
    const crea = await screen.findByRole("button", { name: "Crea F24 da questa liquidazione" });
    s.f24 = [{ id: "f1", mese: 3, importo: 111.1, stato: "da_pagare", data_scadenza: "2026-05-18", data_pagamento: null }];
    fireEvent.click(crea);
    expect(await screen.findByText(/F24 di 111,10\s€ nel registro, da pagare/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Crea F24 da questa liquidazione" })).toBeNull();
    expect(rileggi.mock.calls.map(([x]) => x?.queryKey)).toContainEqual(["contabilita-generale", "c1", "controllo-iva"]);
    fireEvent.click(screen.getByRole("button", { name: "Apri il Registro F24" }));
    expect(apri).toHaveBeenCalledWith(3);
  });

  it("dal percorso guidato si apre il periodo chiesto, e si può richiedere di nuovo", async () => {
    s.anno = [confermata()];
    s.righi = { calcolabile: true, trimestre: 1, righi };
    const dimentica = vi.fn(), qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pagina = (periodo: number | null) => <QueryClientProvider client={qc}><LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} periodoRichiesto={periodo} onPeriodoAperto={dimentica} /></QueryClientProvider>;
    const riga = () => screen.findByRole("button", { name: /1° trimestre/ });
    const { rerender } = render(pagina(null));
    expect(await riga()).toHaveAttribute("aria-expanded", "false"); // è già confermato: si apre il prossimo
    rerender(pagina(1));
    await waitFor(async () => expect(await riga()).toHaveAttribute("aria-expanded", "true"));
    expect(dimentica).not.toHaveBeenCalled();
    fireEvent.click(await riga());
    expect(dimentica).toHaveBeenCalledTimes(1);
  });

  it("confermare rinfresca percorso guidato e giroconto", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }), rileggi = vi.spyOn(qc, "invalidateQueries");
    render(<QueryClientProvider client={qc}><LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Conferma liquidazione" }));
    await waitFor(() => expect(rileggi.mock.calls.map(([x]) => x?.queryKey)).toContainEqual(["contabilita-generale", "c1"]));
  });

  // 22/12/2026: un protocollo sbagliato bloccava il trimestre per sempre.
  describe("invio registrato", () => {
    const inviata = (campi: Record<string, unknown> = {}) => ({ id: "f1", dal: "2026-01-01", al: "2026-03-31", stato: "submitted", protocollo: "SBAGLIATO-1", confermata_il: null as string | null,
      dati: { calcolabile: true, trimestre: 1, dal: "2026-01-01", al: "2026-03-31", righi }, ...campi });

    it("si annulla solo scrivendo il motivo", async () => {
      s.anno = [inviata()];
      wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Annulla invio" }));
      expect(screen.getByText(/All'Agenzia non viene ritirato niente/)).toBeInTheDocument();
      const conferma = screen.getByRole("button", { name: "Annulla invio" });
      expect(conferma).toBeDisabled();
      fireEvent.change(screen.getByLabelText("Perché annulli l'invio?"), { target: { value: "  Protocollo sbagliato " } });
      fireEvent.click(conferma);
      await waitFor(() => expect(s.rpc.find((r) => r.fn === "liquidazione_iva_annulla_invio")?.args)
        .toEqual({ p_company: "c1", p_dal: "2026-01-01", p_al: "2026-03-31", p_motivo: "Protocollo sbagliato" }));
      await waitFor(() => expect(screen.queryByLabelText("Perché annulli l'invio?")).toBeNull());
    });
    it("«Lascia così» non annulla niente", async () => {
      s.anno = [inviata()];
      wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Annulla invio" }));
      fireEvent.click(screen.getByRole("button", { name: "Lascia così" }));
      expect(screen.queryByLabelText("Perché annulli l'invio?")).toBeNull();
      expect(s.rpc.some((r) => r.fn === "liquidazione_iva_annulla_invio")).toBe(false);
    });
    it("chi può solo leggere vede l'invio, non il pulsante", async () => {
      s.admin = false; s.anno = [inviata()];
      wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
      expect((await screen.findAllByText(/SBAGLIATO-1/)).length).toBeGreaterThan(0);
      await waitFor(() => expect(screen.queryByRole("button", { name: "Annulla invio" })).toBeNull());
    });
    it("riaperto un periodo, la traccia dell'invio annullato resta", async () => {
      s.riaperte = [{ dal: "2026-01-01", al: "2026-03-31", manuali: {}, invii_annullati: [{ protocollo: "PRIMO", annullato_il: "2026-05-02T08:00:00Z", motivo: "File scartato" }] }];
      wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
      expect(await screen.findByText("Invio annullato il 02/05/2026 · protocollo PRIMO: File scartato")).toBeInTheDocument();
      expect(screen.queryByText(/Importi ripresi/)).toBeNull(); // niente scritto a mano, niente avviso
    });
    it("annullato, resta scritto l'ultimo protocollo tolto col motivo, e si registra quello giusto", async () => {
      const dati = { ...inviata().dati, invii_annullati: [{ protocollo: "PRIMO", annullato_il: "2026-05-02T08:00:00Z", motivo: "File scartato" }, { protocollo: "SECONDO", annullato_il: "2026-05-09T08:00:00Z", motivo: "Numero scritto male" }] };
      s.anno = [inviata({ stato: "reviewed_commercialista", protocollo: null, dati })];
      wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
      expect(await screen.findByText("Invio annullato il 09/05/2026 · protocollo SECONDO: Numero scritto male")).toBeInTheDocument();
      expect(screen.queryByText(/PRIMO/)).toBeNull();
      expect(screen.getByRole("button", { name: "Registra protocollo" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Annulla invio" })).toBeNull();
    });
  });

  it("sotto 100 € niente F24, e lo dice", async () => {
    const piccolo = { ...righi, vp4: 170, vp5: 110, vp6_debito: 60, vp12: 0, vp14_debito: 60 };
    s.anno = [confermata(piccolo)];
    s.righi = { calcolabile: true, trimestre: 1, righi: piccolo };
    wrap(<LiquidazioniIVA anno={2026} onApriImpostazioni={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /1° trimestre/ }));
    expect(await screen.findByText(/eventuale rinvio dell.importo/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Crea F24 da questa liquidazione" })).toBeNull();
  });
});
