import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const id = n => "00000000-0000-4000-a000-"+String(n).padStart(12,"0");
const c=id(10);
const leggi=async(v=1,azienda=c)=>(await db.query("select public.programmazione_variazioni($1,'2026-12-14',$2) v",[azienda,v])).rows[0].v;
try {
  for(const sql of ["src/test/fixtures/programmazioneGiorniAtomici.sql","supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql","supabase/migrations/20291214200002_programmazione_ultima_pubblicazione.sql"])
    await db.exec(readFileSync(sql,"utf8"));
  await db.exec(`grant usage on schema private to authenticated; set test."user"='${id(99)}';
   insert into public.programmazione_giornate(id,company_id,giorno,versione) values('${id(1)}','${c}','2026-12-14',1);
   insert into public.programmazione_interventi(id,giornata_id,company_id,titolo) values('${id(2)}','${id(1)}','${c}','Cantiere A'),('${id(3)}','${id(1)}','${c}','Cantiere B');
   set role authenticated`);
  assert.equal(await leggi(),null);
  const pubblica = "reset role; update public.programmazione_giornate set stato='pubblicata',pubblicata_at=clock_timestamp(),modificata_dopo=false; set role authenticated";
  await db.exec(pubblica);
  assert.deepEqual(await leggi(),{rimosse:0,schede:[]});
  await db.exec(`reset role;update public.programmazione_giornate set modificata_dopo=true,versione=2;
    delete from public.programmazione_interventi where id='${id(3)}';
    insert into public.programmazione_interventi(id,giornata_id,company_id,titolo) values('${id(4)}','${id(1)}','${c}','Nuovo');
    update public.programmazione_interventi set inizio='08:30',note='Nota riservata' where id='${id(2)}';
    insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id) values('${id(2)}','${id(5)}','${c}');
    set role authenticated`);
  await assert.rejects(leggi(),{code:"PT409"});
  await assert.rejects(leggi(2,id(20)),{code:"42501"});
  const delta=await leggi(2);
  assert.equal(delta.rimosse,1);
  assert.equal(delta.schede.find(s=>s.id===id(4)).nuova,true);
  assert.deepEqual(delta.schede.find(s=>s.id===id(2)).campi,["Istruzioni","Orari","Squadra"]);
  assert.ok(!JSON.stringify(delta).includes("riservata"));
  await db.exec(pubblica);
  assert.deepEqual(await leggi(2),{rimosse:0,schede:[]});
  console.log("OK prima pubblicazione, modifiche, rimozioni, versioni, isolamento, ripubblicazione");
} finally { await db.close(); }
