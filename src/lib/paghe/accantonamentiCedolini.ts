import { supabase } from "@/integrations/supabase/client";
import { type Accantonamenti, leggiPagine, raggruppaPagine } from "@/lib/paghe/lettoreBustePaga";
import { righePerPagina } from "@/lib/paghe/pdfBustePaga";

/** Un cedolino per dipendente del mese, con ciò che la busta dice di TFR, ratei e fondo (se già letto). */
export interface CedolinoAccantonamenti {
  id: string;
  file_path: string;
  hr_profilo_id: string;
  anno: number;
  mese: number;
  accantonamenti: Accantonamenti | null;
}

export async function cedoliniDelMese(companyId: string, anno: number, mese: number): Promise<CedolinoAccantonamenti[]> {
  const { data, error } = await supabase
    .from("hr_paghe_documenti")
    .select("id,file_path,hr_profilo_id,anno,mese,dati")
    .eq("company_id", companyId)
    .eq("tipo", "cedolino")
    .eq("per_dipendente", true)
    .eq("anno", anno)
    .eq("mese", mese)
    .is("sostituito_da", null)
    .not("hr_profilo_id", "is", null);
  if (error) throw error;
  return (data ?? []).map((d) => ({
    id: d.id,
    file_path: d.file_path,
    hr_profilo_id: d.hr_profilo_id as string,
    anno: d.anno as number,
    mese: d.mese as number,
    accantonamenti: ((d.dati as { accantonamenti?: Accantonamenti } | null)?.accantonamenti ?? null),
  }));
}

/**
 * Rilegge dai PDF già archiviati i cedolini del mese che non hanno ancora i dati di TFR e ratei, e li registra.
 * Non tocca importi, pubblicazione né notifiche: aggiunge solo `accantonamenti` ai dati del documento.
 */
export async function rileggiAccantonamenti(companyId: string, righe: CedolinoAccantonamenti[]): Promise<{ letti: number; nonLetti: number; errori: number }> {
  let letti = 0, nonLetti = 0, errori = 0;
  for (const c of righe) {
    if (c.accantonamenti) continue;
    try {
      const { data: blob, error } = await supabase.storage.from("buste-paga").download(c.file_path);
      if (error || !blob) { errori += 1; continue; }
      const pagine = await righePerPagina(new Uint8Array(await blob.arrayBuffer()));
      const doc = raggruppaPagine(pagine.flatMap((r, i) => leggiPagine(r, i))).find((d) => d.tipo === "cedolino" && d.accantonamenti);
      if (!doc?.accantonamenti) { nonLetti += 1; continue; }
      const { error: errRpc } = await supabase.rpc("paghe_registra_dati_documento" as never, { p_company: companyId, p_file_path: c.file_path, p_dati: { accantonamenti: doc.accantonamenti } } as never);
      if (errRpc) errori += 1; else letti += 1;
    } catch {
      errori += 1;
    }
  }
  return { letti, nonLetti, errori };
}

/** Un identificativo stabile ricavato da un testo (forma di UUID): la stessa richiesta, ripetuta, non crea un secondo movimento. */
export async function uuidDaTesto(testo: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(testo))).slice(0, 16);
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/**
 * Registra come «TFR · quota maturata» la quota del mese letta dalla busta, una per persona, e la collega al
 * cedolino da cui viene. Ripetere l'operazione non crea doppioni (stessa richiesta); un mese HR chiuso resta protetto.
 */
export async function registraQuoteTfr(companyId: string, righe: CedolinoAccantonamenti[]): Promise<{ registrate: number; errori: string[] }> {
  let registrate = 0;
  const errori: string[] = [];
  for (const c of righe) {
    const quota = c.accantonamenti?.tfrMese;
    if (!quota) continue;
    const ultimo = new Date(Date.UTC(c.anno, c.mese, 0)).getUTCDate();
    const giorno = `${c.anno}-${String(c.mese).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`;
    const riferimento = `Cedolino ${MESI[c.mese - 1]} ${c.anno} · TFR del mese letto dalla busta`;
    const { data: movimento, error } = await supabase.rpc("hr_paghe_registra" as never, {
      p_company: companyId,
      p_richiesta: await uuidDaTesto(`tfr-quota:${c.id}`),
      p_profilo: c.hr_profilo_id,
      p_data: giorno,
      p_tipo: "tfr_quota",
      p_importo: quota,
      p_riferimento: riferimento,
      p_fonte: "consulente",
      p_destinazione: null,
      p_storno: null,
    } as never);
    if (error || !movimento) { errori.push(error?.message ?? "Registrazione non riuscita"); continue; }
    const { error: errLink } = await supabase.from("hr_paghe_riconciliazioni" as never).insert({
      company_id: companyId,
      movimento_id: movimento,
      documento_id: c.id,
      motivo: "Quota TFR letta dal cedolino",
    } as never);
    // Il collegamento già presente (movimento registrato prima) non è un errore.
    if (errLink && !/duplicate|unique|già/i.test(errLink.message)) errori.push(errLink.message);
    registrate += 1;
  }
  return { registrate, errori };
}
