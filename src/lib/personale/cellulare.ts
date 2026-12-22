/** Il cellulare che serve per mandare il link dell'app su WhatsApp: italiano com'è scritto in rubrica, estero col prefisso. */
const cifre = (v?: string | null) => (v ?? "").replace(/\D/g, "");

export function cellulareValido(v: string): boolean {
  const testo = v.trim();
  if (!/^\+?[\d ()./-]+$/.test(testo)) return false;
  const c = cifre(testo);
  const n = testo.startsWith("+") || c.startsWith("00") || /^393\d{8,9}$/.test(c) ? c.replace(/^00/, "") : `39${c}`;
  return n.startsWith("39") ? /^393\d{8,9}$/.test(n) : /^[1-9]\d{9,14}$/.test(n);
}

/** Lo stesso numero scritto in due modi («+39 333…», «333…»). */
export const stessoCellulare = (a?: string | null, b?: string | null) => cifre(a).length >= 9 && cifre(a).slice(-9) === cifre(b).slice(-9);
