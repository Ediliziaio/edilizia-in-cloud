/** Search visible navigation only: this never grants access to a destination. */
export function matchesAdminSearch(query: string, ...labels: (string | undefined)[]): boolean {
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it-IT");
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  const text = normalize(labels.filter(Boolean).join(" "));
  return words.every(word => text.includes(word));
}
