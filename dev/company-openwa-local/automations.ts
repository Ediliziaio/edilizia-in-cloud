/** Local persisted runner. Meta nodes and hosted mutations are never executed. */
import type { PGlite } from "@electric-sql/pglite";
import { authorizeCompanyOpenWa } from "../../supabase/functions/_shared/companyOpenWaAuth.ts";
import { enqueueCompanyOpenWa } from "../../supabase/functions/_shared/companyOpenWaQueue.ts";
import { companyOpenWaStopReason } from "../../supabase/functions/_shared/companyOpenWaSuppression.ts";
import {
  tenantPhone,
  validUuid,
} from "../../supabase/functions/_shared/companyOpenWaPolicy.ts";
import type { openLocalDatabase } from "./database.ts";
type Db = PGlite;
type Admin = ReturnType<typeof localAutomationAdmin>;
type Json = Record<string, any>;
export interface LocalAutomationContext {
  admin: any;
  userId: string;
  companyId: string;
  verifiedAt: number;
}
export const LOCAL_AUTOMATION_RECEIVED =
  "company_whatsapp_locale_message_received";
export const LOCAL_AUTOMATION_SENT = "company_whatsapp_locale_message_sent";
const triggerMap: Record<string, string> = {
  whatsapp_locale_azienda_ricevuto: LOCAL_AUTOMATION_RECEIVED,
  whatsapp_locale_azienda_inviato: LOCAL_AUTOMATION_SENT,
  manuale_whatsapp_locale: "company_whatsapp_locale_manual",
};
const localTables = new Set([
  "automation_flows",
  "automation_nodes",
  "automation_connections",
  "automation_queue",
  "automation_enrollments",
]);
const queuePermissions = [
  "can_edit_marketing_automations",
  "can_edit_automazioni",
  "can_edit_marketing",
];
export class LocalAutomationError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}
/** Preserve the verified remote identity reader; flow state always stays local. */
export function localAutomationAdmin(db: Db, admin: any) {
  // Reuse the production adapter already initialized by the host, without opening a second instance.
  return {
    ...admin,
    from: (table: string) =>
      localTables.has(table) ? localFrom(db, table) : admin.from(table),
  };
}
// Installed by initializeLocalAutomations using the same query adapter as the host.
const adapters = new WeakMap<
  Db,
  Awaited<ReturnType<typeof openLocalDatabase>>["admin"]
>();
function localFrom(db: Db, table: string) {
  const adapter = adapters.get(db);
  if (!adapter) {
    throw new Error("Initialize local automations with database admin first");
  }
  return adapter.from(table);
}
export async function initializeLocalAutomations(
  db: Db,
  admin?: Awaited<ReturnType<typeof openLocalDatabase>>["admin"],
) {
  if (admin) adapters.set(db, admin);
  await db.exec(`
 CREATE TABLE IF NOT EXISTS automation_flows(id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id),name text NOT NULL,status text NOT NULL CHECK(status IN('draft','published','archived')),provider text NOT NULL DEFAULT 'openwa' CHECK(provider='openwa'),created_by uuid NOT NULL,version integer NOT NULL DEFAULT 1,deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS automation_nodes(id uuid PRIMARY KEY,flow_id uuid NOT NULL REFERENCES automation_flows(id),company_id uuid NOT NULL,node_type text NOT NULL CHECK(node_type IN('trigger','action')),config_json jsonb NOT NULL,position_x double precision NOT NULL DEFAULT 0,position_y double precision NOT NULL DEFAULT 0,UNIQUE(id,flow_id,company_id));
 CREATE TABLE IF NOT EXISTS automation_connections(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),flow_id uuid NOT NULL,company_id uuid NOT NULL,from_node_id uuid NOT NULL,to_node_id uuid NOT NULL,label text,FOREIGN KEY(from_node_id,flow_id,company_id) REFERENCES automation_nodes(id,flow_id,company_id),FOREIGN KEY(to_node_id,flow_id,company_id) REFERENCES automation_nodes(id,flow_id,company_id),UNIQUE(flow_id,from_node_id,to_node_id));
 CREATE TABLE IF NOT EXISTS company_openwa_automation_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,session_id uuid,contact_id uuid NOT NULL,event_type text NOT NULL,provider text NOT NULL DEFAULT 'openwa' CHECK(provider='openwa'),source_key text NOT NULL,body text,stop boolean NOT NULL DEFAULT false,automation_origin boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(company_id,source_key));
 CREATE TABLE IF NOT EXISTS automation_enrollments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,flow_id uuid NOT NULL REFERENCES automation_flows(id),event_id uuid NOT NULL REFERENCES company_openwa_automation_events(id),entity_id uuid NOT NULL,entity_type text NOT NULL DEFAULT 'contact',status text NOT NULL DEFAULT 'active' CHECK(status IN('active','waiting','paused','completed','canceled','failed')),flow_version integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(flow_id,event_id));
 CREATE TABLE IF NOT EXISTS automation_queue(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,flow_id uuid NOT NULL REFERENCES automation_flows(id),enrollment_id uuid NOT NULL REFERENCES automation_enrollments(id),current_node_id uuid NOT NULL REFERENCES automation_nodes(id),entity_id uuid NOT NULL,entity_type text NOT NULL DEFAULT 'contact',status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','processing','completed','failed','cancelled')),execute_at timestamptz NOT NULL DEFAULT now(),claim_until timestamptz,started_at timestamptz,job_id uuid REFERENCES company_openwa_jobs(id),last_error text,context_json jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(enrollment_id,current_node_id));
 UPDATE company_openwa_automation_events SET source_key='message:v2:'||session_id::text||':'||encode(sha256(convert_to(substring(source_key FROM length('message:'||session_id::text||':')+1 FOR length(source_key)-length('message:'||session_id::text||':')-length(':'||event_type)),'UTF8')),'hex')||':'||event_type WHERE source_key LIKE 'message:%' AND source_key NOT LIKE 'message:v2:%' AND session_id IS NOT NULL;
 CREATE INDEX IF NOT EXISTS local_automation_due ON automation_queue(execute_at) WHERE status IN('pending','processing');
 CREATE OR REPLACE FUNCTION company_openwa_local_redact_automation_event() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
 DECLARE event_ids uuid[];run_ids uuid[];
 BEGIN
  WITH redacted AS(UPDATE company_openwa_automation_events SET body=NULL,stop=true,automation_origin=true WHERE company_id=OLD.company_id AND session_id=OLD.session_id AND source_key IN('message:v2:'||OLD.session_id::text||':'||encode(sha256(convert_to(OLD.provider_msg_id,'UTF8')),'hex')||':company_whatsapp_locale_message_received','message:v2:'||OLD.session_id::text||':'||encode(sha256(convert_to(OLD.provider_msg_id,'UTF8')),'hex')||':company_whatsapp_locale_message_sent') RETURNING id) SELECT array_agg(id) INTO event_ids FROM redacted;
  IF event_ids IS NULL THEN RETURN OLD; END IF;
  WITH cancelled AS(UPDATE automation_enrollments SET status='canceled',updated_at=now() WHERE company_id=OLD.company_id AND event_id=ANY(event_ids) AND status IN('active','waiting','paused') RETURNING id) SELECT array_agg(id) INTO run_ids FROM cancelled;
  IF run_ids IS NOT NULL THEN
   UPDATE automation_queue SET status='cancelled',last_error='Messaggio sorgente eliminato per conservazione',claim_until=NULL,updated_at=now() WHERE company_id=OLD.company_id AND enrollment_id=ANY(run_ids) AND status IN('pending','processing');
   UPDATE company_openwa_jobs SET status='cancelled',body='[Eliminato per conservazione]',error='Messaggio sorgente eliminato per conservazione',finished_at=now(),updated_at=now() WHERE company_id=OLD.company_id AND enrollment_id=ANY(run_ids) AND status IN('queued','paused');
  END IF;
  RETURN OLD;
 END $$;
 DROP TRIGGER IF EXISTS company_openwa_local_redact_automation_event ON company_openwa_messages;
 CREATE TRIGGER company_openwa_local_redact_automation_event AFTER DELETE ON company_openwa_messages FOR EACH ROW EXECUTE FUNCTION company_openwa_local_redact_automation_event();
 REVOKE ALL ON FUNCTION company_openwa_local_redact_automation_event() FROM PUBLIC,anon,authenticated;
 CREATE OR REPLACE FUNCTION company_openwa_local_guard_automation_job() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
 DECLARE event_row company_openwa_automation_events;run_state text;
 BEGIN
  IF NEW.enrollment_id IS NULL THEN RETURN NEW; END IF;
  SELECT e.* INTO event_row FROM company_openwa_automation_events e WHERE e.id=(SELECT event_id FROM automation_enrollments WHERE id=NEW.enrollment_id AND company_id=NEW.company_id) FOR SHARE;
  IF NOT FOUND OR event_row.stop OR event_row.automation_origin THEN RAISE EXCEPTION 'local_automation_source_unavailable'; END IF;
  SELECT status INTO run_state FROM automation_enrollments WHERE id=NEW.enrollment_id AND company_id=NEW.company_id FOR SHARE;
  IF run_state IS NULL OR run_state NOT IN('active','waiting') THEN RAISE EXCEPTION 'local_automation_run_unavailable'; END IF;
  RETURN NEW;
 END $$;
 DROP TRIGGER IF EXISTS company_openwa_local_guard_automation_job ON company_openwa_jobs;
 CREATE TRIGGER company_openwa_local_guard_automation_job BEFORE INSERT ON company_openwa_jobs FOR EACH ROW EXECUTE FUNCTION company_openwa_local_guard_automation_job();
 REVOKE ALL ON FUNCTION company_openwa_local_guard_automation_job() FROM PUBLIC,anon,authenticated;


 `);
}
function uuid(value: unknown, label: string): string {
  if (!validUuid(value)) throw new LocalAutomationError(`${label} non valido`);
  return value as string;
}
async function permitted(db: Db, ctx: LocalAutomationContext) {
  uuid(ctx.companyId, "Azienda");
  uuid(ctx.userId, "Utente");
  if (
    !Number.isFinite(ctx.verifiedAt) || ctx.verifiedAt > Date.now() ||
    Date.now() - ctx.verifiedAt > 60_000
  ) throw new LocalAutomationError("Verifica identità scaduta", 401);
  const admin = localAutomationAdmin(db, ctx.admin);
  await authorizeCompanyOpenWa(
    admin,
    ctx.userId,
    ctx.companyId,
    queuePermissions,
  );
  return admin;
}
async function rows(
  db: Pick<Db, "query">,
  sql: string,
  params: unknown[] = [],
) {
  return (await db.query<Json>(sql, params)).rows;
}
function item(node: Json) {
  return node.config_json?.item_id;
}
function validateGraph(nodes: Json[], connections: Json[], strict = true) {
  if (
    !Array.isArray(nodes) || nodes.length > 30 || !Array.isArray(connections) ||
    connections.length > 29 ||
    (strict && (nodes.length < 2 || connections.length !== nodes.length - 1))
  ) {
    throw new LocalAutomationError(
      "Serve una sequenza collegata con un trigger e azioni Locale",
    );
  }
  const ids = new Set<string>();
  let start: Json | undefined;
  for (const n of nodes) {
    if (
      !n || typeof n !== "object" || !n.config_json ||
      typeof n.config_json !== "object" || Array.isArray(n.config_json)
    ) throw new LocalAutomationError("Configurazione nodo non valida");
    uuid(n.id, "Nodo");
    if (ids.has(n.id)) throw new LocalAutomationError("Nodo duplicato");
    ids.add(n.id);
    const c = n.config_json ?? {};
    if (c.provider && c.provider !== "openwa") {
      throw new LocalAutomationError(
        "I nodi Meta non possono essere eseguiti dal runner Locale",
      );
    }
    if (n.node_type === "trigger") {
      if (start || !triggerMap[item(n)]) {
        throw new LocalAutomationError("Trigger Locale separato obbligatorio");
      }
      start = n;
      if (
        item(n) !== "manuale_whatsapp_locale" && (strict || c.sessione_locale)
      ) uuid(c.sessione_locale, "Sessione trigger");
    } else if (
      n.node_type === "action" && item(n) === "invia_whatsapp_locale_azienda"
    ) {
      if (strict || c.sessione_locale) uuid(c.sessione_locale, "Sessione");
      if (typeof (c.messaggio ?? c.whatsapp_text ?? "") !== "string") {
        throw new LocalAutomationError("Testo non valido");
      }
      const text = String(c.messaggio ?? c.whatsapp_text ?? "");
      if (
        (strict && !text.trim() && !c.allegato_locale?.id) ||
        text.length > (c.allegato_locale?.id ? 1024 : 4096)
      ) {
        throw new LocalAutomationError(
          "Testo o allegato obbligatorio e nei limiti",
        );
      }
      for (
        const value of [
          c.finestra_inizio ?? "08:00",
          c.finestra_fine ?? "20:00",
        ]
      ) {
        if (
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)
        ) throw new LocalAutomationError("Finestra invio non valida");
      }
      if ((c.finestra_inizio ?? "08:00") === (c.finestra_fine ?? "20:00")) {
        throw new LocalAutomationError("Finestra invio non valida");
      }
      if (
        (strict || c.finalita) &&
        !["marketing", "transactional"].includes(c.finalita)
      ) throw new LocalAutomationError("Finalità obbligatoria");
      if (c.allegato_locale?.id) uuid(c.allegato_locale.id, "Allegato");
    } else if (
      n.node_type === "action" && item(n) === "attendi_risposta_whatsapp_locale"
    ) {
      if (strict || c.sessione_locale) {
        uuid(c.sessione_locale, "Sessione attesa");
      }
      const timeout = Number(c.timeout_minuti ?? 1440);
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > 10080) {
        throw new LocalAutomationError("Attesa tra1 e10080minuti");
      }
    } else {throw new LocalAutomationError(
        "Azione non supportata localmente: nessuna esecuzione Meta o fallback",
      );}
  }
  if (!start && strict) throw new LocalAutomationError("Trigger obbligatorio");
  const next = new Map<string, string>(), incoming = new Set<string>();
  for (const edge of connections) {
    if (
      !edge || !ids.has(edge.from_node_id) || !ids.has(edge.to_node_id) ||
      next.has(edge.from_node_id) || incoming.has(edge.to_node_id)
    ) {
      throw new LocalAutomationError(
        "Il runner Locale supporta sequenze senza diramazioni",
      );
    }
    next.set(edge.from_node_id, edge.to_node_id);
    incoming.add(edge.to_node_id);
  }
  for (const first of ids) {
    const traversed = new Set<string>();
    let cursor: string | undefined = first;
    while (cursor) {
      if (traversed.has(cursor)) {
        throw new LocalAutomationError("Cicli non consentiti");
      }
      traversed.add(cursor);
      cursor = next.get(cursor);
    }
  }
  const seen = new Set<string>();
  let id: string | undefined = start?.id;
  while (id) {
    if (seen.has(id)) throw new LocalAutomationError("Cicli non consentiti");
    seen.add(id);
    id = next.get(id);
  }
  if (
    strict && (seen.size !== nodes.length || !!start && incoming.has(start.id))
  ) {
    throw new LocalAutomationError(
      "Tutti i nodi devono appartenere alla sequenza del trigger",
    );
  }
}
async function contactSnapshot(
  db: Db,
  admin: Admin,
  companyId: string,
  contactId: string,
  allowOptOut = false,
) {
  const r = await admin.from("marketing_contacts").select("*").eq(
    "company_id",
    companyId,
  ).eq("id", contactId).maybeSingle();
  if (
    r.error || !r.data || r.data.company_id !== companyId ||
    !tenantPhone(r.data.phone)
  ) throw new LocalAutomationError("Contatto aziendale non disponibile", 404);
  const c = r.data;
  if (
    c.deleted_at ||
    (!allowOptOut && (c.opt_out === true || c.optout_whatsapp === true))
  ) throw new LocalAutomationError("Contatto disiscritto", 409);
  await db.query(
    `INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent,opt_out,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET phone=excluded.phone,optout_whatsapp=marketing_contacts.optout_whatsapp OR excluded.optout_whatsapp,marketing_consent=excluded.marketing_consent,opt_out=excluded.opt_out,deleted_at=excluded.deleted_at WHERE marketing_contacts.company_id=excluded.company_id`,
    [
      c.id,
      companyId,
      c.phone,
      c.optout_whatsapp === true,
      c.marketing_consent === true,
      c.opt_out === true,
      c.deleted_at ?? null,
    ],
  );
  return c;
}
async function flowDto(db: Db, flow: Json) {
  return {
    ...flow,
    nodes: await rows(
      db,
      "SELECT * FROM automation_nodes WHERE flow_id=$1 AND company_id=$2 ORDER BY id",
      [flow.id, flow.company_id],
    ),
    connections: await rows(
      db,
      "SELECT * FROM automation_connections WHERE flow_id=$1 AND company_id=$2 ORDER BY id",
      [flow.id, flow.company_id],
    ),
  };
}
export async function handleLocalAutomation(
  db: Db,
  ctx: LocalAutomationContext,
  action: string,
  input: Json = {},
) {
  const admin = await permitted(db, ctx), company = ctx.companyId;
  if (action === "automation_list") {
    const flows = await rows(
      db,
      "SELECT * FROM automation_flows WHERE company_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100",
      [company],
    );
    return { flows: await Promise.all(flows.map((f) => flowDto(db, f))) };
  }
  if (action === "automation_save") {
    const id = input.id ? uuid(input.id, "Flusso") : crypto.randomUUID(),
      name = String(input.name ?? "").trim(),
      status = input.status ?? "draft";
    if (
      !name || name.length > 150 ||
      !["draft", "published", "archived"].includes(status)
    ) throw new LocalAutomationError("Nome o stato flusso non valido");
    if (input.provider && input.provider !== "openwa") {
      throw new LocalAutomationError(
        "Meta resta separato dalle automazioni Locale",
      );
    }
    validateGraph(input.nodes, input.connections, status === "published");
    await db.transaction(async (tx) => {
      const old = (await tx.query<Json>(
        "SELECT * FROM automation_flows WHERE id=$1 FOR UPDATE",
        [id],
      )).rows[0];
      if (
        !old &&
        (await tx.query(
            "SELECT id FROM automation_flows WHERE company_id=$1 LIMIT 100",
            [company],
          )).rows.length >= 100
      ) throw new LocalAutomationError("Limite100flussi Locale raggiunto", 409);
      if (
        old && (old.company_id !== company || old.created_by !== ctx.userId)
      ) throw new LocalAutomationError("Flusso non autorizzato", 403);
      const active = (await tx.query(
        "SELECT id FROM automation_enrollments WHERE flow_id=$1 AND status IN('active','waiting','paused') LIMIT 1",
        [id],
      )).rows.length;
      const history = (await tx.query(
        "SELECT id FROM automation_queue WHERE flow_id=$1 LIMIT 1",
        [id],
      )).rows.length;
      if (active || history) {
        const oldNodes = (await tx.query<Json>(
          "SELECT id,node_type,config_json FROM automation_nodes WHERE flow_id=$1 ORDER BY id",
          [id],
        )).rows;
        const oldEdges = (await tx.query<Json>(
          "SELECT from_node_id,to_node_id,label FROM automation_connections WHERE flow_id=$1 ORDER BY from_node_id,to_node_id",
          [id],
        )).rows;
        const normalizedNodes = input.nodes.map((n: Json) => ({
          id: n.id,
          node_type: n.node_type,
          config_json: n.config_json,
        })).sort((a: Json, b: Json) => a.id.localeCompare(b.id));
        const normalizedEdges = input.connections.map((e: Json) => ({
          from_node_id: e.from_node_id,
          to_node_id: e.to_node_id,
          label: e.label ?? null,
        })).sort((a: Json, b: Json) =>
          a.from_node_id.localeCompare(b.from_node_id) ||
          a.to_node_id.localeCompare(b.to_node_id)
        );
        const stable = (value: unknown): string =>
          JSON.stringify(
            value,
            (_key, v) =>
              v && typeof v === "object" && !Array.isArray(v)
                ? Object.fromEntries(
                  Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
                )
                : v,
          );
        if (
          stable(oldNodes) !== stable(normalizedNodes) ||
          stable(oldEdges) !== stable(normalizedEdges)
        ) {
          throw new LocalAutomationError(
            "Duplica il flusso per modificare una sequenza già eseguita",
            409,
          );
        }
        await tx.query(
          "UPDATE automation_flows SET name=$1,status=$2,updated_at=now() WHERE id=$3",
          [name, status, id],
        );
        return;
      }
      await tx.query(
        `INSERT INTO automation_flows(id,company_id,name,status,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET name=excluded.name,status=excluded.status,version=automation_flows.version+1,updated_at=now()`,
        [id, company, name, status, ctx.userId],
      );
      await tx.query("DELETE FROM automation_connections WHERE flow_id=$1", [
        id,
      ]);
      await tx.query("DELETE FROM automation_nodes WHERE flow_id=$1", [id]);
      for (const n of input.nodes) {
        await tx.query(
          "INSERT INTO automation_nodes(id,flow_id,company_id,node_type,config_json,position_x,position_y) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [
            n.id,
            id,
            company,
            n.node_type,
            n.config_json,
            Number(n.position_x ?? 0),
            Number(n.position_y ?? 0),
          ],
        );
      }
      for (const e of input.connections) {
        await tx.query(
          "INSERT INTO automation_connections(flow_id,company_id,from_node_id,to_node_id,label) VALUES($1,$2,$3,$4,$5)",
          [id, company, e.from_node_id, e.to_node_id, e.label ?? null],
        );
      }
    });
    const flow =
      (await rows(db, "SELECT * FROM automation_flows WHERE id=$1", [id]))[0];
    const dto = await flowDto(db, flow);
    return { flow, nodes: dto.nodes, connections: dto.connections };
  }
  if (action === "automation_run" || action === "automation_event") {
    const flowId = uuid(input.flow_id, "Flusso"),
      contactId = uuid(input.contact_id, "Contatto"),
      eventId = input.event_id
        ? uuid(input.event_id, "Evento")
        : crypto.randomUUID();
    const flow = (await rows(
      db,
      `SELECT f.* FROM automation_flows f JOIN automation_nodes n ON n.flow_id=f.id WHERE f.id=$1 AND f.company_id=$2 AND f.created_by=$3 AND f.status='published' AND n.node_type='trigger' AND n.config_json->>'item_id'='manuale_whatsapp_locale'`,
      [flowId, company, ctx.userId],
    ))[0];
    if (!flow) {
      throw new LocalAutomationError(
        "Flusso manuale Locale pubblicato non disponibile",
        404,
      );
    }
    await contactSnapshot(db, admin, company, contactId);
    const source = `manual:${ctx.userId}:${eventId}`;
    const event = (await rows(
      db,
      `INSERT INTO company_openwa_automation_events(company_id,contact_id,event_type,source_key) VALUES($1,$2,'company_whatsapp_locale_manual',$3) ON CONFLICT(company_id,source_key) DO UPDATE SET source_key=excluded.source_key RETURNING *`,
      [company, contactId, source],
    ))[0];
    if (event.contact_id !== contactId) {
      throw new LocalAutomationError(
        "Identificativo evento già usato per un altro contatto",
        409,
      );
    }
    const run = await enroll(db, flow, event);
    if (!run) throw new LocalAutomationError("Evento non più disponibile", 409);
    return { event, run };
  }
  if (action === "automation_history") {
    await authorizeCompanyOpenWa(admin, ctx.userId, company, [
      "can_view_marketing_contacts",
      "can_view_marketing",
      "can_edit_marketing",
    ]);
    const flow = input.flow_id ? uuid(input.flow_id, "Flusso") : null;
    return {
      runs: await rows(
        db,
        "SELECT * FROM automation_enrollments WHERE company_id=$1 AND ($2::uuid IS NULL OR flow_id=$2) ORDER BY created_at DESC LIMIT 100",
        [company, flow],
      ),
      steps: await rows(
        db,
        "SELECT * FROM automation_queue WHERE company_id=$1 AND ($2::uuid IS NULL OR flow_id=$2) ORDER BY created_at DESC LIMIT 100",
        [company, flow],
      ),
      events: await rows(
        db,
        "SELECT e.* FROM company_openwa_automation_events e WHERE e.company_id=$1 AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM automation_enrollments r WHERE r.company_id=e.company_id AND r.event_id=e.id AND r.flow_id=$2)) ORDER BY e.created_at DESC LIMIT 100",
        [company, flow],
      ),
      jobs: await rows(
        db,
        "SELECT id,flow_id,session_id,status,attempts,error,created_at,finished_at FROM company_openwa_jobs WHERE company_id=$1 AND ($2::uuid IS NULL OR flow_id=$2) ORDER BY created_at DESC LIMIT 100",
        [company, flow],
      ),
    };
  }
  throw new LocalAutomationError(
    "Operazione automazioni Locale non supportata",
  );
}
async function enroll(db: Db, flow: Json, event: Json) {
  return db.transaction(async (tx) => {
    const current = (await tx.query<Json>(
      "SELECT * FROM company_openwa_automation_events WHERE id=$1 AND company_id=$2 FOR SHARE",
      [event.id, flow.company_id],
    )).rows[0];
    if (!current || current.stop || current.automation_origin) return null;
    event = current;
    const run = (await tx.query<Json>(
      `INSERT INTO automation_enrollments(company_id,flow_id,event_id,entity_id,flow_version) VALUES($1,$2,$3,$4,$5) ON CONFLICT(flow_id,event_id) DO UPDATE SET event_id=excluded.event_id RETURNING *`,
      [flow.company_id, flow.id, event.id, event.contact_id, flow.version],
    )).rows[0];
    const first = (await tx.query<Json>(
      `SELECT c.to_node_id FROM automation_connections c JOIN automation_nodes n ON n.id=c.from_node_id WHERE c.flow_id=$1 AND n.node_type='trigger'`,
      [flow.id],
    )).rows[0];
    if (first) {
      await tx.query(
        `INSERT INTO automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(enrollment_id,current_node_id) DO NOTHING`,
        [flow.company_id, flow.id, run.id, first.to_node_id, event.contact_id],
      );
    }
    return run;
  });
}
/** Called only after HMAC-verified webhook persistence, or by the bounded SQL poll. */
export async function recordLocalInboundAutomationEvent(
  db: Db,
  messageId: string,
) {
  uuid(messageId, "Messaggio");
  return db.transaction(async (tx) => {
    const m = (await rows(
      tx,
      `SELECT m.*,EXISTS(SELECT 1 FROM company_openwa_jobs j WHERE j.company_id=m.company_id AND j.id=m.request_id) AS automation_origin FROM company_openwa_messages m JOIN company_openwa_sessions s ON s.id=m.session_id AND s.company_id=m.company_id JOIN company_openwa_access a ON a.company_id=m.company_id JOIN companies co ON co.id=m.company_id WHERE m.id=$1 AND m.provider='openwa' AND s.revoked_at IS NULL AND NOT s.revocation_pending AND s.identity_verified AND a.enabled AND NOT a.suspended AND co.status IN('active','trial','free') FOR KEY SHARE OF m`,
      [messageId],
    ))[0];
    if (
      !m || !m.contact_id || !validUuid(m.contact_id) || !m.provider_msg_id ||
      !m.chat_id?.endsWith("@c.us") || m.chat_id.includes("@g.us")
    ) return null;
    const inbound = m.direction === "inbound" && m.status === "received",
      outbound = m.direction === "outbound" &&
        ["sent", "delivered", "read"].includes(m.status);
    if (!inbound && !outbound) return null;
    const type = inbound ? LOCAL_AUTOMATION_RECEIVED : LOCAL_AUTOMATION_SENT;
    return (await rows(
      tx,
      `INSERT INTO company_openwa_automation_events(company_id,session_id,contact_id,event_type,source_key,body,stop,automation_origin,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(company_id,source_key) DO UPDATE SET source_key=excluded.source_key RETURNING *`,
      [
        m.company_id,
        m.session_id,
        m.contact_id,
        type,
        `message:v2:${m.session_id}:${await opaqueProviderId(
          m.provider_msg_id,
        )}:${type}`,
        m.body ?? null,
        !!companyOpenWaStopReason(m.body),
        m.automation_origin,
        m.created_at,
      ],
    ))[0];
  });
}

async function opaqueProviderId(id: string) {
  const bytes = new TextEncoder().encode(id);
  return [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.buffer)),
  ].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function render(text: string, contact: Json, event: Json) {
  const values: Json = {
    "contatto.id": contact.id,
    "contatto.first_name": contact.first_name ?? "",
    "contatto.last_name": contact.last_name ?? "",
    "contatto.full_name": [contact.first_name, contact.last_name].filter(
      Boolean,
    ).join(" "),
    "contatto.phone": contact.phone,
    "messaggio.testo": event.body ?? "",
  };
  return text.replace(/{{\s*([^{}]+?)\s*}}/g, (_match, key: string) => {
    if (!Object.hasOwn(values, key)) {
      throw new LocalAutomationError(`Variabile non supportata: ${key}`);
    }
    return String(values[key]);
  });
}
async function advance(db: Db, q: Json) {
  await db.transaction(async (tx) => {
    const event = (await tx.query<Json>(
      "SELECT e.* FROM company_openwa_automation_events e JOIN automation_enrollments r ON r.event_id=e.id WHERE r.id=$1 FOR SHARE OF e",
      [q.enrollment_id],
    )).rows[0];
    const run = (await tx.query<Json>(
      "SELECT status FROM automation_enrollments WHERE id=$1 FOR UPDATE",
      [q.enrollment_id],
    )).rows[0];
    if (
      !event || event.stop || event.automation_origin || !run ||
      !["active", "waiting"].includes(run.status)
    ) return;

    await tx.query(
      `UPDATE automation_queue SET status='completed',claim_until=NULL,updated_at=now() WHERE id=$1`,
      [q.id],
    );
    const edge = (await tx.query<Json>(
      "SELECT to_node_id FROM automation_connections WHERE flow_id=$1 AND from_node_id=$2",
      [q.flow_id, q.current_node_id],
    )).rows[0];
    if (edge) {
      await tx.query(
        `INSERT INTO automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,context_json) VALUES($1,$2,$3,$4,$5,jsonb_build_object('after_sent_at',coalesce((SELECT m.created_at FROM company_openwa_messages m JOIN company_openwa_jobs j ON j.id=$6 AND m.request_id=j.id AND m.company_id=j.company_id AND m.session_id=j.session_id WHERE m.direction='outbound' ORDER BY m.created_at LIMIT 1),(SELECT finished_at FROM company_openwa_jobs WHERE id=$6),now()))) ON CONFLICT(enrollment_id,current_node_id) DO NOTHING`,
        [
          q.company_id,
          q.flow_id,
          q.enrollment_id,
          edge.to_node_id,
          q.entity_id,
          q.job_id ?? null,
        ],
      );
      await tx.query(
        `UPDATE automation_enrollments SET status='active',updated_at=now() WHERE id=$1`,
        [q.enrollment_id],
      );
    } else {await tx.query(
        `UPDATE automation_enrollments SET status='completed',updated_at=now() WHERE id=$1`,
        [q.enrollment_id],
      );}
  });
}
export async function tickLocalAutomations(
  db: Db,
  ctx: LocalAutomationContext,
) {
  const admin = await permitted(db, ctx);
  let enrolled = 0, completed = 0, waiting = 0, failed = 0;
  const messages = await rows(
    db,
    `SELECT id,contact_id,chat_id FROM company_openwa_messages m WHERE company_id=$1 AND provider='openwa' AND contact_id IS NOT NULL AND provider_msg_id IS NOT NULL AND chat_id LIKE '%@c.us' AND ((direction='inbound' AND status='received') OR(direction='outbound' AND status IN('sent','delivered','read'))) AND NOT EXISTS(SELECT 1 FROM company_openwa_automation_events e WHERE e.company_id=m.company_id AND e.source_key IN('message:v2:'||m.session_id::text||':'||encode(sha256(convert_to(m.provider_msg_id,'UTF8')),'hex')||':company_whatsapp_locale_message_received','message:v2:'||m.session_id::text||':'||encode(sha256(convert_to(m.provider_msg_id,'UTF8')),'hex')||':company_whatsapp_locale_message_sent')) ORDER BY created_at,id LIMIT 50`,
    [ctx.companyId],
  );
  for (const m of messages) {
    try {
      const contact = await contactSnapshot(
        db,
        admin,
        ctx.companyId,
        m.contact_id,
        true,
      );
      if (tenantPhone(contact.phone) !== tenantPhone(m.chat_id)) continue;
      await recordLocalInboundAutomationEvent(db, m.id);
    } catch { /* Hidden, deleted or opposed contacts cannot start a flow. */ }
  }
  const events = await rows(
    db,
    `SELECT e.*,f.id AS flow_id,f.version,f.created_by FROM company_openwa_automation_events e JOIN automation_flows f ON f.company_id=e.company_id JOIN automation_nodes n ON n.flow_id=f.id AND n.node_type='trigger' WHERE e.company_id=$1 AND f.created_by=$2 AND f.status='published' AND NOT e.stop AND NOT e.automation_origin AND e.created_at>=f.created_at AND e.event_type IN($3,$4) AND n.config_json->>'sessione_locale'=e.session_id::text AND ((n.config_json->>'item_id'='whatsapp_locale_azienda_ricevuto' AND e.event_type=$3) OR(n.config_json->>'item_id'='whatsapp_locale_azienda_inviato' AND e.event_type=$4)) AND NOT EXISTS(SELECT 1 FROM automation_enrollments r WHERE r.flow_id=f.id AND r.event_id=e.id) ORDER BY e.created_at,e.id LIMIT 30`,
    [
      ctx.companyId,
      ctx.userId,
      LOCAL_AUTOMATION_RECEIVED,
      LOCAL_AUTOMATION_SENT,
    ],
  );
  for (const e of events) {
    const n = (await rows(
      db,
      `SELECT config_json FROM automation_nodes WHERE flow_id=$1 AND node_type='trigger'`,
      [e.flow_id],
    ))[0];
    if (triggerMap[n?.config_json.item_id] !== e.event_type) continue;
    const run = await enroll(db, {
      id: e.flow_id,
      company_id: e.company_id,
      version: e.version,
    }, e);
    if (run) enrolled++;
  }
  const claimed = await rows(
    db,
    `UPDATE automation_queue q SET status='processing',claim_until=now()+interval '60 seconds',started_at=coalesce(started_at,(context_json->>'after_sent_at')::timestamptz,now()),updated_at=now() WHERE q.id IN(SELECT s.id FROM automation_queue s JOIN automation_flows f ON f.id=s.flow_id JOIN automation_enrollments r ON r.id=s.enrollment_id WHERE s.company_id=$1 AND f.created_by=$2 AND f.status='published' AND r.status IN('active','waiting') AND s.execute_at<=now() AND(s.status='pending' OR(s.status='processing' AND s.claim_until<now())) ORDER BY s.created_at,s.id LIMIT 10 FOR UPDATE OF s SKIP LOCKED) RETURNING q.*`,
    [ctx.companyId, ctx.userId],
  );
  for (const q of claimed) {
    try {
      await permitted(db, ctx);
      const n = (await rows(
        db,
        "SELECT * FROM automation_nodes WHERE id=$1 AND flow_id=$2 AND company_id=$3",
        [q.current_node_id, q.flow_id, ctx.companyId],
      ))[0];
      const c = n?.config_json ?? {}, kind = item(n ?? {});
      const event = (await rows(
        db,
        "SELECT e.* FROM company_openwa_automation_events e JOIN automation_enrollments r ON r.event_id=e.id WHERE r.id=$1",
        [q.enrollment_id],
      ))[0];
      if (!event || event.stop || event.automation_origin) {
        throw new LocalAutomationError("Evento sorgente non più disponibile");
      }
      if (kind === "attendi_risposta_whatsapp_locale") {
        const reply = (await rows(
          db,
          `SELECT id,stop FROM company_openwa_automation_events WHERE company_id=$1 AND contact_id=$2 AND session_id=$3 AND event_type=$4 AND created_at>=$5 ORDER BY created_at LIMIT 1`,
          [
            ctx.companyId,
            q.entity_id,
            c.sessione_locale,
            LOCAL_AUTOMATION_RECEIVED,
            q.started_at,
          ],
        ))[0];
        if (reply) {
          if (reply.stop) {
            await db.query(
              "UPDATE automation_enrollments SET status='canceled',updated_at=now() WHERE id=$1",
              [q.enrollment_id],
            );
            await db.query(
              "UPDATE automation_queue SET status='cancelled',last_error='Destinatario disiscritto',claim_until=NULL WHERE id=$1",
              [q.id],
            );
          } else await advance(db, q);
          completed++;
          continue;
        }
        if (
          Date.now() - Date.parse(q.started_at) >
            Number(c.timeout_minuti ?? 1440) * 60000
        ) throw new LocalAutomationError("Attesa risposta scaduta");
      } else if (kind === "invia_whatsapp_locale_azienda") {
        let job = q.job_id
          ? (await rows(
            db,
            "SELECT id,status FROM company_openwa_jobs WHERE id=$1 AND company_id=$2",
            [q.job_id, ctx.companyId],
          ))[0]
          : null;
        if (!job) {
          const contact = await contactSnapshot(
            db,
            admin,
            ctx.companyId,
            q.entity_id,
          );
          if (event.session_id) {
            const source = (await rows(
              db,
              `SELECT chat_id FROM company_openwa_messages WHERE company_id=$1 AND session_id=$2 AND contact_id=$3 AND 'message:v2:'||session_id::text||':'||encode(sha256(convert_to(provider_msg_id,'UTF8')),'hex')||':'||$4=$5 LIMIT 1`,
              [
                ctx.companyId,
                event.session_id,
                q.entity_id,
                event.event_type,
                event.source_key,
              ],
            ))[0];
            if (
              !source ||
              tenantPhone(contact.phone) !== tenantPhone(source.chat_id)
            ) {
              throw new LocalAutomationError(
                "Destinatario del messaggio sorgente modificato",
              );
            }
          }
          job = await enqueueCompanyOpenWa(admin, {
            companyId: ctx.companyId,
            sessionId: c.sessione_locale,
            contactId: q.entity_id,
            actorId: ctx.userId,
            text: render(
              String(c.messaggio ?? c.whatsapp_text ?? ""),
              contact,
              event,
            ),
            mediaId: c.allegato_locale?.id ?? null,
            sourceKey: `automation:${q.id}:${q.current_node_id}`,
            purpose: c.finalita,
            windowStart: c.finestra_inizio ?? "08:00",
            windowEnd: c.finestra_fine ?? "20:00",
            timezone: "Europe/Rome",
            flowId: q.flow_id,
            enrollmentId: q.enrollment_id,
            sourceQueueId: q.id,
          });
          await db.query("UPDATE automation_queue SET job_id=$1 WHERE id=$2", [
            job.id,
            q.id,
          ]);
        }
        if (job.status === "sent") {
          await advance(db, q);
          completed++;
          continue;
        }
        if (!["queued", "paused", "processing"].includes(job.status)) {
          throw new LocalAutomationError(
            job.status === "unknown"
              ? "Esito incerto: verifica manuale richiesta"
              : `Invio ${job.status}`,
          );
        }
      } else {throw new LocalAutomationError(
          "Nodo non Locale: esecuzione rifiutata",
        );}
      await db.query(
        `UPDATE automation_queue SET status='pending',claim_until=NULL,execute_at=now()+interval '5 seconds' WHERE id=$1`,
        [q.id],
      );
      waiting++;
    } catch (error) {
      const text = error instanceof Error
        ? error.message
        : error instanceof Response
        ? `Autorizzazione ${error.status}`
        : "Esecuzione non disponibile";
      await db.query(
        `UPDATE automation_queue SET status='failed',last_error=$1,claim_until=NULL,updated_at=now() WHERE id=$2 AND status='processing'`,
        [text.slice(0, 300), q.id],
      );
      await db.query(
        `UPDATE automation_enrollments SET status='failed',updated_at=now() WHERE id=$1 AND status IN('active','waiting')`,
        [q.enrollment_id],
      );
      failed++;
    }
  }
  return { enrolled, completed, waiting, failed };
}
