// La scheda «SAL al cliente» (22/12/2026): che cosa si può fare su ogni verbale, e che cosa no.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Installment } from "@/lib/orderUtils";

const stato = vi.hoisted(() => ({
  sal: [] as Array<Record<string, unknown>>, salMatura: "emesso" as string,
  update: vi.fn(), cancella: vi.fn(), rpc: vi.fn(), sostituisci: vi.fn(), conferma: vi.fn(), save: vi.fn(), errore: vi.fn(),
  vedeImporti: true, fatturazione: true, modifica: true, salvaCertificato: vi.fn(), invoca: vi.fn(),
  fasi: [] as Array<Record<string, unknown>>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: stato.errore } }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => stato.conferma }));
vi.mock("@/components/shared/PrintPreviewModal", () => ({ PrintPreviewModal: (): null => null }));
vi.mock("@/components/orders/LetteraSalCommessa", () => ({
  LetteraSalCommessa: ({ salId }: { salId: string | null }) => (salId ? <p>Lettera del verbale {salId}</p> : null),
}));
vi.mock("@/hooks/useSalMatura", () => ({ useSalMatura: () => stato.salMatura }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  canEditOrders: stato.modifica, canViewOrderAmounts: stato.vedeImporti, canViewBilling: stato.fatturazione, canViewSettingsOrders: false,
}) }));
vi.mock("@/lib/orders/saveSalDraft", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/orders/saveSalDraft")>(), saveSalDraft: stato.save }));
vi.mock("@/hooks/usePianoPagamenti", () => ({ useSostituisciRate: () => ({ mutate: stato.sostituisci, isPending: false }) }));
vi.mock("@/integrations/supabase/client", () => {
  const costruisci = (tabella: string) => {
    const lettura: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve({ data: tabella === "sal_records" ? stato.sal : tabella === "order_work_phases" ? stato.fasi : [], error: null }).then(ok, ko),
    };
    for (const metodo of ["select", "eq", "order", "in", "not", "range"]) lettura[metodo] = () => lettura;
    const scrive = (fatto: Record<string, unknown>) => {
      const scrittura: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [fatto], error: null }).then(ok) };
      for (const metodo of ["eq", "select"]) scrittura[metodo] = () => scrittura;
      return scrittura;
    };
    lettura.update = (valori: Record<string, unknown>) => { stato.update(tabella, valori); return scrive({ id: "ok", ...valori }); };
    lettura.upsert = (riga: Record<string, unknown>) => { stato.salvaCertificato(riga); return Promise.resolve({ error: null }); };
    lettura.delete = () => { stato.cancella(tabella); return scrive({ id: "ok" }); };
    return lettura;
  };
  return { supabase: { from: costruisci, rpc: stato.rpc, functions: { invoke: stato.invoca } } };
});

import { SalTab } from "@/components/orders/SalTab";
import { setupRadixMenus } from "@/test/helpers/radixMenus";
setupRadixMenus();

const verbale = (numero_sal: number, statoSal: string, altro: Record<string, unknown> = {}) => ({
  id: `s${numero_sal}`, numero_sal, data_emissione: `2026-10-0${numero_sal}`, stato: statoSal, importo_totale: 5000 * numero_sal,
  note: null as string | null, installment_id: null as string | null,
  sal_voci: [{ id: `v${numero_sal}`, descrizione: "Opere", importo_contrattuale: 20000, percentuale_avanzamento: 25 * numero_sal, importo_sal: 5000 * numero_sal, note: null as string | null }],
  ...altro,
});
const certificato = { lavori_contrattuali: 5000, varianti: 0, ritenuta_pct: 5, ritenuta: 250, recupero_anticipazione: 0, altre_detrazioni: 0, acconti_precedenti: 0, rinviato: 0, netto: 4750 };
const rate = (altro: Partial<Installment> = {}): Installment[] => [
  { id: "r1", position: 0, label: "SAL 1", type: "deposit", amount: 6100, is_paid: false, trigger_evento: "sal_numero", trigger_numero: 1, ...altro },
  { id: "r2", position: 1, label: "SAL 2", type: "deposit", amount: 6100, is_paid: false, trigger_evento: "sal_numero", trigger_numero: 2 },
  { id: "r3", position: 2, label: "Saldo", type: "balance", amount: 12200, is_paid: false, trigger_evento: "fine_lavori" },
];
const creaFattura = vi.fn();
const apriVarianti = vi.fn();
const disegna = (installments: Installment[] = rate(), contratto = 20000, altro: Partial<ComponentProps<typeof SalTab>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SalTab orderId="o1" companyId="c1" orderTotalAmount={contratto} vatRate={22} installments={installments}
          showPaymentProgress={false} onCreaFattura={creaFattura} onApriVarianti={apriVarianti} {...altro} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const scheda = (n: number) => screen.findByRole("article", { name: `SAL #${n}` });
const apriMenu = (dove: HTMLElement) => fireEvent.pointerDown(within(dove).getByRole("button", { name: /Altre azioni su/ }), { button: 0, ctrlKey: false, pointerType: "mouse" });

beforeEach(() => {
  vi.clearAllMocks();
  stato.sal = []; stato.fasi = []; stato.salMatura = "emesso"; stato.vedeImporti = true; stato.fatturazione = true; stato.modifica = true;
  stato.conferma.mockResolvedValue(true); stato.save.mockResolvedValue({ id: "nuovo" }); stato.rpc.mockResolvedValue({ data: null, error: null });
  stato.invoca.mockReset();
});
afterEach(cleanup);

describe("Uscire dal modulo", () => {
  const apri = async () => {
    stato.sal = [verbale(1, "emesso")];
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: "Nuovo verbale" }));
    return screen.findByRole("dialog");
  };

  it("se non si è toccato niente si esce subito, anche dopo che le fasi hanno compilato le voci", async () => {
    stato.fasi = [{ id: "f1", name: "Opere", position: 0, percentuale: 40, importo_venduto: 20000, order_work_subphases: [] }];
    const modulo = await apri();
    await within(modulo).findByDisplayValue("Opere");
    fireEvent.click(within(modulo).getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(stato.conferma).not.toHaveBeenCalled();
  });

  it("con qualcosa di scritto lo chiede: chi resta ritrova tutto, chi esce no", async () => {
    const modulo = await apri();
    const note = within(modulo).getByLabelText(/^Note SAL/);
    fireEvent.change(note, { target: { value: "Ponteggio incluso" } });
    stato.conferma.mockResolvedValueOnce(false);
    fireEvent.click(within(modulo).getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(stato.conferma).toHaveBeenCalledWith(expect.objectContaining({ title: "Uscire senza salvare?", cancelLabel: "Continua a scrivere" })));
    expect(within(screen.getByRole("dialog")).getByLabelText(/^Note SAL/)).toHaveValue("Ponteggio incluso");
    // Esc fa la stessa domanda del pulsante: prima buttava via tutto senza chiedere.
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(stato.conferma).toHaveBeenCalledTimes(2);
  });

  it("un clic fuori dalla finestra non la chiude", async () => {
    const modulo = await apri();
    fireEvent.change(within(modulo).getByLabelText(/^Note SAL/), { target: { value: "Ponteggio incluso" } });
    // Radix ascolta i clic fuori dal giro dopo l'apertura.
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.pointerDown(document.body); fireEvent.mouseDown(document.body); fireEvent.click(document.body);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(stato.conferma).not.toHaveBeenCalled();
  });
});

describe("Suggerisci AI", () => {
  it.each([
    ["Continua la bozza n. 2", [verbale(2, "bozza"), verbale(1, "emesso")], 2],
    ["Nuovo verbale", [verbale(2, "emesso"), verbale(1, "emesso")], 3],
  ])("da «%s» chiede il verbale giusto", async (pulsante, sal, numero) => {
    stato.sal = sal; stato.invoca.mockResolvedValue({ data: { success: true, suggerimenti: { voci_suggerite: [] } }, error: null });
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: pulsante }));
    fireEvent.click(await screen.findByRole("button", { name: "Suggerisci AI" }));
    await waitFor(() => expect(stato.invoca).toHaveBeenCalledWith("suggerisci-sal-ai", { body: { order_id: "o1", company_id: "c1", numero_sal: numero } }));
  });
});

describe("Una bozza alla volta", () => {
  it("con una bozza aperta il pulsante la riapre, invece di farne un'altra che il database rifiuta", async () => {
    stato.sal = [verbale(2, "bozza"), verbale(1, "emesso")];
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: "Continua la bozza n. 2" }));
    expect(await screen.findByRole("heading", { name: "Modifica la bozza del SAL n. 2" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nuovo verbale" })).toBeNull();
  });

  it("con una bozza aperta la rata del SAL dopo aspetta, e lo dice", async () => {
    stato.sal = [verbale(1, "bozza")];
    disegna();
    const attese = await screen.findByRole("region", { name: "Rate previste al SAL" });
    expect(attese).toHaveTextContent("SAL n. 2");
    expect(attese).toHaveTextContent("dopo la bozza n. 1");
    expect(screen.queryByRole("button", { name: "Prepara SAL" })).toBeNull();
  });

  it("una rata «al SAL» senza numero va bene per la bozza aperta: la si continua già collegata", async () => {
    stato.sal = [verbale(1, "bozza")];
    disegna(rate({ label: "A stato avanzamento", trigger_numero: null }));
    fireEvent.click(await screen.findByRole("button", { name: "Prepara SAL" }));
    expect(await screen.findByRole("heading", { name: "Modifica la bozza del SAL n. 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^A stato avanzamento ·/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("riaperta la bozza, la sua rata resta scelta e si può togliere e rimettere", async () => {
    stato.sal = [verbale(1, "bozza", { installment_id: "r1" })];
    disegna();
    fireEvent.click(await screen.findByRole("button", { name: "Continua la bozza n. 1" }));
    const rata = await screen.findByRole("button", { name: /^SAL 1 ·/ });
    expect(rata).toBeEnabled();
    expect(rata).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Nessuna" }));
    fireEvent.click(rata);
    expect(rata).toHaveAttribute("aria-pressed", "true");
  });

  it("una bozza superata da un SAL emesso si può solo eliminare", async () => {
    stato.sal = [verbale(2, "emesso"), verbale(1, "bozza")];
    disegna([]);
    const vecchia = await scheda(1);
    expect(within(vecchia).queryByRole("button", { name: "Modifica" })).toBeNull();
    expect(screen.getByRole("button", { name: "Nuovo verbale" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Nuovo verbale" })).toHaveAttribute("title", "Elimina prima la bozza del SAL n. 1");
    fireEvent.click(within(vecchia).getByRole("button", { name: "Elimina SAL" }));
    await waitFor(() => expect(stato.cancella).toHaveBeenCalledWith("sal_records"));
  });
});

describe("Le rate non lette", () => {
  // Prima si comportava come se non ce ne fossero: acconto da recuperare a zero, e la fattura fuori dalla sua rata.
  it("se la lettura fallisce lo dice, ferma SAL e fatture, e si riprova da lì", async () => {
    stato.sal = [verbale(1, "emesso", { installment_id: "r1" })];
    const riprova = vi.fn();
    disegna([], 20000, { statoRate: "errore", onRiprovaRate: riprova });
    const avviso = await screen.findByRole("alert");
    expect(avviso).toHaveTextContent("Le rate non si sono caricate");
    await scheda(1);
    expect(screen.getByRole("button", { name: "Nuovo verbale" })).toBeDisabled();
    apriMenu(await scheda(1));
    expect(await screen.findByRole("menuitem", { name: "Lettera di trasmissione" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Crea fattura" })).toBeNull();
    fireEvent.click(within(avviso).getByRole("button", { name: "Riprova", hidden: true }));
    expect(riprova).toHaveBeenCalledOnce();
  });

  it("mentre arrivano si aspetta, senza avvisi; quando ci sono si lavora", async () => {
    stato.sal = [verbale(1, "emesso", { installment_id: "r1" })];
    disegna([], 20000, { statoRate: "in_caricamento" });
    await scheda(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Nuovo verbale" })).toBeDisabled();
    cleanup();
    disegna(rate());
    expect(within(await scheda(1)).getByRole("button", { name: "Crea fattura" })).toBeEnabled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Nuovo verbale" })).toBeEnabled());
  });

  it("una bozza aperta aspetta anche lei", async () => {
    stato.sal = [verbale(1, "bozza")];
    disegna([], 20000, { statoRate: "errore" });
    expect(await screen.findByRole("button", { name: "Continua la bozza n. 1" })).toBeDisabled();
  });
});

describe("Dal verbale alla lettera e alla fattura", () => {
  it("la lettera si propone quando il verbale esce, non quando si salva la bozza", async () => {
    stato.sal = [verbale(1, "bozza")];
    disegna([]);
    const bozza = await scheda(1);
    fireEvent.click(within(bozza).getByRole("button", { name: "Modifica" }));
    fireEvent.click(await screen.findByRole("button", { name: "Controlla riepilogo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Salva le modifiche" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("sal_bozza_aggiorna", expect.objectContaining({ p_sal_id: "s1" })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(/Lettera del verbale/)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Emetti" }));
    expect(await screen.findByText("Lettera del verbale s1")).toBeInTheDocument();
  });

  it("dal SAL maturato si crea la fattura della sua rata", async () => {
    stato.sal = [verbale(1, "emesso", { installment_id: "r1" })];
    disegna();
    fireEvent.click(within(await scheda(1)).getByRole("button", { name: "Crea fattura" }));
    expect(creaFattura).toHaveBeenCalledWith({ salId: "s1", rataId: "r1" });
  });

  it("senza rata «Crea fattura» sta nel menu, e porta solo il verbale", async () => {
    stato.sal = [verbale(1, "emesso")];
    disegna([]);
    const s = await scheda(1);
    expect(within(s).queryByRole("button", { name: "Crea fattura" })).toBeNull();
    apriMenu(s);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Crea fattura" }));
    expect(creaFattura).toHaveBeenCalledWith({ salId: "s1", rataId: null });
  });

  it.each([
    ["su una bozza", () => { stato.sal = [verbale(1, "bozza", { installment_id: "r1" })]; }, {}],
    ["se la rata matura solo con l'approvazione", () => { stato.salMatura = "approvato"; }, {}],
    ["se la rata è già fatturata", () => undefined, { documento_fiscale_id: "f1" }],
    ["a chi non vede la fatturazione", () => { stato.fatturazione = false; }, {}],
  ] as Array<[string, () => void, Partial<Installment>]>)("non si crea fattura %s", async (_caso, prepara, rata) => {
    stato.sal = [verbale(1, "emesso", { installment_id: "r1" })];
    prepara();
    disegna(rate(rata));
    const s = await scheda(1);
    expect(within(s).queryByRole("button", { name: "Crea fattura" })).toBeNull();
    apriMenu(s);
    await screen.findByRole("menuitem", { name: "Lettera di trasmissione" });
    expect(screen.queryByRole("menuitem", { name: "Crea fattura" })).toBeNull();
  });

  it("se la fattura fatta non è il valore del SAL lo dice, con la differenza", async () => {
    stato.sal = [verbale(1, "emesso", { installment_id: "r1" })];
    disegna(rate({ amount: 5000, documento_fiscale_id: "f1" }));
    // 5.000 netti con l'IVA al 22% fanno 6.100
    expect(await scheda(1)).toHaveTextContent(/La fattura è di 5\.000,00\s*€; il SAL con l'IVA vale 6\.100,00\s*€: differenza 1\.100,00\s*€/);
  });
});

describe("Contratto, varianti e quantità", () => {
  const posa = (oggi: number) => ({ sal_voci: [{
    id: "v", descrizione: "Pavimenti", importo_contrattuale: 18000, percentuale_avanzamento: 100, importo_sal: 18000, note: null as string | null,
    sal_voci_sottofasi: [{ id: "d", sottofase_id: "x", descrizione: "Posa gres", posizione: 1, quantita_contratto: 1000, unita: "m²", quantita_a_oggi: oggi, percentuale_avanzamento: 100, importo_contrattuale: 18000, importo_sal: 18000 }],
  }] });

  it("i metri oltre il contratto si vedono sul verbale più recente, con quanto valgono e dove si sistemano", async () => {
    stato.sal = [verbale(2, "emesso", posa(1020)), verbale(1, "emesso", posa(1010))];
    disegna([]);
    const ultima = await scheda(2);
    // 20 m² × 18 €/m²
    expect(ultima).toHaveTextContent(/Posa gres: 20 m² oltre il contratto \(360,00\s*€\): non entra nel SAL, serve un lavoro extra\./);
    expect(await scheda(1)).not.toHaveTextContent("oltre il contratto");
    fireEvent.click(within(ultima).getByRole("button", { name: "Vai ai lavori extra" }));
    expect(apriVarianti).toHaveBeenCalledTimes(1);
  });

  it("a chi non vede gli importi si dicono i metri, non gli euro", async () => {
    stato.vedeImporti = false;
    stato.sal = [verbale(1, "emesso", posa(1020))];
    disegna([]);
    const s = await scheda(1);
    expect(s).toHaveTextContent("Posa gres: 20 m² oltre il contratto: non entra nel SAL, serve un lavoro extra.");
    expect(s).not.toHaveTextContent("€");
  });

  it("un'approvazione si registra anche se poi il contratto è sceso; un'emissione no", async () => {
    stato.sal = [verbale(1, "emesso")];
    disegna([], 15000);
    fireEvent.click(await screen.findByRole("button", { name: "Segna approvato" }));
    await waitFor(() => expect(stato.update).toHaveBeenCalledWith("sal_records", { stato: "approvato" }));
    cleanup();
    stato.update.mockClear();
    stato.sal = [verbale(1, "bozza")];
    disegna([], 15000);
    fireEvent.click(await screen.findByRole("button", { name: "Emetti" }));
    await waitFor(() => expect(stato.errore).toHaveBeenCalled());
    expect(stato.update).not.toHaveBeenCalled();
  });

  it("i numeri del riquadro sono quelli della commessa, non delle sole voci dell'ultimo SAL", async () => {
    stato.sal = [verbale(1, "emesso")];
    disegna([], 63200);
    await scheda(1);
    const numeri = screen.getByLabelText("Riepilogo dei SAL");
    for (const cifra of ["63.200,00", "5.000,00", "58.200,00"]) expect(numeri).toHaveTextContent(cifra);
  });
});

describe("Certificato di pagamento", () => {
  it("oltre il 20% di ritenuta non si salva: il motivo si legge e il certificato si può togliere", async () => {
    stato.sal = [verbale(1, "emesso", { sal_certificati: certificato })];
    stato.fasi = [{ id: "f1", name: "Opere", status: "in_corso", percentuale: 50, importo_venduto: 20000 }];
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: "Nuovo verbale" }));
    fireEvent.change(await screen.findByLabelText("Ritenuta di garanzia %"), { target: { value: "25" } });
    expect(screen.getByText("Ritenuta tra 0 e 20%, detrazioni non negative.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Controlla riepilogo" }));
    const salva = await screen.findByRole("button", { name: "Salva bozza SAL" });
    expect(salva).toBeDisabled();
    expect(screen.getByText("Ritenuta tra 0 e 20%, detrazioni non negative.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Togli il certificato" }));
    expect(salva).toBeEnabled();
  });

  it.each([
    ["approvato", "Il SAL è approvato: il certificato resta com'è."],
    ["firmato", "Il SAL è firmato: il certificato resta com'è."],
  ])("su un SAL %s il certificato non si tocca, e il menu dice perché", async (statoSal, motivo) => {
    stato.sal = [verbale(1, statoSal, { sal_certificati: certificato })];
    disegna([]);
    const s = await scheda(1);
    expect(within(s).queryByRole("button", { name: "Modifica certificato" })).toBeNull();
    apriMenu(s);
    const voce = await screen.findByRole("menuitem", { name: /^Modifica certificato/ });
    expect(voce).toHaveAttribute("aria-disabled", "true");
    expect(voce).toHaveTextContent(motivo);
    fireEvent.click(voce);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("su un SAL emesso si cambia dal menu, partendo da quello che c'è", async () => {
    stato.sal = [verbale(1, "emesso", { sal_certificati: certificato })];
    disegna([]);
    apriMenu(await scheda(1));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Modifica certificato" }));
    expect(await screen.findByRole("heading", { name: "Certificato di pagamento, SAL n. 1" })).toBeInTheDocument();
    expect(screen.getByLabelText("Ritenuta di garanzia %")).toHaveValue("5");
    expect(screen.getByText(/^Netto del certificato: 4\.750,00/)).toBeInTheDocument();
  });

  it("chi non modifica la commessa non ha «Modifica certificato» nel menu", async () => {
    stato.modifica = false;
    stato.sal = [verbale(1, "emesso", { sal_certificati: certificato })];
    disegna([]);
    apriMenu(await scheda(1));
    await screen.findByRole("menuitem", { name: "Lettera di trasmissione" });
    expect(screen.queryByRole("menuitem", { name: /Modifica certificato/ })).toBeNull();
  });
});

describe("Manda in firma", () => {
  it("chi firma legge i lavori di QUESTO SAL, non quelli dall'inizio (23/12/2026)", async () => {
    // SAL 2: 10.000 a tutto oggi, 5.000 nuovi; ritenuta 250 del periodo → netto 4.750. Prima diceva «Lavori di questo SAL 10.000».
    stato.sal = [
      verbale(2, "emesso", { sal_certificati: { ...certificato, lavori_contrattuali: 10000, ritenuta: 500, acconti_precedenti: 4750, netto: 4750 } }),
      verbale(1, "approvato", { sal_certificati: certificato }),
    ];
    disegna();
    fireEvent.click(within(await scheda(2)).getByRole("button", { name: /Manda in firma/ }));
    const finestra = within(await screen.findByRole("dialog"));
    expect(finestra.getByText("Lavori di questo SAL").nextSibling).toHaveTextContent("5.000,00");
    expect(finestra.getByText("Netto da liquidare").nextSibling).toHaveTextContent("4.750,00");
    expect(finestra.queryByText(/10\.000,00/)).toBeNull();
  });
});

describe("Il certificato di una bozza riaperta", () => {
  // Contratto 20.000, acconto incassato di 2.440 con l'IVA al 22%: 2.000 da recuperare in proporzione ai lavori.
  const acconto: Installment = { id: "a0", position: 0, label: "Acconto", type: "deposit", amount: 2440, is_paid: true, trigger_evento: "firma_contratto" };
  const riapri = async (certificatoSalvato: Record<string, unknown>) => {
    stato.sal = [verbale(1, "bozza", { sal_certificati: { ...certificato, ...certificatoSalvato } })];
    disegna([acconto]);
    fireEvent.click(await screen.findByRole("button", { name: "Continua la bozza n. 1" }));
    await screen.findByRole("heading", { name: "Modifica la bozza del SAL n. 1" });
  };
  const conto = () => screen.getByLabelText("Certificato di pagamento", { selector: "dl" });
  const scriviPercentuale = (valore: string) => fireEvent.change(screen.getByLabelText("Avanzamento cumulativo (%)"), { target: { value: valore } });

  it("il recupero dell'acconto segue i lavori: riaprirla non lo inchioda", async () => {
    await riapri({ recupero_anticipazione: 500, netto: 4250 });
    expect(screen.getByLabelText("Recupero acconto (totale a oggi)")).toHaveValue("");
    // 25%: 5.000 − 250 − 500
    expect(conto()).toHaveTextContent(/Netto del certificato4\.250,00/);
    scriviPercentuale("50");
    // 50%: 10.000 − 500 − 1.000. Prima il recupero restava 500 e il netto usciva 9.000.
    expect(conto()).toHaveTextContent(/Recupero anticipazione-1\.000,00/);
    expect(conto()).toHaveTextContent(/Netto del certificato8\.500,00/);
    expect(screen.queryByRole("button", { name: /Usa il calcolo/ })).toBeNull();
  });

  it("un recupero scritto a mano resta, e si può tornare al calcolo", async () => {
    await riapri({ recupero_anticipazione: 300, netto: 4450 });
    const campo = screen.getByLabelText("Recupero acconto (totale a oggi)");
    expect(campo).toHaveValue("300");
    scriviPercentuale("50");
    expect(conto()).toHaveTextContent(/Netto del certificato9\.200,00/);
    fireEvent.click(screen.getByRole("button", { name: /^Usa il calcolo: 1\.000,00/ }));
    expect(campo).toHaveValue("");
    expect(conto()).toHaveTextContent(/Netto del certificato8\.500,00/);
  });

  it("l'arrotondamento scelto nella bozza torna premuto", async () => {
    await riapri({ recupero_anticipazione: 500, rinviato: 50, netto: 4200 });
    expect(screen.getByRole("button", { name: "a 100 €" })).toHaveAttribute("aria-pressed", "true");
    expect(conto()).toHaveTextContent(/Netto del certificato4\.200,00/);
  });

  it("quanto era variante resta diviso anche dopo il salvataggio", async () => {
    await riapri({ lavori_contrattuali: 4000, varianti: 1000, recupero_anticipazione: 500, netto: 4250 });
    scriviPercentuale("50");
    fireEvent.click(screen.getByRole("button", { name: "Controlla riepilogo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Salva le modifiche" }));
    await waitFor(() => expect(stato.salvaCertificato).toHaveBeenCalledWith(expect.objectContaining({
      sal_id: "s1", lavori_contrattuali: 9000, varianti: 1000, ritenuta: 500, recupero_anticipazione: 1000, netto: 8500,
    })));
  });
});

describe("Lettura e scrittura dei numeri", () => {
  it("«8.000,00» vale ottomila; quello che non si legge si segna sul campo", async () => {
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: "Crea verbale" }));
    const importo = screen.getByRole("textbox", { name: "Importo contrattuale netto (€)" });
    fireEvent.change(importo, { target: { value: "8.000,00" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Avanzamento cumulativo (%)" }), { target: { value: "50" } });
    expect(screen.getByLabelText("Riepilogo economico del verbale")).toHaveTextContent("4.000,00");
    fireEvent.change(importo, { target: { value: "ottomila" } });
    expect(importo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Non si legge: scrivi per esempio 8.000,00")).toBeInTheDocument();
    // E nell'elenco delle fasi, dove restava «50% a oggi · 0,00 €» come se fosse a posto.
    expect(screen.getByRole("navigation", { name: "Fasi del verbale" })).toHaveTextContent("Da correggere");
  });

  it("una quantità che non si legge ferma il riepilogo, non solo il salvataggio", async () => {
    stato.sal = [{ ...verbale(1, "bozza"), sal_voci: [{
      id: "v", descrizione: "Pavimenti", importo_contrattuale: 18000, percentuale_avanzamento: 50, importo_sal: 9000, note: null,
      sal_voci_sottofasi: [{ id: "d", sottofase_id: "x", descrizione: "Posa gres", posizione: 0, quantita_contratto: 1000, unita: "m²", quantita_a_oggi: 500, percentuale_avanzamento: 50, importo_contrattuale: 18000, importo_sal: 9000 }],
    }] }];
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: "Continua la bozza n. 1" }));
    fireEvent.change(await screen.findByLabelText("Quantità a oggi di Posa gres"), { target: { value: "cinquecento" } });
    fireEvent.click(screen.getByRole("button", { name: "Controlla riepilogo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Voce 1, «Pavimenti», «Posa gres»: la quantità non si legge, scrivila come «12,5».");
    expect(screen.queryByRole("region", { name: "Controllo del verbale SAL" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Quantità a oggi di Posa gres"), { target: { value: "750" } });
    fireEvent.click(screen.getByRole("button", { name: "Controlla riepilogo" }));
    expect(await screen.findByRole("region", { name: "Controllo del verbale SAL" })).toHaveTextContent("75%");
  });

  it("la nota per il cliente si apre dalla riga, e resta scritta nel verbale", async () => {
    stato.sal = [verbale(1, "bozza")];
    disegna([]);
    fireEvent.click(await screen.findByRole("button", { name: "Continua la bozza n. 1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi nota per il cliente" }));
    fireEvent.change(screen.getByLabelText("Note voce · visibili al cliente"), { target: { value: "Escluso il battiscopa" } });
    expect(screen.queryByRole("button", { name: "Aggiungi nota per il cliente" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Controlla riepilogo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Salva le modifiche" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("sal_bozza_aggiorna", expect.objectContaining({
      p_voci: [expect.objectContaining({ descrizione: "Opere", note: "Escluso il battiscopa" })],
    })));
  });

  it("niente riquadri con la freccia, né nella pagina né nel modulo", async () => {
    stato.sal = [verbale(1, "emesso", { sal_certificati: certificato, installment_id: "r1" })];
    disegna();
    await scheda(1);
    expect(document.querySelector("details, summary")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo verbale" }));
    await screen.findByRole("heading", { name: "Nuova bozza SAL" });
    expect(document.querySelector("details, summary")).toBeNull();
    expect(screen.getByRole("heading", { name: "Pagamento, ritenute e note" })).toBeVisible();
  });
});
