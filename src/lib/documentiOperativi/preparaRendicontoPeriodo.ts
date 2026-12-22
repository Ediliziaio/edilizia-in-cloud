/**
 * Più rendiconti giornalieri in un documento solo (28/11/2026): «Crea documento PDF» dell'elenco,
 * come il rapporto del periodo dei rapportini. Un blocco per giorno, dentro le righe nell'ordine delle
 * categorie (manodopera, mezzi, trasporti, materiali, altre voci), e in fondo il totale del periodo.
 *
 * Si stampa quello che si vede: i rendiconti passati sono quelli già filtrati nell'elenco. Se dentro
 * c'è una bozza il documento esce con «BOZZA», come il rendiconto del singolo giorno.
 */
import { supabase } from "@/integrations/supabase/client";
import { CATEGORIE, leggiRendiconto, viaggioInParole, type DettaglioRendiconto, type RendicontoGiornaliero } from "@/lib/rendiconti/rendicontiGiornalieri";
import { descrizioneRiga, importoStampato, ivaDellaCommessa, rigaTrasporto, soloTrasporti } from "./preparaRendicontoGiornaliero";
import { leggiDestinatarioRapporto } from "./destinatarioRapporto";
import type { DocumentoOperativo, RigaDocumentoOperativo } from "./modello";
import type { RaggruppamentoPeriodo } from "@/lib/modelliPdf/catalogo";

const giornoIt = (d: string) => d.split("-").reverse().join("/");

/** «dal 01/12/2026 al 18/12/2026», o il solo giorno se è uno. */
export function periodoInParole(date: string[]): string {
  const ordinate = [...new Set(date)].sort();
  if (!ordinate.length) return "";
  if (ordinate.length === 1) return giornoIt(ordinate[0]);
  return `dal ${giornoIt(ordinate[0])} al ${giornoIt(ordinate[ordinate.length - 1])}`;
}

/**
 * Il raggruppamento scelto nel modello «Rendiconto di periodo» (M7, 08/12/2026).
 * - `giorno` (di serie, come prima del lotto 2): un blocco per giornata, col numero del rendiconto;
 * - `persona`: le righe della stessa persona insieme — la manodopera porta il nome nella
 *   descrizione —, le altre categorie sotto il loro titolo;
 * - `voce`: le righe con la stessa descrizione insieme, a prescindere dalla categoria.
 *
 * Senza il raggruppamento per giorno la data del singolo giorno non si leggerebbe più da nessuna
 * parte: la tabella dell'economia non ha una colonna «Data», e allora la data passa in testa alla
 * nota della riga. Le righe di un gruppo restano contigue, perché il PDF chiude il blocco (e
 * stampa il «Totale intervento») quando il gruppo cambia.
 */
export function righeDelPeriodo(
  dettagli: DettaglioRendiconto[],
  raggruppamento: RaggruppamentoPeriodo = "giorno",
): RigaDocumentoOperativo[] {
  const perGiorno = raggruppamento === "giorno";
  const righe = dettagli.flatMap((d) => {
    const blocco = `${giornoIt(d.testata.data)} · ${d.testata.stato === "bozza" ? "bozza " : ""}n. ${d.testata.numero}`;
    return CATEGORIE.flatMap((c) =>
      d.righe.filter((r) => r.categoria === c.valore).map((r) => ({
        descrizione: descrizioneRiga(r),
        categoriaRendiconto: r.categoria,
        ...(perGiorno && (d.testata.descrizione_lavori?.trim() || d.testata.note?.trim()) ? { lavorazione: [d.testata.descrizione_lavori?.trim(), d.testata.note?.trim()].filter(Boolean).join("\n") } : {}),
        unita: r.unita,
        quantita: r.quantita,
        prezzo: r.prezzo_unitario,
        importo: importoStampato(r),
        gruppo: perGiorno
          ? blocco
          : raggruppamento === "voce" || r.categoria === "manodopera"
            ? descrizioneRiga(r)
            : c.titolo,
        data: d.testata.data,
        nota: [perGiorno ? null : giornoIt(d.testata.data), viaggioInParole(r.viaggio), r.note]
          .filter(Boolean).join(" · ") || null,
      })),
    );
  });
  if (perGiorno) return righe;
  // Un gruppo, un blocco: fuori dal raggruppamento per giorno le righe della stessa persona (o
  // della stessa voce) arrivano da giornate diverse e vanno riordinate, in ordine di data.
  return righe.sort((a, b) =>
    (a.gruppo ?? "").localeCompare(b.gruppo ?? "", "it") || (a.data ?? "").localeCompare(b.data ?? ""));
}

/** Il raggruppamento salvato dall'azienda; se il modello non si legge si raggruppa per giorno, con un avviso. */
async function raggruppamentoDelModello(companyId: string): Promise<RaggruppamentoPeriodo> {
  const { leggiModelloPdfConAvviso } = await import("@/lib/modelliPdf/leggiConAvviso");
  return (await leggiModelloPdfConAvviso(companyId, "rendiconto_periodo")).raggruppamentoPeriodo;
}

export async function preparaRendicontoPeriodo(
  companyId: string,
  orderId: string,
  rendiconti: RendicontoGiornaliero[],
  mensile = false,
  cliente?: string,
  /** L'anteprima dei Modelli PDF passa quello che si sta provando, non ancora salvato. */
  raggruppamentoScelto?: RaggruppamentoPeriodo,
): Promise<DocumentoOperativo> {
  const utili = rendiconti.filter((r) => r.stato !== "annullato" && r.righe > 0)
    .sort((a, b) => a.data.localeCompare(b.data) || a.numero - b.numero);
  if (!utili.length) throw new Error("Nessun rendiconto con righe da stampare.");

  const ordini = [...new Set(utili.map(r=>r.order_id))];
  if (!ordini.includes(orderId) || (ordini.length > 1 && (!cliente || !mensile))) throw new Error("Selezione non valida");
  const dettagli: DettaglioRendiconto[] = [];
  for (let i=0; i<utili.length; i+=6) {
    dettagli.push(...await Promise.all(utili.slice(i,i+6).map(r => leggiRendiconto(r.id))));
  }
  if (dettagli.some(({testata: t, righe},i) => t.order_id !== utili[i].order_id || t.numero !== utili[i].numero || t.stato !== utili[i].stato || t.data !== utili[i].data || !righe.length))
    throw new Error("Rendiconti modificati. Aggiorna la pagina.");

  const [destinatario, ordine, iva, raggruppamento] = await Promise.all([
    leggiDestinatarioRapporto(companyId, orderId),
    supabase.from("orders").select("id,order_code,description,customer_id").in("id", ordini).eq("company_id", companyId).is("deleted_at",null),
    ivaDellaCommessa(orderId, ordini.length > 1),
    mensile ? "giorno" as const : raggruppamentoScelto ?? raggruppamentoDelModello(companyId),
  ]);
  if (ordine.error || ordine.data.length !== ordini.length || (cliente && ordine.data.some(o=>o.customer_id !== cliente)))
    throw new Error("Commessa o committente non disponibile");
  for (const id of ordini) {
    if (id !== orderId && JSON.stringify(await ivaDellaCommessa(id, true)) !== JSON.stringify(iva))
      throw new Error("Regimi IVA diversi. Stampa per commessa.");
  }
  const titoli = new Map(ordine.data.map(o=>[o.id,[o.order_code,o.description?.slice(0,70)].filter(Boolean).join(" · ")]));
  const righe = ordini.length === 1 ? righeDelPeriodo(dettagli, raggruppamento) :
    dettagli.flatMap(d => righeDelPeriodo([d]).map(r=>({...r,
      gruppo:r.gruppo+" · C"+(ordini.indexOf(d.testata.order_id)+1)+" · "+(titoli.get(d.testata.order_id)||"Commessa")
    })));
  const bozza = utili.some((r) => r.stato === "bozza");
  const tutteLeRighe = dettagli.flatMap((d) => d.righe);
  const lavori = dettagli.map((d) => d.testata.descrizione_lavori?.trim()).filter(Boolean);
  const comune = {
    numero: ordini.length > 1 || utili.length > 6 ? String(utili.length)+" interventi" : utili.map(r=>r.numero).join(", "),
    data: utili[utili.length - 1].data,
    destinatario,
    commessa: ordini.length > 1 ? ordini.length+" commesse" : titoli.get(orderId) || null,
    periodo: periodoInParole(utili.map((r) => r.data)),
    ...iva,
    note: lavori.join("\n") || null,
    ...(bozza ? { bozza: true } : {}),
  };
  // Tutti trasporti: il modello PDF dei trasporti, con carico, scarico, km, mezzo e DDT in colonna.
  if (ordini.length === 1 && soloTrasporti(tutteLeRighe)) {
    return {
      ...comune,
      tipo: "trasporti",
      rendicontoTrasporti: true,
      rendicontoGiornaliero: true,
      righe: dettagli.flatMap((d) => d.righe.map((r) => rigaTrasporto(r, d.testata.data))),
    };
  }
  return {
    ...comune,
    tipo: "economia",
    note: mensile || raggruppamento === "giorno" ? null : comune.note,
    // Personalizzabile sotto «Rendiconto di periodo», non sotto «Lavori in economia» (M3/M7).
    modelloPdf: "rendiconto_periodo",
    rendicontoGiornaliero: true,
    righe,
  };
}
