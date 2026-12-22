/**
 * Cosa sa il popup di un preventivo dell'elenco oltre alla riga (22/12/2026).
 *
 * Il preventivo classico vive in `quotes`. Un preventivatore (serramenti, bagni…) ha il suo progetto
 * `<chiave>_progetti`, e una riga `quotes` «ombra» solo da quando viene preparato per l'invio: prima
 * di allora il popup non sapeva niente di costi, note, opportunità e commessa. Qui si legge il
 * progetto, e i costi delle voci dove il progetto non li tiene.
 */
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { PreventivoTipo, UnifiedRow } from "./UnifiedPreventiviList";

// I progetti dei moduli hanno generazioni di tipi diverse: si leggono con colonne esplicite.
const db = supabase as unknown as SupabaseClient;

type Progetto = {
  tabella: string;
  colonne: string;
  /** Dove sta la nota interna (il fotovoltaico non ne ha). */
  nota?: string;
  opportunita: string;
  /** Tabella delle voci con costo materiali e manodopera, per i moduli edili. */
  voci?: string;
};

const PROGETTI: Partial<Record<PreventivoTipo, Progetto>> = {
  serramenti: { tabella: "sr_progetti", colonne: "id,created_at,firmato_il,note_interne,opportunita_id,ordine_id", nota: "note_interne", opportunita: "opportunita_id" },
  fotovoltaico: { tabella: "fv_progetti", colonne: "id,created_at,firmato_il,opportunita_crm_id,ordine_id,costo_totale_netto,margine_eur,margine_pct", opportunita: "opportunita_crm_id" },
  ...Object.fromEntries(
    (
      [
        ["ristrutturazione", "rst"], ["bagni", "bgn"], ["tetti", "tet"], ["climatizzazione", "clm"],
        ["elettrico", "ele"], ["termoidraulico", "idr"], ["pavimenti", "pav"], ["piscine", "pis"],
      ] as const
    ).map(([tipo, k]) => [
      tipo,
      { tabella: `${k}_progetti`, colonne: "id,created_at,note,opportunita_id,ordine_id,totale_imponibile", nota: "note", opportunita: "opportunita_id", voci: `${k}_computo_voci` },
    ]),
  ),
};

export type DatiProgetto = {
  creato: string | null;
  firmatoIl: string | null;
  nota: string | null;
  /** Colonna della nota, se si può scrivere dal popup. */
  colonnaNota: string | null;
  tabella: string;
  opportunitaId: string | null;
  ordineId: string | null;
  /** Costo interno: dal progetto (fotovoltaico) o somma delle voci (moduli edili). `null` = non si sa. */
  costo: number | null;
  /** Imponibile su cui si calcola il margine, se diverso dal totale IVA inclusa. */
  imponibile: number | null;
  marginePct: number | null;
  /** Voci (non opzionali) senza nessun costo scritto: il costo è parziale. */
  vociSenzaCosto: number;
};

export function useDatiProgetto(r: UnifiedRow, company: string, abilitato: boolean, conCosti: boolean) {
  const conf = PROGETTI[r.tipo];
  return useQuery({
    queryKey: ["hub-progetto", company, r.tipo, r.id, conCosti],
    enabled: abilitato && !!company && !!conf,
    retry: false,
    queryFn: async (): Promise<DatiProgetto> => {
      const c = conf!;
      let vociSenzaCosto = 0;
      const { data, error } = await db.from(c.tabella).select(c.colonne).eq("company_id", company).eq("id", r.id).maybeSingle();
      if (error) throw error;
      const p = (data ?? {}) as Record<string, unknown>;
      const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
      let costo = num(p.costo_totale_netto) || null;
      if (conCosti && c.voci) {
        const { data: voci, error: errVoci } = await db
          .from(c.voci)
          .select("quantita,costo_materiali,costo_manodopera,opzionale")
          .eq("company_id", company)
          .eq("progetto_id", r.id);
        if (errVoci) throw errVoci;
        // Le voci opzionali non sono nel totale. I costi hanno 0 come valore di partenza: una voce a zero
        // non dice che costa zero, dice che nessuno l'ha scritto. Senza nessun costo scritto il costo non si sa.
        const righe = ((voci ?? []) as Array<Record<string, unknown>>).filter((v) => !v.opzionale);
        const unitario = (v: Record<string, unknown>) => (num(v.costo_materiali) ?? 0) + (num(v.costo_manodopera) ?? 0);
        const conCosto = righe.filter((v) => unitario(v) > 0);
        costo = conCosto.length ? conCosto.reduce((s, v) => s + unitario(v) * (num(v.quantita) ?? 1), 0) : null;
        vociSenzaCosto = righe.length - conCosto.length;
      }
      const imponibile = num(p.totale_imponibile);
      const marginePct =
        num(p.margine_pct) ?? (costo != null && imponibile ? Math.round(((imponibile - costo) / imponibile) * 1000) / 10 : null);
      return {
        creato: (p.created_at as string) ?? null,
        firmatoIl: (p.firmato_il as string) ?? null,
        nota: c.nota ? ((p[c.nota] as string) ?? null) : null,
        colonnaNota: c.nota ?? null,
        tabella: c.tabella,
        opportunitaId: (p[c.opportunita] as string) ?? null,
        ordineId: (p.ordine_id as string) ?? null,
        costo: conCosti ? costo : null,
        imponibile,
        marginePct: conCosti ? marginePct : null,
        vociSenzaCosto: conCosti ? vociSenzaCosto : 0,
      };
    },
  });
}

/** La commessa nata da un preventivo classico (o dalla sua riga ombra). */
export function useCommessaDelPreventivo(company: string, quoteId: string | undefined) {
  return useQuery({
    queryKey: ["hub-commessa", company, quoteId],
    enabled: !!company && !!quoteId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id")
        .eq("company_id", company)
        .eq("quote_id", quoteId!)
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data?.id ?? null;
    },
  });
}

/** Salva la nota interna dove la tiene il preventivo: `quotes.internal_notes` o la colonna del progetto. */
export async function salvaNotaInterna(company: string, dove: { tabella: string; colonna: string; id: string }, testo: string) {
  const valore = testo.trim() ? testo : null;
  const { data, error } = await db
    .from(dove.tabella)
    .update({ [dove.colonna]: valore })
    .eq("company_id", company)
    .eq("id", dove.id)
    .select("id");
  if (error) throw error;
  if (data?.length !== 1) throw new Error("Nota non salvata: il preventivo non è più disponibile o non hai i permessi.");
}
