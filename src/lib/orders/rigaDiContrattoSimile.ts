export interface RigaContratto { id: string; name: string | null; description: string | null }

const soloParole = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2);

/** Via la vocale finale: in italiano è quasi sempre il singolare/plurale o il genere.
 * «pannelli» e «pannello» sono la stessa cosa, e senza questo non si riconoscevano
 * (visto su Demo 2 il 09/12/2026: «pannelli in polistirene» non trovava
 * «Pannello polistirene EPS 100» e l'ufficio lo cercava a mano). Sotto le quattro lettere
 * non si tocca: «mq», «ore», «kit» non hanno un plurale da togliere.
 */
const radice = (w: string) => (w.length > 3 ? w.replace(/[aeio]$/, "") : w);

/**
 * La riga di contratto che somiglia a questo materiale, se ce n'è una sola.
 *
 * Serve a non pagare due volte: il materiale già previsto e ordinato con un ODA, se l'operaio lo
 * riscrive a mano e l'ufficio lo scarica dal magazzino, oggi diventerebbe un secondo costo —
 * l'unica chiave che il sistema usa per riconoscerlo è `order_item_id`, e il materiale scritto a
 * mano non ce l'ha (09/12/2026). Agganciandolo alla riga vale la regola di sempre, e il costo
 * resta uno.
 *
 * Una sola candidata, o nessuna: con due righe che somigliano, scegliere a caso è peggio che
 * lasciar decidere l'ufficio.
 */
export function rigaDiContrattoSimile(nome: string, righe: ReadonlyArray<RigaContratto>): RigaContratto | null {
  const parole = soloParole(nome);
  if (!parole.length) return null;
  const candidate = righe.filter((r) => {
    const testo = soloParole(`${r.name ?? ""} ${r.description ?? ""}`);
    if (!testo.length) return false;
    return parole.map(radice).every((w) => testo.map(radice).some((t) => t === w || t.startsWith(w) || w.startsWith(t)));
  });
  return candidate.length === 1 ? candidate[0] : null;
}
