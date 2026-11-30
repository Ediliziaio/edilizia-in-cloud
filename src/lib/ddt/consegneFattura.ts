/**
 * Confermare con un clic le consegne in cantiere delle bolle di una fattura (23/11/2026).
 * Le bolle registrate dalla fattura (o a mano) nascono con la consegna da confermare: finché nessuno
 * apre la bolla, la merce non è fra i materiali della commessa. Qui la stessa `ddt_conferma_consegna`
 * della pagina della bolla, bolla per bolla, con le righe che possono entrare senza domande:
 *   · solo bolle in cantiere, senza ordine d'acquisto (lì si sceglie l'abbinamento);
 *   · per ogni riga la quantità ancora aperta, con quantità e unità scritte;
 *   · servizi (pompaggio, chiamata autopompa, trasporto, soste, noli…) come «servizio»: non sono
 *     materiali della commessa; il resto come materiale nuovo della commessa, col prezzo della bolla.
 * Una bolla che non va resta com'era e si dice quale: le altre si confermano lo stesso.
 *
 * 30/11/2026 — La commessa si prende **riga per riga**. `ddt_ricezione.order_id` è una colonna sola:
 * una bolla la cui merce va su più commesse non può compilarla, e prima bastava quel vuoto per
 * scartare la bolla intera («in cantiere senza commessa») anche quando ogni riga aveva già il suo
 * articolo di commessa. Ora vale la commessa dell'articolo della riga, con quella della bolla come
 * ripiego; le righe che non ne hanno nessuna si elencano per descrizione e le altre si confermano.
 * La commessa della riga vince anche quando la bolla ne ha una diversa: `ddt_conferma_consegna`
 * esige che l'articolo appartenga alla commessa a cui si consegna.
 */
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { unitaDdt } from "@/lib/ddt/caricoAlSalvataggio";

const SERVIZIO = /\b(pompaggio|autopompa|chiamata|trasport\w*|integrazione\s+viaggio|viaggio|sost[ae]|nol[oi]|noleggio|manodopera|servizio|diritto\s+fisso|spese?\s+di\s+consegna)\b/i;

export interface RigaPerConsegna {
  id: string;
  descrizione: string;
  quantita: number | null;
  unita_misura: string | null;
  order_item_id: string | null;
  /** La commessa dell'articolo di questa riga, risolta da chi legge le righe. */
  order_id?: string | null;
  purchase_order_item_id?: string | null;
}

export interface RigaDaConfermare {
  riga_id: string;
  quantita: number;
  destinazione: "cantiere";
  order_id: string;
  tipo: "ingresso" | "servizio";
  crea_articolo: boolean;
  order_item_id: string | null;
}

export interface RigheDaConfermare {
  /** Le righe che entrano senza domande. */
  pronte: RigaDaConfermare[];
  /** Le descrizioni delle righe aperte per cui nessuna commessa è nota. */
  senzaCommessa: string[];
}

export function eServizio(descrizione: string): boolean {
  return SERVIZIO.test(descrizione);
}

/** Le righe di una bolla in cantiere che si possono confermare senza domande. */
export function righeDaConfermare(
  bolla: { destinazione: string; order_id: string | null; purchase_order_id: string | null },
  righe: RigaPerConsegna[],
  giaConfermato: ReadonlyMap<string, number>,
): RigheDaConfermare {
  const vuoto: RigheDaConfermare = { pronte: [], senzaCommessa: [] };
  if (bolla.destinazione !== "cantiere" || bolla.purchase_order_id) return vuoto;
  return righe.reduce<RigheDaConfermare>((esito, r) => {
    if (r.purchase_order_item_id || r.quantita == null || !(r.quantita > 0) || !unitaDdt(r.unita_misura)) return esito;
    const aperta = Math.round((r.quantita - (giaConfermato.get(r.id) ?? 0)) * 10000) / 10000;
    if (!(aperta > 0)) return esito;
    const servizio = eServizio(r.descrizione);
    // La commessa dell'articolo della riga vince su quella della bolla: è quella a cui l'articolo
    // appartiene, e il database controlla che le due coincidano.
    const commessa = r.order_id ?? bolla.order_id;
    if (!commessa) return { ...esito, senzaCommessa: [...esito.senzaCommessa, r.descrizione] };
    return {
      ...esito,
      pronte: [...esito.pronte, {
        riga_id: r.id, quantita: aperta, destinazione: "cantiere", order_id: commessa,
        tipo: servizio ? "servizio" : "ingresso",
        crea_articolo: !servizio && !r.order_item_id,
        order_item_id: servizio ? null : r.order_item_id,
      }],
    };
  }, vuoto);
}

export interface EsitoConsegneFattura {
  confermate: number;
  righe: number;
  saltate: Array<{ numero: string; motivo: string }>;
}

type Db = Pick<typeof documentiDb, "from" | "rpc">;

/** Quante righe elencare per nome quando restano senza commessa. */
const RIGHE_DA_NOMINARE = 3;

function motivoSenzaCommessa(descrizioni: string[]): string {
  const nomi = descrizioni.slice(0, RIGHE_DA_NOMINARE).join(", ");
  const altre = descrizioni.length - RIGHE_DA_NOMINARE;
  return `${descrizioni.length === 1 ? "una riga senza commessa" : `${descrizioni.length} righe senza commessa`} (${nomi}${altre > 0 ? ` e altre ${altre}` : ""}): assegnale dalla bolla`;
}

/** Le commesse degli articoli citati dalle righe: `order_item_id` → `order_id`. */
async function commessePerArticolo(db: Db, articoli: string[]): Promise<Map<string, string>> {
  if (!articoli.length) return new Map();
  const { data, error } = await db.from("order_items").select("id, order_id").in("id", articoli);
  if (error) throw error;
  return new Map(
    ((data ?? []) as Array<{ id: string; order_id: string | null }>)
      .flatMap((a) => (a.order_id ? [[a.id, a.order_id] as const] : [])),
  );
}

/** Conferma bolla per bolla. Non lancia: una bolla che non va non ferma le altre. */
export async function confermaConsegneFattura(ddtIds: string[], db: Db = documentiDb): Promise<EsitoConsegneFattura> {
  const esito: EsitoConsegneFattura = { confermate: 0, righe: 0, saltate: [] };
  for (const id of [...new Set(ddtIds)]) {
    let numero = "";
    try {
      const { data: d, error } = await db.from("ddt_ricezione").select("id, numero_ddt, destinazione, order_id, purchase_order_id").eq("id", id).single();
      if (error || !d) throw error ?? new Error("Bolla non trovata");
      numero = d.numero_ddt ?? "";
      if (d.destinazione !== "cantiere") continue;
      if (d.purchase_order_id) { esito.saltate.push({ numero, motivo: "legata a un ordine d'acquisto: conferma dalla bolla" }); continue; }
      const [righe, consegne] = await Promise.all([
        db.from("ddt_righe").select("id, descrizione, quantita, unita_misura, order_item_id, purchase_order_item_id").eq("ddt_ricezione_id", id).order("posizione"),
        db.from("ddt_consegne").select("riga_id, quantita, tipo").eq("ddt_id", id),
      ]);
      if (righe.error) throw righe.error;
      if (consegne.error) throw consegne.error;
      const gia = new Map<string, number>();
      for (const c of (consegne.data ?? []) as Array<{ riga_id: string; quantita: number; tipo: string }>)
        gia.set(c.riga_id, (gia.get(c.riga_id) ?? 0) + (c.tipo === "reso" ? -1 : 1) * Number(c.quantita));
      const lette = (righe.data ?? []) as RigaPerConsegna[];
      const commesse = await commessePerArticolo(db, [...new Set(lette.flatMap((r) => (r.order_item_id ? [r.order_item_id] : [])))]);
      const { pronte, senzaCommessa } = righeDaConfermare(
        d,
        lette.map((r) => ({ ...r, order_id: (r.order_item_id ? commesse.get(r.order_item_id) : null) ?? null })),
        gia,
      );
      if (pronte.length) {
        const { error: err } = await db.rpc("ddt_conferma_consegna", { p_id: crypto.randomUUID(), p_ddt: id, p_righe: pronte });
        if (err) throw err;
        esito.confermate += 1;
        esito.righe += pronte.length;
      }
      if (senzaCommessa.length) esito.saltate.push({ numero, motivo: motivoSenzaCommessa(senzaCommessa) });
    } catch (e) {
      esito.saltate.push({ numero, motivo: e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "errore" });
    }
  }
  return esito;
}
