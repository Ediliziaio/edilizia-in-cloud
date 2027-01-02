import type { VoceArchivio } from "./archivio";

export function tempoCorso(lezioni: VoceArchivio[]) {
  const totale = lezioni.reduce((s, g) => s + (g.durata ?? g.lettura ?? 0), 0);
  if (!totale) return "";
  const m = Math.ceil(totale / 60);
  return " · circa " + (m >= 60 ? Math.floor(m/60) + " h " : "") + (m%60 ? m%60 + " min" : "");
}
