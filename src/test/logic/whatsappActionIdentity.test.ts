import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { DbMinimo, type Riga } from "../helpers/edgeFinto";
import { creaAttivitaUfficio } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/crea_attivita_ufficio";
import { runWhatsAppTool } from "../../../supabase/functions/_shared/whatsappOperations";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";

const company = "00000000-0000-4000-8000-000000000001";
const source = "00000000-0000-4000-8000-000000000002";
const office = "00000000-0000-4000-8000-000000000003";
const actor = "00000000-0000-4000-8000-000000000004";
const args = (titolo = "Acquistare controtelai") => ({ titolo, ufficio: "Acquisti", ufficio_id: office });

function setup() {
  const db = new DbMinimo();
  db.tabelle.company_uffici = [{ id: office, company_id: company, nome: "Acquisti", attivo: true }];
  const from = db.from.bind(db);
  // The generic fixture does not enforce PKs: enforce tasks.id here so this
  // regression really exercises the duplicate branch rather than accepting two equal IDs.
  db.from = ((table: string) => {
    const query = from(table);
    if (table === "tasks") {
      const insert = query.insert.bind(query);
      query.insert = ((row: Riga) => {
        if (db.tabelle.tasks?.some(t => t.id === row.id)) return {
          select: () => ({ maybeSingle: async () => ({ data: null as unknown, error: { code: "23505" } }) }),
        };
        return insert(row);
      }) as typeof query.insert;
    }
    return query;
  }) as typeof db.from;
  const files = new Map<string, Blob>([[`${company}/${source}.ogg`, new Blob(["audio"], { type: "audio/ogg" })]]);
  Object.assign(db, { storage: { from: () => ({
    download: async (path: string): Promise<{ data: Blob | undefined; error: null }> => ({ data: files.get(path), error: null }),
    upload: async (path: string, file: Blob): Promise<{ error: null }> => { files.set(path, file); return { error: null }; },
  }) } });
  const ctx = { supabase: db, company_id: company, user_id: actor, sourceMessageId: source,
    role_grants: ["attivita_ufficio.write"], mediaCorrente: { storagePath: `${company}/${source}.ogg`, tipo: "audio", url: "https://synthetic.invalid/audio" },
  } as unknown as ToolCtx;
  return { db, ctx, files };
}

describe("WhatsApp Meta — identità dell'azione distinta dal messaggio", () => {
  it("creates two distinct office requests and attaches the same source to both", async () => {
    const { ctx, db } = setup();
    const first = randomUUID(), second = randomUUID();
    expect((await creaAttivitaUfficio({ ...ctx, actionId: first }, args())).ok).toBe(true);
    expect((await creaAttivitaUfficio({ ...ctx, actionId: second }, args("Organizzare la consegna"))).ok).toBe(true);
    expect(db.tabelle.tasks.map(t => t.id)).toEqual([first, second]);
    expect(db.tabelle.task_attachments.map(t => [t.id, t.task_id])).toEqual([[first, first], [second, second]]);
    expect(db.tabelle.task_attachments.every(t => String(t.storage_path).includes(source))).toBe(true);
  });

  it("reuses the same action on retry but rejects changing its payload", async () => {
    const { ctx, db } = setup(); const actionId = randomUUID();
    const run = (input = args()) => creaAttivitaUfficio({ ...ctx, actionId }, input);
    const first = await run(); expect(first.ok).toBe(true);
    expect(await run()).toEqual(first);
    expect((await run(args("Contenuto cambiato"))).ok).toBe(false);
    expect(db.tabelle.tasks).toHaveLength(1);
    expect(db.tabelle.task_attachments).toHaveLength(1);
  });

  it("does not mutate without the server-reserved action ID, even when AI supplies one", async () => {
    const { ctx, db } = setup();
    expect((await creaAttivitaUfficio(ctx, { ...args(), action_id: randomUUID() })).ok).toBe(false);
    expect(db.tabelle.tasks ?? []).toHaveLength(0);
  });

  it("reuses a matching historical task whose PK is still the message ID", async () => {
    const { ctx, db } = setup();
    db.tabelle.tasks = [{ id: source, company_id: company, created_by: actor, title: args().titolo,
      order_id: null, ufficio_id: office, due_date: null, notes: null, assigned_to: null }];
    const result = await creaAttivitaUfficio({ ...ctx, actionId: randomUUID() }, args());
    expect(result).toMatchObject({ ok: true, data: { id: source } });
    expect(db.tabelle.tasks).toHaveLength(1);
  });

  it.each(["tenant", "creator"])("cannot reuse an action owned by another %s", async scope => {
    const { ctx, db } = setup(); const actionId = randomUUID();
    db.tabelle.tasks = [{ id: actionId, company_id: scope === "tenant" ? randomUUID() : company,
      created_by: scope === "creator" ? randomUUID() : actor, title: args().titolo }];
    expect((await creaAttivitaUfficio({ ...ctx, actionId }, args())).ok).toBe(false);
    expect(db.tabelle.tasks).toHaveLength(1);
  });

  it("rechecks the office and current grant before writing", async () => {
    const { ctx, db } = setup(); const actionId = randomUUID();
    expect((await creaAttivitaUfficio({ ...ctx, actionId, role_grants: [] }, args())).ok).toBe(false);
    db.tabelle.company_uffici[0].attivo = false;
    expect((await creaAttivitaUfficio({ ...ctx, actionId }, args())).ok).toBe(false);
    expect(db.tabelle.tasks ?? []).toHaveLength(0);
  });
});

describe("Reserved identity reaches the effect only after durable claim", () => {
  it("passes the stored operation ID, not the fresh lease owner, to the effect", async () => {
    const id = randomUUID();
    const rpc = vi.fn().mockResolvedValueOnce({ data: { state: "claimed", id } }).mockResolvedValueOnce({ data: true });
    const execute = vi.fn(async operationId => ({ id: operationId }));
    const result = await runWhatsAppTool({ rpc } as unknown as ToolCtx["supabase"], company, "approval:fixture", "crea_attivita_ufficio", args(), execute,
      { source_message_id: source, actor_id: actor, confirmation_id: "confirmed-fixture" });
    expect(execute).toHaveBeenCalledWith(id);
    expect(result).toEqual({ id });
    expect(rpc.mock.calls[0][1].p_owner).not.toBe(id);
    expect(rpc.mock.calls[0][1].p_context).toEqual({ tool_name: "crea_attivita_ufficio", source_message_id: source,
      actor_id: actor, confirmation_id: "confirmed-fixture", schema_version: 1, source_channel: "whatsapp_meta" });
  });

  it("allows just one effect for concurrent claims and returns its receipt on replay", async () => {
    const { ctx, db } = setup(); const operations = new Map<string, Riga>();
    db.rpcs.whatsapp_operation_claim = input => {
      const key = `${input.p_company}:${input.p_key}`; const old = operations.get(key);
      if (old) return old.fingerprint !== input.p_fingerprint ? { state: "conflict" } : { id: old.id, state: old.state, result: old.result };
      const op = { id: randomUUID(), fingerprint: input.p_fingerprint, state: "running", context: input.p_context };
      operations.set(key, op); return { id: op.id, state: "claimed" };
    };
    db.rpcs.whatsapp_operation_finish = input => {
      const op = [...operations.values()].find(o => o.id === input.p_id)!;
      Object.assign(op, { state: input.p_status, result: input.p_result }); return true;
    };
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    const execute = vi.fn(async (actionId: string) => { started(); await gate; return creaAttivitaUfficio({ ...ctx, actionId }, args()); });
    const run = (input = args()) => runWhatsAppTool(ctx.supabase, company, "approval:stable", "crea_attivita_ufficio", input, execute);
    const first = run(); await entered;
    await expect(run()).rejects.toThrow("operation_in_progress");
    release(); expect(await first).toMatchObject({ ok: true });
    expect(execute).toHaveBeenCalledOnce(); expect(db.tabelle.tasks).toHaveLength(1);
    expect(await run()).toMatchObject({ ok: true, data: { id: db.tabelle.tasks[0].id, source_message_id: source } });
    expect(execute).toHaveBeenCalledOnce();
    await expect(run(args("Contenuto modificato dopo conferma"))).rejects.toThrow("operation_conflict");
    expect(execute).toHaveBeenCalledOnce();
  });
});
