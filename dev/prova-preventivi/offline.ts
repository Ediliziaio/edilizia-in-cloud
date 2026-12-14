// Il server isolato usa solo le preferenze della scheda dimostrativa.
export const supabase = {
  from(table: string) {
    if (table !== "modelli_libreria_azienda")
      throw Error("Archivio non disponibile nella prova");
    return {
      select: () => ({
        eq: () => ({
          eq: async (_: string, k: string) => ({
            data: [
              { contenuto: JSON.parse(sessionStorage.getItem(k) ?? "null") },
            ],
            error: null as null,
          }),
        }),
      }),
      upsert: async (row: { chiave: string; contenuto: unknown }) => {
        sessionStorage.setItem(row.chiave, JSON.stringify(row.contenuto));
        return { error: null as null };
      },
    };
  },
};
export const FileViewer = {};
export function useT() {
  return (s: string, values: Record<string, string> = {}) =>
    s.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? k);
}
export const intlCampo = () => "it-IT";
