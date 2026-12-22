import { existsSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const id = (n: number) => `10000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [az, altra, capo, soloMezzi, estraneo, oa, ob, oAltra, f1, f2, mario, fAltra, lotto] = Array.from({ length: 13 }, (_, i) => id(i + 1));
const nomeFile = "20291231165000_mezzi_pedaggi_carburante_gps.sql";
const percorso = [`supabase/migrations/${nomeFile}`, `supabase/migrations-pending/${nomeFile}`].find(existsSync)!;

it("carica una volta sola, trova furgone e cantiere, e rispetta azienda e permessi", async () => {
  const db = new PGlite();
  const come = (u: string) => db.exec(`reset role; select set_config('mappa.uid','${u}',false); set role authenticated`);
  const rpc = async <T,>(q: string, a: unknown[]) => (await db.query<{ r: T }>(`select ${q} r`, a)).rows[0].r;
  try {
    await db.exec(readFileSync("src/test/fixtures/mappaOperativaDatabase.sql", "utf8"));
    const giri = readFileSync("supabase/migrations/20290507115700_mezzi_giri_salvati.sql", "utf8");
    const accesso = giri.slice(giri.indexOf("create or replace function private.mezzi_giri_accesso"), giri.indexOf("revoke all on function private.mezzi_giri_accesso"));
    await db.exec(`${accesso}
      alter table hr_timbrature add column data_evento date;
      alter table orders add column if not exists work_lat double precision, add column if not exists work_lng double precision;
      create or replace function mcp_e_admin_azienda(p_user uuid,p_company uuid) returns boolean language sql stable as $$ select p_user='${capo}' and p_company='${az}' $$;
      create table mezzi_giornate(company_id uuid,mezzo_id uuid,order_id uuid,giorno date,usato boolean);`);
    const sql = readFileSync(percorso, "utf8");
    await db.exec(sql);
    await db.exec(sql); // rilanciabile
    await db.exec(`insert into companies(id) values ('${az}'),('${altra}');
      insert into profiles(id,company_id) values ('${capo}','${az}'),('${soloMezzi}','${az}'),('${estraneo}','${altra}');
      insert into fixture_perms select u::uuid,c::uuid,unnest(array['can_view_mezzi','can_edit_mezzi','can_view_orders','can_view_costs']) from (values ('${capo}','${az}'),('${estraneo}','${altra}')) x(u,c);
      insert into fixture_perms values ('${soloMezzi}','${az}','can_view_mezzi'),('${soloMezzi}','${az}','can_edit_mezzi'),('${soloMezzi}','${az}','can_view_orders');
      insert into orders(id,company_id,order_code) values ('${oa}','${az}','A'),('${ob}','${az}','B'),('${oAltra}','${altra}','Z');
      insert into mezzi(id,company_id,nome,targa) values ('${f1}','${az}','Ducato','GF 482 KD'),('${f2}','${az}','Daily',null),('${fAltra}','${altra}','Altro','GF482KD');
      insert into mezzi_giornate values ('${az}','${f1}','${oa}','2026-11-10',true);
      insert into mezzi_assegnazioni(company_id,mezzo_id,hr_profilo_id,dal,al) values ('${az}','${f2}','${mario}','2026-11-01Z','2026-11-11T12:00Z');
      insert into hr_timbrature(id,company_id,profilo_id,order_id,"timestamp",data_evento) values
        ('${id(50)}','${az}','${mario}','${ob}','2026-11-10T07:00Z','2026-11-10'),('${id(51)}','${az}','${mario}','${ob}','2026-11-12T07:00Z','2026-11-12');`);
    const righe: Record<string, unknown>[] = [
      { impronta: "1", giorno: "2026-11-10", ora: "08:15", targa: "gf482kd", importo: 4 },
      { impronta: "2", giorno: "2026-11-10", ora: null, apparato: "77-1", importo: 2.5 },
      { impronta: "3", giorno: "2026-11-12", apparato: "771", importo: 1.1 },
    ];
    const carica = () => rpc("pedaggi_carica($1,$2,'m.csv',$3)", [az, lotto, JSON.stringify(righe)]);
    type Mov = { id: string; mezzo_id: string | null; destinazione: string; order_id: string | null; importo: number };
    const elenco = () => rpc<{ movimenti: Mov[]; prove: unknown[]; mezzi: unknown[] }>("pedaggi_elenco($1,'2026-11-01','2026-11-30')", [az]);
    await come(capo);
    expect(await carica()).toEqual({ nuovi: 3, gia_presenti: 0 });
    expect(await carica()).toEqual({ nuovi: 0, gia_presenti: 3 });
    expect((await elenco()).movimenti.map((m) => m.mezzo_id)).toEqual([f1, null, null]);

    await rpc("pedaggi_apparato_collega($1,'77 1',$2,'2026-11-10')", [az, f2]);
    const e = await elenco();
    expect(e.movimenti.map((m) => m.mezzo_id).sort()).toEqual([f1, f2, f2].sort());
    // Il 12 Mario non aveva più il furgone: la sua timbratura non è una prova.
    expect(e.prove).toHaveLength(2);
    expect(e.prove).toEqual(expect.arrayContaining([
      { mezzo_id: f1, giorno: "2026-11-10", order_id: oa, fonte: "rapportino" }, { mezzo_id: f2, giorno: "2026-11-10", order_id: ob, fonte: "timbratura" }]));
    expect(e.mezzi).toHaveLength(2);

    const primo = e.movimenti[0];
    const decidi = (s: unknown[]) => rpc<number>("pedaggi_decidi($1,$2)", [az, JSON.stringify(s)]);
    expect(await decidi([{ id: primo.id, destinazione: "commessa", order_id: oa, mezzo_id: primo.mezzo_id }])).toBe(1);
    await expect(decidi([{ id: primo.id, destinazione: "commessa", order_id: oAltra }])).rejects.toThrow("Commessa non disponibile");
    await expect(decidi([{ id: primo.id, destinazione: "commessa", order_id: oa, mezzo_id: fAltra }])).rejects.toThrow("Furgone non disponibile");
    await expect(decidi([{ id: primo.id, destinazione: "generale", order_id: oa }])).rejects.toThrow("Scegli la commessa");
    await expect(decidi([{ id: primo.id, destinazione: "generale" }, { id: id(99), destinazione: "generale" }])).rejects.toThrow("non ci sono più");
    expect((await elenco()).movimenti.find((m) => m.id === primo.id)).toMatchObject({ destinazione: "commessa", order_id: oa });

    await come(soloMezzi);
    await expect(elenco()).rejects.toThrow("servono i permessi");
    await expect(db.query("select * from pedaggi_movimenti")).rejects.toThrow("permission denied");
    await come(estraneo);
    await expect(elenco()).rejects.toThrow("servono i permessi");
    await expect(rpc("pedaggi_caricamento_annulla($1,$2)", [az, lotto])).rejects.toThrow("servono i permessi");
    await db.exec("reset role; set role anon");
    await expect(elenco()).rejects.toThrow("permission denied");
    await come(capo);
    await db.exec(`reset role; delete from orders where id='${oa}'`);
    await come(capo);
    expect((await elenco()).movimenti.find((m) => m.id === primo.id)).toMatchObject({ destinazione: "da_decidere", order_id: null });
    expect(await rpc("pedaggi_caricamento_annulla($1,$2)", [az, lotto])).toBe(3);

    // Carburante: stessa strada, elenco separato, e la stessa impronta di un pedaggio non lo blocca.
    await rpc("pedaggi_carica($1,$2,'c.csv',$3,'carburante')", [az, lotto, JSON.stringify([{ impronta: "1", giorno: "2026-11-20", targa: "GF482KD", importo: 80, litri: 45.3, km: 120500 }])]);
    const pieni = () => rpc<{ movimenti: (Mov & { litri: number; km: number })[]; prove: unknown[] }>("pedaggi_elenco($1,'2026-11-01','2026-11-30','carburante')", [az]);
    expect((await pieni()).movimenti).toMatchObject([{ mezzo_id: f1, litri: 45.3, km: 120500 }]);
    expect((await elenco()).movimenti).toHaveLength(0);

    // GPS: conta la sosta vicino al cantiere, non quella lontana, né quella di un'altra azienda.
    await db.exec(`reset role; update orders set work_lat=45.07, work_lng=7.68 where id='${ob}';
      insert into gps_soste(company_id,chiave,targa,nome,arrivo,partenza,lat,lng) values
        ('${altra}','x','GF482KD',null,'2026-11-20T08:00Z','2026-11-20T10:00Z',45.07,7.68),
        ('${az}','lontana','GF 482 KD',null,'2026-11-20T08:00Z','2026-11-20T10:00Z',45.08,7.68),
        ('${az}','ignoto','ZZ999ZZ',null,'2026-11-20T08:00Z','2026-11-20T10:00Z',45.08,7.68)`);
    await come(capo);
    expect((await pieni()).prove).toHaveLength(0);
    await db.exec(`reset role; insert into gps_soste values ('${az}','vicina','gf482kd',null,'2026-11-20T11:00Z','2026-11-20T11:30Z',45.0712,7.6805)`);
    await come(capo);
    expect((await pieni()).prove).toEqual([{ mezzo_id: f1, giorno: "2026-11-20", order_id: ob, fonte: "gps" }]);

    // Il collegamento: la password non esce mai, scollega solo l'amministratore, e due giri non si sovrappongono.
    await db.exec(`reset role; insert into gps_connessioni(company_id,fornitore,archivio,utente,segreto_cifrato) values ('${az}','geotab','demo','u','SEGRETO')`);
    await come(capo);
    const stato = await rpc<Record<string, unknown>>("gps_stato($1)", [az]);
    expect(stato).toMatchObject({ stato: "collegato", furgoni: 1, non_trovati: ["ZZ999ZZ"] });
    expect(JSON.stringify(stato)).not.toContain("SEGRETO");
    await expect(db.query("select * from gps_connessioni")).rejects.toThrow("permission denied");
    await expect(db.query("select * from gps_prendi(5)")).rejects.toThrow("permission denied");
    await db.exec("reset role; set role service_role");
    expect((await db.query("select * from gps_prendi(5)")).rows).toHaveLength(1);
    expect((await db.query("select * from gps_prendi(5)")).rows).toHaveLength(0);
    await come(soloMezzi);
    await expect(rpc("gps_scollega($1)", [az])).rejects.toThrow("amministratore");
    await come(capo);
    await rpc("gps_scollega($1)", [az]);
    expect(await rpc("gps_stato($1)", [az])).toBeNull();
  } finally { await db.close(); }
}, 60_000);
