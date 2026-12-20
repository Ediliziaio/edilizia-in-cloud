interface RispostaFonte<T> { data: T[] | null; error: { message: string } | null; }

/** La prima vista resta rapida. La lettura completa conserva le pagine già riuscite in caso di guasto. */
export async function leggiPagineDrive<T extends { id: string }>(
  pagina: (from: number, to: number) => PromiseLike<RispostaFonte<T>>,
  limite: number,
  completa = false,
  signal?: AbortSignal,
  partenza = 0,
) {
  const data = new Map<string, T>();
  let da=partenza;
  for (;;) {
    signal?.throwIfAborted();
    const risposta = await pagina(da, da + limite - 1);
    signal?.throwIfAborted();
    if (risposta.error && completa && limite>80 && /timeout|timed out|troppo tempo|tempo scaduto/i.test(risposta.error.message)) {
      // La pagina non è arrivata: mantieni l'offset o il cursore. Al massimo due tentativi ridotti.
      limite = limite > 160 ? 160 : 80;
      continue;
    }
    const prima = data.size;
    for (const riga of risposta.data ?? []) data.set(riga.id, riga);
    const altre = (risposta.data?.length ?? 0) === limite;
    if (!risposta.error && altre && completa && prima === data.size) {
      return { data: [...data.values()], error: { message: "La fonte ripete la stessa pagina. Riprova." }, altre: false };
    }
    if (risposta.error || !completa || !altre) return { data: [...data.values()], error: risposta.error, altre };
    da += limite;
  }
}
