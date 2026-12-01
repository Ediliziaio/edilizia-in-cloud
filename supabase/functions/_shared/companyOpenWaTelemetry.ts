export function validateCompanyWaTelemetry(input: any) {
  if (
    !input || typeof input !== "object" ||
    !["unknown", "up", "down"].includes(input.vpn_state)
  ) throw new Error("Invalid telemetry");
  const resources: any = {};
  for (
    const field of ["ram_mb", "ram_total_mb", "cpu_percent", "disk_free_mb"]
  ) {
    const value = input.resources?.[field];
    if (value !== undefined) {
      if (
        typeof value !== "number" || !Number.isFinite(value) || value < 0 ||
        (field === "cpu_percent" && value > 100)
      ) throw new Error("Invalid metric");
      resources[field] = Math.round(value * 100) / 100;
    }
  }
  return {
    singleton: true,
    vpn_state: input.vpn_state,
    resources: Object.keys(resources).length ? resources : null,
    telemetry_at: new Date().toISOString(),
  };
}
export function verifyTelemetrySecret(
  expected: string | undefined,
  provided: string | null,
) {
  if (
    !expected || expected.length < 32 || !provided ||
    expected.length !== provided.length
  ) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}
