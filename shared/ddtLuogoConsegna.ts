export interface LuogoConsegnaDDT {
  address?: string | null;
  city?: string | null;
  postal_code?: string | null;
  province?: string | null;
  riferimento?: string | null;
}

function testo(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return null;
}

/**
 * Il luogo di consegna salvato sul DDT (`ddt_indirizzo_consegna`) come lo stampano il PDF, l'anteprima e l'allegato dell'email.
 *
 * Il «Luogo di destinazione» scritto a mano nell'editor sta in `free_text`, e l'editor lo mostra al posto dei
 * campi divisi: il PDF fa lo stesso. Prima lo ignorava e stampava il luogo di prima, o nessun luogo.
 */
export function luogoConsegnaDDT(ic: unknown): LuogoConsegnaDDT | null {
  if (typeof ic === "string") return ic.trim() ? { address: ic.trim() } : null;
  if (!ic || typeof ic !== "object") return null;
  const r = ic as Record<string, unknown>;
  const riferimento = testo(r.riferimento) ?? testo(r.descrizione);
  const libero = testo(r.free_text)?.trim();
  if (libero) return { address: libero, city: null, postal_code: null, province: null, riferimento };
  return {
    address: testo(r.address) ?? testo(r.indirizzo) ?? testo(r.via),
    city: testo(r.city) ?? testo(r.citta) ?? testo(r.comune),
    postal_code: testo(r.postal_code) ?? testo(r.cap),
    province: testo(r.province) ?? testo(r.provincia),
    riferimento,
  };
}

/** Lo stesso luogo su una riga: «Via Roma 1, 20121 Milano (MI)». Vuoto se non c'è. */
export function luogoConsegnaInRiga(ic: unknown): string {
  const l = luogoConsegnaDDT(ic);
  if (!l) return "";
  const provincia = l.province?.trim();
  const comune = [l.postal_code?.trim(), l.city?.trim(), provincia && `(${provincia})`].filter(Boolean).join(" ");
  return [l.address?.trim(), comune].filter(Boolean).join(", ") || l.riferimento?.trim() || "";
}
