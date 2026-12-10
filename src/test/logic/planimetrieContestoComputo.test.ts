import { beforeEach, describe, expect, it, vi } from "vitest";
import { bozzaComputoSchema, bozzaVuota, oggettoDopoMisure, oggettoStudioComputo } from "@/lib/computo/editorNativo";
import { completaBozzaDaFonte, completaContestoComputo, contestoComputoDaPianta } from "@/lib/planimetrie/contestoComputo";
import type { RigaPlanimetria } from "@/lib/planimetrie/archivio";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";

const db = vi.hoisted(() => ({ from: vi.fn(), carica: vi.fn(), versione: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: db.from } }));
vi.mock("@/lib/planimetrie/archivio", () => ({ caricaPlanimetria: db.carica, caricaVersione: db.versione }));

const azienda = "2d43fbcf-e05b-46a1-a424-cf36a490b337";
const profile = "3d43fbcf-e05b-46a1-a424-cf36a490b337";
const contatto = "6d43fbcf-e05b-46a1-a424-cf36a490b337";
const order = "4d43fbcf-e05b-46a1-a424-cf36a490b337";
const piantaId = "5d43fbcf-e05b-46a1-a424-cf36a490b337";
const riga = { id: piantaId, company_id: azienda, order_id: order } as RigaPlanimetria;
const documento = { ...bilocale, riferimenti: { indirizzo: "Via del Cantiere 4" }, urbanistica: { comune: "Milano" } } as unknown as Planimetria;
const fonte = { planimetriaId: piantaId, varianteId: "A", versione: 2 };
const permessi = { canViewOrders: true, canViewCustomers: true };

beforeEach(() => {
  vi.resetAllMocks();
  const righe: Record<string, Record<string, unknown>[]> = {
    orders: [{ company_id: azienda, id: order, order_code: "C-124", customer_id: profile, work_address: "Via dei lavori 12", deleted_at: null }],
    marketing_contacts: [{ company_id: azienda, id: contatto, first_name: "Anna", last_name: "Rossi", deleted_at: null }],
    profiles: [{ company_id: azienda, id: profile, business_name: "Cliente lavori Srl", is_business: true, city: "Torino", postal_code: "10121", province: "TO", address: "Sede legale" }],
  };
  db.from.mockImplementation((tabella: string) => {
    const condizioni = new Map<string, unknown>();
    const query = { select: () => query, eq: (k: string, v: unknown) => { condizioni.set(k, v); return query; },
      is: (k: string, v: unknown) => { condizioni.set(k, v); return query; },
      maybeSingle: () => {
        expect(condizioni.get("company_id")).toBe(azienda);
        return Promise.resolve({ data: righe[tabella]?.find(r => [...condizioni].every(([k,v]) => r[k] === v)) ?? null, error: null });
      } };
    return query;
  });
});

describe("Dati del computo collegato alla planimetria", () => {
  it("collega il cliente della commessa e prende il cantiere dalla versione, anche dopo il salvataggio", async () => {
    const contesto = await contestoComputoDaPianta(azienda, riga, documento, permessi);
    const bozza = bozzaComputoSchema.parse(JSON.parse(JSON.stringify(completaContestoComputo(bozzaVuota(), contesto))));
    expect(bozza).toMatchObject({ clienteAnagraficaId: profile, committente: "Cliente lavori Srl", clienteTipo: "azienda", commessaOrigine: { id: order, nome: "C-124" },
      cantiere_indirizzo: "Via del Cantiere 4", cantiere_citta: "Milano", cantiere_cap: "", cantiere_provincia: "", indirizzo: "Via del Cantiere 4, Milano" });
  });
  it("usa l’indirizzo di lavoro della commessa quando manca sulla pianta", async () => {
    const dati = await contestoComputoDaPianta(azienda, riga, { ...documento, urbanistica: undefined, riferimenti: undefined }, permessi);
    expect(dati.indirizzo).toBe("Via dei lavori 12");
    expect(dati.cantiere_citta).toBe("");
  });
  it("se il cliente collegato è assente usa il contatto CRM accessibile della pianta", async () => {
    const dati = await contestoComputoDaPianta(azienda, { ...riga, customer_id: piantaId, contact_id: contatto }, documento, { ...permessi, canViewMarketingContacts: true });
    expect(dati).toMatchObject({ clienteId: contatto, clienteAnagraficaId: "", committente: "Anna Rossi" });
  });
  it("mantiene il destinatario e l’indirizzo scelti manualmente, anche se incompleti", async () => {
    const bozza = { ...bozzaVuota(), committente: "Committente manuale", indirizzo: "Via manuale" };
    const contesto = await contestoComputoDaPianta(azienda, riga, documento, permessi);
    expect(completaContestoComputo(bozza, contesto)).toMatchObject({ committente: bozza.committente, clienteAnagraficaId: "", indirizzo: bozza.indirizzo, cantiere_citta: "" });
  });
  it("rifiuta una pianta di un’altra azienda senza leggere dati collegati", async () => {
    await expect(contestoComputoDaPianta("altra", riga, documento, permessi)).rejects.toThrow("questa azienda");
    expect(db.from).not.toHaveBeenCalled();
  });
  it("senza accesso ai record collegati riporta soltanto i dati della pianta", async () => {
    const dati = await contestoComputoDaPianta(azienda, riga, documento, {});
    expect(db.from).not.toHaveBeenCalled();
    expect(dati.commessaOrigine).toBeUndefined();
    expect(dati.committente).toBeUndefined();
    expect(dati.cantiere_citta).toBe("Milano");
  });
  it("riapre la versione storica e conserva anche i campi che si svuotano dopo la prima acquisizione", async () => {
    db.carica.mockResolvedValue({ riga, versione: { numero: 3, documento: { ...documento, riferimenti: { indirizzo: "Nuovo indirizzo" } } } });
    db.versione.mockResolvedValue({ numero: 2, documento });
    const riaperta = await completaBozzaDaFonte(azienda, { ...bozzaVuota(), fontePlanimetria: fonte }, permessi);
    expect(db.versione).toHaveBeenCalledWith(piantaId, 2);
    expect(riaperta.cantiere_indirizzo).toBe("Via del Cantiere 4");
    const corretta = { ...riaperta, cantiere_indirizzo: "", cantiere_citta: "", indirizzo: "" };
    expect(await completaBozzaDaFonte(azienda, corretta, permessi)).toBe(corretta);
    expect(db.carica).toHaveBeenCalledOnce();
  });
});


it("l’aggiornamento delle misure adegua la versione nell’oggetto generato e conserva gli oggetti manuali", () => {
  const origine = { id: piantaId, titolo: "Piano", livelloId: "pt", propostaId: "A", versione: 14 };
  const fontePlanimetria = { ...fonte, versione: 10 };
  const bozza = { ...bozzaVuota(), fontePlanimetria, oggetto: oggettoStudioComputo(fontePlanimetria, true) };
  expect(oggettoDopoMisure(bozza, origine)).toBe(oggettoStudioComputo({ ...fonte, versione: 14 }, true));
  const storica = { ...bozza, piantaOrigine: { ...origine, versione: 13 } };
  expect(oggettoDopoMisure(storica, origine)).toBe(oggettoStudioComputo({ ...fonte, versione: 14 }, true));
  const giaAllineata = { ...storica, oggetto: oggettoStudioComputo({ ...fonte, versione: 13 }, false) };
  expect(oggettoDopoMisure(giaAllineata, origine)).toBe(oggettoStudioComputo({ ...fonte, versione: 14 }, false));
  const manuale = { ...storica, oggetto: "Rilievo originale planimetria v10" };
  expect(oggettoDopoMisure(manuale, origine)).toBe(manuale.oggetto);
  expect(oggettoDopoMisure(bozza, { ...origine, propostaId: "B" })).toBe(bozza.oggetto);
});
