// T06. Confronta il calcolo dell'editor con la copia e la modifica di una variante.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import {
  arrotondaDecimale,
  calcolaVoce,
} from "../supabase/functions/platform-mcp/modelliVendita.mjs";
const sql = (name) =>
  readFileSync(
    new URL("../supabase/migrations/" + name + ".sql", import.meta.url),
    "utf8",
  );
const variante = sql("20281030264000_computo_variante_copia_pianta");
const [azienda, altra, autore, ordine, origine, voce, pianta] = Array.from({
  length: 7,
}, () => randomUUID());
const db = new PGlite();
const row = async (q, args = []) => {
  const r = await db.query(q, args);
  assert.equal(r.rows.length, 1);
  return r.rows[0];
};
const misure = [["Pareti", 2, 5, 2.7], ["Porta", -1, 0.9, 2.1]];
const calcola = (prezzo) =>
  calcolaVoce({
    descrizione: "Tinteggiatura",
    unita: "mq",
    prezzo: String(prezzo),
    misure: misure.map(([descrizione, p, l, h]) => ({
      descrizione,
      parti: String(p),
      lunghezza: String(l),
      altezza: String(h),
      larghezza: "",
      formula: "",
    })),
  });
const base = calcola(25), alternativa = calcola(27);
assert.deepEqual(base.misure, [27, -1.89]);
assert.equal(base.quantita, 25.11);
assert.equal(base.importo, 627.75);
assert.equal(alternativa.importo, 677.97);
assert.equal(arrotondaDecimale(alternativa.importo - base.importo), 50.22);
try {
  await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql as $$select '${autore}'::uuid$$;
 create function utente_bloccato() returns boolean language sql as $$select false$$;
 create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
 create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1=auth.uid() and $3='${azienda}'::uuid$$;
 create function assert_company_access(uuid) returns void language plpgsql as $$begin if $1<>'${azienda}'::uuid then raise exception 'Azienda errata'; end if; end$$;
 create table computo_uploads(id uuid primary key default gen_random_uuid(),company_id uuid,uploaded_by uuid,file_name text,file_type text,file_size int,storage_path text,extraction_status text,extraction_method text, extraction_completed_at timestamptz,oggetto_lavori text,committente text,progettista text,data_computo date,order_id uuid,titolo text,stato text,totale_dichiarato numeric,totale_calcolato numeric,prezzari text[],lavoro_pubblico boolean,stazione_appaltante text,cig text,cup text,ribasso_percentuale numeric,oneri_sicurezza numeric,variante_di uuid,numero_variante int,motivo_variante text,updated_at timestamptz default now(),ripartito boolean,ripartizione_origine_id uuid);
 create table computo_voci_estratte(id uuid primary key,computo_upload_id uuid,company_id uuid,capitolo_numero text,capitolo_nome text,codice_voce text,codice_prezzario text,descrizione_breve text,descrizione_estesa text,unita_misura text,quantita numeric,prezzo_unitario_computo numeric,importo_computo numeric,confidence numeric,warnings text[],ai_notes text,is_included boolean,ordine int,numero_ordine text,codice_tariffa text,super_categoria text,categoria text,sotto_categoria text,is_sicurezza boolean,is_detrazione boolean,a_corpo boolean,quadro_voce text,voce_origine_id uuid,nuovo_prezzo boolean,is_modified boolean);
 create table computo_voci_misure(company_id uuid,voce_id uuid,ordine int,descrizione text,parti_uguali numeric,lunghezza numeric,larghezza numeric,altezza_peso numeric,quantita numeric,formula text,planimetria_id uuid,planimetria_versione int,planimetria_chiavi text[]);
 create table computo_eventi(company_id uuid,computo_upload_id uuid,order_id uuid,tipo text,motivo text,utente_id uuid);
 create function puo_modificare_computo(uuid) returns boolean language sql as $$select exists(select from public.computo_uploads where id=$1 and company_id='${azienda}')$$;
 grant select,update on computo_uploads,computo_voci_estratte to authenticated;
 insert into computo_uploads(id,company_id,order_id,stato,extraction_status,totale_calcolato) values('${origine}','${azienda}','${ordine}','contrattuale','completed',627.75);
 insert into computo_voci_estratte(id,company_id,computo_upload_id,ordine,descrizione_breve,unita_misura,quantita,prezzo_unitario_computo,importo_computo,is_included,is_sicurezza,is_detrazione,a_corpo) values('${voce}','${azienda}','${origine}',1,'Tinteggiatura','mq',25.11,25,627.75,true,false,false,false);
 ${variante}
 ${sql("20291216063011_mcp_voce_computo")}
 `);
  for (const [i, [descrizione, p, l, h]] of misure.entries()) {
    await db.query(
      "insert into computo_voci_misure(company_id,voce_id,ordine,descrizione,parti_uguali,lunghezza,altezza_peso,quantita,planimetria_id,planimetria_versione) values($1,$2,$3,$4,$5,$6,$7,$8,$9,1)",
      [azienda, voce, i, descrizione, p, l, h, base.misure[i], pianta],
    );
  }
  const originale = () =>
    row(
      "select to_jsonb(c) c,to_jsonb(v) v,(select jsonb_agg(to_jsonb(m) order by ordine) from computo_voci_misure m where m.voce_id=v.id) misure from computo_uploads c join computo_voci_estratte v on v.computo_upload_id=c.id where c.id=$1",
      [origine],
    );
  const prima = await originale();
  await db.exec("set role authenticated");
  const copia = () =>
    row("select computo_crea_variante($1,'T06','Nuovo prezzo') id", [origine]);
  const { id } = await copia();
  await assert.rejects(copia(), /già una perizia/);
  const nuova = (await row(
    "select id from computo_voci_estratte where computo_upload_id=$1 and voce_origine_id=$2",
    [id, voce],
  )).id;
  const aggiorna = (c, v, prezzo, versione = null, az = azienda) =>
    row(
      "select mcp_voce_computo($1,$2,$3,$4,'Tinteggiatura','mq',$5,$6,'Nuovo prezzo',$7,$8) piano",
      [
        az,
        ordine,
        c,
        v,
        base.quantita,
        prezzo,
        versione,
        versione ? randomUUID() : null,
      ],
    );
  await assert.rejects(aggiorna(origine, voce, 27), /Bozza non modificabile/);
  await assert.rejects(aggiorna(id, nuova, 27, null, altra), /Accesso negato/);
  const { piano } = await aggiorna(id, nuova, 27);
  assert.equal(piano.prima.importo, base.importo);
  assert.equal(piano.dopo.importo, alternativa.importo);
  await assert.rejects(
    aggiorna(id, nuova, 28, piano.versione),
    /Ripetere anteprima/,
  );
  assert.equal(
    (await aggiorna(id, nuova, 27, piano.versione)).piano.salvata,
    true,
  );
  await assert.rejects(
    aggiorna(id, nuova, 27, piano.versione),
    /Voce invariata/,
  );
  await db.exec("reset role");
  assert.deepEqual(await originale(), prima);
  assert.deepEqual(
    await row(
      "select importo_computo::float8 totale,prezzo_unitario_computo::float8 prezzo,quantita::float8 mq from computo_voci_estratte where id=$1",
      [nuova],
    ),
    { totale: 677.97, prezzo: 27, mq: 25.11 },
  );
  const misureCopia = await row(
    "select jsonb_agg(to_jsonb(m) order by ordine) dati from computo_voci_misure m where voce_id=$1",
    [nuova],
  );
  assert.deepEqual(
    misureCopia.dati,
    prima.misure.map((m) => ({ ...m, voce_id: nuova })),
  );
  assert.equal(
    (await row(
      "select count(*)::int n from computo_eventi where tipo='variante_creata'",
    )).n,
    1,
  );
  console.log(
    "OK T06 · 25,11 m², 627,75 → 677,97, originale invariato, due misure e riferimenti alla pianta conservati",
  );
} finally {
  await db.close();
}
