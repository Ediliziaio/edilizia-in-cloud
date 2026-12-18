import { blocksBankConnection, isNativeFree, upgradeMessages } from "../../../shared/freemium.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

// Additional restriction only. Call after tenancy/role checks and before provider I/O.
export async function planBlock(
  db: Pick<SupabaseClient, "from">,
  id: string,
  key: keyof typeof upgradeMessages,
) {
  const { data, error } = await db.from("companies").select(
    "subscription_plan_id",
  ).eq("id", id).single();
  if (error || !data || !("subscription_plan_id" in data)) {
    throw new Error("Impossibile verificare il piano aziendale");
  }
  return (key === "bank_psd2" ? blocksBankConnection(data) : isNativeFree(data))
    ? {
      code: "PLAN_UPGRADE_REQUIRED",
      feature: key,
      error: upgradeMessages[key],
    }
    : null;
}
