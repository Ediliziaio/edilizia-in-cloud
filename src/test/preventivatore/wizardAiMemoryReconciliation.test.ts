import { describe, expect, it } from "vitest";
import { computoChatDocument, reconcileComputoDraft, type NativeComputoRow } from "@/lib/preventivi/wizardAiDraft";
import { readLocalQuoteSnapshot } from "@/lib/preventivi/localQuoteMemory";
import { patchChatLine, emptyChatDocument, type ChatDocument, type ChatLine } from "@/lib/preventivi/quoteChatDocument";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";
import { localSnapshot } from "./localPlanFixtures";
const identity = { companyId: "demo", projectId: "project" };
const row: NativeComputoRow = { id: "existing", company_id: "demo", progetto_id: "project", capitolo_nome: "Serramenti", descrizione: "Sostituzione finestre\nSostituzione di finestre.", unita_misura: "cad", quantita: 2, prezzo_unitario: 300, costo_materiali: 31, costo_manodopera: 25, sconto_pct: 0, importo: 600, margine_eur: 488, margine_pct: 81.33, listino_voce_id: null, ordine: 0, fonte: null };
function resume(document: ChatDocument): ChatDocument {
  const snapshot = localSnapshot();
  snapshot.document = document; snapshot.plan = null; snapshot.rooms = []; snapshot.selectedRoom = null; snapshot.rectangle = null;
  return readLocalQuoteSnapshot(snapshot).document;
}
describe("ripresa della chat senza false modifiche native", () => {
  it("il roundtrip reale della memoria cambia l’ordine delle proprietà ma non il computo", () => {
    const seed = computoChatDocument([row], "Bagno"); const restored = resume(seed);
    expect(JSON.stringify(restored.lines[0])).not.toBe(JSON.stringify(seed.lines[0]));
    const result = reconcileComputoDraft([row], seed, restored, identity, {}, {allowIncomplete:true});
    expect(result.changes).toEqual([]); expect(result.rows).toEqual([row]);
    expect(result.rows[0]).not.toBe(row);
  });
  it("la rimozione dello stato costo privato dalla memoria pubblica non modifica né perde i costi nativi", () => {
    const progress = progressioneIniziale({quantita:2,vendita:300,costo:56});
    progress.costo = {stato:"attesa_fornitore",motivo:"Nota costo privata",fornitoreId:"fornitore-privato"};
    const native = {...row, progressione_dati:progress};
    const seed = computoChatDocument([native], "Bagno"); const restored = resume(seed);
    expect(restored.lines[0].progressione_dati?.costo).toBeUndefined();
    const result = reconcileComputoDraft([native], seed, restored, identity, {}, {allowIncomplete:true});
    expect(result.changes).toEqual([]); expect(result.rows[0]).toEqual(native);
    expect(result.rows[0].progressione_dati?.costo).toEqual(progress.costo);
  });
  it.each([{price:325}, {quantity:3}])("mantiene lo stato costo nativo anche dopo una vera modifica commerciale: %j", patch => {
    const progress = progressioneIniziale({quantita:2,vendita:300,costo:56});
    progress.costo = {stato:"attesa_fornitore",motivo:"Nota costo privata",fornitoreId:"fornitore-privato"};
    const native = {...row, progressione_dati:progress};
    const seed = computoChatDocument([native], "Bagno");
    const restored = patchChatLine(resume(seed), row.id, patch);
    expect(restored.lines[0].progressione_dati?.costo).toBeUndefined();
    const result = reconcileComputoDraft([native], seed, restored, identity, {}, {allowIncomplete:true});
    expect(result.changes).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({costo_materiali:31,costo_manodopera:25,...('price' in patch ? {prezzo_unitario:325} : {quantita:3})});
    expect(result.rows[0].progressione_dati?.costo).toEqual(progress.costo);
    expect(native.progressione_dati.costo).toEqual(progress.costo);
  });
  it("la chat commerciale non può introdurre uno stato costo privato assente nel nativo", () => {
    const seed = computoChatDocument([row], "Bagno");
    const draft = patchChatLine(resume(seed), row.id, {price:325});
    draft.lines[0].progressione_dati = {...draft.lines[0].progressione_dati!, costo:{stato:"confermato",motivo:"Da ignorare dalla chat"}};
    const result = reconcileComputoDraft([row], seed, draft, identity, {}, {allowIncomplete:true});
    expect(result.rows[0].progressione_dati?.costo).toBeUndefined();
  });
  it("conserva come invariata una voce incompleta ripresa senza inventare prezzo o quantità", () => {
    const unfinished: NativeComputoRow = {...row, quantita:null, prezzo_unitario:null, importo:null};
    const seed = computoChatDocument([unfinished], "Bagno");
    const result = reconcileComputoDraft([unfinished], seed, resume(seed), identity, {}, {allowIncomplete:true});
    expect(result.changes).toEqual([]); expect(result.rows[0]).toEqual(unfinished);
  });
  it.each([{price:325}, {quantity:3}])("mantiene una modifica vera dopo la ripresa: %j", patch => {
    const seed = computoChatDocument([row], "Bagno");
    const restored = resume(patchChatLine(seed, row.id, patch));
    const result = reconcileComputoDraft([row], seed, restored, identity, {}, {allowIncomplete:true});
    expect(result.changes).toHaveLength(1); expect(result.changes[0].kind).toBe("modifica");
    expect(result.rows[0]).toMatchObject({costo_materiali:31,costo_manodopera:25,...('price' in patch ? {prezzo_unitario:325} : {quantita:3})});
  });
  it("un prezzo cancellato resta una modifica vera, non è equiparato al prezzo precedente", () => {
    const seed = computoChatDocument([row], "Bagno");
    const restored = resume(patchChatLine(seed, row.id, {price:null}));
    const result = reconcileComputoDraft([row], seed, restored, identity, {}, {allowIncomplete:true});
    expect(result.changes).toHaveLength(1); expect(result.rows[0].prezzo_unitario).toBeNull();
  });
  it("non ignora cambiamenti di capitolo quando il contenuto della riga è invariato", () => {
    const seed = computoChatDocument([row], "Bagno");
    const result = reconcileComputoDraft([row], seed, resume(seed), identity, {[row.id]:"Opere edili"}, {allowIncomplete:true});
    expect(result.changes).toHaveLength(1); expect(result.rows[0].capitolo_nome).toBe("Opere edili");
  });
  it("una fonte diversa resta una modifica anche quando la proiezione del testo è identica", () => {
    const proposal:ChatLine["original"] = {id:"new",title:"Demolizione pavimento",description:"Rimozione del pavimento esistente.",unit:"m²",quantity:6,quantityBasis:"Misura dichiarata",referenceId:null};
    const line:ChatLine = {...proposal,original:proposal,price:25,included:false,draftIncluded:true,manual:false,reference:null,pricing:{origin:"manual",basis:"Prezzo dichiarato"}};
    const raw:ChatDocument = {...emptyChatDocument(),lines:[line]};
    const first = reconcileComputoDraft([], emptyChatDocument(), raw, identity, {}, {allowIncomplete:true}).rows[0];
    const native: NativeComputoRow = {...first,descrizione:`${first.descrizione}\n${first.descrizione_estesa}`,descrizione_estesa:undefined,importo:150,margine_eur:0,margine_pct:0};
    const seed = computoChatDocument([native], "Bagno"); const restored = resume(raw);
    expect(reconcileComputoDraft([native], seed, restored, identity, {}, {allowIncomplete:true}).changes).toEqual([]);
    restored.lines[0].pricing = {origin:"supplier",basis:"Nuova offerta dichiarata"};
    const result = reconcileComputoDraft([native], seed, restored, identity, {}, {allowIncomplete:true});
    expect(result.changes).toHaveLength(1);
    expect(result.rows[0].provenienza_prezzo?.basis).toBe("Nuova offerta dichiarata");
    expect(result.rows[0].fonte).toContain("Offerta fornitore dichiarata");
  });
  it("una modifica senza appartenenza esplicita alla bozza resta protetta", () => {
    const seed = computoChatDocument([row], "Bagno");
    const draft = patchChatLine(seed, row.id, {price:325});
    draft.lines[0].included=false; draft.lines[0].draftIncluded=false;
    expect(()=>reconcileComputoDraft([row],seed,draft,identity,{}, {allowIncomplete:true})).toThrow("modificata ma non inclusa");
  });

});
