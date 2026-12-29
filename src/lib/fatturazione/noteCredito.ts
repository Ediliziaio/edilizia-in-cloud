import { normalizzaRiferimenti, numeriLineaDi, type RiferimentoPaFattura } from "../../../supabase/functions/_shared/riferimentiPaFattura";
import { supabase } from "@/integrations/supabase/client";
import type { DocumentoFiscale, RigaDocumento } from "@/types/fatturazione";
import { calcolaRiga, calcolaTotaliDocumento } from "./calcoli";

/** Quanto hanno già stornato le note di credito emesse su questa fattura. */
export async function stornatoDellaFattura(fatturaId: string): Promise<number> {
  const { data, error } = await supabase
    .from("documenti_fiscali" as never)
    .select("totale_da_pagare, totale_documento, sdi_stato")
    .eq("documento_correlato_id", fatturaId)
    .eq("tipo", "nota_credito")
    .not("stato", "in", "(bozza,annullata,rifiutata)")
    .is("deleted_at", null);
  if (error) throw error;
  const note = ((data ?? []) as unknown as { totale_da_pagare: number | null; totale_documento: number | null; sdi_stato?: string | null }[])
    .filter((n) => String(n.sdi_stato ?? "").trim().toUpperCase() !== "NS");
  return note.reduce((somma, n) => somma + Math.abs(Number(n.totale_da_pagare ?? n.totale_documento ?? 0)), 0);
}

/**
 * La commessa della fattura, se è una sola e la fattura le appartiene per intero: la nota di credito la eredita,
 * così il fatturato della commessa scende. Con più commesse, con una quota o se i collegamenti non si leggono non si
 * indovina: la nota resta senza, e la commessa la conta comunque attraverso la fattura (`noteSenzaCommessa`).
 */
async function commessaDellaFattura(fattura: DocumentoFiscale): Promise<string | undefined> {
  const ordineId = fattura.ordine_id;
  if (!ordineId) return undefined;
  const totale = Math.abs(Number(fattura.totale_documento ?? 0));
  const [legami, ripartizione] = await Promise.all([
    supabase.from("fattura_ordine").select("ordine_id, importo_associato").eq("fattura_id", fattura.id),
    supabase.rpc("fattura_quote_leggi" as never, { p_company: fattura.company_id, p_fattura: fattura.id } as never),
  ]);
  if (legami.error || ripartizione.error) return undefined;
  const scelte = ripartizione.data as unknown as { configurata?: boolean; quote?: { ordine_id: string; importo: number }[] } | null;
  const quote = [
    ...(legami.data ?? []).map((l) => ({ ordine_id: l.ordine_id, importo: l.importo_associato })),
    ...(scelte?.quote ?? []),
  ];
  if (scelte?.configurata && !scelte.quote?.length) return undefined;
  return quote.every((q) => q.ordine_id === ordineId && (q.importo == null || Number(q.importo) >= totale - 0.005)) ? ordineId : undefined;
}

/**
 * Creates a credit note (Nota di Credito) from an existing invoice.
 * @param fatturaOriginaleId - ID of the original invoice
 * @param modalita - 'totale' for full reversal, 'parziale' for partial (empty lines)
 */
export async function creaNotaCredito(
  fatturaOriginaleId: string,
  modalita: "totale" | "parziale"
): Promise<Partial<DocumentoFiscale>> {
  // Load original invoice
  const { data, error } = await supabase
    .from("documenti_fiscali" as never)
    .select("*")
    .eq("id", fatturaOriginaleId)
    .is("deleted_at", null)
    .single();

  if (error) throw new Error("Impossibile caricare la fattura originale");
  const fattura = data as unknown as DocumentoFiscale;

  // Uno storno «totale» vale l'intera fattura: se una nota ne ha già stornato una
  // parte supererebbe il dovuto, e l'emissione lo rifiuterebbe solo alla fine.
  if (modalita === "totale" && (await stornatoDellaFattura(fatturaOriginaleId)) > 0.01) {
    throw new Error("Su questa fattura c'è già una nota di credito: usa lo storno parziale per il resto.");
  }

  // Il totale dello storno resta POSITIVO. Il segno di una nota di credito non sta
  // negli importi: sta nel tipo di documento, ed è già scritto una volta sola
  // in `documento_segno()`, che per 'nota_credito' vale -1. Scriverli negativi
  // significa applicare il segno due volte, e il database lo fa davvero:
  //
  //   • `documento_stornato()` somma le note di credito per sottrarle dal
  //     residuo. Con importi negativi sottraeva un negativo: su una fattura da
  //     1.220 € stornata per intero il residuo diventava 2.440 € invece di
  //     zero, e il ramo che marca la fattura come stornata non scattava mai
  //     perché −1.220 non è mai maggiore di 1.220.
  //   • `silvio_tool_quadro_incassi` moltiplica l'incassato per
  //     `documento_segno(tipo)`: una nota di credito negativa finiva per
  //     AUMENTARE gli incassi invece di ridurli.
  //
  // Il tipo TD04 esprime l’accredito: non si inverte ogni riga. Le rettifiche
  // negative già presenti nella fattura restano negative anche nello storno.
  const righe: RigaDocumento[] =
    modalita === "totale"
      ? fattura.righe.map((r, i) => calcolaRiga({
          ...r,
          id: crypto.randomUUID(),
          numero_linea: i + 1,
        }))
      : [];

  // Sconto, ritenuta e contributi della fattura valgono anche per la nota: senza,
  // lo storno «totale» non coincideva con la fattura. Importi fissi (sconto a valore,
  // bollo, arrotondamento) solo se si storna tutto; nel parziale restano le percentuali.
  const percentuali = {
    sconto_globale_percentuale: fattura.sconto_globale_percentuale,
    ritenuta_acconto: fattura.ritenuta_acconto, ritenuta_tipo: fattura.ritenuta_tipo,
    ritenuta_aliquota: fattura.ritenuta_aliquota, ritenuta_causale: fattura.ritenuta_causale,
    cassa_previdenziale: fattura.cassa_previdenziale, cassa_tipo: fattura.cassa_tipo, cassa_aliquota: fattura.cassa_aliquota,
    cassa_aliquota_iva: fattura.cassa_aliquota_iva, cassa_ritenuta: fattura.cassa_ritenuta,
    rivalsa_inps: fattura.rivalsa_inps, rivalsa_tipo: fattura.rivalsa_tipo, rivalsa_aliquota: fattura.rivalsa_aliquota,
    altra_ritenuta: fattura.altra_ritenuta, altra_ritenuta_tipo: fattura.altra_ritenuta_tipo,
    altra_ritenuta_aliquota: fattura.altra_ritenuta_aliquota, altra_ritenuta_causale: fattura.altra_ritenuta_causale,
  };
  const fissi = modalita === "totale"
    ? {
        sconto_globale_valore: fattura.sconto_globale_valore, bollo_virtuale: fattura.bollo_virtuale,
        bollo_importo: fattura.bollo_importo, arrotondamento: fattura.arrotondamento,
        cassa_imponibile: fattura.cassa_imponibile,
      }
    : {};
  const totali = calcolaTotaliDocumento(righe, {
    scontoGlobalePerc: percentuali.sconto_globale_percentuale,
    scontoGlobaleValore: fissi.sconto_globale_valore,
    bolloVirtuale: fissi.bollo_virtuale,
    bolloImporto: fissi.bollo_importo,
    ritenutaAcconto: percentuali.ritenuta_acconto,
    ritenutaAliquota: percentuali.ritenuta_aliquota,
    cassaPrevidenziale: percentuali.cassa_previdenziale,
    cassaAliquota: percentuali.cassa_aliquota,
    cassaImponibile: fissi.cassa_imponibile,
    cassaAliquotaIva: percentuali.cassa_aliquota_iva,
    cassaRitenuta: percentuali.cassa_ritenuta,
    rivalsaInps: percentuali.rivalsa_inps,
    rivalsaAliquota: percentuali.rivalsa_aliquota,
    altraRitenuta: percentuali.altra_ritenuta,
    altraRitenutaAliquota: percentuali.altra_ritenuta_aliquota,
    arrotondamento: fissi.arrotondamento,
    esigibilitaDefault: fattura.esigibilita_iva as "I" | "D" | "S" | undefined,
    splitPayment: fattura.esigibilita_iva === "S",
  });

  const ordine_id = await commessaDellaFattura(fattura);
  return {
    tipo: "nota_credito",
    ...(ordine_id ? { ordine_id } : {}),
    documento_correlato_id: fatturaOriginaleId,
    fattura_riferimento: { fonte: "native", id: fatturaOriginaleId, numero: fattura.numero ?? "", data: fattura.data_emissione ?? "" },
    anagrafica_id: fattura.anagrafica_id,
    cliente_snapshot: fattura.cliente_snapshot,
    righe,
    riepilogo_iva: totali.riepilogo_iva,
    ...percentuali,
    ...fissi,
    // I totali scritti subito: dal dettaglio si può emettere senza riaprire l'editor.
    subtotale: totali.subtotale,
    imponibile_totale: totali.imponibile_totale,
    iva_totale: totali.iva_totale,
    totale_documento: totali.totale_documento,
    totale_da_pagare: totali.totale_da_pagare,
    ritenuta_importo: totali.ritenuta_importo,
    cassa_importo: totali.cassa_importo,
    rivalsa_importo: totali.rivalsa_importo,
    altra_ritenuta_importo: totali.altra_ritenuta_importo,
    esigibilita_iva: fattura.esigibilita_iva,
    cig: fattura.cig,
    cup: fattura.cup,
    codice_commessa_convenzione: fattura.codice_commessa_convenzione,
    // Riferimenti PA e ufficio della fattura: la nota va allo stesso ufficio, con gli stessi
    // contratto, CIG e CUP. Nello storno totale le righe sono le stesse, nello stesso ordine
    // (con id nuovi): un riferimento di alcune righe resta su quelle. Nel parziale le righe si
    // scrivono dopo, e i riferimenti valgono per tutta la nota.
    riferimenti_pa: riferimentiPerNota(fattura.riferimenti_pa, fattura.righe ?? [], righe),
    ufficio_pa_id: fattura.ufficio_pa_id ?? null,
    metodo_pagamento_codice: fattura.metodo_pagamento_codice,
    iban_pagamento: fattura.iban_pagamento,
    bic_pagamento: fattura.bic_pagamento,
    nome_banca: fattura.nome_banca,
    intestatario_conto: fattura.intestatario_conto,
    causale: fattura.causale,
    note_documento: `Nota di Credito a storno ${modalita === "totale" ? "totale" : "parziale"} della fattura N° ${fattura.numero} del ${fattura.data_emissione}${fattura.note_documento?.trim() ? `\nRiferimenti del documento stornato: ${fattura.note_documento.trim()}` : ""}`,
  };
}


/** I riferimenti PA della fattura, riportati sulle righe della nota (stesse posizioni). */
function riferimentiPerNota(raw: unknown, righeFattura: RigaDocumento[], righeNota: RigaDocumento[]): RiferimentoPaFattura[] {
  return normalizzaRiferimenti(raw).map((r) => {
    const posizioni = numeriLineaDi(r, righeFattura as never);
    const righe_id = righeNota.length ? posizioni.map((n) => righeNota[n - 1]?.id).filter((id): id is string => !!id) : [];
    return { ...r, righe_id, numeri_linea: righe_id.length ? posizioni : [] };
  });
}
