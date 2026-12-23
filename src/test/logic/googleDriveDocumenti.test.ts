import { existsSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const nomeFile = "20291231174000_google_drive_copia.sql";
const sql = readFileSync([`supabase/migrations/${nomeFile}`, `supabase/migrations-pending/${nomeFile}`].find(existsSync)!, "utf8");

const MIA = "00000000-0000-4000-8000-0000000000a1", LORO = "00000000-0000-4000-8000-0000000000b2", LORO_COMMESSA = "00000000-0000-4000-8000-0000000000c3";

it("trova ogni file nel suo archivio, anche quando il documento è salvato come indirizzo completo", async () => {
  const db = new PGlite();
  try {
    const inizio = sql.indexOf("create or replace function private.google_drive_documenti");
    await db.exec(`create schema private; create schema storage;
      create table companies(id uuid); create table orders(id uuid, company_id uuid);
      insert into companies values ('${MIA}'),('${LORO}'); insert into orders values ('${LORO_COMMESSA}','${LORO}');
      create table storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz);
      create table doc(id text,cliente_chiave text,cliente text,order_id uuid,order_code text,commessa text,cartella text,nome text,bucket text,path text);
      create function private.drive_documenti_azienda(uuid) returns setof public.doc language sql stable as 'select * from public.doc';
      ${sql.slice(inizio, sql.indexOf("revoke all on function private.google_drive_documenti", inizio))}
      insert into storage.objects(bucket_id,name,metadata) values ('ddt_attachments','az/1.pdf','{"size":10,"mimetype":"application/pdf"}'),
        ('order-attachments','az/2.pdf','{"size":5}'),('order-variation-documents','az/3.pdf','{"size":5}'),('foto','az/4.jpg','{"size":5}'),
        ('foto','${MIA}/7.jpg','{"size":5}'),('hr-documenti','${LORO}/8.pdf','{"size":5}'),('order-attachments','${LORO_COMMESSA}/9.pdf','{"size":5}');
      insert into doc(id,cartella,nome,bucket,path) values
        ('1','ddt','Bolla','ddt-documenti','https://x.supabase.co/storage/v1/object/sign/ddt_attachments/az/1.pdf?token=t'),
        ('2','documenti_generali','Doc.pdf',null,'az/2.pdf'),('3','documenti_generali','Variante.pdf',null,'order-variation-documents/az/3.pdf'),
        ('4','foto_cantiere','Muro','foto','az/4.jpg'),('5','ddt','Sparito','foto','az/5.jpg'),('6','sal','Senza file',null,null),
        ('7','foto_cantiere','Mia.jpg','foto','${MIA}/7.jpg'),
        -- Indirizzi scritti a mano verso i file di un'altra azienda: non si copiano.
        ('8','sal','Loro','x','https://x.supabase.co/storage/v1/object/sign/hr-documenti/${LORO}/8.pdf?token=t'),('9','sal','Loro','order-attachments','${LORO_COMMESSA}/9.pdf');`);
    const r = await db.query("select chiave,nome,bucket,path from private.google_drive_documenti('" + MIA + "') order by chiave");
    expect(r.rows).toEqual([
      { chiave: "file:1", nome: "Bolla.pdf", bucket: "ddt_attachments", path: "az/1.pdf" },
      { chiave: "file:2", nome: "Doc.pdf", bucket: "order-attachments", path: "az/2.pdf" },
      { chiave: "file:3", nome: "Variante.pdf", bucket: "order-variation-documents", path: "az/3.pdf" },
      { chiave: "file:4", nome: "Muro.jpg", bucket: "foto", path: "az/4.jpg" },
      { chiave: "file:7", nome: "Mia.jpg", bucket: "foto", path: `${MIA}/7.jpg` },
    ]);
  } finally { await db.close(); }
}, 60_000);
