/** Builder, templates and legacy records use different keys for the same entry. */
export function resolveTriggerEvent(
  config: Record<string, unknown> | null | undefined,
  aliases: Readonly<Record<string, string>>,
): string {
  const raw = config?.trigger_event ?? config?.item_id ?? config?.itemId ?? config?.trigger_type;
  if (typeof raw !== "string" || !raw.trim()) return "";
  const id = raw.trim();
  return Object.hasOwn(aliases, id) ? aliases[id] : id;
}
