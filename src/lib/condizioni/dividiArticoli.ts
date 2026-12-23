/**
 * «Dividi in articoli» (22/12/2026): un contratto importato sta tutto in una clausola, 27 articoli in un blocco
 * solo. Qui si taglia ai titoli degli articoli, senza toccare una parola: i pezzi, messi in fila, danno lo stesso
 * documento di prima (il titolo resta nel testo, e il PDF non lo ristampa: `titoloGiaNelTesto`).
 */
import { siStampaIlTitolo } from "../../../supabase/functions/_shared/condizioniArchivio";
import type { Clausola } from "@/lib/condizioni/archivio";

const ARTICOLO = /^art(?:icolo|\.)?\s*(?:n\.?\s*)?(?:\d+|[ivxl]+\b)/i;
const NUMERATO = /^\d{1,2}\s*[.)–-]\s*[A-ZÀ-Ý][A-ZÀ-Ý\s,’'()/-]{3,}$/;
const scritta = (n: Node): string => (n.textContent ?? "").replace(/\s+/g, " ").trim();
const livello = (n: Node): number => Number(/^H([1-6])$/.exec(n.nodeName)?.[1] ?? 0);
const html = (n: Node): string => {
  if (n.nodeType === 1) return (n as Element).outerHTML;
  const p = document.createElement("p"); p.append(n.cloneNode()); return p.innerHTML;
};

/** I pezzi della clausola, o null se non ci sono almeno due articoli da separare. */
export function dividiInArticoli(c: Clausola): Clausola[] | null {
  const nodi = [...new DOMParser().parseFromString(c.testo ?? "", "text/html").body.childNodes].filter((n) => n.nodeType === 1 || scritta(n));
  const eArticolo = (n: ChildNode) => n.nodeType === 1 && scritta(n).length <= 120 && (ARTICOLO.test(scritta(n)) || NUMERATO.test(scritta(n)));
  const articoli = nodi.filter(eArticolo);
  const titoli = articoli.length >= 2 ? articoli : nodi.filter((n) => livello(n) > 0 && livello(n) <= 3 && scritta(n));
  if (titoli.length < 2) return null;
  // I titoli dello stesso peso che non sono articoli («Clausole da approvare…») aprono un pezzo; i sottotitoli no.
  const peso = Math.min(...titoli.map((n) => livello(n) || 6));
  const primo = nodi.indexOf(titoli[0]);
  const apre = (n: ChildNode, i: number) => titoli.includes(n) || (i > primo && livello(n) > 0 && livello(n) <= peso && !!scritta(n));

  const comune = { clausola_id: null as string | null, ...(c.vessatoria ? { vessatoria: true } : {}) };
  const pezzi: Clausola[] = [];
  const premessa = nodi.slice(0, primo).map(html).join("");
  // Il titolo della clausola intera, se sul documento si stampa, resta in testa alla premessa.
  if (siStampaIlTitolo(c, 1)) pezzi.push({ ...comune, titolo: c.titolo, testo: premessa });
  else if (premessa) pezzi.push({ ...comune, titolo: scritta(nodi[0]).length <= 120 && nodi[0].nodeType === 1 ? scritta(nodi[0]) : "", testo: premessa });
  nodi.slice(primo).forEach((n, i) => {
    if (apre(n, primo + i)) pezzi.push({ ...comune, titolo: scritta(n), testo: html(n) });
    else pezzi[pezzi.length - 1].testo += html(n);
  });
  return pezzi;
}
