/** Solo testo commerciale. Nessuna nota interna o costo di acquisto. */
export function testoListino(nome?: string | null, descrizione?: string | null) {
  const titolo = nome?.trim() ?? "";
  const testo = descrizione?.trim() ?? "";
  if (!titolo || testo.toLowerCase().startsWith(titolo.toLowerCase())) return testo;
  return testo ? titolo + " — " + testo : titolo;
}

export function unitaFv(unita?: string | null) {
  const u = unita?.trim().toLowerCase();
  return ["m","ml","mt","metri","metro"].includes(u ?? "") ? "m" : u || "pz";
}

export function tariffaOrariaFv(t: {unita: string; unita_fatturazione?: string | null; attiva?: boolean | null}) {
  return t.attiva !== false && ["ora","ore","h"].includes((t.unita_fatturazione || t.unita || "").trim().toLowerCase());
}

export function posaDaListino(t: {
  unita:string; unita_fatturazione?:string|null; nome:string; descrizione:string|null;
  prezzo_vendita:number; prezzo_costo:number;
}) {
  const unita=unitaFv(t.unita_fatturazione || t.unita);
  return {
    tipo:"altro", descrizione:testoListino(t.nome,t.descrizione),
    quantita:1, prezzo_netto:Number(t.prezzo_costo), prezzo_vendita:Number(t.prezzo_vendita),
    note_operative:"Unità di misura: "+unita
  };
}

export function descrizioneClienteFv(famiglia: unknown, ...alternative: unknown[]) {
  const f = famiglia as {custom_field_values?: {fv_descrizione_pdf?: unknown}, descrizione?: unknown} | null;
  for (const testo of [f?.custom_field_values?.fv_descrizione_pdf, ...alternative, f?.descrizione]) {
    if (typeof testo === "string" && testo.trim()) return testo.trim();
  }
  return null;
}

// Carica solo le famiglie collegate agli articoli della stessa azienda.
// deno-lint-ignore no-explicit-any
export async function conDescrizioniFv(db: any, azienda: string, articoli: Record<string, unknown>[]) {
  const ids = [...new Set(articoli.map(a => a.listino_family_id).filter((id): id is string => typeof id === "string" && !!id))];
  if (!ids.length) return articoli;
  const {data, error} = await db.from("article_families")
    .select("id,descrizione,custom_field_values").eq("company_id", azienda).in("id", ids);
  if (error) throw error;
  const famiglie = new Map((data ?? []).map((f: {id:string}) => [f.id, f] as const));
  return articoli.map(a => {
    const f = famiglie.get(a.listino_family_id);
    const testo = descrizioneClienteFv(f);
    return testo ? {...a, descrizione_estesa: testo} : a;
  });
}

/** In tabella il nome resta in evidenza anche quando la riga è stata salvata come "nome — testo". */
export function voceExtraKitFv(
  riga: Record<string, unknown>, articolo: Record<string, unknown> | undefined,
  immagini: ReadonlyMap<string, string>,
) {
  const testo = (v: unknown) => typeof v === "string" ? v.trim() : "";
  const [nome, ...parti] = testo(riga.descrizione).split(" — ");
  const dettaglio = testo(articolo?.descrizione_estesa) || testo(articolo?.descrizione_lunga) || parti.join(" — ");
  const url = testo(articolo?.immagine_url) || testo(articolo?.image_url) || testo(articolo?.foto_url);
  return {
    descrizione: "Extra · " + (nome || testo(articolo?.descrizione) || "Prodotto"),
    dettaglio: dettaglio && dettaglio !== nome ? dettaglio : undefined,
    foto: url ? immagini.get(url) ?? url : null,
    quantita: Number(riga.quantita),
    unita: unitaFv(testo(riga.unita_misura)),
  };
}
