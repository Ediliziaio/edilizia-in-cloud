/** Il chiamante ordina sempre anche per id per stabilizzare le date uguali. */
export async function leggiPagine<T>(
  leggi: (inizio: number, fine: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  dimensione = 250,
) {
  const righe: T[] = [];
  for (;;) {
    const { data, error } = await leggi(righe.length, righe.length + dimensione - 1);
    if (error) throw error;
    if (data) righe.push(...data);
    if (!data || data.length < dimensione) return righe;
  }
}
