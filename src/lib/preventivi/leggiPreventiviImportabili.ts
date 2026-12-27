/**
 * I preventivi da cui può nascere una commessa (27/12/2026): solo quelli vinti e mai usati.
 *
 * Il filtro sta nella lettura, non sull'elenco già tagliato: gli ultimi 50 preventivi di ogni stato erano quasi
 * tutti bozze e scaduti, e un vinto un po' più vecchio non si trovava. Un preventivo già usato si riconosce dalla
 * commessa che lo ricorda (`orders.quote_id`), anche se è nel cestino: il database ne accetta una sola.
 */
import { supabase } from "@/integrations/supabase/client";
import { preventiviImportabili } from "@/lib/preventivi/preventiviCommittente";

/** «accettato» è la forma di prima del 2026: ne restano righe, il database oggi scrive sempre «accettata». */
export const STATI_VINTI = ["accettata", "accettato"];

export interface PreventivoImportabile {
  id: string;
  quote_number: string;
  title: string | null;
  client_name: string | null;
  status: string;
  total: number | null;
  created_at: string;
  variante_id: string | null;
}

const PAGINA = 100;

/**
 * I preventivi di settore (serramenti, bagni, tetti…) hanno qui solo la copia di firma, senza voci: la loro commessa
 * nasce dal preventivatore e il server rifiuta di crearla da qui. Fa eccezione il computo, che le voci le ha.
 * Dal lavoro del committente non passa nemmeno quello (`converti-preventivo-cantiere`).
 */
const SENZA_COPIE_DI_SETTORE = 'source.is.null,source.not.like."modulo:*"';

export async function leggiPreventiviImportabili(companyId: string, opz: {
  /** Solo i preventivi di questo cliente. */
  customerId?: string | null;
  /** Commessa già aperta: il suo preventivo di origine resta nell'elenco, è una sua fonte. */
  orderId?: string | null;
  massimo?: number;
} = {}): Promise<PreventivoImportabile[]> {
  const massimo = opz.massimo ?? 50;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const colonne = "id, quote_number, title, client_name, status, total, created_at, variante_id";
  const liberi: PreventivoImportabile[] = [];

  if (opz.orderId) {
    const { data: commessa, error } = await db.from("orders").select("quote_id")
      .eq("company_id", companyId).eq("id", opz.orderId).maybeSingle();
    if (error) throw error;
    if (commessa?.quote_id) {
      const { data: origine, error: e2 } = await db.from("quotes").select(colonne)
        .eq("company_id", companyId).eq("id", commessa.quote_id).is("deleted_at", null).maybeSingle();
      if (e2) throw e2;
      if (origine) liberi.push(origine as PreventivoImportabile);
    }
  }

  for (let da = 0; liberi.length < massimo; da += PAGINA) {
    let q = db.from("quotes").select(colonne)
      .eq("company_id", companyId).is("deleted_at", null)
      .in("status", STATI_VINTI).is("variante_id", null)
      .or(opz.customerId ? SENZA_COPIE_DI_SETTORE : `${SENZA_COPIE_DI_SETTORE},source.like."modulo:computo:*"`);
    if (opz.customerId) q = q.eq("customer_id", opz.customerId);
    const { data, error } = await q
      .order("created_at", { ascending: false }).order("id", { ascending: true }).range(da, da + PAGINA - 1);
    if (error) throw error;
    const righe = (data ?? []) as PreventivoImportabile[];
    if (righe.length > 0) {
      const { data: usati, error: e2 } = await db.from("orders").select("quote_id")
        .eq("company_id", companyId).in("quote_id", righe.map((r) => r.id));
      if (e2) throw e2;
      liberi.push(...preventiviImportabili(righe, ((usati ?? []) as Array<{ quote_id: string | null }>).map((o) => o.quote_id)));
    }
    if (righe.length < PAGINA) break;
  }
  return liberi.slice(0, massimo);
}
