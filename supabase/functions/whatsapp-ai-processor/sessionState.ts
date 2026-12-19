import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { statoDaSalvare, type ConfermaAttesa } from "../_shared/botOperativoConferme.ts";
import type { CampoAtteso } from "../_shared/botCampoAtteso.ts";

import { batchMenu, consumeBatch, createBatch, finishBatch, readBatch, reviseBatch, selectBatch, type FrozenBatchItem, type ConfirmationBatch } from "./confirmationBatch.ts";

/** Compare-and-swap: due messaggi non possono consumare lo stesso Sì.
 * Un esito incerto non rimette la conferma in circolo. Nessun retry di scritture.
 */
export class BotSessionState {
  private consumed = false;
  constructor(private db: SupabaseClient, private companyId: string,
    private sessionId: string | null, private previous: unknown, private scope = "") {}

  get batch(): ConfirmationBatch | null { return readBatch(this.previous, this.scope); }

  async invalidateBatch(): Promise<void> {
    if (this.previous && typeof this.previous === "object" && "bot_batch" in this.previous && (this.previous as Record<string, unknown>).bot_batch && !this.batch) {
      await this.write({ ...this.previous, bot_batch: null, bot_conferma: null });
    }
  }

  async saveFrozen(frozen: FrozenBatchItem, domini?: string[], intent: { replaceActive?: boolean; requestMessageId?: string } = {}): Promise<FrozenBatchItem> {
    const current = this.batch;
    const request = intent.requestMessageId ?? frozen.pending.source_message_id ?? "";
    if (current?.message_ids.includes(request)) {
      const existing = current.items.find(i => i.request_message_id === request && i.pending.azione === frozen.pending.azione);
      if (!existing || existing.status !== "pending") throw new Error("batch_action_already_consumed_or_revised");
      return this.select(`batch:${current.id}:${existing.action_id}:${existing.revision}`);
    }
    const next = statoDaSalvare(this.previous, { conferma: frozen.pending, domini }, new Date());
    const active = current?.items.find(i => i.action_id === current.active_id && i.status === "pending");
    const replacing = intent.replaceActive === true && active?.pending.azione === frozen.pending.azione;
    const batch = replacing && current ? reviseBatch(current, frozen.pending)
      : createBatch([frozen], this.scope, request);
    if (!replacing) {
      // A new request must not erase the other outstanding intentions.
      if (current) { batch.id = current.id; batch.created_at = current.created_at;
        batch.message_ids = [...current.message_ids, request];
        batch.items = [...current.items, ...batch.items];
        if (batch.items.length > 30) throw new Error("batch_capacity_reached"); }
      batch.active_id = batch.items.at(-1)!.action_id;
    }
    if (replacing && current) batch.message_ids = [...current.message_ids, request];
    if (batch.message_ids.length > 128) throw new Error("batch_capacity_reached");
    batch.items = batch.items.map(i => i.action_id === batch.active_id
      ? { ...i, request_message_id: request, interactive: frozen.interactive, preambolo: frozen.preambolo ?? [] } : i);
    await this.write({ ...next, bot_batch: batch });
    return batch.items.find(i => i.action_id === batch.active_id)!;
  }

  async startBatch(frozen: FrozenBatchItem[], source: string, domini?: string[], intent: { replaceActive?: boolean } = {}) {
    // Retry after a failed provider send reuses the already persisted plan.
    const previous = this.batch;
    const retry = previous && (previous.message_ids.includes(source));
    if (retry && previous) {
      // A transport retry only redisplays current state: it never selects an
      // unreviewed sibling or rebuilds a completed/uncertain intention.
      return previous.items.find(i => i.action_id === previous.active_id)?.interactive ?? batchMenu(previous);
    }
    let batch = createBatch(frozen, this.scope, source);
    const active = previous?.items.find(i => i.action_id === previous.active_id && i.status === "pending");
    const replacing = intent.replaceActive === true && frozen.length === 1 && !!active && active.pending.azione === frozen[0].pending.azione;
    if (previous && replacing) {
      // A replacement/correction cannot leave the old approval selectable.
      batch = reviseBatch(previous, frozen[0].pending);
      batch.source_message_id = source;
      batch.message_ids = [...previous.message_ids, source];
      batch.items = batch.items.map(i => i.action_id === batch.active_id
        ? { ...i, request_message_id: source, interactive: frozen[0].interactive, preambolo: frozen[0].preambolo ?? [] } : i);
    } else if (previous) {
      batch.message_ids = [...previous.message_ids, source];
      batch.items = [...previous.items, ...batch.items];
      if (batch.items.length > 30) throw new Error("batch_capacity_reached");
    }
    if (batch.message_ids.length > 128) throw new Error("batch_capacity_reached");
    const single = batch.items.filter(i => i.status === "pending");
    const selected = replacing && previous?.active_id
      ? batch.items.find(i => i.action_id === previous.active_id && i.status === "pending") ?? null
      : single.length === 1 ? single[0] : null;
    batch.active_id = selected?.action_id ?? null;
    const next = statoDaSalvare(this.previous, { conferma: selected?.pending ?? null, domini }, new Date());
    await this.write({ ...next, bot_batch: batch });
    return selected?.interactive ?? batchMenu(batch);
  }

  async select(token: string): Promise<FrozenBatchItem> {
    const current = this.batch; if (!current) throw new Error("batch_selection_stale");
    const batch = selectBatch(current, token);
    const selected = batch.items.find(i => i.action_id === batch.active_id)!;
    await this.write({ ...statoDaSalvare(this.previous, { conferma: selected.pending }, new Date()), bot_batch: batch });
    return selected;
  }

  async finish(token: string, ok: boolean): Promise<void> {
    const batch = this.batch; if (!batch) return;
    await this.write({ ...(this.previous as Record<string, unknown>), bot_batch: finishBatch(batch, token, ok) });
  }

  actionReference(token: string) {
    const batch = this.batch; const item = batch?.items.find(i => i.pending.id === token);
    return batch && item ? { batch_id: batch.id, batch_action_id: item.action_id, batch_revision: item.revision } : {};
  }

  operationKey(token: string): string | null {
    const batch = this.batch; const item = batch?.items.find(i => i.pending.id === token);
    return item ? `batch:${batch!.id}:${item.action_id}:${item.revision}` : null;
  }

  async save(changes: { conferma?: ConfermaAttesa | null; domini?: string[] }): Promise<void> {
    if (!this.sessionId) throw new Error("bot_session_unavailable");
    let next = statoDaSalvare(this.previous, changes, new Date());
    const batch = this.batch;
    if (batch?.active_id && changes.conferma) {
      const active = batch.items.find(i => i.action_id === batch.active_id)!;
      if (changes.conferma.id !== active.pending.id || changes.conferma.payload_hash !== active.pending.payload_hash)
        throw new Error("batch_revision_requires_frozen_preview");
      next = { ...next, bot_batch: reviseBatch(batch, changes.conferma) };
    }
    if (batch?.active_id && changes.conferma === null) {
      const active = batch.items.find(i => i.action_id === batch.active_id)!;
      next = { ...next, bot_batch: consumeBatch(batch, active.pending.id!, true) };
    }
    await this.write(next);
  }

  /** Isolato apposta da save()/statoDaSalvare: non tocca bot_conferma né il batch. */
  async saveCampoAtteso(campo: CampoAtteso | null): Promise<void> {
    const next = { ...(this.previous && typeof this.previous === "object" ? this.previous as Record<string, unknown> : {}) };
    if (campo) next.bot_campo_atteso = campo; else delete next.bot_campo_atteso;
    await this.write(next);
  }

  private async write(next: Record<string, unknown>): Promise<void> {
    if (!this.sessionId) throw new Error("bot_session_unavailable");
    let query = this.db.from("whatsapp_sessions").update({ state_data: next })
      .eq("id", this.sessionId).eq("company_id", this.companyId);
    query = this.previous == null ? query.is("state_data", null)
      : query.eq("state_data", JSON.stringify(this.previous));
    const { data, error } = await query.select("id");
    if (error || data?.length !== 1) throw new Error("bot_session_changed_or_unavailable");
    this.previous = next;
  }

  async consume(cancel = false): Promise<boolean> {
    if (this.consumed) return false;
    this.consumed = true;
    const batch = this.batch;
    if (batch?.active_id) {
      const item = batch.items.find(i => i.action_id === batch.active_id)!;
      const next = statoDaSalvare(this.previous, { conferma: null }, new Date());
      await this.write({ ...next, bot_batch: consumeBatch(batch, item.pending.id!, cancel) });
    } else await this.save({ conferma: null });
    return true;
  }
}
