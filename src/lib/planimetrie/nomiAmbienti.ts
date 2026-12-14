/** Etichette di presentazione sul piano. Mai usate come identificativo nel modello. */
export function nomiAmbienti<
  T extends { id: string; nome: string; unita?: string },
>(locali: readonly T[]) {
  const chiave = (s: string) => s.trim().toLocaleLowerCase("it-IT");
  const occupati = new Set(locali.map((l) => chiave(l.nome)));
  const ripetuti = new Map<string, number>();
  for (const l of locali) {
    const k = chiave(l.nome);
    ripetuti.set(k, (ripetuti.get(k) ?? 0) + 1);
  }
  const nomi = new Map<string, string>();
  const progressivi = new Map<string, number>();
  for (const l of locali) {
    let nome = l.nome;
    if (ripetuti.get(chiave(nome))! > 1) {
      const base = l.unita?.trim() ? nome + " · " + l.unita.trim() : nome;
      nome = base;
      let n = progressivi.get(chiave(base)) ?? 0;
      while (occupati.has(chiave(nome))) nome = base + " (" + ++n + ")";
      progressivi.set(chiave(base), n);
      occupati.add(chiave(nome));
    }
    nomi.set(l.id, nome);
  }
  return nomi;
}
