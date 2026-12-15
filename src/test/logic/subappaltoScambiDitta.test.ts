import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it(
  "scambi ditta: destinatario, sola lettura, versioni, ritiro e acquisizione",
  async () => {
    const db = new PGlite();
    const [uff, app, alt, azienda, ditta, scheda, ev, doc, doc2] = Array.from({
      length: 9,
    }, (_, i) => "00000000-0000-4000-8000-00000000000" + i);
    const persona = (id: string) =>
      db.query("select set_config('qa.uid',$1,false)", [id]);
    const scrivi = (
      stato: string,
      prev: string | null,
      file: string | null = null,
      nota: string | null = null,
      percorso: string | null = null,
    ) =>
      db.query("select scambio_ditta_scrivi($1,$2,$3,$4,$5,$6,$7,$8,$9)", [
        ev,
        stato,
        prev,
        file,
        nota,
        scheda,
        app,
        percorso,
        "DURC",
      ]);
    const leggi = async () =>
      (await db.query<
        { x: Array<{ id: string; stato: string; percorso: string | null }> }
      >("select scambi_ditta($1,true) x", [ditta])).rows[0].x;
    try {
      await db.exec(`
create role anon;create role authenticated;create schema auth;create schema storage;
create function auth.uid() returns uuid language sql as $$select current_setting('qa.uid')::uuid$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select auth.uid()='${alt}'$$;
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1 in ('${uff}','${alt}') and $3='${azienda}'$$;
create table storage.objects(bucket_id text,name text);
create table subappaltatori(id uuid primary key,company_id uuid,user_id uuid,is_active boolean);
create table subappaltatori_sicurezza(id uuid primary key,company_id uuid,campo_subappaltatore_id uuid);
create table sicurezza_fascicolo(id uuid primary key,company_id uuid,subappaltatore_id uuid,titolo text,stato text,file_path text,file_name text,termine date,check(stato<>'ricevuto' or file_path is not null));
create table subappaltatori_documenti(id uuid primary key,company_id uuid,subappaltatore_id uuid,uploaded_by uuid,status text,storage_path text);
insert into subappaltatori values('${ditta}','${azienda}','${app}',true);
insert into subappaltatori_sicurezza values('${scheda}','${azienda}','${ditta}');
insert into sicurezza_fascicolo values('${ev}','${azienda}','${scheda}','DURC','da_richiedere');
insert into subappaltatori_documenti values('${doc}','${azienda}','${ditta}','${app}','active','${azienda}/${ditta}/a.pdf'),('${doc2}','${azienda}','${ditta}','${app}','active','${azienda}/${ditta}/b.pdf');
insert into storage.objects select 'subappaltatori-documenti',storage_path from subappaltatori_documenti;
`);
      await db.exec(
        readFileSync(
          "supabase/migrations/20291215163000_richieste_app_ditta.sql",
          "utf8",
        ),
      );
      await persona(alt);
      await expect(scrivi("pubblicata", null)).rejects.toThrow();
      await persona(uff);
      await scrivi("pubblicata", null);
      await persona(alt);
      expect(await leggi()).toEqual([]);
      await persona(app);
      const [bozza] = await leggi();
      await persona(uff);
      await scrivi("ritirata",bozza.id);
      await persona(app);
      const [ritirata] = await leggi();
      expect(ritirata.stato).toBe("ritirata");
      await expect(scrivi("consegnata",ritirata.id,doc)).rejects.toThrow();
      await persona(uff);
      await scrivi("pubblicata",ritirata.id);
      await persona(app);
      const [inizio] = await leggi();
      expect(inizio.stato).toBe("pubblicata");
      await db.exec("update subappaltatori set user_id='" + alt + "'");
      expect(await leggi()).toEqual([]);
      await expect(scrivi("consegnata", inizio.id, doc)).rejects.toThrow();
      await db.exec("update subappaltatori set user_id='" + app + "'");
      await scrivi("consegnata", inizio.id, doc);
      await expect(scrivi("consegnata", inizio.id, doc)).rejects.toThrow();
      const [prima] = await leggi();
      expect(prima.percorso).toBeNull();
      await persona(uff);
      await scrivi("integrazione", prima.id, null, "Manca una pagina");
      await persona(app);
      const [nuova] = await leggi();
      await expect(scrivi("consegnata", nuova.id, doc)).rejects.toThrow();
      await scrivi("consegnata", nuova.id, doc2);
      const [seconda] = await leggi();
      await persona(uff);
      await expect(scrivi("accettata", seconda.id)).rejects.toThrow();
      const path = azienda + "/" + ev + "/b.pdf";
      await db.query(
        "insert into storage.objects values ('fascicoli-cantiere',$1)",
        [path],
      );
      await scrivi("accettata", seconda.id, null, null, path);
      expect((await db.query("select stato from sicurezza_fascicolo")).rows)
        .toEqual([{ stato: "ricevuto" }]);
      await persona(app);
      expect((await leggi()).map((x) => x.stato)).toEqual([
        "accettata",
        "consegnata",
        "integrazione",
        "consegnata",
        "pubblicata",
        "ritirata",
        "pubblicata",
      ]);
    } finally {
      await db.close();
    }
  },
  30000,
);
