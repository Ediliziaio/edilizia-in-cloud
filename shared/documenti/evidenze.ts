/** Indicazioni del lettore sul punto da verificare: non certificano la lettura. */
export interface EvidenzaDocumento {
  campo: string;
  pagina: number;
  testo: string;
  /** Coordinate relative 0..1, origine in alto a sinistra: x, y, larghezza, altezza. */
  riquadro?: [number, number, number, number];
}

const CAMPO = /^[a-z][a-z0-9_]*(?:\.(?:[a-z][a-z0-9_]*|\d+))*$/;

/** Non accetta flag di verifica dal modello, pagine impossibili o riquadri fuori foglio. */
export function normalizzaEvidenze(raw: unknown, maxPagine = 1000): EvidenzaDocumento[] {
  if (!Array.isArray(raw)) return [];
  const viste = new Set<string>();
  const result: EvidenzaDocumento[] = [];
  for (const v of raw.slice(0, 500)) {
    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
    const e = v as Record<string, unknown>;
    const campo = typeof e.campo === "string" ? e.campo.trim() : "";
    const pagina = e.pagina;
    const testo = typeof e.testo === "string" ? e.testo.trim().slice(0, 800) : "";
    if (!campo || campo.length > 160 || !CAMPO.test(campo) || !Number.isInteger(pagina)
      || (pagina as number) < 1 || (pagina as number) > maxPagine || !testo) continue;
    const key = `${campo}|${pagina}|${testo}`;
    if (viste.has(key)) continue;
    viste.add(key);
    const box = e.riquadro;
    const valido = Array.isArray(box) && box.length === 4 && box.every(n => typeof n === "number" && Number.isFinite(n))
      && box[0] >= 0 && box[1] >= 0 && box[2] > 0 && box[3] > 0 && box[0] + box[2] <= 1 && box[1] + box[3] <= 1;
    result.push({ campo, pagina: pagina as number, testo, ...(valido ? { riquadro: [...box] as EvidenzaDocumento["riquadro"] } : {}) });
  }
  return result;
}

/** Prima il campo esatto, poi la citazione dell'intera riga a cui appartiene. */
export function evidenzaPerCampo(evidenze: readonly EvidenzaDocumento[], campo: string): EvidenzaDocumento | undefined {
  return evidenze.find(e => e.campo === campo)
    ?? evidenze.find(e => campo.startsWith(e.campo + "."))
    ?? (/^righe_merce\.\d+\./.test(campo) ? evidenze.find(e => e.campo.startsWith(campo.split(".").slice(0, 2).join(".") + ".")) : undefined);
}
