/**
 * Quello che sta attorno al rapportino nel suo PDF: fasi, sottofasi, materiali del computo, timbrature, viaggi e chi l'ha
 * inserito. Un file solo (22/12/2026) per la funzione, che legge col service role, e per l'anteprima dei Modelli PDF,
 * che legge col token di chi guarda: ognuno vede solo quello che le regole gli danno, e l'anteprima non diverge dal PDF.
 *
 * `admin` legge i dati della commessa, `caller` le timbrature (sempre con le regole di chi chiede). Mai costi o prezzi.
 */
import { dayBounds, rows, text, type PdfContext, type RecordData } from "./model.ts";

// deno-lint-ignore no-explicit-any
type Db = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function datiDelRapportino(
  admin: Db, caller: Db, rap: RecordData,
): Promise<Required<Pick<PdfContext, "phases" | "punches" | "subphases" | "materiali" | "viaggi">> & { warnings: string[] }> {
  const warnings: string[] = [];
  let phases: RecordData[] = [];
  // Inserito dall'ufficio: nel documento si legge chi l'ha fatto davvero.
  if (rap.ufficio_created_by) {
    const { data: chi } = await admin.from("profiles").select("first_name, last_name").eq("id", rap.ufficio_created_by).maybeSingle();
    const nome = [chi?.first_name, chi?.last_name].filter(Boolean).join(" ").trim();
    if (nome) (rap as Record<string, unknown>).inserito_da = nome;
  }
  const phaseIds = rows(rap.fasi_lavorate).map(p => text(p.phase_id)).filter(Boolean);
  if (phaseIds.length && rap.order_id) {
    const { data, error } = await admin.from("order_work_phases").select("id, name").eq("order_id", rap.order_id).in("id", phaseIds);
    if (error) warnings.push("Nomi delle lavorazioni non disponibili: sono riportati i riferimenti registrati.");
    else phases = data ?? [];
  }
  // Sottofasi: nome e unità (dalle voci della sottofase) di quelle che il rapportino tocca.
  const subphases = new Map<string, { nome: string; unita: string | null; position: number | null; quantita: number | null }>();
  // Solo le fasi già verificate su questa commessa (`phases`), mai gli id scritti nel rapportino.
  const fasiVerificate = phases.map(p => text(p.id)).filter(Boolean);
  if (fasiVerificate.length && rows(rap.fasi_lavorate).some(p => p.sottofasi_fatte || p.sottofasi_avanzate || p.sottofasi_lavorate)) {
    // `quantita_contratto` serve a scrivere «6 di 26 cad» invece di «6 cad»: senza, il numero del
    // rapportino non si confronta con niente, e il PDF dice meno di quello che si legge a schermo.
    const { data: sotto, error } = await admin.from("order_work_subphases").select("id, name, position, quantita_contratto, unita_contratto").in("phase_id", fasiVerificate);
    if (error) warnings.push("Nomi delle sottofasi non disponibili.");
    const elenco = (sotto ?? []) as { id: string; name: string; position: number | null; quantita_contratto: number | null; unita_contratto: string | null }[];
    const ids = elenco.map(s => s.id);
    const { data: voci } = ids.length ? await admin.from("order_work_phase_voci").select("subphase_id, unita").in("subphase_id", ids) : { data: [] };
    const unita = new Map(((voci ?? []) as { subphase_id: string; unita: string | null }[]).filter(v => v.unita).map(v => [v.subphase_id, v.unita as string]));
    for (const s of elenco) subphases.set(s.id, {
      nome: s.name, unita: unita.get(s.id) ?? s.unita_contratto ?? null, position: s.position,
      quantita: s.quantita_contratto == null ? null : Number(s.quantita_contratto),
    });
  }
  // Il previsto del computo per ogni materiale citato: serve a scrivere «20 di 300 sacchi».
  // Si chiedono solo le righe materiale della commessa, con colonne esplicite e nessun prezzo.
  const materiali = new Map<string, { nome: string; quantita: number | null; unita: string | null }>();
  if (rap.order_id && rows(rap.materiali_usati).length) {
    const { data: righe, error } = await admin.from("order_items")
      .select("id, name, quantity, unita_misura, stock_item_id").eq("order_id", rap.order_id);
    if (error) warnings.push("Quantità previste dei materiali non disponibili: restano quelle dichiarate.");
    for (const r of (righe ?? []) as { id: string; name: string | null; quantity: number | null; unita_misura: string | null; stock_item_id: string | null }[]) {
      const nota = { nome: r.name ?? "", quantita: r.quantity == null ? null : Number(r.quantity), unita: r.unita_misura };
      // La riga si ritrova per id, per articolo di magazzino e per nome: il rapportino può averla
      // citata in uno qualunque dei tre modi (vedi chiaveMateriale).
      for (const k of [`voce:${r.id}`, r.stock_item_id ? `magazzino:${r.stock_item_id}` : "", r.name ? `nome:${r.name.toLowerCase()}` : ""]) {
        if (k && !materiali.has(k)) materiali.set(k, nota);
      }
    }
  }
  let punches: RecordData[] = [];
  const bounds = dayBounds(text(rap.data_lavoro));
  if (bounds && rap.user_id && rap.order_id) {
    // Read events under caller RLS. This adds no new privilege for time records.
    const { data, error } = await caller.from("campo_timbrature").select("tipo, timestamp_evento")
      .eq("company_id", rap.company_id).eq("user_id", rap.user_id).eq("order_id", rap.order_id)
      .gte("timestamp_evento", bounds.start).lt("timestamp_evento", bounds.end)
      .order("timestamp_evento", { ascending: true });
    if (error) warnings.push("Timbrature non disponibili in questa edizione: le ore restano dichiarate.");
    else punches = data ?? [];
  }
  // Il viaggio del rapportino del trasporto (24/11/2026): luoghi, mezzo, DDT, km e ore. Niente prezzi.
  const { data: viaggi, error: viaggiError } = await admin.from("rapportino_voci_libere")
    .select("viaggio").eq("rapportino_id", rap.id).not("viaggio", "is", null).order("created_at", { ascending: true });
  if (viaggiError) warnings.push("Dati del viaggio non disponibili in questa edizione.");
  return { phases, punches, subphases, materiali, viaggi: viaggi ?? [], warnings };
}
