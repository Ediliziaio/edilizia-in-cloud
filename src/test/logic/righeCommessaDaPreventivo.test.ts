/**
 * Preventivo → commessa: le due strade («Converti in Cantiere» e «Crea commessa
 * (rivedi)») producono le STESSE righe.
 *
 * «Rivedi» (useQuotePrefill) aveva la sua copia del conto e divergeva: copiava le
 * righe opzionali (non vendute) e perdeva lo sconto di riga. Ora le due strade
 * usano la stessa funzione (righeCommessaDaPreventivo). Le quantità decimali
 * (85,5 m²) dal 07/11/2026 restano vere, con la loro unità: prima diventavano
 * «1 × il totale», perché order_items.quantity era un intero.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto, type Riga } from "../helpers/edgeFinto";
import { righePreventivoPerCommessa } from "@/hooks/useQuotePrefill";
import { righeCommessaDaPreventivo } from "../../../supabase/functions/_shared/righeCommessaDaPreventivo";

const condiviso = vi.hoisted(() => ({ db: null as unknown as DbMinimo, gestore: null as null | ((req: Request) => Promise<Response>) }));

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.db }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "u-1", supabaseAdmin: condiviso.db }),
  requireCompanyAccess: async () => ({ companyId: "c-1" }),
}));

const riga = (extra: Riga = {}): Riga => ({
  id: "r", item_category: "prodotto", name: "Voce", description: null, quantity: 1, unit_price: 100, discount_percent: 0, vat_rate: 22,
  unit_of_measure: "pz", prezzo_acquisto: 60, is_optional: false, family_id: null, axis_selections: null, misura_x: null, misura_y: null, ...extra,
});

describe("righeCommessaDaPreventivo", () => {
  it("restano fuori note, subtotali, righe «Sconto», opzionali e righe a quantità 0", () => {
    const r = righeCommessaDaPreventivo([
      riga({ name: "Finestra" }), riga({ item_category: "nota", name: "Nota" }), riga({ item_category: "subtotale", name: "Sub" }),
      riga({ item_category: "sconto", name: "Sconto", unit_price: -50 }), riga({ name: "Opzione", is_optional: true }),
      riga({ name: "Niente", quantity: 0 }), riga({ name: "Posa", item_category: "posa" }),
    ]);
    expect(r.map((x) => x.name)).toEqual(["Finestra"]);
  });

  it("lo sconto di riga viaggia con la riga", () => {
    const [r] = righeCommessaDaPreventivo([riga({ quantity: 4, unit_price: 850, discount_percent: 5 })]);
    expect(r).toMatchObject({ quantity: 4, unit_price: 850, discount_percent: 5, purchase_price: 60, vat_rate: 22 });
  });

  it("quantità decimale: resta 85,5 m², con prezzo unitario e descrizione del preventivo", () => {
    const [r] = righeCommessaDaPreventivo([
      riga({ name: "Intonaco", quantity: 85.5, unit_price: 24, prezzo_acquisto: 11.5, unit_of_measure: "m²", description: "Civile" }),
    ]);
    expect(r).toMatchObject({ quantity: 85.5, unita_misura: "m²", unit_price: 24, purchase_price: 11.5, description: "Civile" });
    // Il totale della riga è lo stesso di prima: 85,5 × 24.
    expect(r.quantity * r.unit_price!).toBe(2052);
  });

  it("quantità mancante o rotta vale 1; intera resta com'è", () => {
    expect(righeCommessaDaPreventivo([riga({ quantity: null })])[0].quantity).toBe(1);
    expect(righeCommessaDaPreventivo([riga({ quantity: "boh" })])[0].quantity).toBe(1);
    expect(righeCommessaDaPreventivo([riga({ quantity: 7 })])[0].quantity).toBe(7);
  });

  it("riga su misura: famiglia, assi, misure e «da rilevare»; senza famiglia niente di tutto questo", () => {
    const [su, senza] = righeCommessaDaPreventivo([
      riga({ family_id: "fam-1", axis_selections: { colore: "bianco" }, misura_x: 1200, misura_y: 1400 }),
      riga({ misura_x: 1200, misura_y: 1400 }),
    ]);
    expect(su).toMatchObject({ family_id: "fam-1", axis_selections: { colore: "bianco" }, misure_preventivo: { larghezza_mm: 1200, altezza_mm: 1400 }, measure_status: "da_rilevare" });
    expect(senza).toMatchObject({ family_id: null, axis_selections: null, misure_preventivo: null, measure_status: null });
  });

  it("prezzo mancante resta mancante (null), il costo mancante vale 0", () => {
    const [r] = righeCommessaDaPreventivo([riga({ unit_price: null, prezzo_acquisto: null })]);
    expect(r.unit_price).toBeNull();
    expect(r.purchase_price).toBe(0);
  });
});

describe("«Crea commessa (rivedi)» e «Converti in Cantiere»: stesse righe", () => {
  const preventivoRighe = [
    riga({ name: "Finestra PVC", quantity: 4, unit_price: 850, discount_percent: 5, vat_rate: 10, family_id: "fam-1", axis_selections: { colore: "bianco" }, misura_x: 1200, misura_y: 1400 }),
    riga({ name: "Posa", item_category: "posa", quantity: 4, unit_price: 90, vat_rate: 10, prezzo_acquisto: 40 }),
    riga({ name: "Intonaco", quantity: 85.5, unit_price: 24, unit_of_measure: "m²", prezzo_acquisto: 11.5 }),
    riga({ name: "Zanzariera (opzione)", quantity: 2, unit_price: 120, is_optional: true }),
    riga({ item_category: "nota", name: "Nota interna" }),
  ].map((r, i) => ({ ...r, id: `r${i}` }));

  it("la strada «rivedi» dà le righe giuste: niente opzionali, sconto di riga, decimali veri con l'unità", () => {
    const items = righePreventivoPerCommessa(preventivoRighe);
    expect(items.map((i) => i.name)).toEqual(["Finestra PVC", "Intonaco"]);
    expect(items[0]).toMatchObject({ quantity: 4, unit_price: 850, discount_percent: 5, vat_rate: 10, status: "da_ordinare", position: 0, measure_status: "da_rilevare", origine_preventivo_id: "r0" });
    expect(items[1]).toMatchObject({ quantity: 85.5, unita_misura: "m²", unit_price: 24, purchase_price: 11.5, origine_preventivo_id: "r2" });
  });

  describe("la conversione automatica", () => {
    beforeEach(() => {
      condiviso.db = new DbMinimo();
      condiviso.db.rpcs.has_permission_for_company = () => true;
      condiviso.db.rpcs.crea_commessa_preventivo_atomic = () => ({id:"o1"});
      condiviso.db.tabelle.quotes = [{
        id: "q-1", company_id: "c-1", status: "accettata", quote_number: "OFF-2026-042", title: "Serramenti", source: null,
        subtotal: 6000, discount_amount: 0, vat_amount: 760, total: 6760, prezzo_manuale: null, payment_phases: [], contact_id: null, opportunity_id: null,
        client_name: "Mario Rossi", client_email: null, client_phone: null, client_company: null, client_address: null, notes: null,
        indirizzo_lavori: null, tipo_lavoro: null,
      }];
      condiviso.db.tabelle.quote_items = preventivoRighe.map((r, i) => ({ ...r, quote_id: "q-1", sort_order: i }));
      condiviso.gestore = null;
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it.each([1808.04,7000])("T07 rispetta il saldo sul totale scontato e ivato con acconto %s", async acconto=>{
      Object.assign(condiviso.db.tabelle.quotes[0],{subtotal:5200,discount_amount:260,vat_amount:1086.80,total:6026.80,
        payment_phases:[{label:"Acconto",amount:acconto,type:"deposit"},{label:"Saldo",type:"balance"}]});
      vi.resetModules();
      const deno=denoFinto({SUPABASE_URL:"http://127.0.0.1:54321",SUPABASE_SERVICE_ROLE_KEY:"service"});
      vi.stubGlobal("Deno",deno.finto);
      const percorso="../../../supabase/functions/converti-preventivo-cantiere/index.ts";
      await import(/* @vite-ignore */ percorso);
      const r=await deno.gestore()!(new Request("http://x/functions/v1/converti-preventivo-cantiere",{
        method:"POST",headers:{"content-type":"application/json",authorization:"Bearer prova"},body:JSON.stringify({quote_id:"q-1"})
      }));
      const chiamata=condiviso.db.rpcChiamate.find(c=>c.nome==="crea_commessa_preventivo_atomic");
      if(acconto>6026.80){
        expect(r.status).toBe(409);
        expect(chiamata).toBeUndefined();
        return;
      }
      expect(r.ok).toBe(true);
      expect(chiamata?.args.p_order_data).toMatchObject({total_amount:4940,deposit_amount:1808.04,balance_amount:4218.76});
      expect(chiamata?.args.p_installments).toMatchObject([{amount:1808.04},{amount:4218.76}]);
    });

    it("scrive in order_items le stesse righe della strada «rivedi»", async () => {
      vi.resetModules();
      const deno = denoFinto({ SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY: "service" });
      vi.stubGlobal("Deno", deno.finto);
      const percorso = "../../../supabase/functions/converti-preventivo-cantiere/index.ts";
      await import(/* @vite-ignore */ percorso);
      const r = await deno.gestore()!(new Request("http://x/functions/v1/converti-preventivo-cantiere", {
        method: "POST", headers: { "content-type": "application/json", authorization: "Bearer prova" }, body: JSON.stringify({ quote_id: "q-1" }),
      }));
      const esito = await r.json() as { success?: boolean; order_id?: string; avviso?: string | null };
      expect(esito.success).toBe(true);
      expect(esito.avviso).toBeNull();
      const chiamata = condiviso.db.rpcChiamate.find(r => r.nome === "crea_commessa_preventivo_atomic")!;
      const scritto = chiamata.args.p_items as Array<Record<string, unknown>>;
      const senzaOrdine = scritto.map(({ order_id: _o, ...resto }) => resto);
      expect(senzaOrdine).toEqual(righePreventivoPerCommessa(preventivoRighe).map((i) => ({
        // L'edge scrive null dove la pagina lascia il campo vuoto.
        name: i.name, description: i.description ?? null, quantity: i.quantity, unita_misura: i.unita_misura ?? null, status: i.status, position: i.position,
        unit_price: i.unit_price ?? null, purchase_price: i.purchase_price, origine_preventivo_id: i.origine_preventivo_id, vat_rate: i.vat_rate ?? null, discount_percent: i.discount_percent ?? null,
        family_id: i.family_id ?? null, axis_selections: i.axis_selections ?? null, misure_preventivo: i.misure_preventivo ?? null, measure_status: i.measure_status ?? null,
      })));
      expect(chiamata.args.p_order_data).toMatchObject({total_amount:6000,balance_amount:6760,quote_id:"q-1"});
      expect(condiviso.db.scritture).toEqual([]); // Tutte le scritture sono nella transazione della RPC.

    });
  });
});
