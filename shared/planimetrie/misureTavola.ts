// Valori già normalizzati dal lettore oppure scritte complete, con unità esplicita.
// Le coordinate normalizzate dell’immagine non passano da queste conversioni.
const decimale = (s: string) => Number(s.replace(",", "."));

export function lunghezzaInMetri(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase().replace(/^(?:h|l)\s*[.=]?\s*(?=\d)/i, "").replace(/[′‘’]/g, "'").replace(/[″“”]/g, '"');
  const metrica = /^(\d+(?:[.,]\d+)?)\s*(m|ml|cm|mm)?$/i.exec(t);
  if (metrica) return decimale(metrica[1]) / (metrica[2] === "cm" ? 100 : metrica[2] === "mm" ? 1000 : 1);
  const piedi = /^(\d+(?:[.,]\d+)?)\s*(?:'|ft|feet)\s*(?:-\s*)?/.exec(t);
  const resto = piedi ? t.slice(piedi[0].length) : t;
  if (piedi && !resto) return /-\s*$/.test(t) ? null : decimale(piedi[1]) * 0.3048;
  const pollici = /^(?:(\d+(?:[.,]\d+)?)\s*)?(?:(\d+)\s*\/\s*(\d+))?\s*(?:"|in|inches)$/.exec(resto);
  if (!pollici || (!pollici[1] && !pollici[2])) return null;
  if (pollici[2] && (+pollici[3] === 0 || +pollici[2] >= +pollici[3])) return null;
  const n = decimale(pollici[1] ?? "0") + (pollici[2] ? +pollici[2] / +pollici[3] : 0);
  if (piedi && (n >= 12 || !Number.isInteger(decimale(piedi[1])))) return null;
  return (piedi ? decimale(piedi[1]) * 0.3048 : 0) + n * 0.0254;
}

export function superficieInMq(v: unknown, richiedeUnita = false): number | null {
  if (typeof v === "number") return !richiedeUnita && Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/^s\s*=\s*/i, "").replace(/^(mq|m²|m2|sf|sq\.?\s*ft\.?|ft²|ft2)\s+(\d+(?:[.,]\d+)?)$/i, "$2 $1");
  const letta = /^(\d+(?:[.,]\d+)?)\s*(mq|m²|m2|sf|sq\.?\s*ft\.?|ft²|ft2)?$/i.exec(t);
  if (!letta || (richiedeUnita && !letta[2])) return null;
  return decimale(letta[1]) * (/^(sf|sq|ft)/i.test(letta[2] ?? "") ? 0.09290304 : 1);
}
