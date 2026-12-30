import { nuovaPlanimetria, statoVuoto, validaPlanimetria, type Livello, type Punto, type Planimetria, type Muro } from "../../../shared/planimetrie/modello";
import { areaPoligono } from "../../../shared/planimetrie/geometria";

export const limiteFile=5*1024*1024;
function verifica(ok:unknown):asserts ok {
  if(!ok) throw new Error("Geometria, unità o struttura non supportata. Verifica il file e il formato indicato.");
}
const cm=(n:number)=>Math.round(n*1000)/1000;
const distanza=(a:Punto,b:Punto)=>Math.hypot(a.x-b.x,a.y-b.y);
function ambiente(p:Livello,nome:string,contorno:Punto[],altezza:number){
  verifica(p.fatto.locali.length<500 && contorno.length>=3 && contorno.length<=500 && areaPoligono(contorno)>0 && altezza>0);
  p.fatto.locali.push({id:"l"+p.id+"_"+p.fatto.locali.length,nome,destinazione:"altro",contorno,altezza,finiture:{},origine:"da_documento"});
}
function parete(p:Livello,p1:Punto,p2:Punto,altezza:number,spessore:number,tipo:Muro["tipo"]="tramezzo"){
  verifica(p.fatto.muri.length<2000 && distanza(p1,p2)>0 && altezza>0 && spessore>0);
  const m:Muro={id:"m"+p.id+"_"+p.fatto.muri.length,p1,p2,altezza,spessore,tipo,origine:"da_documento",stato:"esistente"};
  p.fatto.muri.push(m);
  return m;
}

// STEP IFC4, estrusioni verticali in unità metriche, profilo poligonale e origini senza rotazioni.
// Rifiuta collocazioni e solidi non interpretabili invece di appiattirli.
function ifc(doc:Planimetria,s:string){
  verifica(s.includes("FILE_SCHEMA(('IFC4'))") && s.includes("END-ISO-10303-21;"));
  const dati=new Map<string,{tipo:string;args:string[]}>();
  for(const linea of s.split(/\r?\n/)){
    verifica(linea.length<65536);
    const r=/^\s*(#\d+)\s*=\s*(IFC\w+)\((.*)\);\s*$/.exec(linea);
    if(!r){verifica(!linea.trim().startsWith("#"));continue;}
    verifica(!dati.has(r[1]) && dati.size<80000);
    const args:string[]=[];
    let inizio=0,liv=0,str=false;
    for(let i=0;i<r[3].length;i++){
      const c=r[3][i];
      if(c==="'")str=!str;
      else if(!str){
        if(c==="(")liv++;
        if(c===")")liv--;
        if(c===","&&!liv){args.push(r[3].slice(inizio,i).trim());inizio=i+1;}
      }
    }
    verifica(!liv&&!str);
    args.push(r[3].slice(inizio).trim());
    dati.set(r[1],{tipo:r[2],args});
  }
  function campi(id:string,tipo:string){
    const e=dati.get(id);
    verifica(e?.tipo===tipo);
    return e.args;
  }
  const elenco=(v:string)=>{verifica(v?.startsWith("(")&&v.endsWith(")"));return v.slice(1,-1).split(",").map(x=>x.trim());};
  const singolo=(v:string)=>{const a=elenco(v);verifica(a.length===1);return a[0];};
  const nome=(v:string)=>v?.slice(1,-1).replace(/''/g,"'").replace(/\\X2\\([0-9A-F]+)\\X0\\/gi,(_,hex:string)=>hex.replace(/.{4}/g,h=>String.fromCharCode(parseInt(h,16))));
  const unita=[...dati.values()].filter(e=>e.tipo==="IFCSIUNIT"&&e.args[1]===".LENGTHUNIT.");
  verifica(unita.length===1 && unita[0].args[3]===".METRE.");
  const scala=new Map([["$",100],[".MILLI.",0.1],[".CENTI.",1]]).get(unita[0].args[2]);
  verifica(scala);
  const posizione=(id:string)=>{
    const [p,z,x]=campi(id,"IFCAXIS2PLACEMENT3D");
    const a=elenco(campi(p,"IFCCARTESIANPOINT")[0]).map(Number);
    verifica(z==="$"&&x==="$"&&a.length===3&&a[0]===0&&a[1]===0&&Number.isFinite(a[2]));
    return cm(a[2]*scala);
  };
  const piani=new Map<string,Livello>();
  const muri=new Map<string,Muro>();
  const fori=new Map<string,string>();
  let nodi=0;
  for(const {tipo,args:a} of dati.values()){
    if(tipo==="IFCRELVOIDSELEMENT")fori.set(a[5],a[4]);
    if(tipo!=="IFCBUILDINGSTOREY")continue;
    const [padre,pos]=campi(a[5],"IFCLOCALPLACEMENT");
    const [radice,base]=campi(padre,"IFCLOCALPLACEMENT");
    verifica(radice==="$"&&posizione(base)===0&&!piani.has(a[5]));
    piani.set(a[5],{id:"p"+piani.size,nome:nome(a[2])||"Piano",quota:posizione(pos),fatto:statoVuoto(),proposte:[]});
  }
  verifica(piani.size>0);
  doc.livelli=[...piani.values()];
  const strutture=new Map([["IFCBEAM","trave"],["IFCCOLUMN","pilastro"],["IFCSLAB","solaio"]]);
  for(const apertura of [false,true])for(const [id,{tipo,args:a}] of dati){
    if((!strutture.has(tipo)&&!["IFCSPACE","IFCWALL","IFCWALLSTANDARDCASE","IFCOPENINGELEMENT"].includes(tipo))||apertura!==(tipo==="IFCOPENINGELEMENT"))continue;
    const piano=piani.get(a[5]);
    verifica(piano);
    const forma=singolo(campi(a[6],"IFCPRODUCTDEFINITIONSHAPE")[2]);
    const [profilo,origine,dir,h]=campi(singolo(campi(forma,"IFCSHAPEREPRESENTATION")[3]),"IFCEXTRUDEDAREASOLID");
    verifica(elenco(campi(dir,"IFCDIRECTION")[0]).map(Number).join(",")==="0,0,1");
    const z=posizione(origine),altezza=cm(Number(h)*scala);
    verifica(apertura||strutture.has(tipo)||z===0);
    const rettangolo=dati.get(profilo)?.tipo==="IFCRECTANGLEPROFILEDEF";
    const vertici=()=>{
    if(rettangolo){
      const [,,asse,dx,dy]=campi(profilo,"IFCRECTANGLEPROFILEDEF");
      let x=0,y=0;
      if(asse!=="$"){
        const [p,d]=campi(asse,"IFCAXIS2PLACEMENT2D");
        const xy=elenco(campi(p,"IFCCARTESIANPOINT")[0]).map(Number);
        verifica(d==="$"&&xy.length===2&&xy.every(Number.isFinite));
        [x,y]=xy;
      }
      verifica(Number(dx)>0&&Number(dy)>0);
      return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>({x:cm((x+i*Number(dx)/2)*scala),y:cm((y+j*Number(dy)/2)*scala)}));
    }
    const linea=campi(profilo,"IFCARBITRARYCLOSEDPROFILEDEF")[2];
    const ids=elenco(campi(linea,"IFCPOLYLINE")[0]);
    nodi+=ids.length;
    verifica(nodi<=30000 && ids.length<=501 && ids.length>=4);
    const punti=ids.map(k=>{
      const c=elenco(campi(k,"IFCCARTESIANPOINT")[0]).map(Number);
      verifica(c.length===2);
      return {x:cm(c[0]*scala),y:cm(c[1]*scala)};
    });
    verifica(distanza(punti[0],punti.pop()!)<0.01);
    return punti;
    };
    const punti=vertici();
    const n=nome(a[2]);
    if(tipo==="IFCSPACE"){ambiente(piano,n||"Locale",punti,altezza);continue;}
    const [A,B,C,D]=punti;
    const medio=(a:Punto,b:Punto)=>({x:cm((a.x+b.x)/2),y:cm((a.y+b.y)/2)});
    verifica(punti.length===4 && distanza(medio(A,C),medio(B,D))<0.01 && Math.abs(distanza(A,C)-distanza(B,D))<0.01);
    const p1=medio(A,D),p2=medio(B,C);
    const elemento=strutture.get(tipo);
    if(elemento){
      piano.fatto.elementi.push({id:"s"+id.slice(1),tipo:elemento,posizione:medio(A,C),rotazione:(Math.atan2(B.y-A.y,B.x-A.x)*180/Math.PI+360)%360,
        larghezza:cm(distanza(A,B)),profondita:cm(distanza(A,D)),altezza,quotaDaPavimento:z,origine:"da_documento",stato:"esistente"});
      continue;
    }
    if(!apertura){
      verifica(distanza(A,D)>=1 && distanza(A,D)<=distanza(A,B));
      muri.set(id,parete(piano,p1,p2,altezza,cm(distanza(A,D)),n==="esterno"||n==="portante"?n:"tramezzo"));
    }else{
      const m=muri.get(fori.get(id)??"");
      verifica(m&&piano.fatto.muri.includes(m));
      const larghezza=cm(distanza(p1,p2)),offset=cm(distanza(m.p1,p1));
      verifica(Math.abs(offset+larghezza+distanza(p2,m.p2)-distanza(m.p1,m.p2))<0.01);
      piano.fatto.aperture.push({id:"a"+id.slice(1),muroId:m.id,tipo:n==="porta"||n==="portafinestra"||n==="finestra"?n:"varco",
        offset,larghezza,altezza,davanzale:z,manovra:"nessuna",stato:"esistente",origine:"da_documento"});
    }
  }
}

function dxf(doc:Planimetria,s:string,fattore:number){
  verifica([0.1,1,100].includes(fattore));
  const righe=s.trim().split(/\r?\n/).map(x=>x.trim());
  verifica(righe.length%2===0);
  let elementi=false,tipo="",vertici:Punto[]|null=null,layer="";
  const campi=new Map<string,string[]>();
  const p=doc.livelli[0];
  const elevazioni=new Set<number>();
  const campo=(k:string)=>campi.get(k)?.[0];
  const punto=(x:string,y:string,i=0)=>({x:cm(Number(campi.get(x)?.[i])*fattore),y:cm(Number(campi.get(y)?.[i])*fattore)});
  function chiudi(v:Punto[]){
    if(v.length>1&&distanza(v[0],v[v.length-1])<0.001)v.pop();
    ambiente(p,layer+" "+(p.fatto.locali.length+1),v,270);
  }
  function entita(){
    if(tipo==="SECTION")elementi=campo("2")==="ENTITIES";
    if(tipo==="ENDSEC")elementi=false;
    if(!elementi)return;
    if(tipo==="LINE"){elevazioni.add(Number(campo("30")??0));elevazioni.add(Number(campo("31")??0));}
    if(tipo==="LWPOLYLINE")elevazioni.add(Number(campo("38")??0));
    if(tipo==="VERTEX"&&vertici)elevazioni.add(Number(campo("30")??0));
    verifica(elevazioni.size<=1);
    if(tipo==="LINE")parete(p,punto("10","20"),punto("11","21"),270,10);
    if(tipo==="LWPOLYLINE"||tipo==="POLYLINE"){
      verifica(!vertici);
      layer=campo("8")||"Locale";
      if(!(Number(campo("70"))&1))return;
      if(tipo==="POLYLINE")vertici=[];
      else{
        verifica(!campi.get("42")?.some(v=>Number(v)!==0));
        chiudi((campi.get("10")??[]).map((_,i)=>punto("10","20",i)));
      }
    }
    if(tipo==="VERTEX"&&vertici){verifica(!Number(campo("42")??0));vertici.push(punto("10","20"));}
    if(tipo==="SEQEND"&&vertici){chiudi(vertici);vertici=null;}
  }
  for(let i=0;i<righe.length;i+=2){
    const k=righe[i],v=righe[i+1];
    if(k==="0"){entita();campi.clear();tipo=v;}
    else{if(!campi.has(k))campi.set(k,[]);campi.get(k)!.push(v);}
  }
  verifica(!vertici && tipo==="EOF");
  for(const m of p.fatto.muri)m.origine="stimata";
  for(const l of p.fatto.locali)l.origineMisure={altezza:"stimata"};
}

export function qualitaRilievo(s:string){
  const dati=JSON.parse(s);
  const superfici=["walls","windows","doors","openings"].flatMap(k=>Array.isArray(dati?.[k])?dati[k]:[]);
  const basse=superfici.filter(v=>v?.confidence==="low").length;
  const medie=superfici.filter(v=>v?.confidence==="medium").length;
  const ignote=superfici.filter(v=>!["high","medium","low"].includes(v?.confidence)).length;
  return {stanze:Number.isInteger(dati?.stanzeEic)&&dati.stanzeEic>0&&dati.stanzeEic<=10?dati.stanzeEic:null,basse,medie,ignote};
}

function rilievo(doc:Planimetria,s:string){
  const dati=JSON.parse(s);
  verifica(Array.isArray(dati?.walls)&&dati.walls.length<=1000);
  const piano=doc.livelli[0];
  piano.riscontroScala={stato:"da_verificare"};
  function superficie(w:{transform:number[];dimensions:number[];identifier?:string;parentIdentifier?:string;confidence?:string}){
    const t=w?.transform,d=w?.dimensions;
    verifica(Array.isArray(t)&&t.length===16&&t.every(Number.isFinite)&&Array.isArray(d)&&d.length===3&&d.every(Number.isFinite)
      &&d[0]>0&&d[1]>0&&Math.abs(Math.hypot(t[0],t[2])-1)<0.001 && Math.abs(t[5]-1)<0.001 && t[15]===1);
    const punto=(verso:number)=>({x:cm(100*(t[12]+verso*t[0]*d[0]/2)),y:cm(100*(t[14]+verso*t[2]*d[0]/2))});
    return {incerta:w.confidence==="low",id:w.identifier,parent:w.parentIdentifier,centro:punto(0),inizio:punto(-1),fine:punto(1),
      base:cm(100*(t[13]-d[1]/2)),larghezza:cm(d[0]*100),altezza:cm(d[1]*100)};
  }
  const muri=Array.from(dati.walls as Parameters<typeof superficie>[0][],superficie).map(w=>{
    const m=parete(piano,w.inizio,w.fine,w.altezza,10);
    if(w.incerta)m.origine="stimata";
    m.origineMisure={spessore:"stimata"};
    return {...w,m};
  });
  // I contorni RoomPlan nativi sono proiettati nel riferimento globale dal plugin.
  const pavimenti=dati.pavimentiEic??[];
  verifica(Array.isArray(pavimenti)&&pavimenti.length<=100);
  for(const pavimento of pavimenti){
    verifica(Array.isArray(pavimento)&&pavimento.length>=3&&pavimento.length<=500&&muri.length>0);
    const contorno=pavimento.map((v:number[])=>{
      verifica(Array.isArray(v)&&v.length===2&&v.every(Number.isFinite));
      return {x:cm(v[0]*100),y:cm(v[1]*100)};
    });
    if(distanza(contorno[0],contorno.at(-1))<0.01)contorno.pop();
    const altezze=muri.map(w=>w.altezza).sort((a,b)=>a-b);
    ambiente(piano,"Locale "+(piano.fatto.locali.length+1),contorno,altezze[Math.floor(altezze.length/2)]);
    piano.fatto.locali[piano.fatto.locali.length-1].origineMisure={altezza:"stimata"};
  }
  const ids=new Set<string>();
  for(const w of muri)if(w.id){verifica(!ids.has(w.id));ids.add(w.id);}
  for(const [campo,tipo] of [["windows","finestra"],["doors","porta"],["openings","varco"]] as const){
    const elenco=dati[campo]??[];
    verifica(Array.isArray(elenco)&&elenco.length<=1000);
    for(const a of elenco.map(superficie)){
      if(a.id){verifica(!ids.has(a.id));ids.add(a.id);}
      const candidati=muri.flatMap(({m,id,base,larghezza:lunghezza})=>{
        if(a.parent && id!==a.parent)return [];
        const dx=(m.p2.x-m.p1.x)/lunghezza,dy=(m.p2.y-m.p1.y)/lunghezza;
        const scarto=(p:Punto)=>Math.abs((p.x-m.p1.x)*dy-(p.y-m.p1.y)*dx);
        if(Math.max(scarto(a.inizio),scarto(a.fine))>5)return [];
        const offset=cm((a.centro.x-m.p1.x)*dx+(a.centro.y-m.p1.y)*dy-a.larghezza/2);
        const davanzale=cm(a.base-base);
        if(offset<0||offset+a.larghezza>lunghezza+0.001||davanzale<0||davanzale+a.altezza>m.altezza+0.001)return [];
        return [{muroId:m.id,offset,davanzale}];
      });
      if(candidati.length!==1)throw new Error("Apertura senza parete univoca. Verifica il rilievo prima di importarlo.");
      const c=candidati[0];
      verifica(!piano.fatto.aperture.some(v=>v.muroId===c.muroId&&v.offset<c.offset+a.larghezza&&c.offset<v.offset+v.larghezza
        &&v.davanzale<c.davanzale+a.altezza&&c.davanzale<v.davanzale+v.altezza));
      piano.fatto.aperture.push({...c,id:"ril"+piano.fatto.aperture.length,tipo,larghezza:a.larghezza,altezza:a.altezza,
        manovra:"nessuna",stato:"esistente",origine:a.incerta?"stimata":"da_documento"});
    }
  }
}

export function importaModello(file:string,s:string,fattore=100){
  verifica(s.length>0&&s.length<=limiteFile);
  const doc=nuovaPlanimetria(file.replace(/\.[^.]+$/,"").slice(0,80)||"Importazione");
  const tipo=file.toLowerCase().split(".").pop();
  if(tipo==="ifc")ifc(doc,s);
  else if(tipo==="dxf")dxf(doc,s,fattore);
  else if(tipo==="json")rilievo(doc,s);
  else throw new Error("Scegli un file IFC, DXF o JSON.");
  verifica(doc.livelli.some(l=>l.fatto.locali.length||l.fatto.muri.length||l.fatto.elementi.length));
  const esito=validaPlanimetria(doc);
  if(esito.ok===false)throw new Error(esito.errori.slice(0,2).join(" "));
  return esito.planimetria;
}
