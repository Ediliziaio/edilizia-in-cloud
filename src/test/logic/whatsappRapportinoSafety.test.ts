import { installWorkReportTransport } from "../helpers/workReportTransport";
import { campiRapportino } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/campi_rapportino";
import { aggiungiOreRapportini, type OreRapportino } from "@/lib/campo/presenzeDaRapportini";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo } from "../helpers/edgeFinto";
import { creaRapportino } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/crea_rapportino";
import { aggiungiAttivitaRapportino } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/aggiungi_attivita_rapportino";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";
let db: DbMinimo; let ctx: ToolCtx;
const input = { order_id: "order", data_lavoro: "2026-10-07", ore_lavorate: 7.25, attivita: ["Posa pavimento"] };
const row = () => ({ id: "report", company_id: "company", user_id: "user", order_id: "order", data_lavoro: input.data_lavoro,
  stato: "bozza", updated_at: "2026-10-07T10:00:00Z", ore_lavorate: 7.25, ore_straordinario: 0, descrizione_lavori: "Preparazione", materiali_usati: [] as unknown[], note: null as string | null });
afterEach(() => { vi.useRealTimers(); });
beforeEach(() => {
  // Il rapportino da WhatsApp vale per oggi o per l'ultima settimana: l'orologio è fermo al giorno del rapportino.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-07T16:00:00Z"));
  db = new DbMinimo();
  installWorkReportTransport(db);
  db.tabelle.orders = [{ id: "order", company_id: "company", order_code: "TEST-01", description: "Cantiere test" }];
  db.tabelle.order_campo_assignments = [{ order_id: "order", company_id: "company", user_id: "user" }];
  db.rpcs.whatsapp_contesto_rapportino = ({ p_company, p_user, p_order }) =>
    db.tabelle.order_campo_assignments.some(a => a.company_id === p_company && a.user_id === p_user && a.order_id === p_order)
      ? { persone: [], solo_ore: false, solo_timbratura: false, giorni_indietro: 7 } : null;
  ctx = { supabase: db, company_id: "company", user_id: "user", employee_id: null, phone: "0000", waNumberId: "number", sessionId: null, kind: "operaio", role_grants: ["rapportino.write"], locale: "it" } as unknown as ToolCtx;
});
describe("WhatsApp report persistence is scoped and truthful", () => {
  it("somma due cantieri una volta sola anche dopo un reinvio, senza duplicare le timbrature", async () => {
    db.tabelle.orders.push({ ...db.tabelle.orders[0], id: "secondo", order_code: "TEST-02" });
    db.tabelle.order_campo_assignments.push({ ...db.tabelle.order_campo_assignments[0], order_id: "secondo" });
    for (const order_id of ["order", "secondo"]) {
      const dati = { ...input, order_id, ore_lavorate: 4 };
      expect(await creaRapportino(ctx, dati)).toMatchObject({ ok: true });
      expect(await creaRapportino(ctx, dati)).toMatchObject({ ok: false, error: "rapportino_locked" });
    }
    const rapporti = db.tabelle.campo_rapportini as unknown as OreRapportino[];
    expect(rapporti).toHaveLength(2);
    const giorno = input.data_lavoro;
    expect(aggiungiOreRapportini({}, rapporti)[giorno]).toMatchObject({ ore: 8, daRapportino: true });
    const timbrate = { [giorno]: { status: "presente", ore: 8 } };
    expect(aggiungiOreRapportini(timbrate, rapporti)).toEqual(timbrate);
    rapporti[1].annullato_at = "2026-10-07T18:00:00Z";
    expect(aggiungiOreRapportini({}, rapporti)[giorno].ore).toBe(4);
  });
  it("non accetta giorni futuri né più vecchi di una settimana", async () => {
    for (const data_lavoro of ["2026-10-08", "2026-09-29"]) {
      const result = await creaRapportino(ctx, { ...input, data_lavoro });
      expect(result).toMatchObject({ ok: false, error: "data_non_ammessa" });
    }
    expect(db.tabelle.campo_rapportini ?? []).toHaveLength(0);
  });
  it("dopo il Sì il rapportino va all'ufficio con le ore esatte, come dall'app; i materiali restano annotazioni", async () => {
    const result = await creaRapportino(ctx, { ...input, materiali_usati: [{ descrizione: "Cemento", quantita: 2, unita_misura: "sacchi" }] });
    expect(result.ok).toBe(true);
    expect(db.tabelle.campo_rapportini[0]).toMatchObject({ ore_lavorate: 7.25, stato: "inviato", company_id: "company", source: "whatsapp" });
    expect(result.user_message).toContain("Rapportino inviato all'ufficio");
    expect(result.user_message).toContain("lo approva");
    expect(result.user_message).toContain("nessuno scarico");
  });
  it.each(["inviato", "approvato"])("cannot rewrite a report already %s", async stato => {
    db.tabelle.campo_rapportini = [{ ...row(), stato }];
    expect(await creaRapportino(ctx, input)).toMatchObject({ ok: false, error: "rapportino_locked" });
    expect(db.scritture).toHaveLength(0);
  });
  it("le ore in più su un rapportino in attesa non si perdono: vanno nella nota per l'ufficio", async () => {
    db.tabelle.campo_rapportini = [{ ...row(), stato: "inviato" }];
    const esito = await aggiungiAttivitaRapportino(ctx, { ...input, attivita: ["pulizia corridoio"], ore_in_piu: 2 });
    expect(esito.ok).toBe(true);
    expect(db.tabelle.campo_rapportini[0].note).toContain("ore in più dichiarate: 2 h, da registrare dall’ufficio");
    expect(esito.ok && esito.user_message).toContain("Le 2 ore in più le registra l’ufficio");
  });
  it("un rapportino approvato non riceve aggiunte", async () => {
    db.tabelle.campo_rapportini = [{ ...row(), stato: "approvato" }];
    expect(await aggiungiAttivitaRapportino(ctx, input)).toMatchObject({ ok: false, error: "rapportino_locked" });
    expect(db.scritture).toHaveLength(0);
  });
  it("a un rapportino in attesa si aggiunge il materiale, con la nota per l'ufficio (07/12/2026)", async () => {
    db.tabelle.campo_rapportini = [{ ...row(), stato: "inviato" }];
    const esito = await aggiungiAttivitaRapportino(ctx, { ...input, materiali_usati: [{ descrizione: "viti", quantita: 2, unita_misura: "scatole" }] });
    expect(esito.ok).toBe(true);
    expect(db.tabelle.campo_rapportini[0].stato).toBe("inviato");
    expect(db.tabelle.campo_rapportini[0].note).toContain("Aggiunto dopo l’invio");
    expect(db.tabelle.campo_rapportini[0].note).toContain("2 scatole viti");
  });
  it("un rapportino respinto dall'ufficio si corregge e torna all'ufficio, come dall'app", async () => {
    db.tabelle.campo_rapportini = [{ ...row(), stato: "rifiutato", motivo_rifiuto: "Ore da rivedere" }];
    expect((await creaRapportino(ctx, { ...input, ore_lavorate: 6.5 })).ok).toBe(true);
    expect(db.tabelle.campo_rapportini[0]).toMatchObject({ stato: "inviato", motivo_rifiuto: null, ore_lavorate: 6.5 });
  });
  it("chi non ha l'account manda il rapportino a suo nome: è nelle presenze e l'ufficio vede chi è", async () => {
    db.tabelle.order_campo_assignments = [];
    db.tabelle.order_employees = [{ order_id: "order", employee_id: "emp" }];
    db.tabelle.employees = [{ id: "emp", company_id: "company", first_name: "Mario", last_name: "Bianchi" }];
    const senzaAccount = { ...ctx, user_id: null, employee_id: "emp" } as ToolCtx;
    const primo = await creaRapportino(senzaAccount, { ...input, ore_lavorate: 8, ore_straordinario: 1 });
    expect(primo.ok).toBe(true);
    expect(db.tabelle.campo_rapportini[0]).toMatchObject({
      user_id: null, stato: "inviato", source: "whatsapp",
      presenze: [{ employee_id: "emp", nome: "Mario Bianchi", ore: 9 }],
    });
    expect(db.tabelle.campo_rapportini[0].note).toContain("Mandato su WhatsApp da Mario Bianchi");
    // Un secondo messaggio dello stesso giorno non crea un altro rapportino: è già all'ufficio.
    expect(await creaRapportino(senzaAccount, input)).toMatchObject({ ok: false, error: "rapportino_locked" });
    expect(db.tabelle.campo_rapportini).toHaveLength(1);
  });
  it("chi non ha l'account aggiunge lavori e materiale al SUO rapportino, non a quello di un collega", async () => {
    db.tabelle.order_campo_assignments = [];
    db.tabelle.order_employees = [{ order_id: "order", employee_id: "emp" }, { order_id: "order", employee_id: "collega" }];
    const mio = { ...row(), id: "mio", user_id: null as string | null, source: "whatsapp", stato: "inviato", presenze: [{ employee_id: "emp", nome: "Mario", ore: 8 }] };
    const suo = { ...mio, id: "suo", presenze: [{ employee_id: "collega", nome: "Luca", ore: 8 }] };
    db.tabelle.campo_rapportini = [suo, mio];
    const senzaAccount = { ...ctx, user_id: null, employee_id: "emp" } as ToolCtx;
    const esito = await aggiungiAttivitaRapportino(senzaAccount, { order_id: "order", data_lavoro: input.data_lavoro,
      attivita: ["Posa battiscopa"], materiali_usati: [{ descrizione: "viti", quantita: 2, unita_misura: "scatole" }] });
    expect(esito).toMatchObject({ ok: true, data: { id: "mio" } });
    const [collega, aggiornato] = db.tabelle.campo_rapportini;
    expect(aggiornato.descrizione_lavori).toBe("Preparazione. Posa battiscopa");
    expect(aggiornato.materiali_usati).toHaveLength(1);
    expect(aggiornato.note).toContain("Aggiunto dopo l’invio");
    expect(collega).toMatchObject({ descrizione_lavori: "Preparazione", materiali_usati: [], note: null });
  });
  it("senza account e senza un proprio rapportino non tocca quello del collega", async () => {
    db.tabelle.order_campo_assignments = [];
    db.tabelle.order_employees = [{ order_id: "order", employee_id: "emp" }];
    db.tabelle.campo_rapportini = [{ ...row(), user_id: null, source: "whatsapp", presenze: [{ employee_id: "collega", nome: "Luca", ore: 8 }] }];
    expect(await aggiungiAttivitaRapportino({ ...ctx, user_id: null, employee_id: "emp" } as ToolCtx,
      { order_id: "order", data_lavoro: input.data_lavoro, attivita: ["Posa"] })).toMatchObject({ ok: false, error: "rapportino_not_found" });
    expect(db.scritture).toHaveLength(0);
  });
  it("does not report success on a concurrent version change", async () => {
    db.tabelle.campo_rapportini = [row()];
    const original = db.from.bind(db); let reads = 0;
    db.from = ((table: string) => {
      if (table === "campo_rapportini" && ++reads === 2) db.tabelle.campo_rapportini[0].updated_at = "2026-10-07T11:00:00Z";
      return original(table);
    }) as typeof db.from;
    expect(await aggiungiAttivitaRapportino(ctx, input)).toMatchObject({ ok: false, error: "rapportino_update_unconfirmed" });
    expect(db.tabelle.campo_rapportini[0].descrizione_lavori).toBe("Preparazione");
  });
  it("never inserts a second report after lookup failure", async () => {
    const original = db.from.bind(db);
    const q = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "offline" } }).then(resolve) : () => q });
    db.from = ((table: string) => table === "campo_rapportini" ? q : original(table)) as typeof db.from;
    expect(await creaRapportino(ctx, input)).toMatchObject({ ok: false, error: "rapportino_lookup_failed" });
    expect(db.scritture).toHaveLength(0);
  });
  it("cannot write to another company's or an unassigned site", async () => {
    db.tabelle.order_campo_assignments = [];
    expect((await creaRapportino(ctx, input)).ok).toBe(false);
    expect(db.scritture).toHaveLength(0);
  });
  it.each([{ ore_lavorate: -1 }, { data_lavoro: "2026-02-30" }, { attivita: [""] }, { ore_straordinario: Infinity }])("rejects invalid input %j before writes", async patch => {
    expect((await creaRapportino(ctx, { ...input, ...patch })).ok).toBe(false);
    expect(db.scritture).toHaveLength(0);
  });
  it("updates only the same company's worker draft and retains precise hours", async () => {
    db.tabelle.campo_rapportini = [row(), { ...row(), id: "other", company_id: "other-company" }];
    expect((await creaRapportino(ctx, { ...input, ore_lavorate: 6.75 })).ok).toBe(true);
    expect(db.tabelle.campo_rapportini.map(r => r.ore_lavorate)).toEqual([6.75, 7.25]);
  });
});

describe("WhatsApp, identificazione univoca del giornaliero", () => {
  it.each([
    [{...row(),annullato_at:"2026-10-07T11:00:00Z"}],
    [row(),{...row(),id:"secondo"}],
    Array.from({length:5},(_,i)=>({...row(),id:String(i),lavoro_completato:true})),
  ].map(righe=>({righe})))("non modifica né reinserisce se la selezione è incerta ($righe.length righe)",async({righe})=>{
    db.tabelle.campo_rapportini=righe;
    expect((await creaRapportino(ctx,input)).ok).toBe(false);
    expect((await aggiungiAttivitaRapportino(ctx,{...input,attivita:["Posa battiscopa"]})).ok).toBe(false);
    expect(db.scritture).toHaveLength(0);
  });
  it("usa il solo giornaliero attivo anche se prima trova una bozza annullata e un collaudo",async()=>{
    db.tabelle.campo_rapportini=[{...row(),id:"annullato",annullato_at:"2026-10-07T11:00:00Z"},
      {...row(),id:"collaudo",firma_cliente_url:"firma"},row()];
    expect((await creaRapportino(ctx,input)).ok).toBe(true);
    expect(db.tabelle.campo_rapportini.map(r=>r.stato)).toEqual(["bozza","bozza","inviato"]);
  });
});

it("non conferma una bozza annullata tra lettura e scrittura anche a parità di versione",async()=>{
  db.tabelle.campo_rapportini=[row()];
  const original=db.from.bind(db);
  let reads=0;
  db.from=(table:string)=>{
    if(table==="campo_rapportini" && ++reads===2) db.tabelle.campo_rapportini[0].annullato_at="2026-10-07T11:00:00Z";
    return original(table);
  };
  expect(await creaRapportino(ctx,input)).toMatchObject({ok:false,error:"rapportino_update_unconfirmed"});
  expect(db.tabelle.campo_rapportini[0].stato).toBe("bozza");
});
it("un timeout della sessione dopo l'inserimento non invita a rispedire il rapporto",async()=>{
  const original=db.from.bind(db);
  db.from=(table:string)=>{
    if(table==="whatsapp_sessions")throw Error("timeout");
    return original(table);
  };
  expect(await creaRapportino({...ctx,sessionId:"sessione"},input)).toMatchObject({
    ok:true,user_message:expect.stringContaining("indica di nuovo il cantiere"),
  });
  expect(db.tabelle.campo_rapportini).toHaveLength(1);
});

describe("Aggiunte WhatsApp e regole Campo", () => {
  it.each([
    { solo_ore: true, solo_timbratura: false, giorni_indietro: 1 },
    { solo_ore: false, solo_timbratura: true, giorni_indietro: 1 },
    { solo_ore: false, solo_timbratura: false, giorni_indietro: 0 },
  ])("non aggiunge materiali se le regole non lo consentono %o", async regole => {
    db.rpcs.whatsapp_contesto_rapportino = () => ({ ...regole, persone: [] });
    const data_lavoro = regole.giorni_indietro === 0 ? "2026-10-06" : input.data_lavoro;
    db.tabelle.campo_rapportini = [{ ...row(), data_lavoro }];
    const esito = await aggiungiAttivitaRapportino(ctx, { order_id: "order", data_lavoro,
      materiali_usati: [{ descrizione: "Sigillante", quantita: 2 }] });
    expect(esito.ok).toBe(false);
    expect(db.scritture).toHaveLength(0);
  });
  it("una conferma già applicata non aggiunge una seconda volta le stesse righe", async () => {
    db.tabelle.campo_rapportini = [row()];
    const richiesta = { ...input, versione_rapportino: { id: row().id, updated_at: row().updated_at },
      materiali_usati: [{ descrizione: "Malta", quantita: 3 }] };
    expect((await aggiungiAttivitaRapportino(ctx, richiesta)).ok).toBe(true);
    expect((await aggiungiAttivitaRapportino(ctx, richiesta)).ok).toBe(false);
    expect(db.tabelle.campo_rapportini[0].materiali_usati).toHaveLength(1);
  });
});

describe("allineamento al modulo effettivo della commessa", () => {
  const articolo = {descrizione:"Malta",quantita:2,unita_misura:"kg"};
  it.each([
    {blocchi:{materiali:false}},
    {materiali:{sorgenti:["magazzino"]}},
    {materiali:{unita:["pz"]}},
  ])("non registra materiali incompatibili in creazione o aggiunta (%j)", async config => {
    db.rpcs.modulo_rapportino_servizio = () => config;
    const args = {...input,materiali_usati:[articolo]};
    expect(await creaRapportino(ctx,args)).toMatchObject({ok:false,error:"modulo_incompatibile"});
    db.tabelle.campo_rapportini = [row()];
    expect(await aggiungiAttivitaRapportino(ctx,args)).toMatchObject({ok:false,error:"modulo_incompatibile"});
    expect(db.scritture).toHaveLength(0);
  });
  it("esige quantità e rispetta la disattivazione dello straordinario", async () => {
    db.rpcs.modulo_rapportino_servizio = () => ({blocchi:{straordinario:false},materiali:{quantita_obbligatoria:true}});
    expect(await creaRapportino(ctx,{...input, materiali_usati:[{descrizione:"Malta"}]})).toMatchObject({ok:false,error:"modulo_incompatibile"});
    expect(await creaRapportino(ctx,{...input,ore_straordinario:1})).toMatchObject({ok:false,error:"modulo_incompatibile"});
    expect(db.scritture).toHaveLength(0);
  });
  it("non salva se la lettura del modello fallisce", async () => {
    db.rpcs.modulo_rapportino_servizio = () => { throw new Error("offline"); };
    expect(await creaRapportino(ctx,input)).toMatchObject({ok:false,error:"modulo_non_disponibile"});
    expect(db.scritture).toHaveLength(0);
  });
  it("chiede al responsabile anche i campi a lui riservati", async () => {
    db.rpcs.whatsapp_contesto_rapportino = () => ({responsabile:true, persone:[],solo_ore:false,solo_timbratura:false,giorni_indietro:7});
    db.rpcs.modulo_rapportino_servizio = () => ({campi:[{chiave:"zona",tipo:"text",etichetta:"Zona",chi:"capo",obbligatorio:true,livello:"rapportino"}]});
    expect(await creaRapportino(ctx,input)).toMatchObject({ok:false,error:"campi_obbligatori_mancanti"});
    expect(db.scritture).toHaveLength(0);
  });
});

it("non legge i campi della commessa dopo la revoca dell’assegnazione", async () => {
  const lettura = vi.fn(() => null);
  db.rpcs.modulo_rapportino_servizio = lettura;
  db.tabelle.order_campo_assignments = [];
  expect(await campiRapportino(ctx, { order_id: input.order_id })).toMatchObject({ ok: false });
  expect(lettura).not.toHaveBeenCalled();
  expect(db.scritture).toHaveLength(0);
});
