import { prezzoScontato } from "@/lib/appalto/listinoExcel";
import { beforeEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (f: string, a: object) => rpc(f, a) } }));
import {
  avvisoUnitaVoce, campiDaPredefinita, importoRiga, payloadSalva, puoCopiare, rendicontoCopia, salvaPrezzoPerCommittente, senzaPrezzo, unisciVoci,
  type RigaRendiconto, type VoceListinoCommittente,
} from "@/lib/rendiconti/rendicontiGiornalieri";

const riga = (o: Partial<RigaRendiconto>): RigaRendiconto => ({
  chiave: "x", categoria: "manodopera", descrizione: "Voce", unita: "ora", quantita: 8, prezzo_unitario: null, prezzo_a_mano: false,
  prezzo_fonte: null, listino_voce_id: null, appalto_tariffa_id: null, employee_id: null, subappaltatore_id: null, mezzo_id: null,
  fase_id: null, da_rapportino_id: null, maggiorazione_pct: 0, note: null, voce_computo_id: null, extra_contratto: false, viaggio: null, ...o,
});
const bozza = (righe: RigaRendiconto[]) => ({ order_id: "o", data: "2026-11-27", descrizione_lavori: "", note: "", righe });

beforeEach(() => rpc.mockReset());

it("il payload manda la voce del committente, la ditta e la maggiorazione, senza prezzo", () => {
  const p = payloadSalva(bozza([riga({ appalto_tariffa_id: "at1", subappaltatore_id: "s1", maggiorazione_pct: 25 })]));
  expect(p.righe[0]).toMatchObject({ appalto_tariffa_id: "at1", subappaltatore_id: "s1", maggiorazione_pct: 25 });
  expect(p.righe[0]).not.toHaveProperty("prezzo_unitario");
});

it("col prezzo a mano non si manda la voce del committente, ma il prezzo sì", () => {
  const p = payloadSalva(bozza([riga({ appalto_tariffa_id: "at1", prezzo_a_mano: true, prezzo_unitario: 40 })]));
  expect(p.righe[0]).toMatchObject({ prezzo_unitario: 40, prezzo_a_mano: true });
  expect(p.righe[0]).not.toHaveProperty("appalto_tariffa_id");
});

it("senza maggiorazione la chiave non c'è; l'importo la include", () => {
  expect(payloadSalva(bozza([riga({ listino_voce_id: "l1" })])).righe[0]).not.toHaveProperty("maggiorazione_pct");
  expect(importoRiga({ quantita: 2, prezzo_unitario: 30, maggiorazione_pct: 25 })).toBe(75);
  expect(importoRiga({ quantita: 2, prezzo_unitario: 30 })).toBe(60);
});

it("una ditta non ancora salvata non è «senza prezzo»: la tariffa la mette il database", () => {
  expect(senzaPrezzo(riga({ subappaltatore_id: "s1" }))).toBe(false);
  expect(senzaPrezzo(riga({}))).toBe(true);
});

it("la ricerca mette prima il committente e non ripete le voci già collegate", () => {
  const c: VoceListinoCommittente[] = [{ appalto_tariffa_id: "a", tariffa_id: "g1", codice: null, descrizione: "Operaio", unita: "ora", prezzo: 32, fonte: "committente", collegata: true }];
  const u = unisciVoci(c, [{ tariffa_id: "g1" }, { tariffa_id: "g2" }, {}]);
  expect(u.committente).toHaveLength(1);
  expect(u.generale.map((v) => v.tariffa_id)).toEqual(["g2", undefined]);
});

it("salvare il prezzo per il committente chiama la funzione giusta", async () => {
  rpc.mockResolvedValue({ data: { appalto_tariffa_id: "at9", contratto_id: "c", contratto_creato: true }, error: null });
  const e = await salvaPrezzoPerCommittente("o", "l1", 41.5, "ora", "Operaio");
  expect(rpc).toHaveBeenCalledWith("listino_committente_salva_prezzo", { p_order_id: "o", p_listino_voce_id: "l1", p_prezzo: 41.5, p_unita: "ora", p_descrizione: "Operaio" });
  expect(e.contratto_creato).toBe(true);
});

it("la copia chiama la funzione e si offre solo su un rendiconto vuoto in bozza", async () => {
  rpc.mockResolvedValue({ data: { id: "n", numero: 2, stato: "bozza", copiate: 3 }, error: null });
  expect((await rendicontoCopia("orig", "2026-11-28")).copiate).toBe(3);
  expect(rpc).toHaveBeenCalledWith("rendiconto_giornaliero_copia", { p_origine: "orig", p_data: "2026-11-28" });
  expect(puoCopiare("bozza", 0)).toBe(true);
  expect(puoCopiare("bozza", 2)).toBe(false);
  expect(puoCopiare("confermato", 0)).toBe(false);
});

it("l'avviso di unità scatta solo se le unità differiscono", () => {
  expect(avvisoUnitaVoce("ora", "giornata")).toBe(true);
  expect(avvisoUnitaVoce("Ora", "ora")).toBe(false);
  expect(avvisoUnitaVoce("ora", null)).toBe(false);
});

it("propone solo prezzi di computo riproducibili nella stessa unità", async () => {
  const { prezzoDaComputo } = await import("@/lib/rendiconti/rendicontiGiornalieri");
  const voce = {importo:5000,quantita:100,unita:"m²"};
  expect(prezzoDaComputo(voce,"m²")).toBe(50);
  expect(prezzoDaComputo(voce,"pz")).toBeNull();
  expect(prezzoDaComputo({...voce,quantita:0},"m²")).toBeNull();
  expect(prezzoDaComputo({...voce,quantita:3},"m²")).toBeNull();
  expect(prezzoDaComputo({...voce,importo:null},"m²")).toBeNull();
});

it("il netto manuale viaggia con la riga del rapportino e non sconta la maggiorazione due volte", () => {
  const voce = riga({prezzo_a_mano:true, prezzo_unitario:prezzoScontato(10,15), quantita:8,
    maggiorazione_pct:25, da_rapportino_id:"rp1", listino_voce_id:"l1"});
  expect(payloadSalva(bozza([voce])).righe[0]).toMatchObject({
    prezzo_unitario:8.5, prezzo_a_mano:true, da_rapportino_id:"rp1", listino_voce_id:"l1",
  });
  expect(importoRiga(voce)).toBe(85);
});
it.each(["h", "H", "ore", " Ora "])("con unità %s mantiene le otto ore a 32 euro", unita => {
  const campi = campiDaPredefinita({ unita, listino_voce_id: null, appalto_tariffa_id: "at", prezzo: 32, fonte: "committente" });
  expect(campi).toMatchObject({ unita: "ora", quantita: 8, appalto_tariffa_id: "at" });
  expect(importoRiga(riga(campi))).toBe(256);
  expect(avvisoUnitaVoce("ora", unita)).toBe(false);
  expect(avvisoUnitaVoce("giornata", unita)).toBe(true);
});
