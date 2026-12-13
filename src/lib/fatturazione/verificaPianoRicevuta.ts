import { nonSiPaga } from "./noteDiCredito.ts";

interface Documento {
  tipo_documento?: unknown;
  totale_documento?: unknown;
  ritenuta_importo?: unknown;
  trattenuta_garanzia?: unknown;
  riepilogo_iva?: unknown;
  piano_pagamento?: unknown;
}
function centesimi(x: unknown) {
  if (typeof x !== "number" && typeof x !== "string") return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(x).trim());
  if (!m) return null;
  const n = Number(m[2] + (m[3] ?? "").padEnd(2,"0"));
  return Number.isSafeInteger(n) ? (m[1] ? -n : n) : null;
}

// Il netto salvato può essere la stessa somma delle rate. Non è un riscontro
// indipendente. La differenza qui calcolata non è un residuo da pagare.
export function verificaPianoRicevuta(f: Documento | null | undefined) {
  if (!f || nonSiPaga(String(f.tipo_documento ?? ""))) return null;
  const totale = centesimi(f.totale_documento);
  if (totale == null) return { motivo: "totale" } as const;
  if (totale < 0) return { motivo:"negativo" } as const;
  if (f.piano_pagamento == null) return null;
  if (!Array.isArray(f.piano_pagamento)) return { motivo: "incompleto" } as const;
  if (!f.piano_pagamento.length) return null;
  let piano = 0;
  for (const rata of f.piano_pagamento) {
    const n = centesimi(rata?.importo);
    if (n == null || n < 0 || !Number.isSafeInteger(piano+n)) return { motivo:"incompleto" } as const;
    piano += n;
  }
  const rit = centesimi(f.ritenuta_importo ?? 0);
  const gar = centesimi(f.trattenuta_garanzia ?? 0);
  if (rit == null || gar == null || rit < 0 || gar < 0) return { motivo:"incompleto" } as const;
  let atteso = totale - rit - gar;
  if (Array.isArray(f.riepilogo_iva)) {
    for (const r of f.riepilogo_iva) {
      if (r?.esigibilita !== "S") continue;
      const imposta = centesimi(r.imposta);
      if (imposta == null) return { motivo:"incompleto" } as const;
      atteso -= imposta;
    }
  }
  const delta = atteso - piano;
  if (piano === 0 && atteso > 0) return { motivo:"zero", delta } as const;
  if (delta !== 0) return { motivo:"differenza", delta } as const;
  return null;
}
