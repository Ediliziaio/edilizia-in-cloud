import { leggiStatoSessione, VALIDITA_MS, type ConfermaAttesa } from "../_shared/botOperativoConferme.ts";
import { buildInteractivePayload, type InteractivePayload } from "./interactive.ts";

export interface FrozenBatchItem {
  pending: ConfermaAttesa;
  interactive: InteractivePayload;
  preambolo?: string[];
}
export interface BatchItem extends FrozenBatchItem {
  action_id: string;
  request_message_id: string;
  revision: number;
  status: "pending" | "consumed" | "completed" | "failed" | "cancelled";
}
export interface ConfirmationBatch {
  version: 1;
  id: string;
  scope: string;
  source_message_id: string;
  message_ids: string[];
  created_at: string;
  active_id: string | null;
  items: BatchItem[];
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** State is server authored. Still fail closed on stale/malformed rows; never
 * infer authorization from a display title or a model-supplied action ID. */
export function readBatch(state: unknown, scope: string, now = new Date()): ConfirmationBatch | null {
  const b = object(state) ? state.bot_batch : null;
  if (!object(b) || b.version !== 1 || typeof b.id !== "string" || b.scope !== scope ||
    typeof b.source_message_id !== "string" || !Array.isArray(b.message_ids) || b.message_ids.length > 128 || b.message_ids.some(id => typeof id !== "string") || typeof b.created_at !== "string" ||
    !(b.active_id === null || typeof b.active_id === "string") || !Array.isArray(b.items) ||
    b.items.length < 1 || b.items.length > 30) return null;
  const age = now.getTime() - Date.parse(b.created_at);
  if (!Number.isFinite(age) || age < 0 || age > VALIDITA_MS) return null;
  const ids = new Set<string>(); const tokens = new Set<string>();
  for (const item of b.items) {
    if (!object(item) || typeof item.action_id !== "string" || ids.has(item.action_id) || typeof item.request_message_id !== "string" ||
      !Number.isInteger(item.revision) || Number(item.revision) < 1 ||
      !["pending", "consumed", "completed", "failed", "cancelled"].includes(String(item.status)) ||
      !object(item.interactive) || !object(item.interactive.body) || typeof item.interactive.body.text !== "string" ||
      !["list", "button"].includes(String(item.interactive.type)) ||
      !object(item.pending) || typeof item.pending.id !== "string" || tokens.has(item.pending.id) ||
      !leggiStatoSessione({ bot_conferma: item.pending }, now).conferma) return null;
    ids.add(item.action_id); tokens.add(item.pending.id);
  }
  if (b.active_id !== null && !b.items.some(i => i.action_id === b.active_id && i.status === "pending")) return null;
  return structuredClone(b) as unknown as ConfirmationBatch;
}
export function createBatch(frozen: FrozenBatchItem[], scope: string, source: string, now = new Date()): ConfirmationBatch {
  if (frozen.length < 1 || frozen.length > 30 || frozen.some(f => !f.pending.id)) throw new Error("batch_size_or_identity_invalid");
  return { version: 1, id: crypto.randomUUID(), scope, source_message_id: source, message_ids: [source], created_at: now.toISOString(), active_id: null,
    items: structuredClone(frozen).map(f => ({ ...f, action_id: crypto.randomUUID(), request_message_id: source, revision: 1, status: "pending" })) };
}
export function batchMenu(batch: ConfirmationBatch): InteractivePayload | null {
  const pending = batch.items.filter(i => i.status === "pending");
  if (!pending.length) return null;
  const completed = batch.items.filter(i => i.status === "completed").length;
  const uncertain = batch.items.filter(i => i.status === "consumed" || i.status === "failed").length;
  return buildInteractivePayload(`${pending.length} proposte da verificare separatamente. ${completed} completate.${uncertain ? ` ${uncertain} esiti da verificare nell’app, senza ripetere l’azione.` : ""}\nScegli una proposta per leggere i dati esatti e confermare solo quella.`,
    pending.slice(0, 10).map(i => ({ id: `batch:${batch.id}:${i.action_id}:${i.revision}`,
      title: `Proposta ${batch.items.indexOf(i) + 1}`, description: i.interactive.body.text.replace(/\s+/g, " ").slice(0, 72) })), "Rivedi proposte");
}
export function selectBatch(batch: ConfirmationBatch, token: string): ConfirmationBatch {
  const item = batch.items.find(i => token === `batch:${batch.id}:${i.action_id}:${i.revision}` && i.status === "pending");
  if (!item) throw new Error("batch_selection_stale");
  return { ...batch, active_id: item.action_id };
}
/** A correction is a new approval token, preserving the logical action identity. */
export function reviseBatch(batch: ConfirmationBatch, pending: ConfermaAttesa): ConfirmationBatch {
  if (!batch.active_id) return batch;
  return { ...batch, items: batch.items.map(i => i.action_id === batch.active_id && i.status === "pending"
    ? { ...i, pending, revision: i.pending.id === pending.id ? i.revision : i.revision + 1 } : i) };
}
export function consumeBatch(batch: ConfirmationBatch, token: string, cancel = false): ConfirmationBatch {
  const item = batch.items.find(i => i.action_id === batch.active_id && i.pending.id === token && i.status === "pending");
  if (!item) throw new Error("batch_confirmation_stale");
  return { ...batch, active_id: null, items: batch.items.map(i => i === item ? { ...i, status: cancel ? "cancelled" : "consumed" } : i) };
}
export function finishBatch(batch: ConfirmationBatch, token: string, ok: boolean): ConfirmationBatch {
  return { ...batch, items: batch.items.map(i => i.pending.id === token && i.status === "consumed"
    ? { ...i, status: ok ? "completed" : "failed" } : i) };
}

/** Only an explicit edit command may replace a selected proposal. Merely having
 * a question open, the same tool name or a single new result proves nothing. */
export function isExplicitBatchRevision(text: string): boolean {
  const input = text.trim().replace(/^(?:ok|s[ìi]|no)[,\s]+(?:ma\s+)?/i, "");
  // Editing verbs can themselves describe a NEW task ("cambia il filtro").
  // Require a direct reference to the current review, rather than guessing.
  return /^(?:correggila|correggilo|modificala|modificalo|rettificala|rettificalo)\b/i.test(input) ||
    /^(?:correggi|rettifica|modifica|cambia)\b.*\b(?:proposta|riepilogo|bozza)\b/i.test(input);
}
