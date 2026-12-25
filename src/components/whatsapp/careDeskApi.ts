import { supabase } from "@/integrations/supabase/client";
import type { Topic } from "../../../shared/whatsapp/customerCare";

export const field =
  "block mt-1 h-9 w-full min-w-0 max-w-full rounded-md border bg-background px-2.5 text-sm font-normal text-foreground max-md:h-11";
export const action =
  "inline-flex min-h-9 items-center justify-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted disabled:opacity-50 max-md:min-h-11 max-md:px-2 max-md:text-[13px]";
export const stamp = (date: string) =>
  new Date(date).toLocaleString("it-IT", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Rome",
  });
export type Option = { id: string; name: string };
export type Turn = {
  topic: Topic;
  received: string;
  state: string;
  delivery: string | null;
  media: string;
  text?: string;
  version?: string;
};
export type CaseRow = Omit<Turn, "media"> & {
  ticket: string;
  contact: string;
  subject: Topic;
  last_id: string;
  urgent: boolean;
  owner: string | null;
  operator: string;
  person: string;
  due: string;
  response_text: string | null;
  ownership: "free" | "mine" | "other";
};
export type Args = Record<string, unknown>;
export type Context = {
  orders: Option[] | null;
  calls: Option[] | null;
  calendars: Option[] | null;
  linked: boolean;
  appointments: { day: string; time: string | null; state: string }[] | null;
};
export type History = {
  turns: Turn[];
  events:
    | {
        actor: string;
        action: string;
        at: string;
        detail: {
          day?: string;
          slot?: string;
          topic?: Topic;
          call?: string;
          order?: string;
        };
      }[]
    | null;
};
export type Answer = {
  id: string;
  topic: Topic;
  site: string;
  lang: string;
  body: string;
  created: string;
  expires: string;
  own: boolean;
  approved: string | null;
  reviewer: string | null;
};
export async function care<T = unknown>(
  line: string,
  op: string,
  args: Args = {},
): Promise<T> {
  const { data, error } = await (
    supabase.rpc as unknown as (
      name: string,
      args: Args,
    ) => Promise<{ data: T; error: unknown }>
  )("wa_care_desk", { p_line: line, p_action: op, p_args: args });
  if (error || data == null) throw new Error("Operazione non disponibile");
  return data;
}
export function delivery(r: Pick<Turn, "state" | "delivery">) {
  if (r.delivery === "failed" || r.state === "failed")
    return "Invio non riuscito";
  if (r.delivery === "read") return "Letto";
  if (r.delivery === "delivered") return "Consegnato";
  return r.state === "sent"
    ? "Accettato per l’invio"
    : r.state === "pending"
      ? "Verificare l’invio"
      : "Bozza da verificare";
}
