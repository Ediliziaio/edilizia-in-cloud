/** Stessa larghezza per la stima di impaginazione e per il documento stampato. */
export function colonnePercorso(
  voci: readonly { titolo: string; descrizione?: string | null }[],
) {
  const peso = Math.max(
    0,
    ...voci.map((v) => v.titolo.length * 2 + (v.descrizione?.length ?? 0)),
  );
  const limite = peso > 420 ? 1 : peso > 240 ? 2 : peso > 160 ? 3 : 5;
  const righe = Math.max(1, Math.ceil(voci.length / limite));
  return Math.max(1, Math.ceil(voci.length / righe));
}
