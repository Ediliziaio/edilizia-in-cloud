/**
 * Le fatture ricevute senza P.IVA né codice fiscale, raggruppate per nome del cedente: la parte pura.
 *
 * Il nome non identifica un'azienda (due «Rossi Costruzioni» sono due aziende): qui serve solo a
 * mettere insieme le fatture e a proporre. A decidere è sempre una persona, gruppo per gruppo.
 */
export interface FatturaSenzaFornitore {
  id: string;
  cedente_ragione_sociale: string | null;
  cedente_piva: string | null;
  cedente_cf: string | null;
  data_fattura: string | null;
  totale_documento: number | null;
}

export interface GruppoSenzaFornitore {
  chiave: string;
  nome: string;
  ids: string[];
  totale: number;
  prima: string | null;
  ultima: string | null;
  /** L'unico fornitore attivo in rubrica con lo stesso identico nome, se ce n'è uno solo. */
  proposto: string | null;
  /** In rubrica ce n'è più d'uno con questo nome: si sceglie a mano. */
  omonimi: boolean;
}

/** Come `fornitore_per_nome` nel database: maiuscole e spazi non contano, il resto sì. */
export const nomeNormale = (nome: string | null | undefined) => (nome ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Come `partner_tax_key` nel database: un trattino o uno spazio non sono un identificativo. */
const senzaCodice = (v: string | null) => !(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const senzaIdentificativo = (f: FatturaSenzaFornitore) => senzaCodice(f.cedente_piva) && senzaCodice(f.cedente_cf);

/** Senza codici e senza nome: si guardano una per una dalle fatture ricevute. */
export const quanteSenzaNome = (fatture: FatturaSenzaFornitore[]) =>
  fatture.filter((f) => senzaIdentificativo(f) && !nomeNormale(f.cedente_ragione_sociale)).length;

export function raggruppaPerNome(
  fatture: FatturaSenzaFornitore[],
  fornitori: Array<{ id: string; name: string; is_active?: boolean | null }>,
): GruppoSenzaFornitore[] {
  const perNome = new Map<string, string[]>();
  for (const f of fornitori) {
    if (f.is_active === false) continue;
    const k = nomeNormale(f.name);
    perNome.set(k, [...(perNome.get(k) ?? []), f.id]);
  }
  const gruppi = new Map<string, GruppoSenzaFornitore>();
  for (const f of fatture) {
    const chiave = nomeNormale(f.cedente_ragione_sociale);
    // Senza nome non c'è niente su cui raggruppare: le conta `quanteSenzaNome`.
    if (!chiave || !senzaIdentificativo(f)) continue;
    let g = gruppi.get(chiave);
    if (!g) {
      const trovati = perNome.get(chiave) ?? [];
      g = {
        chiave, nome: (f.cedente_ragione_sociale ?? "").trim(), ids: [], totale: 0, prima: null, ultima: null,
        proposto: trovati.length === 1 ? trovati[0] : null, omonimi: trovati.length > 1,
      };
      gruppi.set(chiave, g);
    }
    g.ids.push(f.id);
    g.totale += Number(f.totale_documento ?? 0);
    if (f.data_fattura) {
      if (!g.prima || f.data_fattura < g.prima) g.prima = f.data_fattura;
      if (!g.ultima || f.data_fattura > g.ultima) g.ultima = f.data_fattura;
    }
  }
  return [...gruppi.values()].sort((a, b) => b.ids.length - a.ids.length || a.nome.localeCompare(b.nome));
}

/**
 * Assegna a lotti. Il database applica un lotto tutto o niente: se dentro c'è un doppione (23505)
 * il lotto si divide a metà finché resta fuori solo quella fattura. Ogni altro errore ferma tutto.
 */
export async function assegnaALotti(
  ids: string[],
  assegna: (lotto: string[]) => Promise<void>,
  misura = 50,
): Promise<{ fatte: number; doppioni: string[] }> {
  let fatte = 0;
  const doppioni: string[] = [];
  const prova = async (lotto: string[]): Promise<void> => {
    try {
      await assegna(lotto);
      fatte += lotto.length;
    } catch (e) {
      if ((e as { code?: string } | null)?.code !== "23505") throw Object.assign(e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e)), { fatte });
      if (lotto.length === 1) { doppioni.push(lotto[0]); return; }
      const meta = Math.ceil(lotto.length / 2);
      await prova(lotto.slice(0, meta));
      await prova(lotto.slice(meta));
    }
  };
  for (let i = 0; i < ids.length; i += misura) await prova(ids.slice(i, i + misura));
  return { fatte, doppioni };
}
