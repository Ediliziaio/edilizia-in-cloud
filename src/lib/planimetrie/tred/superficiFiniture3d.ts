import { areaPoligonoFinitura, campioneSuperficieFinitura, misuraSuperficiFiniture, puntoSuFacciaFinitura, type StratoFinitura, type SuperficieFinituraProgetto } from '../../../../shared/planimetrie/superficiFiniture';
import type { StatoPianta, Punto } from '../../../../shared/planimetrie/modello';
import { CostruttoreMesh } from './costruttore';
import { definizioneMateriale, materialeFinitura } from './materiali';
import type { Materiale3D, Mesh3D, PiantaPer3D, V3, Vista3D } from './tipi';

/** Le superfici conservano coordinate canoniche Y in su; il cambio di asse avviene solo qui. */
export function meshSuperficiFiniture(pianta: PiantaPer3D, vista: Vista3D, soffitto: boolean): { mesh: Mesh3D[]; materiali: Record<string,Materiale3D>; avvisi: string[] } {
  const superfici=(pianta.superficiFiniture??[]).filter(s=>soffitto||s.tipo!=='soffitto');
  const stato=statoSuperficiDa3D(pianta,vista);
  const misure=misuraSuperficiFiniture(superfici,stato),mesh:Mesh3D[]=[],materiali:Record<string,Materiale3D>={},avvisi:string[]=[];
  for(let k=0;k<superfici.length;k++) {
    const s=superfici[k],misura=misure[k];
    avvisi.push(...misura.avvisi.map(a=>`${s.nome}: ${a}`));
    const muro=s.tipo==='parete'?stato.muri.find(m=>m.id===s.muroId):undefined;
    if(s.tipo==='parete'&&!muro)continue;
    const campione=campioneSuperficieFinitura(s),categoria=s.tipo==='parete'?'pareti':s.tipo==='soffitto'?'soffitto':'pavimento';
    const base=materialeFinitura(campione?.id,categoria,materialeFinitura(campione?.id,'pavimento','muro'));
    const definizione=definizioneMateriale(base)??definizioneMateriale('muro')!;
    const strati:Pick<StratoFinitura,'id'|'nome'|'spessoreCm'|'colore'|'materiale'>[]=s.strati.length?s.strati:[{id:'vista',nome:'Finitura da definire',spessoreCm:undefined,colore:undefined,materiale:undefined}];
    let accumulato=0;
    strati.forEach((strato,i)=>{
      const ultimo=i===strati.length-1,sp=strato.spessoreCm??0;
      const idMateriale=`superficie:${s.id}:${strato.id}`;
      const colore=strato.colore??(ultimo?s.colore:undefined);
      const materialeStrato=strato.materiale?definizioneMateriale(materialeFinitura(strato.materiale,categoria,'')):undefined;
      const mat:Materiale3D=ultimo?definizione:materialeStrato??{nome:strato.materiale??strato.nome,colore:strato.colore??'#b8b3a8',ruvidita:.9,opacita:1};
      // Formato e posa vengono conservati nella tessitura condivisa con GLB e render.
      const formato=s.formatoCm??campione?.formatoCm;
      materiali[idMateriale]={...mat,nome:`${s.nome} — ${strato.nome}`,finituraProgetto:true,...(colore?{colore}:{}),...(ultimo&&mat.tessitura?{tessitura:{...mat.tessitura,...(formato&&campione?.formatoCm?{metri:[mat.tessitura.metri[0]*formato[0]/campione.formatoCm[0],mat.tessitura.metri[1]*formato[1]/campione.formatoCm[1]] as [number,number]}:{}),...(colore?{tinta:colore}:{}),rotazione:((-(s.posaGradi??0)%360)+360)%360}}:{})};
      const c=new CostruttoreMesh();
      const offset=accumulato,alto=offset+sp;
      const punto=(p:Punto,profondita:number):V3=>{
        if(s.tipo==='parete'&&muro) { const q=puntoSuFacciaFinitura(muro,s.faccia,p.x,profondita+.02);return[q.x/100,p.y/100,-q.y/100]; }
        const zona=s as Exclude<SuperficieFinituraProgetto,{tipo:'parete'}>;
        return[p.x/100,(zona.quotaCm+(zona.tipo==='soffitto'?-profondita:profondita)+ (zona.tipo==='soffitto'?-.02:.02))/100,-p.y/100];
      };
      let normale:V3=[0,s.tipo==='soffitto'?-1:1,0];
      if(s.tipo==='parete'&&muro) { const l=Math.hypot(muro.p2.x-muro.p1.x,muro.p2.y-muro.p1.y)||1,segno=s.faccia==='sinistra'?1:-1;normale=[-(muro.p2.y-muro.p1.y)/l*segno,0,-(muro.p2.x-muro.p1.x)/l*segno]; }
      for(const r of misura.regioni) {
        c.poligono(r.map(p=>punto(p,alto)),normale);
        if(sp>0) {
          c.poligono(r.map(p=>punto(p,offset)),[-normale[0],-normale[1],-normale[2]]);
          for(let j=0;j<r.length;j++) {
            const a=punto(r[j],offset),b=punto(r[(j+1)%r.length],offset),d=punto(r[j],alto),e=punto(r[(j+1)%r.length],alto);
            const u:V3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v:V3=[d[0]-a[0],d[1]-a[1],d[2]-a[2]];
            c.quad(a,b,e,d,[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]);
          }
        }
      }
      if(!c.vuoto())mesh.push(c.mesh({id:`superficie:${s.id}:${strato.id}`,nome:`${s.nome} — ${strato.nome}`,genere:s.tipo==='parete'?'muro':s.tipo==='soffitto'?'soffitto':'pavimento',materiale:idMateriale,riferimento:s.id,stratoEsploso:s.tipo==='parete'?'pareti':s.tipo==='soffitto'?'soffitti':'pavimenti'}));
      if(ultimo&&s.fugaMm&&formato) {
        const fughe=new CostruttoreMesh(),larghezza=s.fugaMm/10;
        const rad=(s.posaGradi??0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
        const locale=(p:Punto):Punto=>({x:p.x*cos+p.y*sin,y:-p.x*sin+p.y*cos});
        const globale=(p:Punto):Punto=>({x:p.x*cos-p.y*sin,y:p.x*sin+p.y*cos});
        let contatore=0;
        for(const regione of misura.regioni) {
          const r=regione.map(locale),xs=r.map(p=>p.x),ys=r.map(p=>p.y);
          const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
          for(const asse of [0,1]) {
            const passo=formato[asse]+larghezza,min=asse===0?x0:y0,max=asse===0?x1:y1;
            for(let n=Math.ceil((min-larghezza/2)/passo);n*passo<max+larghezza/2&&contatore<5000;n++) {
              contatore++;
              const a=n*passo-larghezza/2,b=n*passo+larghezza/2;
              const striscia=asse===0?[{x:a,y:y0-1},{x:b,y:y0-1},{x:b,y:y1+1},{x:a,y:y1+1}]:[{x:x0-1,y:a},{x:x1+1,y:a},{x:x1+1,y:b},{x:x0-1,y:b}];
              const taglio=intersecaConvessi(striscia,r);
              if(taglio.length>=3&&areaPoligonoFinitura(taglio)>1e-8)fughe.poligono(taglio.map(p=>punto(globale(p),alto+.01)),normale);
            }
          }
        }
        if(!fughe.vuoto()) {
          const chiave=`superficie:${s.id}:fughe`;
          materiali[chiave]={nome:`${s.nome} — fuga ${s.fugaMm} mm`,colore:s.coloreFuga??'#b5b2aa',ruvidita:.95,opacita:1,finituraProgetto:true};
          mesh.push(fughe.mesh({id:chiave,nome:materiali[chiave].nome,genere:s.tipo==='parete'?'muro':s.tipo==='soffitto'?'soffitto':'pavimento',materiale:chiave,riferimento:s.id,stratoEsploso:s.tipo==='parete'?'pareti':s.tipo==='soffitto'?'soffitti':'pavimenti'}));
        }
        if(contatore>=5000)avvisi.push(`${s.nome}: dettaglio delle fughe ridotto per la dimensione della superficie.`);
      }
      accumulato+=sp;
    });
  }
  return{mesh,materiali,avvisi};
}

/** Intersezione di due poligoni convessi, per ritagliare le fughe alle celle nette. */
function intersecaConvessi(soggetto:Punto[],limite:Punto[]):Punto[] {
  let punti=soggetto;
  const area=limite.reduce((q,p,i)=>{const b=limite[(i+1)%limite.length];return q+p.x*b.y-b.x*p.y;},0),segno=area>=0?1:-1;
  for(let i=0;i<limite.length&&punti.length;i++) {
    const a=limite[i],b=limite[(i+1)%limite.length],prima=punti;punti=[];
    const lato=(p:Punto)=>((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x))*segno;
    for(let j=0;j<prima.length;j++) {
      const p=prima[j],q=prima[(j+1)%prima.length],d0=lato(p),d1=lato(q),in0=d0>=-1e-8,in1=d1>=-1e-8;
      if(in0)punti.push(p);
      if(in0!==in1){const t=d0/(d0-d1);punti.push({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});}
    }
  }
  return punti;
}

function statoSuperficiDa3D(pianta:PiantaPer3D,vista:Vista3D): Pick<StatoPianta,'muri'|'aperture'|'locali'|'aree'> {
  const presente=(stato:string)=>vista==='fatto'?stato!=='nuovo':stato!=='demolire';
  return {
    muri:pianta.muri.filter(m=>presente(m.stato)).map(m=>({id:m.id,p1:{x:m.a.x,y:-m.a.y},p2:{x:m.b.x,y:-m.b.y},spessore:m.spessore,altezza:m.altezza,tipo:'tramezzo',stato:'esistente',origine:'rilevata'})),
    aperture:pianta.aperture.filter(a=>presente(a.stato)).map(a=>({id:a.id,muroId:a.muroId,tipo:a.tipo,offset:a.posizione-a.larghezza/2,larghezza:a.larghezza,altezza:a.altezza,davanzale:a.davanzale,manovra:'nessuna',stato:'esistente',origine:'rilevata'})),
    locali:pianta.locali.map(l=>({...l,destinazione:'altro' as const,contorno:l.contorno.map(p=>({x:p.x,y:-p.y})),origine:'rilevata' as const})),
    aree:pianta.aree?.map(a=>({...a,tipo:'pavimentato' as const,contorno:a.contorno.map(p=>({x:p.x,y:-p.y}))})),
  };
 }
/** La vecchia area resta visibile nelle sole porzioni prive di una scelta
 * esplicita: la finitura nuova è visibile anche senza uno spessore presunto. */
export function regioniBaseEsterna(pianta:PiantaPer3D,area:NonNullable<PiantaPer3D['aree']>[number]):Punto[][] {
  const superfici=(pianta.superficiFiniture??[]).filter(s=>s.tipo==='esterno'&&Math.abs(s.quotaCm-(area.quota??0))<1e-7);
  if(!superfici.length)return[area.contorno];
  const base:SuperficieFinituraProgetto={id:`base-area-${area.id}`,nome:'Base area esterna',tipo:'esterno',poligono:area.contorno.map(p=>({x:p.x,y:-p.y})),quotaCm:area.quota??0,origine:'stimata',strati:[]};
  return misuraSuperficiFiniture([base,...superfici],statoSuperficiDa3D(pianta,'progetto'))[0].regioni.map(r=>r.map(p=>({x:p.x,y:-p.y})));
}
