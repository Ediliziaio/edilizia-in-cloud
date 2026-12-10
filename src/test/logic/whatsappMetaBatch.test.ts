import { describe, it, expect } from "vitest";
import { createBatch, readBatch, batchMenu, selectBatch, reviseBatch, consumeBatch, finishBatch, isExplicitBatchRevision } from "../../../supabase/functions/whatsapp-ai-processor/confirmationBatch";
import { buildInteractivePayload } from "../../../supabase/functions/whatsapp-ai-processor/interactive";
const now = new Date("2026-12-04T10:00:00Z");
const frozen = (id: string, titolo = id) => ({ pending: { id, azione: "crea_attivita_ufficio", proposta_id: null as string | null, chiesta_il: now.toISOString(), numero_id: "meta", source_message_id: "source", parametri: { titolo }, payload_hash: titolo }, interactive: buildInteractivePayload(titolo, [{ id: `approve:${id}`, title: "Sì" }]) });
const make = () => createBatch([frozen("one"), frozen("two")], "scope", "source", now);
describe("Durable Meta multi-confirmations", () => {
 it("persists every same-tool proposal with distinct stable action identity", () => {
   const batch = make(); expect(batch.items).toHaveLength(2);
   expect(batch.items[0].action_id).not.toBe(batch.items[1].action_id);
   expect(readBatch({ bot_batch: batch }, "scope", now)).toEqual(batch);
   expect(batchMenu(batch)?.type).toBe("button");
 });
 it("selects an individual review, consumes once, and resumes only its sibling", () => {
   let batch = make(); const id = batchMenu(batch)!.action;
   expect(id).toBeTruthy(); const first = batch.items[0];
   batch = selectBatch(batch, `batch:${batch.id}:${first.action_id}:1`);
   batch = consumeBatch(batch, "one");
   expect(() => consumeBatch(batch, "one")).toThrow();
   batch = finishBatch(batch, "one", true);
   expect(batch.items[0].status).toBe("completed");
   expect(JSON.stringify(batchMenu(batch))).not.toContain(`batch:${batch.id}:${first.action_id}:1`);
   expect(() => selectBatch(batch, `batch:${batch.id}:${first.action_id}:1`)).toThrow();
   expect(batch.items[1].status).toBe("pending");
 });
 it("correction keeps action identity, increments revision and invalidates old button", () => {
   let batch = make(); const first = batch.items[0]; const token = `batch:${batch.id}:${first.action_id}:1`;
   batch = selectBatch(batch, token);
   batch = reviseBatch(batch, frozen("new", "corretta").pending);
   expect(batch.items[0]).toMatchObject({ action_id: first.action_id, revision: 2, pending: { id: "new" } });
   expect(() => selectBatch(batch, token)).toThrow();
   expect(() => consumeBatch(batch, "one")).toThrow();
 });
 it.each(["other-tenant", "revoked-grant", "other-actor"])("invalidates all confirmations on scope changes: %s", scope => {
   expect(readBatch({ bot_batch: make() }, scope, now)).toBeNull();
 });
 it("expires, rejects malformed durable state and leaves uncertain actions non-repeatable", () => {
   expect(readBatch({ bot_batch: make() }, "scope", new Date(now.getTime() + 1800001))).toBeNull();
   expect(readBatch({ bot_batch: { ...make(), items: [null] } }, "scope", now)).toBeNull();
   let batch = make(); const first = batch.items[0]; batch = selectBatch(batch, `batch:${batch.id}:${first.action_id}:1`);
   batch = consumeBatch(batch, "one");
   expect(readBatch({ bot_batch: batch }, "scope", now)?.items[0].status).toBe("consumed");
   expect(() => selectBatch(batch, `batch:${batch.id}:${first.action_id}:1`)).toThrow();
 });
 it("requires explicit edit language, not an ordinary new instruction", () => {
  expect(isExplicitBatchRevision("ok, ma cambia la quantità nel riepilogo a 15")).toBe(true);
  expect(isExplicitBatchRevision("Correggi il riepilogo")).toBe(true);
  expect(isExplicitBatchRevision("crea un'altra attività per cambiare il filtro")).toBe(false);
  expect(isExplicitBatchRevision("Cambia il filtro del furgone")).toBe(false);
 });

});

import { BotSessionState } from "../../../supabase/functions/whatsapp-ai-processor/sessionState";
import { freezeConfirmation, frozenConfirmationValid } from "../../../supabase/functions/whatsapp-ai-processor/frozenConfirmation";
import { runWhatsAppTool } from "../../../supabase/functions/_shared/whatsappOperations";
import { creaAttivitaUfficio } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/crea_attivita_ufficio";
import { DbMinimo } from "../helpers/edgeFinto";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";
import { randomUUID } from "node:crypto";

function runtime() {
 const db = new DbMinimo(); let state: unknown = null; let offline = false;
 const company = randomUUID(), source = randomUUID(), office = randomUUID(), actor = randomUUID();
 db.tabelle.company_uffici = [{ id: office, company_id: company, nome: "Acquisti", attivo: true }];
 const nativeFrom = db.from.bind(db);
 db.from = ((table: string) => {
   if (table !== "whatsapp_sessions") return nativeFrom(table);
   let next: unknown; const filters = new Map<string, unknown>();
   const q = { update: (p: { state_data: unknown }) => { next = p.state_data; return q; },
    eq: (k: string, v: unknown) => { filters.set(k, v); return q; },
    is: (k: string, v: unknown) => { filters.set(k, v); return q; },
    select: async () => {
     if (offline) return { error: { message: "offline" } };
     if (filters.get("company_id") !== company || filters.get("id") !== "session" ||
       filters.get("state_data") !== (state == null ? null : JSON.stringify(state))) return { data: [] };
     state = JSON.parse(JSON.stringify(next)); return { data: [{ id: "session" }] };
    } };
   return q;
 }) as typeof db.from;
 const operations = new Map<string, { id: string; state: string; result?: unknown; fingerprint: unknown }>();
 Object.assign(db, { rpc: async (name: string, args: Record<string, unknown>) => {
   if (name === "whatsapp_operation_claim") {
     const key = String(args.p_key); const existing = operations.get(key);
     if (existing) return { data: existing.fingerprint === args.p_fingerprint ? existing : { state: "conflict" } };
     const op = { id: randomUUID(), state: "claimed", fingerprint: args.p_fingerprint }; operations.set(key, op); return { data: op };
   }
   const op = [...operations.values()].find(o => o.id === args.p_id)!;
   op.state = String(args.p_status); op.result = args.p_result; return { data: true };
 } });
 const ctx = { supabase: db, company_id: company, user_id: actor, sourceMessageId: source,
  waNumberId: "meta", role_grants: ["attivita_ufficio.write"] } as unknown as ToolCtx;
 const session = (scope = "scope") => new BotSessionState(ctx.supabase, company, "session", structuredClone(state), scope);
 return { ctx, db, session, office, source, read: () => structuredClone(state), offline: () => { offline = true; } };
}

describe("Real session + durable operation + office task handler, synthetic store", () => {
 it("eight intents survive restart, selective confirmation and intermediate unknown outcome", async () => {
  const r = runtime(); const reviews = [];
  for (let i = 0; i < 8; i++) reviews.push(await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: `Richiesta ${i + 1}`, ufficio: "Acquisti", ufficio_id: r.office }, r.source));
  await r.session().startBatch(reviews, r.source);
  expect(r.db.tabelle.tasks ?? []).toHaveLength(0);
  const original = r.session().batch!;
  for (let i = 0; i < 8; i++) {
   const item = original.items[i]; const selection = r.session();
   const selected = await selection.select(`batch:${original.id}:${item.action_id}:1`);
   expect(await frozenConfirmationValid(selected.pending)).toBe(true);
   const turn = r.session(); const key = turn.operationKey(item.pending.id!)!;
   expect(await turn.consume()).toBe(true);
   if (i === 3) continue; // crash/unknown after consume: never re-authorize by a new Sì
   const result = await runWhatsAppTool(r.ctx.supabase, r.ctx.company_id, key, "crea_attivita_ufficio", selected.pending.parametri,
    actionId => creaAttivitaUfficio({ ...r.ctx, actionId }, selected.pending.parametri!));
   await turn.finish(item.pending.id!, result.ok);
   expect(result.ok).toBe(true);
   // Delivery replay returns the durable stored result and skips the actual handler.
   expect(await runWhatsAppTool(r.ctx.supabase, r.ctx.company_id, key, "crea_attivita_ufficio", selected.pending.parametri,
    () => { throw new Error("must not execute twice"); })).toEqual(result);
  }
  expect(r.db.tabelle.tasks).toHaveLength(7);
  expect(new Set(r.db.tabelle.tasks.map(t => t.id)).size).toBe(7);
  expect(r.session().batch!.items.map(i => i.status)).toEqual(["completed", "completed", "completed", "consumed", "completed", "completed", "completed", "completed"]);
  await expect(r.session().select(`batch:${original.id}:${original.items[3].action_id}:1`)).rejects.toThrow("stale");
 });
 it("two inbound turns cannot consume the selected proposal twice", async () => {
  const r = runtime(); await r.session().startBatch([await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Unica", ufficio: "Acquisti", ufficio_id: r.office }, r.source)], r.source);
  const a = r.session(), b = r.session();
  const attempts = await Promise.allSettled([a.consume(), b.consume()]);
  expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
 });
 it("revocation clears both active approval and batch before any effect", async () => {
  const r = runtime(); await r.session().startBatch([await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Unica", ufficio: "Acquisti", ufficio_id: r.office }, r.source)], r.source);
  await r.session("revoked-grant").invalidateBatch();
  expect(r.read()).toMatchObject({ bot_batch: null, bot_conferma: null });
  expect(r.db.tabelle.tasks ?? []).toHaveLength(0);
 });
 it("correction persists preview and new token atomically while retaining its sibling", async () => {
  const r = runtime(); const pending = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Prima", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  const second = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Seconda", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  await r.session().startBatch([pending, second], r.source);
  const batch = r.session().batch!; const old = `batch:${batch.id}:${batch.items[0].action_id}:1`;
  await r.session().select(old);
  const changed = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Corretta", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  await r.session().saveFrozen(changed, undefined, { replaceActive: true, requestMessageId: "correction-inbound" });
  await expect(r.session().select(old)).rejects.toThrow("stale");
  const selected = await r.session().select(`batch:${batch.id}:${batch.items[0].action_id}:2`);
  expect(selected.pending.id).toBe(changed.pending.id);
  expect(selected.interactive).toEqual(changed.interactive);
  expect(r.session().batch!.items[1].pending.id).toBe(second.pending.id);
 });
 it("provider-send retry reuses frozen plan identities and offline persistence fails closed", async () => {
  const r = runtime(); const review = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Unica", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  await r.session().startBatch([review], r.source); const stored = r.session().batch;
  await r.session().startBatch([{ ...review, pending: { ...review.pending, id: randomUUID() } }], r.source);
  expect(r.session().batch).toEqual(stored);
  r.offline(); await expect(r.session().consume()).rejects.toThrow("unavailable");
  expect(r.db.tabelle.tasks ?? []).toHaveLength(0);
 });
 it("model replacement increments the active revision without retaining stale approval", async () => {
  const r = runtime(); const first = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Prima", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  const second = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Seconda", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  await r.session().startBatch([first, second], r.source);
  const old = r.session().batch!; const item = old.items[0];
  await r.session().select(`batch:${old.id}:${item.action_id}:1`);
  const corrected = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Prima corretta", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  const payload = await r.session().startBatch([corrected], "correction-message", undefined, { replaceActive: true });
  expect(payload).toEqual(corrected.interactive);
  expect(r.session().batch!.items[0]).toMatchObject({ action_id: item.action_id, revision: 2 });
  expect(r.session().batch!.items[1].pending.id).toBe(second.pending.id);
  await expect(r.session().select(`batch:${old.id}:${item.action_id}:1`)).rejects.toThrow("stale");
 });

 it.each(["startBatch", "saveFrozen"])("keeps A pending when a fresh unrelated B arrives via %s", async method => {
  const r = runtime(); const first = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Acquistare controtelai", ufficio: "Acquisti", ufficio_id: r.office }, r.source);
  await r.session().startBatch([first], r.source);
  const old = r.session().batch!; const original = old.items[0];
  const second = await freezeConfirmation(r.ctx, "crea_attivita_ufficio",
    { titolo: "Organizzare consegna", ufficio: "Acquisti", ufficio_id: r.office }, "second-message");
  if (method === "startBatch") await r.session().startBatch([second], "second-message");
  else await r.session().saveFrozen(second);
  const items = r.session().batch!.items;
  expect(items).toHaveLength(2);
  expect(items.find(i => i.action_id === original.action_id)).toMatchObject({ revision: 1, status: "pending", pending: { id: first.pending.id } });
  expect(items.find(i => i.pending.id === second.pending.id)?.action_id).not.toBe(original.action_id);
 });

 it("saveFrozen retry returns the persisted token and never rebuilds an already consumed action", async () => {
  const r = runtime(); const args = { titolo: "Acquistare controtelai", ufficio: "Acquisti", ufficio_id: r.office };
  const first = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", args, r.source);
  const stored = await r.session().saveFrozen(first);
  const regenerated = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", args, r.source);
  expect(regenerated.pending.id).not.toBe(first.pending.id);
  expect(await r.session().saveFrozen(regenerated)).toEqual(stored);
  expect(r.session().batch!.items).toHaveLength(1);
  const turn = r.session(); const key = turn.operationKey(stored.pending.id!)!;
  await turn.consume();
  const result = await runWhatsAppTool(r.ctx.supabase, r.ctx.company_id, key, "crea_attivita_ufficio", args,
    actionId => creaAttivitaUfficio({ ...r.ctx, actionId }, args));
  await turn.finish(stored.pending.id!, result.ok);
  await expect(r.session().saveFrozen(regenerated)).rejects.toThrow("already_consumed");
  expect(r.db.tabelle.tasks).toHaveLength(1);
 });
 it("retry of an earlier inbound retains pending siblings without selecting or executing them", async () => {
  const r = runtime(); const args = { titolo: "Acquistare controtelai", ufficio: "Acquisti", ufficio_id: r.office };
  const first = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", args, r.source);
  const second = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", { ...args, titolo: "Organizzare consegna" }, "second-source");
  await r.session().startBatch([first], r.source);
  const turn = r.session(); await turn.consume(); await turn.finish(first.pending.id!, true);
  await r.session().startBatch([second], "second-source");
  // A later third proposal leaves no active selection and makes the old source non-current.
  const third = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", { ...args, titolo: "Chiamare fornitore" }, "third-source");
  await r.session().startBatch([third], "third-source");
  const snapshot = r.session().batch!; expect(snapshot.active_id).toBeNull();
  await r.session().startBatch([first], r.source);
  expect(r.session().batch).toEqual(snapshot);
  expect(r.db.tabelle.tasks ?? []).toHaveLength(0);
 });

 it("retry of the original inbound after a correction cannot restore the retired payload", async () => {
  const r = runtime(); const args = { titolo: "Acquistare controtelai", ufficio: "Acquisti", ufficio_id: r.office };
  const first = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", args, r.source);
  await r.session().saveFrozen(first);
  const correction = await freezeConfirmation(r.ctx, "crea_attivita_ufficio", { ...args, titolo: "Acquistare serramenti" }, r.source);
  await r.session().saveFrozen(correction, undefined, { replaceActive: true, requestMessageId: "correction-inbound" });
  const snapshot = r.session().batch;
  await expect(r.session().saveFrozen(first)).rejects.toThrow("revised");
  await r.session().startBatch([first], r.source);
  expect(r.session().batch).toEqual(snapshot);
  expect(r.session().batch!.items[0].pending.parametri!.titolo).toBe("Acquistare serramenti");
 });

});
