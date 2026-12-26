import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
export const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222",
  USER = "33333333-3333-4333-8333-333333333333";
// Dynamic SQL rows keep the adapter's existing data shape; failures are
// explicitly nullable and permit minimal transport-error fixtures.
type TestDbError = { message?: string; code?: string } | null;
interface TestDbReply<T = any> { data: T | null; error: TestDbError }
interface TestStorageWriteReply { error: TestDbError }
const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error("Bad identifier");
  return `"${s}"`;
};
// Small PostgREST transport adapter: every filter, constraint and RPC below is
// evaluated by real PostgreSQL (PGlite), not an in-memory imitation of policies.
class Query implements PromiseLike<any> {
  op = "select";
  fields = "*";
  conditions: string[] = [];
  params: any[] = [];
  values: any;
  conflict: string | undefined;
  sort = "";
  cap = "";
  one = false;
  nullable = false;
  returning = false;
  constructor(private db: PGlite, private table: string) {}
  bind(v: any) {
    this.params.push(v);
    return `$${this.params.length}`;
  }
  select(f = "*") {
    this.fields = f;
    this.returning = true;
    return this;
  }
  insert(v: any) {
    this.op = "insert";
    this.values = v;
    return this;
  }
  upsert(v: any, opts: any) {
    this.op = "upsert";
    this.values = v;
    this.conflict = opts.onConflict;
    return this;
  }
  update(v: any) {
    this.op = "update";
    this.values = v;
    return this;
  }
  eq(k: string, v: any) {
    this.conditions.push(`${ident(k)}=${this.bind(v)}`);
    return this;
  }
  is(k: string, v: any) {
    if (v !== null) throw new Error("Only null supported");
    this.conditions.push(`${ident(k)} IS NULL`);
    return this;
  }
  in(k:string,values:unknown[]){
    this.conditions.push(values.length?ident(k)+" IN ("+values.map(v=>this.bind(v)).join(",")+")":"false");
    return this;
  }
  gt(k: string, v: any) {
    this.conditions.push(`${ident(k)}>${this.bind(v)}`);
    return this;
  }
  gte(k: string, v: any) {
    this.conditions.push(`${ident(k)}>=${this.bind(v)}`);
    return this;
  }
  lte(k: string, v: any) {
    this.conditions.push(`${ident(k)}<=${this.bind(v)}`);
    return this;
  }
  ilike(k: string, v: any) {
    this.conditions.push(`${ident(k)} ILIKE ${this.bind(v)}`);
    return this;
  }
  order(k: string, o?: any) {
    this.sort = ` ORDER BY ${ident(k)} ${
      o?.ascending === false ? "DESC" : "ASC"
    }`;
    return this;
  }
  limit(n: number) {
    this.cap = ` LIMIT ${Number(n)}`;
    return this;
  }
  single() {
    this.one = true;
    return this;
  }
  maybeSingle() {
    this.one = true;
    this.nullable = true;
    return this;
  }
  async run(): Promise<TestDbReply> {
    try {
      const table = `public.${ident(this.table)}`;
      const fields = this.fields === "*"
        ? "*"
        : this.fields.split(",").map(ident).join(",");
      const where = this.conditions.length
        ? ` WHERE ${this.conditions.join(" AND ")}`
        : "";
      let sql = "";
      if (this.op === "select") {
        sql = `SELECT ${fields} FROM ${table}${where}${this.sort}${this.cap}`;
      } else if (this.op === "update") {
        sql = `UPDATE ${table} SET ${
          Object.entries(this.values).map(([k, v]) =>
            `${ident(k)}=${this.bind(v)}`
          ).join(",")
        }${where}`;
      } else {
        const entries = Object.entries(this.values);
        sql = `INSERT INTO ${table}(${
          entries.map(([k]) => ident(k)).join(",")
        }) VALUES(${entries.map(([, v]) => this.bind(v)).join(",")})`;
        if (this.op === "upsert") {
          sql += ` ON CONFLICT(${this.conflict!.split(",").map(ident).join(",")}) DO UPDATE SET ${
            entries.filter(([k]) => k !== this.conflict).map(([k]) =>
              `${ident(k)}=excluded.${ident(k)}`
            ).join(",")
          }`;
        }
      }
      if (this.op !== "select" && this.returning) sql += ` RETURNING ${fields}`;
      const r = await this.db.query(sql, this.params);
      if (
        this.one && (r.rows.length > 1 || (!this.nullable && !r.rows.length))
      ) throw new Error("Cardinality error");
      return { data: this.one ? r.rows[0] ?? null : r.rows, error: null as null };
    } catch (e: any) {
      return { data: null, error: { message: e.message, code: e.code } };
    }
  }
  then<TResult1 = any, TResult2 = never>(
    yes?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    no?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(yes, no);
  }
}
export async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE public.companies(id uuid PRIMARY KEY,status text,name text);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,company_id uuid,is_blocked boolean DEFAULT false);
    CREATE TABLE public.staff_permissions(company_id uuid,user_id uuid,only_assigned boolean DEFAULT false,only_my_warehouse boolean DEFAULT false,sola_lettura boolean DEFAULT false);
    CREATE TABLE public.user_roles(user_id uuid,role text);
    CREATE TABLE public.multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
    CREATE TABLE public.active_impersonations(id uuid,admin_user_id uuid,target_company_id uuid,expires_at timestamptz);
    CREATE TABLE public.marketing_contacts(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),phone text,optout_whatsapp boolean DEFAULT false);
    CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean);
    CREATE TABLE storage.objects(id uuid,bucket_id text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  `);
  await db.exec(
    readFileSync(
      "supabase/migrations/20261201164026_company_openwa_isolated_sessions.sql",
      "utf8",
    ),
  );
  for (const migration of ['20261201172931_company_openwa_automation_queue.sql','20261201172932_company_openwa_operations.sql','20261201172933_company_openwa_suppression.sql','20261201180756_company_openwa_queue_media.sql','20261201180824_company_openwa_optout_release.sql']) await db.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
  await db.exec("create schema if not exists private; create function private.commercial_actor_row_allowed(uuid,uuid,jsonb,text) returns boolean language sql as $$select $2=($3->>'company_id')::uuid$$;");
  await db.exec(readFileSync('supabase/migrations/20291214124500_openwa_team_schedule.sql','utf8'));
  // These are legacy OpenWA transport fixtures, with no advanced resources.
  // Commercial source/RLS behavior uses the real migrations in the separate
  // commercialMessaging/Workflow/FullStack SQL suites, not these affirmative stubs.
  await db.exec(`
    ALTER TABLE company_openwa_messages ADD COLUMN commercial_actor_id uuid;
    -- This transport fixture has no action-policy overrides. New-rule and
    -- provider-revocation cases use authorizationWhatsAppDatabase + real SDK.
    CREATE FUNCTION authorization_whatsapp_action_check(_company uuid,_actor uuid,_action integer,_read boolean DEFAULT false)RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('allowed',EXISTS(SELECT 1 FROM profiles WHERE id=_actor AND NOT coalesce(is_blocked,false)AND(company_id=_company OR EXISTS(SELECT 1 FROM multi_company_access a WHERE a.user_id=_actor AND a.company_id=_company AND a.status='active'AND(a.expires_at IS NULL OR a.expires_at>now())))),'granted',false)$$;
    CREATE FUNCTION authorization_whatsapp_openwa_attempt(_company uuid,_actor uuid,_message uuid)RETURNS boolean LANGUAGE sql AS $$SELECT EXISTS(SELECT 1 FROM company_openwa_messages m JOIN company_openwa_sessions s ON s.id=m.session_id AND s.company_id=m.company_id WHERE m.id=_message AND m.company_id=_company AND m.commercial_actor_id=_actor AND m.direction='outbound'AND m.status='sending'AND s.revoked_at IS NULL AND NOT s.revocation_pending)$$;
    CREATE FUNCTION authorization_whatsapp_job_check(_company uuid,_actor uuid,_job uuid)RETURNS boolean LANGUAGE sql AS $$SELECT EXISTS(SELECT 1 FROM company_openwa_jobs WHERE id=_job AND company_id=_company AND actor_id=_actor AND status='processing')$$;
    -- Scopo del numero (migrazione 20290814100000; il resto di quella
    -- migrazione tocca ai_whatsapp_numbers, che qui non c'è).
    ALTER TABLE company_openwa_sessions ADD COLUMN purpose text NOT NULL DEFAULT 'marketing'
      CHECK (purpose IN ('marketing','operativo','assistenza'));
    CREATE UNIQUE INDEX company_openwa_un_operativo_attivo ON company_openwa_sessions(company_id)
      WHERE purpose = 'operativo' AND revoked_at IS NULL;
    CREATE FUNCTION commercial_service_visible_ids(p_actor_id uuid,p_company_id uuid,p_table text,p_ids uuid[]) RETURNS uuid[] LANGUAGE sql AS $$SELECT p_ids$$;
    CREATE FUNCTION commercial_openwa_threads(p_company uuid,p_actor uuid,p_before timestamptz,p_before_id uuid,p_limit int) RETURNS jsonb LANGUAGE sql AS $$SELECT company_openwa_threads(p_company,p_before,p_before_id,p_limit)$$;
    CREATE FUNCTION commercial_openwa_history(p_company uuid,p_actor uuid,p_session uuid,p_chat text,p_contact uuid,p_before timestamptz,p_before_id uuid,p_limit int) RETURNS jsonb LANGUAGE sql AS $$SELECT company_openwa_history(p_company,p_session,p_chat,p_contact,p_before,p_before_id,p_limit)$$;
    CREATE FUNCTION commercial_openwa_visible_messages(p_company uuid,p_actor uuid,p_contact uuid,p_context_type text,p_context_id uuid,p_before timestamptz,p_before_id uuid,p_limit int) RETURNS jsonb LANGUAGE sql AS $$
     SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
      SELECT id,session_id,chat_id,body,direction,status,contact_id,media_path,media_type,created_at FROM company_openwa_messages
      WHERE company_id=p_company AND (p_contact IS NULL OR contact_id=p_contact)
      AND ((p_context_type IS NULL AND p_context_id IS NULL) OR (context_type=p_context_type AND context_id=p_context_id))
      AND (p_before IS NULL OR (created_at,id)<(p_before,p_before_id))
      ORDER BY created_at DESC,id DESC LIMIT greatest(1,least(p_limit,200))
     ) x
    $$;
    CREATE FUNCTION commercial_openwa_visible_jobs(p_company uuid,p_actor uuid,p_limit int) RETURNS jsonb LANGUAGE sql AS $$
     SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
      SELECT id,session_id,contact_id,provider,purpose,status,attempts,max_attempts,available_at,error,created_at,finished_at,flow_id FROM company_openwa_jobs
      WHERE company_id=p_company AND p_actor IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT greatest(1,least(p_limit,100))
     ) x
    $$;
    CREATE FUNCTION commercial_openwa_cancel_job(p_company uuid,p_actor uuid,p_job uuid) RETURNS boolean LANGUAGE sql AS $$
     WITH changed AS(UPDATE company_openwa_jobs SET status='cancelled',finished_at=clock_timestamp(),updated_at=clock_timestamp(),error='Annullato da utente autorizzato'
      WHERE company_id=p_company AND id=p_job AND p_actor IS NOT NULL AND status IN('queued','paused') RETURNING id)
     SELECT EXISTS(SELECT 1 FROM changed)
    $$;
    CREATE FUNCTION commercial_automation_queue_guard(p_company_id uuid,p_queue_id uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{"allowed":true,"scope":null}'::jsonb$$;
    CREATE FUNCTION commercial_openwa_context_allowed(p_company_id uuid,p_id uuid,p_kind text DEFAULT 'job') RETURNS boolean LANGUAGE plpgsql AS $$
    DECLARE job jsonb; creator uuid; BEGIN
      IF p_kind<>'job' THEN RETURN true;END IF;
      SELECT to_jsonb(j) INTO job FROM company_openwa_jobs j WHERE j.company_id=p_company_id AND j.id=p_id;
      IF job IS NULL THEN RETURN false;END IF;
      IF job->>'flow_id' IS NOT NULL AND to_regclass('public.automation_flows') IS NOT NULL THEN
        EXECUTE 'SELECT created_by FROM automation_flows WHERE company_id=$1 AND id=$2' INTO creator USING p_company_id,(job->>'flow_id')::uuid;
        RETURN creator IS NOT NULL AND creator::text=job->>'actor_id';
      END IF;RETURN true;
    END$$;
  `);
  await db.query("INSERT INTO companies(id,status) VALUES($1,'active'),($2,'active')", [
    A,
    B,
  ]);
  const files = new Map<string, Uint8Array>();
  const admin = {
    from: (table: string) => new Query(db, table),
    rpc: async (name: string, args: any): Promise<TestDbReply> => {
      try {
        const entries = Object.entries(args);
        const sql = `SELECT * FROM public.${ident(name)}(${
          entries.map(([k], i) => `${ident(k)} => $${i + 1}`).join(",")
        })`;
        const r = await db.query<any>(sql, entries.map(([, v]) => v));
        return {
          data: name === "company_openwa_contacts"
            ? r.rows
            : name === "company_openwa_reserve"
            ? r.rows[0]
            : r.rows[0]?.[name],
          error: null as null,
        };
      } catch (e: any) {
        return { data: null, error: { code: e.code, message: e.message } };
      }
    },
    storage: {
      from: () => ({
        upload: async (path: string, bytes: Uint8Array): Promise<TestStorageWriteReply> => {
          files.set(path, bytes);
          return { error: null as null };
        },
        remove:async(paths:string[]): Promise<TestStorageWriteReply>=>{for(const path of paths)files.delete(path);return {error:null as null};},
        createSignedUrl: async (path: string): Promise<TestDbReply<{signedUrl:string}>> => ({
          data: { signedUrl: `https://storage.example/${path}?signed=1` },
          error: null as null,
        }),
      }),
    },
  };
  return { db, admin, files };
}
