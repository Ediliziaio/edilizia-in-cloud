import { withAbortableClientTimeout } from "@/lib/query-timeout";
import { leggiCostiRapportini } from "@/lib/campo/colonneRapportino";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { giorniDelMese, nomeCommittente, type RapportinoRiga } from "@/lib/orders/rapportiniMese";
import { ricontrolli, type CorrezioneRapportino } from "@/lib/orders/ricontrollo";
import type { IntervalloRapportini } from "@/lib/orders/periodoRapportini";
import type { MaterialeNota, SottofaseNota } from "../../supabase/functions/genera-pdf-rapportino/model";

// campo_rapportini si legge col client senza tipi, come gli altri lettori dei rapportini.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const PAGINA = 1000;

const CAMPI = [
  "id, order_id, data_lavoro, stato, approvato, ore_lavorate, ore_straordinario, presenze, descrizione_lavori, note, meteo",
  "foto_urls, fasi_lavorate, materiali_usati, mezzi_usati, campi_extra, motivo_rifiuto, lavoro_completato",
  "firma_cliente_url, firma_cliente_nome, source, created_at, ufficio_created_by, pdf_url",
  // Per approvare e rifiutare dal popup: chi l'ha scritto e la versione letta.
  "user_id, updated_at, ufficio_employee_id",
  // Chi ha controllato e quando.
  "approvato_da, approvato_at",
].join(", ");

/* Commessa, autore e dipendente NON si chiedono agganciati alla riga: un'azienda con 4.272
   rapportini su 288 commesse chiedeva 4.272 volte la stessa commessa, ognuna con le sue regole di
   riga. Si leggono una volta sole per chiave e si uniscono qui. */
const BLOCCO_CHIAVI = 150;

async function perChiave<T extends { id: string }>(
  tabella: string, colonne: string, chiavi: string[], signal?: AbortSignal,
): Promise<Map<string, T>> {
  const mappa = new Map<string, T>();
  const unici = [...new Set(chiavi.filter(Boolean))];
  for (let i = 0; i < unici.length; i += BLOCCO_CHIAVI) {
    if (signal?.aborted) throw new DOMException("Lettura annullata", "AbortError");
    let q = db.from(tabella).select(colonne).in("id", unici.slice(i, i + BLOCCO_CHIAVI));
    if (signal) q = q.abortSignal(signal);
    const { data, error } = await q;
    // Un'anagrafica che non si può leggere lascia il nome vuoto: l'elenco non si ferma per questo.
    if (error) break;
    for (const r of (data ?? []) as T[]) mappa.set(r.id, r);
  }
  return mappa;
}

/** Le correzioni fatte dopo la prima approvazione del periodo. Chi non le può leggere, o una lettura che non riesce, non
 *  ferma l'elenco: manca solo il segno «Da ricontrollare». */
async function correzioniDopo(companyId: string, righe: readonly RapportinoCompleto[], signal?: AbortSignal): Promise<CorrezioneRapportino[]> {
  const prima = righe.reduce<string | null>((m, r) => (r.stato === "approvato" && r.approvato_at && (!m || r.approvato_at < m) ? r.approvato_at : m), null);
  if (!prima) return [];
  let q = db.from("rapportino_modifiche").select("rapportino_id, fatta_da, fatta_da_nome, fatta_il, dopo").eq("company_id", companyId).gt("fatta_il", prima);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q.order("fatta_il", { ascending: false }).limit(PAGINA);
  return error ? [] : (data ?? []) as CorrezioneRapportino[];
}

export interface RapportinoCompleto extends RapportinoRiga {
  user_id?: string | null;
  ufficio_employee_id?: string | null;
  updated_at?: string | null;
  note?: string | null;
  meteo?: string | null;
  fasi_lavorate?: unknown;
  materiali_usati?: unknown;
  mezzi_usati?: unknown;
  campi_extra?: unknown;
  motivo_rifiuto?: string | null;
  lavoro_completato?: boolean | null;
  firma_cliente_url?: string | null;
  firma_cliente_nome?: string | null;
  source?: string | null;
  created_at?: string | null;
  ufficio_created_by?: string | null;
  pdf_url?: string | null;
  order?: (RapportinoRiga["order"] & { client_email?: string | null; client_address?: string | null; work_address?: string | null; deleted_at?: string | null }) | null;
}

/**
 * I rapportini di un mese. PostgREST restituisce al massimo mille righe: si legge
 * a pagine. Il costo si chiede solo a chi può vederlo. Le commesse nel cestino non
 * sono cantieri al lavoro, e una commessa che l'utente non può vedere non si elenca.
 */
export async function leggiRapportiniMese(companyId: string, periodo: string | IntervalloRapportini, conCosti: boolean, signal?: AbortSignal, soloId?: string): Promise<RapportinoCompleto[]> {
  const giorni = typeof periodo === "string" ? giorniDelMese(periodo) : null;
  const intervallo = giorni ? { da: giorni[0], a: giorni[giorni.length - 1] } : periodo as IntervalloRapportini;
  const righe: RapportinoCompleto[] = [];
  /* Scorrimento a cursore, non a offset: con l'offset ogni blocco rilegge e riordina da capo tutto
     quello che lo precede, e le regole di riga si rivalutano ogni volta. Su un'azienda con 4.272
     rapportini un blocco da mille costava 5,3 secondi: cinque blocchi superavano il tetto dei 20
     secondi e la pagina si arrendeva con «non riesco a leggere tutti i documenti». Col cursore ogni
     blocco guarda solo la sua fetta. L'ordine (data_lavoro desc, id) è lo stesso di prima. */
  let cursore: { data: string; id: string } | null = null;
  for (;;) {
    if (signal?.aborted) throw new DOMException("Lettura annullata", "AbortError");
    let query = db
      .from("campo_rapportini")
      .select(CAMPI)
      .eq("company_id", companyId)
      .is("annullato_at", null);
    if (soloId) query = query.eq("id", soloId);
    if (intervallo.da) query = query.gte("data_lavoro", intervallo.da);
    if (intervallo.a) query = query.lte("data_lavoro", intervallo.a);
    if (cursore) query = query.or(`data_lavoro.lt.${cursore.data},and(data_lavoro.eq.${cursore.data},id.gt.${cursore.id})`);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query
      .order("data_lavoro", { ascending: false })
      .order("id")
      .limit(PAGINA);
    if (error) throw error;
    const blocco = (data ?? []) as RapportinoCompleto[];
    righe.push(...blocco);
    if (blocco.length < PAGINA) break;
    const ultimo = blocco[blocco.length - 1];
    const prossimo = { data: ultimo.data_lavoro, id: ultimo.id };
    // Se il cursore non avanza la lettura non finirebbe mai: meglio fermarsi che girare a vuoto.
    if (cursore && cursore.data === prossimo.data && cursore.id === prossimo.id) break;
    cursore = prossimo;
  }
  if (!righe.length) return [];
  // Costi e anagrafiche sono indipendenti. La RPC resta riservata a chi vede i costi.
  const [commesse, autori, dipendenti, costiLetti, correzioni] = await Promise.all([
    perChiave<{ id: string; deleted_at?: string | null; customer_id?: string | null; client_name?: string | null; client_company?: string | null }>(
      "orders", "id, order_code, customer_id, client_name, client_company, client_email, client_address, description, work_address, deleted_at",
      righe.map((r) => r.order_id as string), signal),
    perChiave<{ id: string; first_name?: string | null; last_name?: string | null }>("profiles", "id, first_name, last_name", righe.flatMap((r) => [r.user_id ?? "", r.ufficio_created_by ?? "", r.approvato_da ?? ""]), signal),
    perChiave<{ id: string }>("employees", "id, first_name, last_name", righe.map((r) => r.ufficio_employee_id ?? ""), signal),
    conCosti ? leggiCostiRapportini(soloId ? { da: righe[0].data_lavoro, a: righe[0].data_lavoro, orderId: righe[0].order_id } : intervallo, signal) : null,
    correzioniDopo(companyId, righe, signal),
  ]);
  const daRivedere = ricontrolli(righe, correzioni);
  // Il committente dalla sua scheda, con lo stesso nome che ha nei Rendiconti (28/12/2026). Le regole del
  // database danno la scheda solo a chi può vedere i clienti: per gli altri la colonna resta vuota.
  const schede = await perChiave<{ id: string; first_name?: string | null; last_name?: string | null; business_name?: string | null }>(
    "profiles", "id, first_name, last_name, business_name",
    [...commesse.values()].map((o) => o.customer_id ?? ""), signal);
  for (const r of righe) {
    const commessa = commesse.get(r.order_id as string);
    const scheda = commessa?.customer_id ? schede.get(commessa.customer_id) : undefined;
    r.order = (commessa ? { ...commessa,
      cliente_scheda: scheda?.business_name?.trim() || [scheda?.first_name, scheda?.last_name].map((v) => v?.trim()).filter(Boolean).join(" ") || null,
      committente: nomeCommittente(commessa, scheda),
    } : null) as RapportinoCompleto["order"];
    r.operaio = (r.user_id ? autori.get(r.user_id) ?? null : null) as RapportinoCompleto["operaio"];
    const compilatore = autori.get(r.ufficio_created_by || r.user_id || "");
    r.compilatore = [compilatore?.first_name,compilatore?.last_name].filter(Boolean).join(" ");
    const chi = r.approvato_da ? autori.get(r.approvato_da) : undefined;
    r.approvatore = [chi?.first_name, chi?.last_name].map((v) => v?.trim()).filter(Boolean).join(" ") || null;
    r.da_ricontrollare = daRivedere.get(r.id) ?? null;
    r.dipendente = (r.ufficio_employee_id ? dipendenti.get(r.ufficio_employee_id) ?? null : null) as RapportinoCompleto["dipendente"];
  }
  if (costiLetti) {
    const costi = new Map(costiLetti.map((c) => [c.id, c.costo_manodopera]));
    for (const r of righe) r.costo_manodopera = costi.get(r.id) ?? null;
  }
  // Come prima: un rapportino di una commessa che non si vede, o nel cestino, non si elenca.
  return righe.filter((r) => r.order && !r.order.deleted_at);
}

export function useRapportiniMese(companyId: string | null | undefined, periodo: string | IntervalloRapportini | null, conCosti: boolean) {
  return useQuery({
    queryKey: ["commesse-rapportini", companyId, periodo, conCosti],
    enabled: !!companyId && periodo !== null,
    staleTime: 30_000,
    retry: false,
    queryFn: ({ signal }) => withAbortableClientTimeout(requestSignal => leggiRapportiniMese(companyId!, periodo!, conCosti, requestSignal), "Caricamento rapportini", 20_000, signal),
  });
}

/** Un rapportino solo, di qualunque giorno: gli arretrati si aprono senza leggere il loro mese. `null`: non c'è più, o non si vede. */
export function useRapportino(companyId: string | null | undefined, id: string | null | undefined, conCosti: boolean) {
  return useQuery({
    queryKey: ["commesse-rapportini", companyId, "uno", id, conCosti],
    enabled: !!companyId && !!id,
    staleTime: 30_000,
    retry: 1, // con poca linea il primo giro può scadere: si riprova da soli, prima di dire che non si apre
    queryFn: async ({ signal }) => (await withAbortableClientTimeout(s => leggiRapportiniMese(companyId!, {}, conCosti, s, id!), "Caricamento rapportino", 20_000, signal))[0] ?? null,
  });
}

/** phase_id → nome, per i rapportini vecchi che hanno solo l'id della fase. */
export function useNomiFasiCommessa(orderId: string | null | undefined) {
  return useQuery({
    queryKey: ["commesse-rapportini-fasi", orderId],
    enabled: !!orderId,
    staleTime: 60_000,
    queryFn: async (): Promise<ReadonlyMap<string, string>> => {
      const { data, error } = await db.from("order_work_phases").select("id, name").eq("order_id", orderId);
      if (error) throw error;
      return new Map(((data ?? []) as { id: string; name: string | null }[]).map((f) => [f.id, f.name ?? ""] as const));
    },
  });
}

/**
 * Le lavorazioni (sottofasi) della commessa: nome, unità e quantità a contratto, per id.
 * Servono a leggere un rapportino: dentro `fasi_lavorate` ci sono solo gli id, e senza queste tre cose
 * «6» non vuol dire niente — col contratto accanto diventa «6 di 26 cad», come sul verbale SAL.
 * Il nome sta su `order_work_subphases`; la quantità a contratto può stare lì (`quantita_contratto`)
 * oppure nelle voci del computo, e allora la dà `campo_quantita_sottofasi` — la stessa che usa l'app
 * di cantiere, così le due schermate dicono lo stesso numero. Dove non c'è, resta il nome.
 */
export function useNomiVociCommessa(orderId: string | null | undefined) {
  return useQuery({
    queryKey: ["commesse-rapportini-voci", orderId],
    enabled: !!orderId,
    staleTime: 60_000,
    queryFn: async (): Promise<ReadonlyMap<string, SottofaseNota>> => {
      // `order_work_subphases` non ha `order_id`: si passa dalle fasi. Colonne esplicite, mai `*`.
      const fasi = await db.from("order_work_phases").select("id").eq("order_id", orderId);
      if (fasi.error) throw fasi.error;
      const ids = ((fasi.data ?? []) as { id: string }[]).map((f) => f.id);
      if (!ids.length) return new Map();
      const [sotto, dalComputo] = await Promise.all([
        db.from("order_work_subphases").select("id, name, position, quantita_contratto, unita_contratto").in("phase_id", ids),
        db.rpc("campo_quantita_sottofasi", { p_order_id: orderId }),
      ]);
      if (sotto.error) throw sotto.error;
      type Riga = { id: string; name: string | null; position: number | null; quantita_contratto: number | null; unita_contratto: string | null };
      type Qta = { subphase_id: string; quantita: number | null; unita: string | null };
      const q = new Map(((dalComputo.error ? [] : dalComputo.data ?? []) as Qta[]).map((r) => [r.subphase_id, r] as const));
      return new Map(((sotto.data ?? []) as Riga[]).map((v) => [v.id, {
        nome: v.name ?? "",
        unita: v.unita_contratto ?? q.get(v.id)?.unita ?? null,
        quantita: v.quantita_contratto ?? q.get(v.id)?.quantita ?? null,
        position: v.position,
      }] as const));
    },
  });
}

/**
 * Quanto prevede il computo di ogni materiale della commessa, per la chiave condivisa col PDF.
 *
 * Serve a scrivere «20 di 300 sacchi» invece di «20 sacchi» nella scheda d'ufficio: senza il previsto
 * accanto, il numero dichiarato dal cantiere non si confronta con niente. La riga si registra sotto
 * tutte le chiavi con cui il rapportino può averla citata — id della voce, articolo di magazzino,
 * nome — perché il materiale libero scritto a mano porta solo il nome.
 *
 * Colonne esplicite, nessun prezzo: qui si misurano quantità, non soldi.
 */
export function usePrevistoMateriali(orderId: string | null | undefined) {
  return useQuery({
    queryKey: ["commesse-rapportini-materiali-previsti", orderId],
    enabled: !!orderId,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<ReadonlyMap<string, MaterialeNota>> => {
      const { data, error } = await db.from("order_items")
        .select("id, name, quantity, unita_misura, stock_item_id").eq("order_id", orderId);
      if (error) throw error;
      const previsti = new Map<string, MaterialeNota>();
      for (const r of (data ?? []) as { id: string; name: string | null; quantity: number | null; unita_misura: string | null; stock_item_id: string | null }[]) {
        const nota: MaterialeNota = { nome: r.name ?? "", quantita: r.quantity == null ? null : Number(r.quantity), unita: r.unita_misura };
        for (const k of [`voce:${r.id}`, r.stock_item_id ? `magazzino:${r.stock_item_id}` : "", r.name ? `nome:${r.name.toLowerCase()}` : ""]) {
          if (k && !previsti.has(k)) previsti.set(k, nota);
        }
      }
      return previsti;
    },
  });
}
