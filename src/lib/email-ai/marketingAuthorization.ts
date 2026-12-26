/** Positive APIs preserve the verified native argument/result contracts and
 * run as invoker over the source RLS. Native callers keep their original API. */
const resultApis = {
  get_email_stats_summary: "authorization_marketing_stats_summary",
  get_email_stats_by_campaign: "authorization_marketing_stats_by_campaign",
  get_email_stats_by_date: "authorization_marketing_stats_by_date",
  get_email_campaign_recipients: "authorization_marketing_campaign_recipients",
} as const;
export function marketingEmailRpcName<T extends keyof typeof resultApis>(
  positive: boolean,
  native: T,
): T {
  // SQL signatures and return contracts are copied from captured native OIDs;
  // generated Supabase types do not yet contain the bounded positive APIs.
  return (positive ? resultApis[native] : native) as T;
}

import { supabase } from "@/integrations/supabase/client";
export async function marketingTemplateCommand(
  company: string,
  kind: "create" | "update" | "delete",
  id: string | null = null,
  input: Record<string, unknown> = {},
) {
  const { data, error } = await supabase.rpc(
    "authorization_marketing_template_command" as never,
    { _company: company, _kind: kind, _id: id, _input: input } as never,
  );
  if (error) throw error;
  return data as { id: string };
}
