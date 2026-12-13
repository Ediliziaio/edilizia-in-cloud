import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
async function call<T>(
  name: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new Error(error.message);
  return schema.parse(data);
}
const session = z.object({
  id: z.number().nullable(),
  start: z.string().nullable(),
  running: z.string().nullable(),
  finished: z.boolean().nullable(),
  seconds: z.number(),
});
export const timer = (
  company: string,
  id: string,
  command = "read",
  version: number | null = null,
) =>
  call(
    "attivita_timer",
    { p_company: company, p_task: id, p_command: command, p_session: version },
    session,
  );
const history = z.object({
  available: z.boolean(),
  open: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      due: z.string(),
      status: z.string(),
    }),
  ),
  sessions: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      start: z.string(),
      end: z.string(),
      live: z.boolean(),
    }),
  ),
});
export const daily = (company: string, person: string, day: string) =>
  call(
    "attivita_piano",
    { p_company: company, p_action: "day", p_data: { person, day } },
    history,
  );
export const edges = (company: string) =>
  call(
    "attivita_piano",
    { p_company: company, p_action: "edges", p_data: {} },
    z
      .array(z.tuple([z.string(), z.string()]))
      .transform((rows) => rows.map(([a, b]): [string, string] => [a, b])),
  );
export const movePlan = (company: string, changes: unknown) =>
  call(
    "attivita_piano",
    { p_company: company, p_action: "move", p_data: changes },
    z.boolean(),
  );
const rule = z.object({
  title: z.string(),
  owner: z.string(),
  days: z.number(),
});
export type Rule = z.infer<typeof rule>;
export const rules = (company: string, action: string, steps?: Rule[]) =>
  call(
    "attivita_regole",
    { p_company: company, p_action: action, p_steps: steps ?? null },
    z.object({
      steps: z.array(rule),
      created: z.number(),
      pending: z.number(),
    }),
  );
