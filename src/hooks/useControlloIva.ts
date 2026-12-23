/**
 * Lo stato dell'IVA dell'anno per la Contabilità generale: impostazioni, acquisti senza data di
 * ricezione, documenti col solo totale (23/11/2026). Vedi `lib/contabilita/controlloIva.ts`.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { DocumentoSenzaImporti } from "@/lib/contabilita/controlloIva";
import { TRIBUTI_IVA_PERIODICI, type DatiPercorsoIva, type LipeConfermata } from "@/lib/contabilita/percorsoIva";
import { leggiDocumentiIva } from "@/lib/fatturazione/leggiDocumentiIva";

// Le RPC e le colonne nuove non sono tutte nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/**
 * Lo stato dell'IVA dell'anno: impostazioni, acquisti senza data di ricezione SDI (la LIPE si ferma),
 * documenti col solo totale (né la contabilità né la LIPE ne conoscono l'IVA), LIPE confermate, quante
 * sono registrate in contabilità, F24 IVA. È quello che serve al percorso guidato.
 */
export interface StatoControlloIva extends DatiPercorsoIva {
  senzaImporti: DocumentoSenzaImporti[];
}

// Le LIPE che la contabilità registra: confermate, inviate o accolte (non le scartate).
const LIPE_VALIDE = new Set(["reviewed_commercialista", "submitted", "accepted_ade"]);

/** Le LIPE confermate dell'anno e quante hanno già il giroconto. Chi non può leggerle (non amministratore) ha null. */
async function leggiLipe(companyId: string, anno: number): Promise<{ lipe: LipeConfermata[] | null; registrate: number }> {
  const { data, error } = await db.rpc("liquidazioni_iva_anno", { p_company: companyId, p_anno: anno });
  if (error) return { lipe: null, registrate: 0 };
  const lipe = ((data ?? []) as Array<{ dal: string; al: string; stato: string; dati?: { versamento?: { stato?: string }; righi?: { vp4?: number; vp5?: number } } }>)
    .filter((l) => LIPE_VALIDE.has(l.stato))
    // Senza IVA né a debito né a credito non c'è niente da portare in contabilità.
    .map((l) => ({ dal: l.dal, al: l.al, daVersare: l.dati?.versamento?.stato === "da_versare",
      senzaIva: !!l.dati?.righi && !Number(l.dati.righi.vp4) && !Number(l.dati.righi.vp5) }));
  let registrate = 0;
  for (const l of lipe) {
    if (l.senzaIva) continue;
    const { data: esito, error: e } = await db.rpc("contabilita_liquida_iva", { p_company: companyId, p_dal: l.dal, p_al: l.al, p_anteprima: true });
    if (!e && (esito as { gia_liquidato?: boolean } | null)?.gia_liquidato) registrate += 1;
  }
  return { lipe, registrate };
}

const PAGINA = 1000;

type ClienteFattura = { ragione_sociale?: string; denominazione?: string; nome?: string; cognome?: string };
type EmessaSenzaImporti = {
  data_emissione: string;
  numero: string | null;
  totale_documento: number | null;
  cliente_snapshot: ClienteFattura | null;
};

/** Il nome del cliente dallo scatto salvato in fattura: ragione sociale, o nome e cognome. */
function nomeCliente(c: ClienteFattura | null): string | null {
  if (!c) return null;
  const nome = c.ragione_sociale || c.denominazione || [c.nome, c.cognome].filter(Boolean).join(" ").trim();
  return nome || null;
}

async function tutteLePagine(leggi: (da: number, a: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const righe: unknown[] = [];
  for (let da = 0; ; da += PAGINA) {
    const { data, error } = await leggi(da, da + PAGINA - 1);
    if (error) throw error;
    righe.push(...(data ?? []));
    if ((data ?? []).length < PAGINA) return righe;
  }
}

/**
 * `vedeFatture`: chi vede solo la prima nota non può leggere le fatture. Prima quella lettura rifiutata faceva
 * cadere tutta la scheda IVA («riprova»), anche il giroconto che invece può vedere. `null`: permessi in lettura.
 */
export function useControlloIva(companyId: string, anno: number, vedeFatture: boolean | null) {
  return useQuery({
    queryKey: ["contabilita-generale", companyId, "controllo-iva", anno, vedeFatture],
    enabled: vedeFatture !== null,
    queryFn: async ({ signal }): Promise<StatoControlloIva> => {
      const dal = `${anno}-01-01`, al = `${anno}-12-31`;
      const [impostazioni, ricezione, emesse, ricevute, lipe, f24] = await Promise.all([
        db.from("fiscalita_impostazioni_iva").select("anno, periodicita").eq("company_id", companyId).eq("anno", anno).maybeSingle(),
        !vedeFatture ? { count: 0, error: null } : db.from("fatture_ricevute").select("id", { count: "exact", head: true }).eq("company_id", companyId)
          .gte("data_fattura", dal).lte("data_fattura", al).neq("stato", "rifiutata")
          .is("data_ricezione_sdi", null).is("ricezione_dichiarata_il", null),
        !vedeFatture ? [] : leggiDocumentiIva<EmessaSenzaImporti>(companyId, dal, al, signal, true),
        !vedeFatture ? [] : tutteLePagine((da, a) => db.from("fatture_ricevute").select("data_fattura, numero_fattura, totale_documento, cedente_ragione_sociale").eq("company_id", companyId)
          .gte("data_fattura", dal).lte("data_fattura", al).neq("stato", "rifiutata")
          .or("imponibile_totale.is.null,iva_totale.is.null").order("data_fattura").range(da, a)),
        leggiLipe(companyId, anno),
        // I versamenti dei periodi. Acconto (6013, 6035) e saldo annuale (6099) non sono una LIPE: contarli
        // faceva sparire dal conteggio altrettanti F24 periodici mai preparati.
        db.from("f24_entries").select("tributo_code, stato").eq("company_id", companyId).eq("anno", anno)
          .in("tributo_code", TRIBUTI_IVA_PERIODICI).in("stato", ["da_pagare", "pagato"]),
      ]);
      if (impostazioni.error) throw impostazioni.error;
      if (ricezione.error) throw ricezione.error;
      return {
        impostazioniCompilate: !!impostazioni.data,
        // Come la LIPE: «mensile» è mensile, ogni altra periodicità (anche la trimestrale speciale) è a trimestri.
        periodicita: !impostazioni.data?.periodicita ? null : impostazioni.data.periodicita === "mensile" ? "mensile" : "trimestrale",
        acquistiSenzaRicezione: ricezione.count ?? 0,
        lipe: lipe.lipe,
        lipeRegistrate: lipe.registrate,
        f24Iva: f24.error ? null : ((f24.data ?? []) as Array<{ tributo_code: string; stato: string }>).map((x) => ({ codice: x.tributo_code, pagato: x.stato === "pagato" })),
        senzaImporti: [
          ...emesse.map((r) => ({
            data: r.data_emissione, lato: "emesse" as const, numero: r.numero ?? null,
            controparte: nomeCliente(r.cliente_snapshot), totale: r.totale_documento ?? null,
          })),
          ...(ricevute as Array<{ data_fattura: string; numero_fattura?: string | null; totale_documento?: number | null; cedente_ragione_sociale?: string | null }>)
            .map((r) => ({
              data: r.data_fattura, lato: "ricevute" as const, numero: r.numero_fattura ?? null,
              controparte: r.cedente_ragione_sociale ?? null, totale: r.totale_documento ?? null,
            })),
        ],
      };
    },
  });
}
