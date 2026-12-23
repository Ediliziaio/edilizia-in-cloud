import { supabase } from "@/integrations/supabase/client";
import { caricaProfiliPerId, nomeProfilo } from "@/lib/profilesLookup";

export type Novita = { who: string; mine: boolean; text: string; at: string };
type Comment = { task_id: string; user_id: string; content: string; created_at: string; mention_user_id: string | null; notify_ids: string[] | null };
type Ask = { id: string; task_id: string; actor: string; recipient: string; kind: string; subject: string | null; reference_id: string | null; created_at: string };
type Reader = {
  from(table: string): { select(fields: string): { in(key: string, ids: string[]): {
    in(key: string, values: string[]): { order(key: string, o: { ascending: boolean }): { limit(n: number): PromiseLike<{ data: Ask[] | null; error: unknown }> } };
    order(key: string, o: { ascending: boolean }): { limit(n: number): PromiseLike<{ data: Comment[] | null; error: unknown }> };
  } } };
};

const ASKS = ["request", "review"];

/** Per ogni attività sceglie la riga che spiega perché è in quella vista. */
export function scegliNovita(mode: string, me: string, comments: Comment[], asks: Ask[]) {
  const closed = new Set(asks.filter(a => !ASKS.includes(a.kind)).map(a => a.reference_id));
  const chosen = new Map<string, { actor: string; text: string; at: string }>();
  const keep = (task: string, actor: string, text: string, at: string) => {
    const old = chosen.get(task);
    if (text.trim() && (!old || Date.parse(at) > Date.parse(old.at))) chosen.set(task, { actor, text: text.replace(/\s+/g, " ").trim(), at });
  };
  const wanted = { request: ["request"], review: ["review"], waiting: ASKS }[mode] ?? (mode === "unread" ? ASKS : []);
  for (const a of asks) {
    if (!wanted.includes(a.kind) || closed.has(a.id)) continue;
    if ((mode === "waiting" ? a.actor : a.recipient) === me) keep(a.task_id, a.actor, a.subject ?? "", a.created_at);
  }
  if (["request", "review", "waiting"].includes(mode)) return chosen;
  for (const c of comments) {
    if (mode === "unread" && c.user_id === me) continue;
    if (mode === "mentions" && c.mention_user_id !== me && !c.notify_ids?.includes(me)) continue;
    keep(c.task_id, c.user_id, c.content ?? "", c.created_at);
  }
  return chosen;
}

/** Ultimo messaggio o richiesta e nomi delle persone, per le righe già in elenco. */
export async function postaNovita(mode: string, me: string, tasks: { id: string; assigned_to: string | null }[]) {
  const reader = supabase as unknown as Reader;
  const ids = tasks.map(t => t.id);
  const [comments, asks] = await Promise.all([
    reader.from("task_comments").select("task_id,user_id,content,created_at,mention_user_id,notify_ids")
      .in("task_id", ids).order("created_at", { ascending: false }).limit(500),
    reader.from("task_actions").select("id,task_id,actor,recipient,kind,subject,reference_id,created_at")
      .in("task_id", ids).in("kind", [...ASKS, "approve", "reject", "answer", "cancel"]).order("created_at", { ascending: false }).limit(500),
  ]);
  if (comments.error) throw comments.error;
  if (asks.error) throw asks.error;
  const chosen = scegliNovita(mode, me, comments.data ?? [], asks.data ?? []);
  const people = await caricaProfiliPerId([...tasks.map(t => t.assigned_to), ...[...chosen.values()].map(c => c.actor)]);
  const names = new Map([...people].map(([id, p]) => [id, nomeProfilo(p)]));
  const news = new Map<string, Novita>();
  for (const [task, c] of chosen) news.set(task, { who: names.get(c.actor) ?? "", mine: c.actor === me, text: c.text, at: c.at });
  return { names, news };
}
