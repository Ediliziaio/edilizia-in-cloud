import type { StatoPianta } from '../../../../shared/planimetrie/modello';
import { campioneSuperficieFinitura, intervalliFacciaFinitura, misuraSuperficiFiniture, puntoSuFacciaFinitura } from '../../../../shared/planimetrie/superficiFiniture';
import { primitiveInterventiEdilizi, type InterventoEdilizio } from '../../../../shared/planimetrie/interventiEdilizi';

/** Stessa geometria canonica usata da computo, PDF e scena, trasformata una volta in SVG. */
export function OpereSuPianta({ stato, interventi = [] }: { stato: StatoPianta; interventi?: InterventoEdilizio[] }) {
  const superfici = stato.superficiFiniture ?? [];
  const misure = misuraSuperficiFiniture(superfici, stato);
  return <g pointerEvents="none" data-opere="superfici-interventi">
    {superfici.map((s, i) => s.tipo === 'parete' ? (() => {
      const muro = stato.muri.find(m => m.id === s.muroId);
      if (!muro || !misure[i]?.superficieNettaMq) return null;
      return intervalliFacciaFinitura(misure[i].regioni).map(([da,aCm],j)=>{const a=puntoSuFacciaFinitura(muro,s.faccia,da),b=puntoSuFacciaFinitura(muro,s.faccia,aCm);
      return <line key={`${s.id}:${j}`} x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} stroke={s.colore ?? campioneSuperficieFinitura(s)?.colore ?? '#a7784d'} strokeWidth={3} vectorEffect="non-scaling-stroke"><title>{s.nome}</title></line>;});
    })() : misure[i]?.regioni.map((r, j) => <polygon key={`${s.id}:${j}`} points={r.map(p => `${p.x},${-p.y}`).join(' ')} fill={s.colore ?? '#c5b59d'} fillOpacity={s.tipo === 'soffitto' ? .06 : .22} stroke={s.colore ?? '#a7784d'} strokeWidth={1} vectorEffect="non-scaling-stroke" strokeDasharray={s.tipo === 'soffitto' ? '4 3' : undefined}><title>{s.nome}</title></polygon>))}
    {primitiveInterventiEdilizi(interventi, stato).map((p, i) => <g key={`${p.interventoId}:${i}`} stroke="#bc5c13" fill="#bc5c13" fillOpacity={.13} strokeWidth={2} vectorEffect="non-scaling-stroke">
      <title>{p.etichetta} · {p.fonte}</title>
      {p.tipo === 'area' ? <polygon points={p.punti.map(q => `${q.x},${-q.y}`).join(' ')} /> : p.tipo === 'percorso' ? <polyline fill="none" strokeDasharray="6 3" points={p.punti.map(q => `${q.x},${-q.y}`).join(' ')} /> : p.punti.map((q, j) => <circle key={j} cx={q.x} cy={-q.y} r={5} />)}
    </g>)}
  </g>;
}
