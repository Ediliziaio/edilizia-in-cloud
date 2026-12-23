/**
 * Listino e «Manodopera e servizi»: i numeri scritti a mano si leggono all'italiana (23/12/2026).
 *
 * Griglia dei prezzi, matrici dei fornitori, analisi del prezzo, listino infissi, posa associata, costi e
 * prezzi delle voci stavano in campi `type="number"` (o si leggevano con `replace(",", ".")`): «1.250» si
 * salvava 1,25, senza dirlo. I componenti sono quelli veri: si batte un tasto alla volta e si guarda cosa
 * arriva al database.
 */
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { articoloEsempio } from "@/lib/listino/esempiListino";
import type { DatiLegami } from "@/lib/listino/associazioni";
import type { Tariffa } from "@/pages/azienda/settings/SettingsTariffe/types";
import { battiTasti, IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";
import { changeFormControl } from "../helpers/changeFormControl";

type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({
  scritture: [] as Array<{ tabella: string; op: string; dati: unknown }>,
  righe: {} as Record<string, unknown[]>,
  nessuno: [] as unknown[],
  celle: [] as unknown[],
  cella: vi.fn(), togliCella: vi.fn(), standard: vi.fn(), variante: vi.fn(), legame: vi.fn(), fornitore: vi.fn(), linea: vi.fn(), errore: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const tabella = (nome: string) => {
    let op = "select";
    const q: Record<string, unknown> = {};
    for (const passo of ["select", "eq", "neq", "is", "in", "not", "or", "order", "limit"]) q[passo] = () => q;
    for (const azione of ["insert", "update", "delete"]) q[azione] = (dati: unknown) => { op = azione; m.scritture.push({ tabella: nome, op, dati }); return q; };
    q.single = () => Promise.resolve({ data: { id: "nuovo" }, error: null });
    q.maybeSingle = () => Promise.resolve({ data: null, error: null });
    q.then = (avanti: (r: unknown) => unknown) =>
      Promise.resolve({ data: op === "select" ? m.righe[nome] ?? m.nessuno : [{ id: "x" }], error: null }).then(avanti);
    return q;
  };
  return { supabase: { from: tabella, rpc: () => Promise.resolve({ data: m.nessuno, error: null }) } };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-1" }));
vi.mock("@/hooks/useUserPermissions", () => ({ useUserPermissions: () => ({ data: { can_view_costs: true } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: m.errore, info: vi.fn() } }));
vi.mock("@/hooks/useStandardSerramenti", () => ({ useStandardSerramenti: () => ({ mutate: m.standard, isPending: false }) }));
vi.mock("@/features/serramenti-listini/hooks/useGridCells", () => ({
  useGridCells: () => ({ cells: m.celle, isLoading: false, isError: false, refetch: vi.fn() }),
  useGridCellMutations: () => ({ upsert: { mutateAsync: m.cella }, remove: { mutateAsync: m.togliCella } }),
}));
vi.mock("@/features/serramenti-listini/hooks/useSupplierCatalogs", () => ({
  useSupplierCatalogMutations: () => ({ create: { mutateAsync: m.fornitore }, update: { mutateAsync: ({ patch }: { patch: Riga }) => m.fornitore(patch) } }),
}));
vi.mock("@/features/serramenti-listini/hooks/useSupplierProductLines", () => ({
  useSupplierProductLineMutations: () => ({ create: { mutateAsync: m.linea }, update: { mutateAsync: ({ patch }: { patch: Riga }) => m.linea(patch) } }),
}));
vi.mock("@/features/serramenti-listini/components/ImportMatriceDialog", () => ({ ImportMatriceDialog: (): null => null }));
vi.mock("@/components/listino/TariffaProdottiCollegati", () => ({ TariffaProdottiCollegati: (): null => null }));
vi.mock("@/hooks/useTariffaVarianti", () => ({
  useTariffaVarianti: () => ({ data: m.righe.varianti ?? m.nessuno, isLoading: false }),
  useTariffaVariantiMutations: () => ({
    createVariante: { mutateAsync: m.variante }, updateVariante: { mutateAsync: ({ patch }: { patch: Riga }) => m.variante(patch) },
    setDefault: { mutateAsync: vi.fn() }, disableVariante: { mutateAsync: vi.fn() },
  }),
}));

import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { AnalisiPrezzoDialog } from "@/components/listino/AnalisiPrezzoDialog";
import { GestioneLegami } from "@/components/listino/AssociazioniListino";
import { FamilyGridEditor } from "@/components/listino/FamilyGridEditor";
import { ImpostaStandardSerramentiDialog } from "@/components/listino/ImpostaStandardSerramentiDialog";
import { BulkPriceAdjustDialog } from "@/components/settings/BulkPriceAdjustDialog";
import { PrezzoDalCostoDialog } from "@/components/settings/PrezzoDalCostoDialog";
import { TariffaVariantiEditor } from "@/components/settings/TariffaVariantiEditor";
import { MatriceEditor } from "@/features/serramenti-listini/components/MatriceEditor";
import { SupplierCatalogFormDialog } from "@/features/serramenti-listini/components/SupplierCatalogFormDialog";
import { SupplierProductLineFormDialog } from "@/features/serramenti-listini/components/SupplierProductLineFormDialog";
import { TariffaDialog } from "@/pages/azienda/settings/SettingsTariffe";

Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const monta = (contenuto: ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <ConfirmProvider>{contenuto}</ConfirmProvider>
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  m.scritture = [];
  m.righe = {};
  m.celle = [];
  m.cella.mockResolvedValue(undefined);
  m.togliCella.mockResolvedValue(undefined);
  m.variante.mockResolvedValue(undefined);
  m.legame.mockResolvedValue(undefined);
});
afterEach(cleanup);

const bottone = (nome: string | RegExp) => screen.getByRole("button", { name: nome });
const premi = (nome: string | RegExp) => fireEvent.click(bottone(nome));
const scritto = (tabella: string, op: string) => m.scritture.find((s) => s.tabella === tabella && s.op === op)?.dati as Riga | undefined;
/** Il campo sotto un'etichetta, che sia collegata o no. */
const sotto = (etichetta: string | RegExp) => screen.getByText(etichetta, { selector: "label" }).closest("div")!.querySelector("input")!;

// ─── le finestre ───────────────────────────────────────────────────────────────────────────────────
const griglia = async (campo: string, props: Partial<Parameters<typeof FamilyGridEditor>[0]> = {}, prezzi: Riga = {}) => {
  m.righe.listino_griglia = [{ id: "g1", family_id: "f1", valore_x: 1000, valore_y: 1200, prezzo_vendita: 600, prezzo_acquisto: 200, ...prezzi }];
  monta(<FamilyGridEditor familyId="f1" asseXLabel="Larghezza" asseYLabel="Altezza" {...props} />);
  return screen.findByPlaceholderText(campo);
};
const matrice = (prezzo = 600) => {
  m.celle = [{ id: "g1", family_id: "f1", axis_config: null, valore_x: 1000, valore_y: 1200, prezzo_vendita: prezzo, prezzo_acquisto: 300, supplier_catalog_id: "s1", supplier_product_line_id: "l1", note: null }];
  monta(<MatriceEditor familyId="f1" familyNome="Finestra"
    supplier={{ id: "s1", nome: "Fornitore", sconto_default: 0.5 } as Parameters<typeof MatriceEditor>[0]["supplier"]}
    productLine={{ id: "l1", nome: "Linea", sconto_override: null, ricarico_default: 0.3 } as Parameters<typeof MatriceEditor>[0]["productLine"]} />);
  return screen.getByLabelText("Prezzo listino 1000×1200 mm");
};
const analisi = async (campo: string) => {
  monta(<AnalisiPrezzoDialog tariffa={{ id: "t1", nome: "Posa", unita: "mq", unita_fatturazione: "mq", prezzo_vendita: 40 }} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Manodopera" }));
  fireEvent.change(screen.getByPlaceholderText("Descrizione (es. Operaio specializzato)"), { target: { value: "Operaio" } });
  return screen.getByLabelText(campo);
};
const componente = () => (scritto("analisi_prezzo_componenti", "insert") as unknown as Riga[] | undefined)?.[0];
const infissi = (prezzo = { vendita: 600, acquisto: 0 }, differenza = 0) => {
  monta(<ImpostaStandardSerramentiDialog open onOpenChange={vi.fn()} companyId="azienda-1" prezzoIniziale={prezzo}
    famiglie={[{ id: "f1", nome: "Finestra 2 ante", vertical: "serramenti" }]}
    lineeIniziali={[{ nome: "Base", materiale: "PVC", differenzaPct: 0 }, { nome: "Alta", materiale: "PVC", differenzaPct: differenza }]} />);
};
const standard = () => m.standard.mock.calls[0]?.[0].standard;
const campoInfissi = (etichetta: string, prezzo?: { vendita: number; acquisto: number }) => { infissi(prezzo); return sotto(etichetta); };
const differenzaLinea = () => bottone("Togli la linea Alta").parentElement!.querySelectorAll("input")[2];

const voceSalvata = (x: Partial<Tariffa> = {}): Tariffa => ({
  id: "t1", company_id: "azienda-1", nome: "Posa", tipo: "posa", unita_fatturazione: "pz", prezzo_vendita: 100, costo_interno: 60, attivo: true, custom_field_values: {}, ...x,
}) as Tariffa;
const voce = (props: Partial<Parameters<typeof TariffaDialog>[0]> = {}) => {
  monta(<TariffaDialog open onClose={vi.fn()} editing={null} companyId="azienda-1" isAdmin currentVertical="bagno" onSaved={vi.fn()} {...props} />);
  if (!props.editing) fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Posa" } });
};
const voceDaSalvare = () => scritto("tariffe_aziendali", "insert") ?? scritto("tariffe_aziendali", "update");
const costoDi = () => (voceDaSalvare()?.custom_field_values as { _costo_lavorazione: Riga } | undefined)?._costo_lavorazione;
const risorsa = () => (costoDi()?.risorse as Riga[] | undefined)?.[0];
const conCosto = (costo: string) => fireEvent.change(screen.getByLabelText("Costo diretto"), { target: { value: costo } });
const squadraInterna = () => {
  voce();
  premi(/^Squadra interna/);
  premi("Aggiungi operatore / qualifica");
  fireEvent.change(screen.getByLabelText("Ore per operatore 1"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Costo orario operatore 1"), { target: { value: "30" } });
};

const dalCosto = () => monta(<PrezzoDalCostoDialog open onClose={vi.fn()} modo="applica" items={[voceSalvata()]} companyId="azienda-1"
  speseGenerali={0} sogliaMinima={10} ricaricoObiettivo={50} onApplied={vi.fn()} />);
const variante = () => {
  monta(<TariffaVariantiEditor tariffaId="t1" costoDefault={60} />);
  premi("Aggiungi variante");
  fireEvent.change(screen.getByPlaceholderText("Es. Subappalto Bianchi, Squadra interna"), { target: { value: "Squadra Nord" } });
  return sotto("Costo unitario € *");
};
const adegua = () => {
  monta(<BulkPriceAdjustDialog open onClose={vi.fn()} items={[voceSalvata()]} isAdmin companyId="azienda-1" onApplied={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: "Importo fisso" }));
  return screen.getByLabelText("Valore");
};
const posaAssociata = () => {
  const dati = {
    prodotti: [{ ...articoloEsempio("a", "Modulo", { macrocategoria_id: "tipo" }), company_id: "azienda-1", updated_at: "2026-12-23" }],
    tipi: [{ id: "tipo", nome: "Tipo", attivo: true, verticali_abilitati: [] }], linee: [], kit: [], tariffe: [{ id: "t", nome: "Installazione", unita_fatturazione: "pz" }],
  } as unknown as DatiLegami;
  monta(<GestioneLegami {...dati} companyId="azienda-1" puoKit={false} chiudi={vi.fn()} apri={vi.fn()} sposta={vi.fn()} errore={false} riprova={vi.fn()} salva={m.legame} salvaAree={vi.fn()} />);
  fireEvent.click(screen.getByLabelText("Seleziona Modulo"));
  changeFormControl(screen.getByLabelText("Tariffa"), { target: { value: "t" } });
  return screen.getByLabelText("Quantità posa");
};

const fornitore = (props: Partial<Parameters<typeof SupplierCatalogFormDialog>[0]> = {}) => {
  monta(<SupplierCatalogFormDialog open onOpenChange={vi.fn()} {...props} />);
  if (!props.initial) fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Fornitore Nord" } });
  return screen.getByLabelText("Sconto di default (%)");
};
const lineaFornitore = (props: Partial<Parameters<typeof SupplierProductLineFormDialog>[0]> = {}) => {
  monta(<SupplierProductLineFormDialog open onOpenChange={vi.fn()} supplierCatalogId="s1" {...props} />);
  if (!props.initial) fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Linea 76" } });
  return screen.getByLabelText("Ricarico azienda (%)");
};

// ─── un campo per riga ─────────────────────────────────────────────────────────────────────────────
interface Campo {
  nome: string;
  apri: () => HTMLElement | Promise<HTMLElement>;
  salva: string | RegExp;
  /** Un secondo passo prima del salvataggio. */
  poi?: () => void;
  /** Il numero arrivato a chi salva; `undefined` se non ha salvato nessuno. */
  salvato: () => unknown;
}
const CAMPI: Campo[] = [
  { nome: "griglia, prezzo di vendita", apri: () => griglia("Vend. €"), salva: "Salva griglia", salvato: () => scritto("listino_griglia", "update")?.prezzo_vendita },
  { nome: "griglia, prezzo di acquisto", apri: () => griglia("Acq. €"), salva: "Salva griglia", salvato: () => scritto("listino_griglia", "update")?.prezzo_acquisto },
  { nome: "griglia a ricarico, prezzo di acquisto", apri: () => griglia("Acq. €", { prezzoBaseMode: "acquisto_markup", markupTipo: "percentuale", markupValore: 50 }),
    salva: "Salva griglia", salvato: () => scritto("listino_griglia", "update")?.prezzo_acquisto },
  { nome: "matrice del fornitore", apri: () => matrice(), salva: /^Salva matrice/, salvato: () => m.cella.mock.calls[0]?.[0].prezzo_vendita },
  { nome: "analisi, quantità", apri: () => analisi("Quantità"), salva: "Salva analisi", salvato: () => componente()?.quantita },
  { nome: "analisi, prezzo unitario", apri: () => analisi("Prezzo unitario"), salva: "Salva analisi", salvato: () => componente()?.prezzo_unitario },
  { nome: "analisi, spese generali", apri: () => analisi("Spese generali %"), salva: "Salva analisi", salvato: () => scritto("analisi_prezzo", "insert")?.spese_generali_pct },
  { nome: "analisi, utile", apri: () => analisi("Utile %"), salva: "Salva analisi", salvato: () => scritto("analisi_prezzo", "insert")?.utile_pct },
  { nome: "infissi, vendita al metro quadro", apri: () => campoInfissi("Vendita €/mq"), salva: /^Applica a/, salvato: () => standard()?.prezzoVenditaMq },
  { nome: "infissi, acquisto al metro quadro", apri: () => campoInfissi("Acquisto €/mq", { vendita: 9000, acquisto: 100 }), salva: /^Applica a/, salvato: () => standard()?.prezzoAcquistoMq },
  { nome: "infissi, differenza della linea", apri: () => { infissi(); return differenzaLinea(); }, salva: /^Applica a/, salvato: () => standard()?.linee[1].differenzaPct },
  { nome: "infissi, colore standard", apri: () => campoInfissi("Colore standard %"), salva: /^Applica a/, salvato: () => standard()?.colore.standardPct },
  { nome: "infissi, colore fuori standard", apri: () => campoInfissi("Colore fuori standard %"), salva: /^Applica a/, salvato: () => standard()?.colore.fuoriStandardPct },
  { nome: "infissi, vetro antisonoro", apri: () => campoInfissi("Vetro antisonoro %"), salva: /^Applica a/, salvato: () => standard()?.vetro.antisonoroPct },
  { nome: "infissi, vetro antisfondamento", apri: () => campoInfissi("Vetro antisfondamento %"), salva: /^Applica a/, salvato: () => standard()?.vetro.antisfondamentoPct },
  { nome: "voce, costo diretto", apri: () => { voce(); return screen.getByLabelText("Costo diretto"); }, salva: "Salva", salvato: () => voceDaSalvare()?.costo_interno },
  { nome: "voce, ricarico", apri: () => { voce(); conCosto("100"); return screen.getByLabelText("Ricarico sul costo %"); }, salva: "Salva", salvato: () => voceDaSalvare()?.ricarico_pct },
  { nome: "voce, prezzo libero", apri: () => { voce(); fireEvent.click(screen.getByRole("radio", { name: "Prezzo libero" })); return screen.getByLabelText(/^Prezzo di vendita/); },
    salva: "Salva", salvato: () => voceDaSalvare()?.prezzo_vendita },
  { nome: "voce, piano aggiuntivo", apri: () => { voce({ editing: voceSalvata({ tipo: "tiro_piano" }) }); return screen.getByLabelText("Prezzo piano aggiuntivo €"); },
    salva: "Salva", salvato: () => voceDaSalvare()?.prezzo_piano_aggiuntivo },
  { nome: "voce, costo orario", apri: () => { squadraInterna(); return screen.getByLabelText("Costo orario operatore 1"); }, salva: "Salva", salvato: () => risorsa()?.costo_orario },
  { nome: "voce, ore per persona", apri: () => { squadraInterna(); return screen.getByLabelText("Ore per operatore 1"); }, salva: "Salva", salvato: () => risorsa()?.ore },
  { nome: "voce, altri costi interni", apri: () => { squadraInterna(); return screen.getByLabelText("Altri costi interni"); }, salva: "Salva", salvato: () => costoDi()?.altri_costi_interni },
  { nome: "voce, costo del subappalto", apri: () => { voce(); premi(/^Subappalto/); return screen.getByLabelText("Costo subappalto"); }, salva: "Salva", salvato: () => costoDi()?.subappalto },
  { nome: "prezzo dal costo, ricarico", apri: () => { dalCosto(); return screen.getByLabelText("Ricarico sul costo %"); }, salva: /^Aggiorna/, salvato: () => scritto("tariffe_aziendali", "update")?.ricarico_pct },
  { nome: "variante di costo", apri: variante, salva: "Crea variante", salvato: () => m.variante.mock.calls[0]?.[0].costo },
  { nome: "adegua prezzi, importo fisso", apri: adegua, salva: /^Applica a/,
    salvato: () => { const v = scritto("tariffe_aziendali", "update")?.prezzo_vendita as number | undefined; return v && Number((v - 100).toFixed(4)); } },
  { nome: "linea del fornitore, ricarico", apri: lineaFornitore, salva: "Crea linea", salvato: () => { const r = m.linea.mock.calls[0]?.[0].ricarico_default; return r && Number((r * 100).toFixed(4)); } },
  { nome: "posa associata, quantità", apri: posaAssociata, salva: "Verifica modifiche", poi: () => premi("Conferma"), salvato: () => m.legame.mock.calls[0]?.[1].posa_quantita_default },
];

describe.each(CAMPI)("$nome", ({ apri, salva, poi, salvato }) => {
  it.each(IMPORTI_BATTUTI)("«%s» si salva %s", async (testo, letto) => {
    const campo = await apri();
    riscrivi(campo, testo);
    expect(campo).toHaveValue(testo);
    await waitFor(() => expect(bottone(salva)).toBeEnabled());
    premi(salva);
    poi?.();
    await waitFor(() => expect(salvato()).toBe(letto));
  });

  it("«12o» resta nel campo col motivo e non si salva", async () => {
    const campo = await apri();
    riscrivi(campo, "12o");
    fireEvent.blur(campo);
    expect(campo).toHaveValue("12o");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Numero non valido")).toBeInTheDocument();
    const conferma = screen.queryByRole("button", { name: salva });
    if (conferma) fireEvent.click(conferma);
    await Promise.resolve();
    expect(salvato()).toBeUndefined();
  });
});

describe("un prezzo già salvato con tre decimali non cambia grandezza", () => {
  it("nella griglia si vede «1,234», e aggiungendo una cifra diventa 1,2345", async () => {
    const campo = await griglia("Vend. €", {}, { prezzo_vendita: 1.234 });
    expect(campo).toHaveValue("1,234");
    battiTasti(campo, "5");
    premi("Salva griglia");
    await waitFor(() => expect(scritto("listino_griglia", "update")?.prezzo_vendita).toBe(1.2345));
  });

  it("nella matrice del fornitore", async () => {
    const campo = matrice(1.234);
    expect(campo).toHaveValue("1,234");
    battiTasti(campo, "5");
    premi(/^Salva matrice/);
    await waitFor(() => expect(m.cella.mock.calls[0]?.[0].prezzo_vendita).toBe(1.2345));
  });

  it("nella finestra della voce: riaperta e salvata, costo e prezzi restano quelli", async () => {
    voce({ editing: voceSalvata({ tipo: "tiro_piano", prezzo_vendita: 31.625, costo_interno: 12.125, prezzo_piano_aggiuntivo: 1.375, incidenza_manodopera_pct: 0.3162 }) });
    expect(screen.getByLabelText("Costo diretto")).toHaveValue("12,125");
    expect(screen.getByLabelText(/^Prezzo di vendita/)).toHaveValue("31,625");
    expect(screen.getByLabelText("Prezzo piano aggiuntivo €")).toHaveValue("1,375");
    expect(screen.getByLabelText("Incidenza manodopera %")).toHaveValue("31,62");
    premi("Salva");
    await waitFor(() => expect(voceDaSalvare()).toMatchObject({ prezzo_vendita: 31.625, costo_interno: 12.125, prezzo_piano_aggiuntivo: 1.375, incidenza_manodopera_pct: 0.3162 }));
  });

  it("nella variante di costo riaperta", async () => {
    m.righe.varianti = [{ id: "v1", nome: "Squadra", costo: 12.125, attivo: true, modalita_contabile: "forfait", valid_from: "2026-01-01" }];
    monta(<TariffaVariantiEditor tariffaId="t1" costoDefault={60} />);
    fireEvent.click(screen.getByTitle("Modifica"));
    expect(sotto("Costo unitario € *")).toHaveValue("12,125");
    premi("Aggiorna");
    await waitFor(() => expect(m.variante.mock.calls[0]?.[0].costo).toBe(12.125));
  });
});

describe("griglia dei prezzi", () => {
  it("in una taglia nuova l'acquisto parte da 0: «1.250» battuto dopo lo zero vale 1250", async () => {
    const vendita = await griglia("Vend. €");
    fireEvent.change(screen.getAllByPlaceholderText("Aggiungi valore")[0], { target: { value: "1500" } });
    fireEvent.keyDown(screen.getAllByPlaceholderText("Aggiungi valore")[0], { key: "Enter" });
    battiTasti(screen.getAllByPlaceholderText("Vend. €")[1], "1.990,50");
    battiTasti(screen.getAllByPlaceholderText("Acq. €")[1], "1.250");
    expect(vendita).toHaveValue("600");
    premi("Salva griglia");
    await waitFor(() => expect((scritto("listino_griglia", "insert") as unknown as Riga[] | undefined)?.[0]).toMatchObject({ valore_x: 1500, prezzo_vendita: 1990.5, prezzo_acquisto: 1250 }));
  });

  it("una misura scritta «2.000» è di duemila millimetri, non di due", async () => {
    await griglia("Vend. €");
    const larghezza = screen.getAllByPlaceholderText("Aggiungi valore")[0];
    battiTasti(larghezza, "2.000");
    fireEvent.keyDown(larghezza, { key: "Enter" });
    expect(screen.getByRole("columnheader", { name: "2000" })).toBeInTheDocument();
  });

  it("il cestino toglie anche un prezzo che non si legge, e si può salvare di nuovo", async () => {
    const campo = await griglia("Vend. €");
    riscrivi(campo, "12o");
    expect(bottone("Salva griglia")).toBeDisabled();
    premi("Svuota cella 1000×1200");
    expect(screen.getByPlaceholderText("Vend. €")).toHaveValue("");
    expect(screen.queryByText("Numero non valido")).toBeNull();
    expect(bottone("Salva griglia")).toBeEnabled();
  });

  it("svuotare tutti e due i prezzi toglie la taglia, come prima", async () => {
    const vendita = await griglia("Vend. €");
    riscrivi(vendita, "");
    riscrivi(screen.getByPlaceholderText("Acq. €"), "");
    premi("Salva griglia");
    await waitFor(() => expect(m.scritture.map((s) => s.op)).toEqual(["delete"]));
  });
});

describe("matrice del fornitore", () => {
  it("un prezzo che non si legge non cancella la cella salvata", () => {
    const campo = matrice();
    riscrivi(campo, "12o");
    expect(bottone(/^Salva matrice/)).toBeDisabled();
    expect(m.togliCella).not.toHaveBeenCalled();
  });

  it("svuotata, la cella si toglie dal listino", async () => {
    riscrivi(matrice(), "");
    premi(/^Salva matrice/);
    await waitFor(() => expect(m.togliCella).toHaveBeenCalledWith({ id: "g1", familyId: "f1" }));
    expect(m.cella).not.toHaveBeenCalled();
  });
});

describe("sconto del fornitore", () => {
  it("«12,5» si salva 12,5%; «1.250» è oltre cento e si rifiuta, prima passava per 1,25%", async () => {
    const sconto = fornitore();
    riscrivi(sconto, "1.250");
    premi("Crea fornitore");
    expect(m.errore).toHaveBeenCalledWith("Lo sconto deve essere un numero tra 0 e 100");
    expect(m.fornitore).not.toHaveBeenCalled();
    riscrivi(sconto, "12,5");
    premi("Crea fornitore");
    await waitFor(() => expect(m.fornitore.mock.calls[0]?.[0].sconto_default).toBe(0.125));
  });

  it("riaperti, sconto e ricarico si vedono con la virgola e restano quelli", async () => {
    expect(fornitore({ initial: { id: "s1", nome: "Fornitore Nord", sconto_default: 0.1235, attivo: true } as never })).toHaveValue("12,35");
    premi("Salva modifiche");
    await waitFor(() => expect(m.fornitore.mock.calls[0]?.[0].sconto_default).toBeCloseTo(0.1235, 10));
    cleanup();
    expect(lineaFornitore({ initial: { id: "l1", nome: "Linea 76", materiale: "pvc", ricarico_default: 0.5, sconto_override: 0.075, attivo: true } as never })).toHaveValue("50");
    const sconto = screen.getByLabelText("Sconto override fornitore (%)");
    expect(sconto).toHaveValue("7,5");
    riscrivi(sconto, "7,o");
    expect(sconto).toHaveAttribute("aria-invalid", "true");
    premi("Salva modifiche");
    expect(m.linea).not.toHaveBeenCalled();
    riscrivi(sconto, "");
    premi("Salva modifiche");
    await waitFor(() => expect(m.linea.mock.calls[0]?.[0]).toMatchObject({ ricarico_default: 0.5, sconto_override: null }));
  });
});

describe("listino infissi", () => {
  it("una linea che costa meno si scrive col meno", () => {
    infissi();
    riscrivi(differenzaLinea(), "-8,5");
    premi(/^Applica a/);
    expect(standard().linee[1].differenzaPct).toBe(-8.5);
  });

  it("con un numero che non si legge non si vede un'anteprima inventata", () => {
    infissi();
    riscrivi(sotto("Vendita €/mq"), "6oo");
    expect(screen.queryByText(/Come viene una finestra/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN/);
  });
});

describe("finestra della voce", () => {
  it.each([["37,5", 60], ["20", 25]])("il margine «%s» dà il ricarico %d", async (margine, ricarico) => {
    voce();
    conCosto("100");
    riscrivi(screen.getByLabelText("oppure margine %"), margine);
    expect(screen.getByLabelText("Ricarico sul costo %")).toHaveValue(String(ricarico));
    premi("Salva");
    await waitFor(() => expect(voceDaSalvare()?.ricarico_pct).toBe(ricarico));
  });

  it("l'incidenza della manodopera si legge con la virgola, e se non si legge ferma il salvataggio", async () => {
    voce({ editing: voceSalvata() });
    const incidenza = screen.getByLabelText("Incidenza manodopera %");
    riscrivi(incidenza, "3o");
    expect(incidenza).toHaveAttribute("aria-invalid", "true");
    expect(bottone("Salva")).toBeDisabled();
    expect(screen.getByText("Incidenza manodopera % deve essere un numero positivo o zero")).toBeInTheDocument();
    riscrivi(incidenza, "12,5");
    premi("Salva");
    await waitFor(() => expect(voceDaSalvare()?.incidenza_manodopera_pct).toBe(0.125));
  });

  it("un costo che non si legge ferma il salvataggio anche nella modalità non scelta, e si dice quale", () => {
    voce();
    conCosto("100");
    premi("Confronta le altre modalità");
    riscrivi(screen.getByLabelText("Costo subappalto"), "12o");
    expect(bottone("Salva")).toBeDisabled();
    expect(screen.getByText("Costo subappalto deve essere un numero positivo o zero")).toBeInTheDocument();
    riscrivi(screen.getByLabelText("Costo subappalto"), "120");
    expect(bottone("Salva")).toBeEnabled();
  });

  it("il costo ufficiale copiato nel campo resta quello, anche con tre decimali", () => {
    voce({ costoUfficiale: { provincia: "Milano", anno: 2026, costi: { comune: 28.125 } } as Parameters<typeof TariffaDialog>[0]["costoUfficiale"], editing: voceSalvata({ tipo: "manodopera", unita_fatturazione: "h" }) });
    fireEvent.click(screen.getByRole("button", { name: /28,13/ }));
    expect(screen.getByLabelText("Costo diretto")).toHaveValue("28,125");
  });
});

it("analisi: con un prezzo che non si legge non si salva e non si applica, e non compare «NaN €»", async () => {
  riscrivi(await analisi("Prezzo unitario"), "2o");
  expect(bottone("Salva analisi")).toBeDisabled();
  expect(bottone(/^Salva e applica/)).toBeDisabled();
  expect(within(screen.getByRole("dialog")).queryByText(/NaN/)).toBeNull();
});
