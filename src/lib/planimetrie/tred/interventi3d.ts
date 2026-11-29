import { primitiveInterventiEdilizi, type InterventoEdilizio } from '../../../../shared/planimetrie/interventiEdilizi';
import type { StatoPianta } from '../../../../shared/planimetrie/modello';
import { CostruttoreMesh } from './costruttore';
import { triangola, v2 } from './geometria2d';
import type { Materiale3D, Mesh3D, V3 } from './tipi';

/** Sovrapposizione delle aree e reti di lavoro: nessun volume costruttivo dedotto. */
export function meshInterventiEdilizi(interventi: InterventoEdilizio[], stato: StatoPianta) {
  const mesh: Mesh3D[] = [], avvisi: string[] = [];
  const materiali: Record<string, Materiale3D> = {
    'opere:annotazione': { nome: 'Interventi — annotazioni di progetto', colore: '#c46b24', ruvidita: .9, opacita: .55 },
  };
  for (const [idx, p] of primitiveInterventiEdilizi(interventi, stato).entries()) {
    const quote = p.quoteCm?.length === p.punti.length && p.quoteCm.every(Number.isFinite) ? p.quoteCm : undefined;
    if (!quote && p.quotaCm === undefined) { avvisi.push(`${p.etichetta}: quota mancante, intervento visibile solo in pianta`); continue; }
    const c = new CostruttoreMesh();
    const punti: V3[] = p.punti.map((q, n) => [q.x / 100, (quote?.[n] ?? p.quotaCm!) / 100 + .003, -q.y / 100]);
    if (p.tipo === 'area') {
      const indici = triangola(p.punti.map(q => v2(q.x, -q.y)));
      for (const t of indici) c.poligono(t.map(n => punti[n]), [0, 1, 0]);
    } else if (p.tipo === 'percorso') c.tubo(punti, .003, 6);
    else for (const q of punti) c.tubo([[q[0] - .04, q[1], q[2]], [q[0] + .04, q[1], q[2]]], .003, 6);
    if (!c.vuoto()) mesh.push(c.mesh({ id: `intervento:${p.interventoId}:${idx}`, nome: p.etichetta, genere: 'elemento', materiale: 'opere:annotazione', riferimento: p.interventoId }));
  }
  if (mesh.length) avvisi.push('Le tracce arancioni degli interventi sono annotazioni: sezione dei tubi e spessori non sono dimensionati dal simbolo.');
  return { mesh, materiali, avvisi };
}
