// Null segment means an explicit whole-list selection. Legacy recipient_filter defaults to {}.
export function readAudience(raw: unknown, legacy = false) {
  if (raw == null) return {};
  const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw Error("Filtro non valido");
  }
  const keys = Object.keys(obj);
  if (!keys.length && legacy) return {};
  if (
    keys.some((key) =>
      !(legacy ? ["tags"] : ["tags", "source", "contact_type", "tag_match", "groups"]).includes(key)
    )
  ) {
    throw Error("Filtro non supportato");
  }
  const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  if (obj.tags != null && (!Array.isArray(obj.tags) || !obj.tags.every(text))) {
    throw Error("Tag non validi");
  }
  if ("groups" in obj && (!Array.isArray(obj.groups) || !obj.groups.length || obj.groups.length > 4 ||
      !obj.groups.every((group: unknown) => Array.isArray(group) && group.length > 0 && group.every(text)))) {
    throw Error("Gruppo di tag non valido");
  }
  if ("tag_match" in obj && (!obj.tags?.length || !["all", "any"].includes(obj.tag_match))) {
    throw Error("Combinazione tag non valida");
  }
  for (const value of [obj.source, obj.contact_type]) {
    if (value != null && value !== "" && !text(value)) {
      throw Error("Filtro non valido");
    }
  }
  if (!obj.groups?.length && !obj.tags?.length && !obj.source && !obj.contact_type) {
    throw Error("Segmento vuoto");
  }
  return obj as { groups?: string[][]; tags?: string[]; tag_match?: "any" | "all"; source?: string; contact_type?: string };
}

export async function sentIds(
  page: (from: number, to: number) => PromiseLike<{
    data: { contact_id: string }[] | null;
    error: unknown;
  }>,
) {
  const ids = new Set<string>();
  for (let offset = 0;;) {
    const { data, error } = await page(offset, offset + 999);
    if (error || !data) throw Error("Storico invii non disponibile");
    if (!data.length) return ids;
    for (const row of data) ids.add(row.contact_id);
    offset += data.length;
  }
}

export function linkEmail(
  html: string,
  unsub: string,
  track: null | ((url: string) => string),
) {
  if (track) {
    html = html.replace(
      /(\shref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi,
      (match, attr, quote, url) =>
        url.includes("{{")
          ? match
          : attr + quote + track(url.replace(/&amp;/gi, "&")) + quote,
    );
  }
  const token = /\{\{\s*unsubscribe_url\s*\}\}/g;
  const hasLink =
    /<a\b[^>]*\shref\s*=\s*(["'])\s*\{\{\s*unsubscribe_url\s*\}\}\s*\1/i.test(
      html,
    );
  html = html.replace(token, () => unsub);
  if (hasLink) return html;
  const footer = '<p><a href="' + unsub + '">Disiscriviti</a></p>';
  return /<\/body\s*>/i.test(html)
    ? html.replace(/<\/body\s*>/i, (end) => footer + end)
    : html + footer;
}

export function htmlValue(value: unknown): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
    "{": "&#123;",
    "}": "&#125;",
  };
  return String(value ?? "").replace(/[&<>"'{}]/g, (c) => entities[c]);
}

export function personalizeBody(
  html: string,
  contact: Record<string, unknown>,
  brand = "",
  escape = true,
) {
  return html.replace(
    /\{\{\s*(company\.name|(?:contact\.)?(?:first_name|last_name|email|phone|city|province|contact_company))\s*\}\}/g,
    (_, key: string) => {
      const field = key.replace(/^contact\./, "");
      const value = key === "company.name"
        ? brand
        : contact[field === "contact_company" ? "company_name" : field];
      return escape ? htmlValue(value) : String(value ?? "");
    },
  );
}

// Recheck both the original contact and its address. Never redirect a queued
// personal offer to a different address when the CRM record changes.
export function stillEligible<T extends { id: string; email: string }>(
  batch: T[],
  optedIn: { id: string; email: string | null }[],
  blocked: ReadonlyMap<string, unknown>,
): T[] {
  const valid = new Map(
    optedIn.map((row) => [row.id, row.email?.trim().toLowerCase()]),
  );
  return batch.filter((row) =>
    valid.get(row.id) === row.email && !blocked.has(row.email)
  );
}


// PostgREST combina i campi con AND. Il filtro storico rimane indipendente.
export function applyAudience<T extends {
  eq(column: string, value: string): T;
  contains(column: string, value: string[]): T;
  overlaps(column: string, value: string[]): T;
  in(column: string, value: string[]): T;
}>(query: T, seg: ReturnType<typeof readAudience>, filter: ReturnType<typeof readAudience>): T {
  if (seg.tags?.length) {
    query = seg.tag_match === "all" ? query.contains("tags", seg.tags) : query.overlaps("tags", seg.tags);
  }
  for (const group of seg.groups ?? []) query = query.overlaps("tags", group);
  if (seg.source) query = query.eq("source", seg.source);
  // I clienti sono scritti in due modi («cliente» e, i più vecchi, «customer»): vanno presi tutti.
  if (seg.contact_type === "cliente" || seg.contact_type === "customer") query = query.in("contact_type", ["cliente", "customer"]);
  else if (seg.contact_type) query = query.eq("contact_type", seg.contact_type);
  if (filter.tags?.length) query = query.overlaps("tags", filter.tags);
  return query;
}
