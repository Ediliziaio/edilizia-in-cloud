/** La RPC ordina per scadenza, commessa, fase, nome e identificativo univoco. */
export async function leggiFabbisognoCompleto<T extends { order_item_id: string }>(
  pagina: (offset: number, limite: number) => Promise<T[]>,
): Promise<T[]> {
  const limite = 500;
  const righe: T[] = [];
  const viste = new Set<string>();
  for (;;) {
    const blocco = await pagina(righe.length, limite);
    for (const r of blocco) {
      if (!r.order_item_id || viste.has(r.order_item_id)) {
        throw new Error("Il fabbisogno è cambiato durante la lettura. Ricarica prima di ordinare.");
      }
      viste.add(r.order_item_id);
      righe.push(r);
    }
    if (blocco.length < limite) return righe;
  }
}
