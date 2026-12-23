import { aspettoTettoFv, type CoperturaFv } from "./fvAspettoTetto.ts";
import {profiloFalda} from "./fvProfiloFalda.ts";
/** Vista del fabbricato: con la mappa usa la geometria geografica del 3D e del PDF.
 * Gli schemi senza mappa mantengono quote e pendenze illustrative.
 */
import { verticiModulo, limitiDisegno, piantaCapovolta, pannelliDaRivedere, type DisegnoCommercialeFv, type PuntoFv } from "./fvDisegnoCommerciale.ts";
import { geometriaTettoDocumento, svgTettoDocumento } from "./fvTettoDocumento.ts";
export function svgVistaTetto(piano: DisegnoCommercialeFv, lato = 0, copertura?: CoperturaFv, industriale=!!piano.industriale) {
  if (piano.mappa) {
    const tetto = geometriaTettoDocumento(piano);
    if (!tetto) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 440" role="img" aria-label="Tetto da verificare"><text x="20" y="60">Controlla i contorni delle falde sulla mappa prima di aprire il 3D.</text></svg>';
    return svgTettoDocumento(tetto, "3d", lato, industriale);
  }
  const materiale=aspettoTettoFv(copertura ?? piano.schema3d?.copertura, !!piano.industriale);
  const profilo=profiloFalda(piano);
  const b = limitiDisegno(piano), theta = lato * Math.PI / 2, verso = piantaCapovolta(piano) ? -1 : 1;
  const rot = (p: PuntoFv) => { const x=p.x-b.x-b.w/2,y=verso*(p.y-b.y-b.h/2)*profilo.coseno;return {x:x*Math.cos(theta)-y*Math.sin(theta),y:x*Math.sin(theta)+y*Math.cos(theta)}; };
  const quota = (p:PuntoFv) => profilo.quota(p.y);
  const proietta = (p:PuntoFv,z=quota(p)) => { const r=rot(p);return {x:(r.x-r.y)*.866,y:(r.x+r.y)*.5-z}; };
  const tutti=piano.falde.flatMap(f=>f.punti.flatMap(p=>[proietta(p),proietta(p,0)]));
  const minX=Math.min(...tutti.map(p=>p.x)),maxX=Math.max(...tutti.map(p=>p.x)),minY=Math.min(...tutti.map(p=>p.y)),maxY=Math.max(...tutti.map(p=>p.y));
  const scala=Math.min(770/(maxX-minX),430/(maxY-minY));
  const punto=(p:PuntoFv,z?:number)=>{const q=proietta(p,z);return `${(480+(q.x-(minX+maxX)/2)*scala).toFixed(2)},${(295+(q.y-(minY+maxY)/2)*scala).toFixed(2)}`;};
  const punti=(ps:PuntoFv[],z?:number)=>ps.map(p=>punto(p,z)).join(" ");
  const vertici=(x:number,y:number,w:number,h:number):PuntoFv[]=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
  const bordo=new Map<string,{a:PuntoFv;b:PuntoFv;conteggio:number}>();
  for(const f of piano.falde) for(let i=0;i<f.punti.length;i++){
    const a=f.punti[i],bb=f.punti[(i+1)%f.punti.length];
    const key=[`${a.x}:${a.y}`,`${bb.x}:${bb.y}`].sort().join("|");
    const old=bordo.get(key);if(old)old.conteggio++;else bordo.set(key,{a,b:bb,conteggio:1});
  }
  const esterni=[...bordo.values()].filter(e=>e.conteggio===1);
  const fronte=esterni.reduce<typeof esterni[number] | undefined>((best,e)=>
    !best || verso*(e.a.y+e.b.y)>verso*(best.a.y+best.b.y) ? e : best, undefined);
  const gronda=piano.schema3d?.altezza ?? 8;
  const livelli=Math.max(1,Math.min(8,Math.floor((gronda+.35)/3)));
  const pianoH=gronda/livelli;
  const muri=esterni.sort((a,b)=>{const aa=rot(a.a),ab=rot(a.b),ba=rot(b.a),bb=rot(b.b);return aa.x+aa.y+ab.x+ab.y-ba.x-ba.y-bb.x-bb.y;}).map(({a,b:bb})=>{
    const ra=rot(a),rb=rot(bb),colore=(rb.x-ra.x)>(rb.y-ra.y)?"#e9e6df":"#d4d6d3";
    const parete=[punto(a,0),punto(bb,0),punto(bb),punto(a)].join(" ");
    const lunghezza=Math.hypot(bb.x-a.x,(bb.y-a.y)*profilo.coseno),finestre:string[]=[];
    const lungo=(d:number)=>({x:a.x+(bb.x-a.x)*d/lunghezza,y:a.y+(bb.y-a.y)*d/lunghezza});
    const fascia=(l:number,r:number,z:number,h:number,fill:string)=>{
      finestre.push(`<polygon points="${[punto(lungo(l),z),punto(lungo(r),z),punto(lungo(r),h),punto(lungo(l),h)].join(" ")}" fill="${fill}"/>`);
    };
    if(lunghezza>0.1){
      fascia(0,lunghezza,0,.24,"#a4a8a4");
      const campate=Math.min(6,Math.floor(lunghezza/3.5));
      if(industriale){
        for(let x=1;x<lunghezza;x+=1.5) fascia(x,x+.04,.24,gronda,"#a4adb1");
        if(fronte?.a===a && lunghezza>=6){
          const h=Math.min(4.5,gronda*.75);
          fascia(1,5,0,h,"#536676");
          for(let z=.3;z<h;z+=.4) fascia(1,5,z,z+.025,"#97a9b5");
        }
        if(lunghezza>6) fascia(.5,lunghezza-.5,gronda*.81,gronda*.92,"#698594");
      }else for(let j=0;j<livelli;j++){
        const base=j*pianoH;
        if(j) fascia(0,lunghezza,base-.09,base,"#c6c7bf");
        for(let i=0;i<campate;i++){
          const centro=(i+.5)*lunghezza/campate;
          const porta=!j && fronte?.a===a && i===Math.floor(campate/2);
          const z=base+(porta?0:Math.min(.9,pianoH*.28));
          const h=base+Math.min(2.35,pianoH*.79);
          const l=centro-.64,r=centro+.64;
          fascia(l-.1,r+.1,z,h+.1,"#fffdf6");
          fascia(l,r,z,h,porta?"#75513b":"#455968");
          if(porta){
            fascia(l+.13,l+.36,.24,h-.15,"#a8c2c7");
            fascia(r-.16,r-.1,h*.4,h*.61,"#e7ded2");
          }else{
            for(const x of [l+.06,centro+.03]){
              fascia(x,x+.55,z+.07,h-.07,"url(#fv-glass)");
            }
            fascia(l-.13,r+.13,z-.08,z,"#939e9e");
          }
        }
      }
      finestre.push(`<path d="M${punto(a)} L${punto(bb)}" stroke="#424c50" stroke-width="${scala*.22}"/>`);
    }
    return `<polygon points="${parete}" fill="${colore}" stroke="#bec2bd" stroke-width=".7"/>${finestre.join("")}`;
  }).join("");
  const bad=new Set(pannelliDaRivedere(piano));
  const falde=[...piano.falde].sort((a,b)=>{const centro=(ps:PuntoFv[])=>ps.reduce((s,p)=>{const r=rot(p);return s+r.x+r.y;},0)/ps.length;return centro(a.punti)-centro(b.punti);}).map((f,idx)=>{
    const roof=materiale.colore;
    const contorno=punti(f.punti),clip=`fv-render-roof-${idx}`;
    const xs=f.punti.map(p=>p.x),ys=f.punti.map(p=>p.y),trama:string[]=[];
    const minx=Math.min(...xs),maxx=Math.max(...xs),miny=Math.min(...ys),maxy=Math.max(...ys);
    // Limite di righe della texture anche sui tetti grandi.
    const passo=Math.max(.28,(maxy-miny)/65);
    if(materiale.tipo==="lamiera"){
      for(let x=minx;x<=maxx;x+=Math.max(.32,(maxx-minx)/100)) trama.push(`M${punto({x,y:miny})} L${punto({x,y:maxy})}`);
    }else{
      const dx=Math.max(.29,(maxx-minx)/70);
      for(let y=miny,row=0;y<maxy;y+=passo,row++){
        trama.push(`M${punto({x:minx,y})} L${punto({x:maxx,y})}`);
        for(let x=minx+(row%2)*dx/2;x<maxx;x+=dx) trama.push(`M${punto({x,y})} L${punto({x,y:Math.min(y+passo,maxy)})}`);
      }
    }
    const moduli=piano.pannelli.filter(p=>p.faldaId===f.id).map(p=>{
      const v=verticiModulo(p,piano.modulo),proj=v.map(q=>punto(q,quota(q)+.045)).join(" ");
      const interpola=(a:PuntoFv,b:PuntoFv,t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
      const linee:string[]=[];
      for(const t of [1/3,2/3]){
        const a=interpola(v[0],v[3],t),bb=interpola(v[1],v[2],t);linee.push(`M${punto(a,quota(a)+.05)} L${punto(bb,quota(bb)+.05)}`);
      }
      const a=interpola(v[0],v[1],.5),bb=interpola(v[3],v[2],.5);linee.push(`M${punto(a,quota(a)+.05)} L${punto(bb,quota(bb)+.05)}`);
      return `<polygon points="${proj}" fill="${bad.has(p.id)?"#a74444":"url(#fv-render-black)"}" stroke="#50595d" stroke-width="1" stroke-linejoin="round"/><path d="${linee.join(" ")}" fill="none" stroke="#707c80" stroke-opacity=".28" stroke-width=".55"/>`;
    }).join("");
    return `<defs><clipPath id="${clip}"><polygon points="${contorno}"/></clipPath></defs><polygon points="${contorno}" data-fv-material="${materiale.tipo}" fill="${roof}" stroke="#626b69" stroke-width="2" stroke-linejoin="round"/><path clip-path="url(#${clip})" d="${trama.join(" ")}" fill="none" stroke="#17242c" stroke-opacity=".48" stroke-width=".85"/><path clip-path="url(#${clip})" d="${trama.join(" ")}" transform="translate(0 .8)" fill="none" stroke="#fff" stroke-opacity=".19" stroke-width=".65"/>${moduli}`;
  }).join("");
  const ostacoli=piano.ostacoli.map(o=>`<polygon points="${punti(vertici(o.x,o.y,o.w,o.h))}" fill="#9a9385" stroke="#656158" stroke-width="1.5"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" role="img" aria-label="Vista illustrativa della casa con pannelli sul tetto" style="width:100%;height:100%;display:block"><defs><linearGradient id="fv-glass" x2="0.35" y2="1"><stop stop-color="#557385"/><stop offset="0.55" stop-color="#9abac9"/><stop offset="1" stop-color="#c5d5da"/></linearGradient><linearGradient id="fv-render-bg" x2="0" y2="1"><stop stop-color="#f8f9f7"/><stop offset="1" stop-color="#e9ede8"/></linearGradient><linearGradient id="fv-render-black" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#303a40"/><stop offset=".4" stop-color="#171e23"/><stop offset="1" stop-color="#0d1317"/></linearGradient><radialGradient id="fv-render-shadow"><stop stop-color="#3f4d40" stop-opacity=".22"/><stop offset="1" stop-color="#3f4d40" stop-opacity="0"/></radialGradient></defs><rect width="960" height="600" fill="url(#fv-render-bg)"/><ellipse cx="485" cy="440" rx="360" ry="105" fill="url(#fv-render-shadow)"/>${muri}${falde}${ostacoli}<text x="480" y="570" text-anchor="middle" fill="#7a877e" font-family="system-ui,sans-serif" font-size="12">Vista illustrativa · quote e pendenze da confermare nel sopralluogo</text></svg>`;
}
