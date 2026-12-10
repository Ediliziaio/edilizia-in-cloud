import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("SQL reale: migrazione OCR idempotente preserva budget/parametri e task planimetria/voce condivisi", async () => {
  const db=new PGlite();await db.waitReady;
  try {
    await db.exec(`create table ai_router_config(task_key text primary key, primary_model text, fallback_models jsonb,
      enabled boolean default true, default_params jsonb, estimated_cost_per_million numeric, budget_limit numeric);
      insert into ai_router_config values
      ('ddt_ocr','google/gemini-2.5-flash','["openai/gpt-4o-mini"]',true,'{"max_tokens":8000}',1.25,99),
      ('campo_scontrino','openai/gpt-4o-mini','[]',false,'{"max_tokens":300}',.5,20),
      ('pdf_vision_extract','google/gemini-2.5-flash','["anthropic/claude-sonnet-5.5"]',true,'{"max_tokens":500}',2,50),
      ('computo_extract','openai/gpt-4o-mini','[]',true,'{}',.2,30),
      ('persona_silvio','anthropic/claude-sonnet-5.5','[]',true,'{}',3,100);`);
    const migration=readFileSync("supabase/migrations/20290724102000_ocr_default_haiku_5_5.sql","utf8");
    const before=(await db.query("select * from ai_router_config order by task_key")).rows;
    await db.exec(migration);
    const first=(await db.query<Record<string,unknown>>("select * from ai_router_config order by task_key")).rows;
    await db.exec(migration);
    expect((await db.query("select * from ai_router_config order by task_key")).rows).toEqual(first);
    for (const row of first) {
      const old=before.find((x:Record<string,unknown>)=>x.task_key===row.task_key) as Record<string,unknown>;
      if (["ddt_ocr","campo_scontrino"].includes(String(row.task_key))) {
        expect(row.primary_model).toBe("anthropic/claude-haiku-5.5"); expect(row.fallback_models).toEqual([]);
        expect({...row,primary_model:old.primary_model,fallback_models:old.fallback_models}).toEqual(old);
      } else expect(row).toEqual(old);
    }
  } finally {await db.close();}
}, 30_000);
