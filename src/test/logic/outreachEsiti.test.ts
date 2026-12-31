import { describe, expect, it } from "vitest";
import { datiAnalisi, priorita } from "../../../supabase/functions/_shared/outreach-esiti";
import { simulaSequenza } from "@/components/admin/outreach/simulazioneSequenza";
import { getSuppressedEmailMap } from "../../../supabase/functions/_shared/emailSuppression";

const dati = { raggiunti: 120, risposte: 8, interessati: 4, appuntamenti: 0, vinti: 0, reclami: 0, rimbalzi: 2, disiscritti: 3 };
const prima = { id: "a", channel: "email", step_order: 0, body: "Ciao {{first_name}}", subject: "Prova" };
const seconda = { ...prima, id: "b", step_order: 1, delay_days: 3 };
const lineare = [prima, seconda, { ...seconda, id: "c", step_order: 2, delay_days: 5 }];

describe("simulazione prima dell'avvio", () => {
  it("applica i ritardi assoluti e usa solo dati di esempio", () => {
    const { passi } = simulaSequenza(lineare, "silenzio", false);
    expect(passi.map(p => p.ore)).toEqual([0,72,120]);
    expect(passi[0].testo).toContain("Anna");
  });
  it.each(["risposta","uscita","rimbalzo"] as const)("ferma dopo il secondo invio per %s", scenario => {
    expect(simulaSequenza(lineare, scenario, false, 2).passi).toHaveLength(2);
  });
  it("continua dopo una risposta automatica", () => {
    expect(simulaSequenza(lineare, "automatico", false).passi.at(-1)?.ore).toBe(120);
  });
  it("rispetta condizioni, attese e tracciamento", () => {
    const grafo = [{...prima, next_default:"x"}, { id:"x", step_order:1, node_type:"wait" as const, delay_hours:4, next_default:"y" },
      { id:"y", step_order:2, node_type:"condition" as const, condition_type:"opened" as const, next_default:"b" }, seconda];
    expect(simulaSequenza(grafo,"apertura",true).passi.at(-1)?.ore).toBe(76);
    expect(simulaSequenza(grafo,"apertura",false).passi.at(-1)?.titolo).toContain("no");
  });
  it("segnala cicli e collegamenti mancanti", () => {
    expect(simulaSequenza([{...prima,next_default:"a"}],"silenzio",false).fine).toContain("Ciclo");
    expect(simulaSequenza([{...prima,next_default:"z"}],"silenzio",false).fine).toContain("mancante");
  });
});

it("esclude testo libero e dati identificativi dai suggerimenti", () => {
  expect(datiAnalisi({...dati, email:"a@example.org", prompt:"test"})).toEqual(dati);
  expect(datiAnalisi({...dati, reclami:-1})).toBeNull();
  expect(datiAnalisi({...dati, interessati:50})).toBeNull();
  expect(priorita(dati)).toContain("demo");
  expect(priorita({...dati,reclami:1})).toContain("reclami");
});
it("non permette di proseguire le campagne se un blocco di indirizzi è illeggibile", async () => {
  let letture = 0;
  const db = { from() {return this;}, select(){return this;}, in(){return this;}, or(){
    letture++;
    return letture === 1 ? { data: [] as string[] } : { data: null as null, error: {} };
  } };
  await expect(getSuppressedEmailMap(db as never, Array.from({length:61},(_,i)=>i+"@example.org"),"azienda","marketing")).rejects.toThrow("esclusioni");
  expect(letture).toBe(2);
});

it("verifica le esclusioni della coda riservata senza rendere accessibile la tabella", async () => {
  const { createCommercialScopedDatabase } = await import("../../../supabase/functions/_shared/commercialScopedDatabase");
  const email = "test@example.org";
  const db = {
    rpc: async () => ({ data: { restricted: true, tables: [] as string[] }, error: null as null }),
    from() { return this; }, select() { return this; }, in() { return this; },
    or(filtro: string) {
      expect(filtro).toBe("company_id.is.null,company_id.eq.azienda");
      return { data: [{ email, company_id: "azienda", reason: "unsubscribe" }] };
    },
  };
  const scoped = await createCommercialScopedDatabase(db, { companyId: "azienda", queueId: "coda" });
  const result = await getSuppressedEmailMap(scoped as never,[email],"azienda","marketing");
  expect(result.get(email)?.reason).toBe("suppressed");
  await expect(getSuppressedEmailMap(scoped as never,[email],"altra","marketing")).rejects.toThrow("Azienda");
  const query = scoped as unknown as { from: (table: string) => { select: () => Promise<{status: number}> } };
  expect((await query.from("email_suppressions").select()).status).toBe(403);
});
