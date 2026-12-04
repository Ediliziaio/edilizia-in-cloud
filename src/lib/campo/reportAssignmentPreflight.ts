import { supabase } from "@/integrations/supabase/client";
import { isPlainRecord } from "../../../shared/authorization/snapshot";

/** NULL means only endpoint absence during a staged rollout. This predicate
 * confirms assignment, never permission to write or approval of the report. */
export async function fetchReportAssignmentPreflight(
  orderId: string,
  userId: string,
  companyId: string,
): Promise<boolean | null> {
  const api = supabase as unknown as {
    rpc(
      name: string,
      args: Record<string, unknown>,
    ): PromiseLike<{
      data: unknown;
      error: { code?: string; message?: string } | null;
    }>;
  };
  const { data, error } = await api.rpc(
    "authorization_field_report_preflight",
    {
      _company: companyId,
      _order: orderId,
    },
  );
  if (error) {
    if (
      error.code === "PGRST202" ||
      (error.code === "42883" &&
        /function[^\n]*authorization_field_report_preflight[^\n]*does not exist/i.test(
          error.message ?? "",
        ))
    )
      return null;
    throw error;
  }
  if (
    !isPlainRecord(data) ||
    data.actor !== userId ||
    data.company !== companyId ||
    data.order !== orderId ||
    typeof data.assigned !== "boolean" ||
    Object.keys(data).some(
      (key) => !["actor", "company", "order", "assigned"].includes(key),
    )
  )
    throw new Error(
      "Assegnazione del rapportino non verificata. Riprova l’invio: la bozza resta sul dispositivo.",
    );
  return data.assigned;
}
