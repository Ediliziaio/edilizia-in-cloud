import { supabase } from "@/integrations/supabase/client";
export const labels = {
  photo: "Richiedi foto",
  clear_photo: "Revoca richiesta foto",
  delegate: "Delega",
  review: "Richiedi approvazione",
  request: "Richiedi risposta",
  invite: "Collaboratore",
  watch: "Osservatore",
  remove: "Rimuovi",
  approve: "Approva",
  reject: "Chiedi modifiche",
  answer: "Risposta inviata",
  cancel: "Annulla richiesta",
  pin: "Fissa",
  unpin: "Rimuovi dai fissati",
  ack: "Presa visione",
  follow: "Segui",
  unfollow: "Non seguire",
  read: "Segna come letto",
};
export type Kind = keyof typeof labels;
export type Action = {
  id: string;
  actor: string;
  task_id: string;
  recipient: string;
  kind: Kind;
  reference_id?: string | null;
  subject?: string;
  deadline?: string;
  priority?: string;
  blocking?: boolean;
  created_at: string;
};
export type Command = { replaceRejected?:string } & Pick<Action, "kind" | "recipient"> &
  Partial<
    Pick<
      Action,
      "reference_id" | "subject" | "deadline" | "priority" | "blocking"
    >
  >;
export type MailRow = {
  id: string;
  title: string;
  status: string;
  priority: string;
  assigned_to: string | null;
  order_id: string | null;
  due_date: string | null;
  stage: string;
  unread: number;
  new_assignment?: boolean;
  new_request?: boolean;
  messages: number;
  files: number;
  checks: number;
  checked: number;
  children: number;
  total: number;
};
export const inboxModes = {
  unread: "Da leggere",
  mentions: "Menzioni",
  mine: "Assegnate a me",
  review: "Da approvare",
  request: "Da rispondere",
  waiting: "In attesa",
  delegated: "Delegate",
  late: "Scadute",
  following: "Seguite",
};
export type MailMode = keyof typeof inboxModes | "rows";
type Result<T> = Promise<{
  data: T | null;
  error: { code: string; message: string } | null;
}>;
type InsertAction = Omit<Command,"replaceRejected"> & {id:string; task_id:string; company_id:string};
interface Client {
  rpc(
    name: "attivita_posta",
    params: {
      p_company: string;
      p_mode: MailMode;
      p_offset: number;
      p_ids: string[] | null;
    },
  ): Result<MailRow[]>;
  from(table: "task_actions"): {
    insert(
      row: InsertAction | InsertAction[],
    ): Result<null>;
    select(fields: "*"): {
      eq(
        k: string,
        v: string,
      ): {
        eq(
          k: string,
          v: string,
        ): {
          order(
            k: string,
            o: { ascending: boolean },
          ): { range(from: number, to: number): Result<Action[]> };
        };
      };
    };
  };
}
const client = supabase as unknown as Client;
export async function mail(
  company: string,
  mode: MailMode,
  page = 0,
  ids?: string[],
) {
  const { data, error } = await client.rpc("attivita_posta", {
    p_company: company,
    p_mode: mode,
    p_offset: page * 50,
    p_ids: ids ?? null,
  });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}
export async function actions(company: string, id: string) {
  const rows: Action[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await client
      .from("task_actions")
      .select("*")
      .eq("company_id", company)
      .eq("task_id", id)
      .order("created_at", { ascending: false })
      .range(from, from + 499);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows;
  }
}
export async function commitAction(
  company: string,
  id: string,
  actor: string,
  key: string,
  command: Command,
) {
  const {replaceRejected,...fields}=command;
  const entry={...fields,id:key,task_id:id,company_id:company};
  // Un unico INSERT: il ritiro non può lasciare la scheda senza approvazione.
  const payload:InsertAction|InsertAction[]=replaceRejected && fields.kind==="review" ? [
    {...entry,reference_id:null},
    {id:crypto.randomUUID(),task_id:id,company_id:company,kind:"cancel",recipient:actor,reference_id:replaceRejected,subject:null},
  ] : entry;
  const { error } = await client.from("task_actions").insert(payload);
  if (!error) return;
  if (
    error.code === "23505" &&
    (await actions(company, id)).some(
      (a) =>
        a.id === key &&
        a.actor === actor &&
        a.kind === command.kind &&
        a.recipient === command.recipient,
    )
  )
    return;
  throw error;
}
/** Segna come lette più attività in un solo INSERT: o tutte o nessuna. */
export async function markAllRead(company: string, ids: string[], me: string) {
  const { error } = await client.from("task_actions").insert(ids.map((id) => ({
    id: crypto.randomUUID(), task_id: id, company_id: company, kind: "read" as const, recipient: me,
  })));
  if (error) throw error;
}
export function summarize(rows: Action[], user: string) {
  const answers = new Map(
    rows
      .filter((r) => ["approve", "reject", "answer", "cancel"].includes(r.kind))
      .reverse()
      .map((r) => [r.reference_id, r.kind]),
  );
  const members = new Map<string, Kind>();
  const pins = new Set<string>();
  for (const a of [...rows].reverse()) {
    if (a.kind === "remove") members.delete(a.recipient);
    if (a.kind === "invite" || a.kind === "watch")
      members.set(a.recipient, a.kind);
    if (a.reference_id && a.kind === "pin") pins.add(a.reference_id);
    if (a.reference_id && a.kind === "unpin") pins.delete(a.reference_id);
  }
  const following = rows.find(
    (a) =>
      a.recipient === user &&
      ["follow", "unfollow", "invite", "watch", "remove"].includes(a.kind),
  );
  return {
    members,
    pins,
    following:
      !!following && ["follow", "invite", "watch"].includes(following.kind),
    children: rows.filter((a) => a.kind === "delegate"),
    pending: rows.filter(
      (a) =>
        ["request", "review"].includes(a.kind) &&
        (!answers.has(a.id) || answers.get(a.id) === "reject"),
    ),
    answers,
  };
}
