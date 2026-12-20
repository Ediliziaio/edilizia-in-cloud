function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[_-]/g, " ");
}

export function matchesCatalog(query: string, ...fields: string[]) {
  const text = normalize(fields.join(" "));
  return normalize(query).trim().split(/\s+/).every(word => text.includes(word));
}
