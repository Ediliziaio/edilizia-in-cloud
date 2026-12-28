import { supabase } from "@/integrations/supabase/client";

export type PublicQrResolution =
  | { available: false; login_required?: true }
  | { available: true; name: string; destination_url: string };
const client = supabase as unknown as {
  rpc(
    name: "authorization_resolve_public_qr",
    args: Record<string, unknown>,
  ): {
    abortSignal(
      signal: AbortSignal,
    ): PromiseLike<{ data: unknown; error: unknown }>;
  };
};
/** One published token, no actor/company claim and no table-read fallback. */
export async function resolvePublicQr(
  token: string,
  device: {
    userAgent: string;
    referrer: string | null;
    language: string;
    platform: string;
  },
  signal?: AbortSignal,
): Promise<PublicQrResolution> {
  const { data, error } = await client
    .rpc("authorization_resolve_public_qr", {
      _token: token,
      _user_agent: device.userAgent,
      _referrer: device.referrer,
      _device: { language: device.language, platform: device.platform },
    })
    .abortSignal(
      signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000),
    );
  if (error) throw error;
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("available" in data)
  )
    throw new Error("Risposta QR non valida.");
  const row = data as Record<string, unknown>;
  if (row.available === false && Object.keys(row).length === 1)
    return { available: false };
  if (row.available === false && row.login_required === true && Object.keys(row).length === 2)
    return { available: false, login_required: true };
  if (
    row.available !== true ||
    typeof row.name !== "string" ||
    typeof row.destination_url !== "string" ||
    Object.keys(row).some(
      (k) => !["available", "name", "destination_url"].includes(k),
    )
  )
    throw new Error("Risposta QR non valida.");
  return {
    available: true,
    name: row.name,
    destination_url: row.destination_url,
  };
}
