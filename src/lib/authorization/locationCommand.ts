export function assertLocationAcknowledgement(
  data: unknown,
  expectsRow: boolean,
): void {
  if (!data || typeof data !== "object" || !("ok" in data) || data.ok !== true)
    throw new Error("Il server non ha confermato il salvataggio della sede.");
  if (
    expectsRow &&
    (!("sede" in data) ||
      !data.sede ||
      typeof data.sede !== "object" ||
      !("id" in data.sede) ||
      typeof data.sede.id !== "string")
  )
    throw new Error("Il server non ha confermato la sede salvata.");
}
