import { numeroDocumento } from "../../shared/documenti/numeri.ts";

export interface AnnotazioneCampo {
  percorso: string;
  atteso: string | number | boolean | null | Array<{ quantita: number; unita_misura: string }>;
  confronto: "esatto" | "numero" | "unita" | "testo" | "coppie";
  critico?: boolean;
}
export interface EsitoCampo { percorso: string; corretto: boolean; critico: boolean }

/** I codici non perdono punteggiatura; le unità conservano la dimensione fisica. */
export function unitaConfrontabile(v: string): string {
  const s = v.normalize("NFKC").trim().toLowerCase().replace(/\^/g, "");
  const alias: Record<string, string> = {
    m: "ml", mt: "ml", metri: "ml", m2: "mq", m3: "mc",
    pz: "pz", nr: "pz", "nr.": "pz", pezzi: "pz", pcs: "pz",
    pallet: "pal", pallets: "pal", bancale: "pal", bancali: "pal",
  };
  return Object.hasOwn(alias, s) ? alias[s] : s;
}

function valore(d: unknown, percorso: string): unknown {
  const parti = percorso.split(".");
  if (!parti.length || parti.some(p => !p || ["__proto__", "prototype", "constructor"].includes(p))) throw new Error("Percorso annotazione non valido");
  return parti.reduce<unknown>((o, k) => o && typeof o === "object" && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined, d);
}

/** Solo annotazioni esplicite: un confronto fra due modelli non è ground truth. */
export function valutaCampi(dati: unknown, annotazioni: AnnotazioneCampo[]): EsitoCampo[] {
  const visti = new Set<string>();
  return annotazioni.map(a => {
    if (visti.has(a.percorso)) throw new Error("Annotazione duplicata");
    visti.add(a.percorso);
    const coppie = a.confronto === "coppie";
    if (!["esatto", "numero", "unita", "testo", "coppie"].includes(a.confronto)
      || !coppie && a.atteso !== null && !["string", "number", "boolean"].includes(typeof a.atteso)
      || coppie && (!Array.isArray(a.atteso) || !a.atteso.length || a.atteso.some(p => !p || !Number.isFinite(p.quantita) || typeof p.unita_misura !== "string" || !p.unita_misura.trim()))
      || typeof a.atteso === "number" && !Number.isFinite(a.atteso)) throw new Error("Annotazione non valida");
    const letto = valore(dati, a.percorso);
    let corretto = letto === a.atteso;
    if (coppie && Array.isArray(a.atteso)) {
      const r = letto && typeof letto === "object" && !Array.isArray(letto) ? letto as Record<string, unknown> : {};
      const alternative = Array.isArray(r.quantita_alternative) ? r.quantita_alternative : [];
      const presenti = [r, ...alternative].flatMap(v => v && typeof v === "object" && !Array.isArray(v)
        && numeroDocumento(v.quantita) !== null && typeof v.unita_misura === "string"
        ? [`${numeroDocumento(v.quantita)}|${unitaConfrontabile(v.unita_misura)}`] : []);
      const attese = a.atteso.map(v => `${v.quantita}|${unitaConfrontabile(v.unita_misura)}`);
      corretto = new Set(presenti).size === new Set(attese).size && attese.every(p => presenti.includes(p));
    }
    if (letto !== undefined && letto !== null && a.atteso !== null) {
      if (a.confronto === "numero") {
        const x = numeroDocumento(letto), y = numeroDocumento(a.atteso);
        corretto = x !== null && y !== null && x === y;
      } else if (typeof letto === "string" && typeof a.atteso === "string") {
        if (a.confronto === "unita") corretto = unitaConfrontabile(letto) === unitaConfrontabile(a.atteso);
        if (a.confronto === "testo") corretto = letto.normalize("NFKC").trim().replace(/\s+/g, " ") === a.atteso.normalize("NFKC").trim().replace(/\s+/g, " ");
      }
    }
    return { percorso: a.percorso, corretto, critico: a.critico === true };
  });
}

export function riepilogoCampi(esiti: EsitoCampo[]) {
  const misura = (righe: EsitoCampo[]) => ({ annotati: righe.length, corretti: righe.filter(r => r.corretto).length,
    accuratezza: righe.length ? righe.filter(r => r.corretto).length / righe.length : null });
  return { tutti: misura(esiti), critici: misura(esiti.filter(r => r.critico)),
    perCampo: Object.fromEntries([...new Set(esiti.map(r => r.percorso))].map(p => [p, misura(esiti.filter(r => r.percorso === p))])) };
}

export function riepilogoCosti(costi: Array<number | null>) {
  const noti = costi.filter((c): c is number => typeof c === "number" && Number.isFinite(c) && c >= 0);
  return { tentativi: costi.length, ricevute: noti.length, costiIgnoti: costi.length - noti.length,
    costoNotoUsd: noti.reduce((s, c) => s + c, 0),
    mediaPerRicevutaUsd: noti.length ? noti.reduce((s, c) => s + c, 0) / noti.length : null,
    costoCompletoNoto: costi.length > 0 && noti.length === costi.length };
}

/** Nessun altro invio dopo un timeout/costo ignoto; la riserva è prudenziale, non tariffa garantita. */
export function puoInviare(costi: Array<number | null>, limiteChiamate: number, budgetUsd: number, riservaUsd: number): boolean {
  const r = riepilogoCosti(costi);
  return Number.isSafeInteger(limiteChiamate) && limiteChiamate > 0
    && Number.isFinite(budgetUsd) && Number.isFinite(riservaUsd) && budgetUsd > 0 && riservaUsd > 0
    && r.costiIgnoti === 0 && r.tentativi < limiteChiamate && r.costoNotoUsd + riservaUsd <= budgetUsd;
}
