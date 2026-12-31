import { metriInLinea } from "../../../../shared/mappa-operativa/calcoli";
import type { VoceMappa } from "./dati";

const normalizza = (testo: string) => testo.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();

export function cercaTappe(voci: VoceMappa[], testo: string, origine: string, km: number) {
  const parole = normalizza(testo.trim()).split(/\s+/).filter(Boolean);
  const centro = km ? voci.find(v => v.id === origine && !v.escluso)?.punto : null;
  if (!parole.length && !centro) return voci;
  return voci.filter(v => {
    if (centro && (v.escluso || !v.punto || metriInLinea(centro, v.punto) > km * 1000)) return false;
    if (!parole.length) return true;
    const indice = normalizza([v.titolo, v.cliente, v.indirizzo,
      ...v.attivita.flatMap(a => [a.nome, ...a.risorse.map(r => r.nome)])].join(" "));
    return parole.every(p => indice.includes(p));
  });
}
