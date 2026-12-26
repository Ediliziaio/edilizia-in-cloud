import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

/** Compatibility diagnosis, not a certified quantity binding. Actual native
 * bodies and helper ACLs, with deliberately small synthetic domain tables.
 * The separate full-history fixture must confirm the complete trigger chain. */
const source =
  "supabase/migrations/20290704200000_avanzamento_del_giorno_anche_le_fasi.sql";
function nativeFunction(file: string, signature: string) {
  const sql = readFileSync(file, "utf8");
  const start = sql.indexOf(`create or replace function ${signature}(`);
  if (start < 0) throw Error(`Missing native quantity function ${signature}`);
  const tail = sql.slice(start);
  const delimiter = tail.match(/\bas\s+(\$\w*\$)/i);
  if (!delimiter || delimiter.index === undefined)
    throw Error("Missing body delimiter");
  const end = tail.indexOf(delimiter[1], delimiter.index + delimiter[0].length);
  if (end < 0) throw Error("Unterminated native quantity body");
  return tail.slice(0, end + delimiter[1].length + 1);
}
const nativeSave = nativeFunction(
  source,
  "public.avanzamento_del_giorno_salva",
);
// The imported live function omits just these two editorial comments. Its body
// fingerprint below pins that normalization; executable SQL is unchanged.
const liveSave = nativeSave.replace(
  /^ {4}-- ── Riga di (?:fase|sottofase):[^\n]*\n/gm,
  "",
);
const invokerSave = liveSave
  .replace(
    "function public.avanzamento_del_giorno_salva(",
    "function private.quantity_audit_invoker(",
  )
  .replace(/security\s+definer/i, "security invoker");
const C = "af240000-0000-4000-a000-000000000001";
const O = "af240000-0000-4000-a000-000000000002";
const F = "af240000-0000-4000-a000-000000000003";
const D = "af240000-0000-4000-a000-000000000004";
const U = "af240000-0000-4000-a000-000000000005";
let db: PGlite;
const query = (sql: string, args: unknown[] = []) => db.query(sql, args);
const scalar = async (sql: string, args: unknown[] = []) =>
  Object.values((await query(sql, args)).rows[0] as Record<string, unknown>)[0];
const save = (invoker: boolean, percent: number | null = 25) =>
  scalar(
    `SELECT ${invoker ? "private.quantity_audit_invoker" : "public.avanzamento_del_giorno_salva"}($1,'2026-12-04','campo',$2,$3::jsonb)`,
    [
      O,
      D,
      JSON.stringify(
        percent === null ? [] : [{ fase_id: F, percentuale: percent }],
      ),
    ],
  );
const isolated = (fn: () => Promise<void>) => async () => {
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const actor = () =>
  db.exec(
    `SET LOCAL request.jwt.claim.sub='${U}';SET LOCAL ROLE authenticated`,
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA private;CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    CREATE TABLE public.orders(id uuid PRIMARY KEY,company_id uuid,deleted_at timestamptz);
    CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,order_id uuid,percentuale numeric DEFAULT 0,status text DEFAULT 'in_corso',completata_il timestamptz,updated_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now());
    CREATE TABLE public.order_work_subphases(id uuid PRIMARY KEY,phase_id uuid,a_movimenti boolean,modo_avanzamento text,quantita_contratto numeric,unita_contratto text);
    CREATE TABLE public.order_work_phase_voci(id uuid,subphase_id uuid,unita text);
    CREATE TABLE public.rendiconti_giornalieri(id uuid,stato text);
    CREATE TABLE public.avanzamento_movimenti(id uuid DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,livello text,fase_id uuid,sottofase_id uuid,data date,modo text,quantita numeric,unita text,percentuale numeric,rettifica boolean,origine text,documento_id uuid,nota text);
    CREATE FUNCTION public.utente_bloccato() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
    CREATE FUNCTION public.utente_e_cliente_esterno() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
    CREATE FUNCTION public.utente_sola_lettura(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
    CREATE FUNCTION public.puo_modificare_commessa(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT auth.uid()='${U}'::uuid AND $1='${O}'::uuid$$;
    GRANT USAGE ON SCHEMA public,private,auth TO authenticated;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT DELETE ON public.avanzamento_movimenti TO authenticated;
    INSERT INTO public.orders VALUES('${O}','${C}',NULL);
    INSERT INTO public.order_work_phases(id,order_id) VALUES('${F}','${O}');
  `);
  await db.exec(nativeFunction(source, "private.avanzamento_apri_fase"));
  await db.exec(
    nativeFunction(
      "supabase/migrations/20290630110000_avanzamento_movimenti.sql",
      "private.avanzamento_registra",
    ),
  );
  await db.exec(nativeSave + invokerSave);
  await db.exec(`
    REVOKE ALL ON FUNCTION private.avanzamento_apri_fase(uuid),private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text) FROM PUBLIC,anon,authenticated,service_role;
    REVOKE ALL ON FUNCTION private.quantity_audit_invoker(uuid,date,text,uuid,jsonb),public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb) FROM PUBLIC,anon;
    GRANT EXECUTE ON FUNCTION private.quantity_audit_invoker(uuid,date,text,uuid,jsonb),public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb) TO authenticated;
  `);
}, 30_000);
afterAll(async () => {
  await db?.close();
});

describe("quantity boundary audit using unchanged native bodies", () => {
  it("matches the native live body fingerprints collected read-only", async () => {
    expect(
      await scalar(
        "SELECT md5(prosrc) FROM pg_proc WHERE oid='private.quantity_audit_invoker(uuid,date,text,uuid,jsonb)'::regprocedure",
      ),
    ).toBe("04aca11e1feb6c2dc743ec218d555d23");
    expect(
      await scalar(
        "SELECT md5(prosrc) FROM pg_proc WHERE oid='private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text)'::regprocedure",
      ),
    ).toBe("432524712137b618bfce0dfa258933db");
  });
  it("retains owner-only helper ACLs for every API role", async () => {
    for (const role of ["anon", "authenticated", "service_role"])
      expect(
        await scalar(
          "SELECT has_function_privilege($1,'private.avanzamento_apri_fase(uuid)','EXECUTE') OR has_function_privilege($1,'private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text)','EXECUTE')",
          [role],
        ),
      ).toBe(false);
  });
  it(
    "the original native definer operation can save a legitimate office declaration",
    isolated(async () => {
      await actor();
      expect(await save(false)).toMatchObject({ scritti: 1, aperte: 1 });
      expect(
        await scalar(
          "SELECT percentuale FROM public.avanzamento_movimenti WHERE documento_id=$1",
          [D],
        ),
      ).toBe("25");
    }),
  );
  it(
    "reproduces the invoker conversion failure before any new action override",
    isolated(async () => {
      await actor();
      await db.exec("SAVEPOINT original_boundary");
      await expect(save(true)).rejects.toMatchObject({
        code: "42501",
        message: "permission denied for function avanzamento_apri_fase",
      });
      await db.exec("ROLLBACK TO SAVEPOINT original_boundary");
      expect(
        await scalar("SELECT count(*)::int FROM public.avanzamento_movimenti"),
      ).toBe(0);
    }),
  );
  it(
    "also rejects at the registrar when the phase already has a movement",
    isolated(async () => {
      await actor();
      await save(false);
      await db.exec("SAVEPOINT original_boundary");
      await expect(save(true, 50)).rejects.toMatchObject({
        code: "42501",
        message: "permission denied for function avanzamento_registra",
      });
      await db.exec("ROLLBACK TO SAVEPOINT original_boundary");
      expect(
        await scalar(
          "SELECT percentuale FROM public.avanzamento_movimenti WHERE documento_id=$1",
          [D],
        ),
      ).toBe("25");
    }),
  );
  it(
    "an empty payload succeeding does not prove a real quantity write works",
    isolated(async () => {
      await actor();
      expect(await save(true, null)).toMatchObject({ scritti: 0 });
    }),
  );
});
