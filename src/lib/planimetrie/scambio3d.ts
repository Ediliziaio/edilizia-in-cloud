import { angoli } from "../../../shared/planimetrie/interferenze";
import { faldeDelLivello } from "../../../shared/planimetrie/energiaVilla";
import { areaPoligono, assiDelMuro, lunghezzaMuro } from "../../../shared/planimetrie/geometria";
import { scalaModelloDaVerificare, eAmbienteInterno, type Muro, type Planimetria, type Punto } from "../../../shared/planimetrie/modello";

export function modelloScambio(doc: Planimetria, ambito: string) {
  const livelli = doc.livelli.map(l => {
    if (scalaModelloDaVerificare(l)) throw new Error("Verifica la scala di tutti i piani.");
    const proposta = l.proposte.find(p => "progetto:" + p.id === ambito);
    const stato = proposta ?? l.fatto;
    const muri = stato.muri.filter(m => !proposta || m.stato !== "da_demolire").map(m => {
      const lunghezza = lunghezzaMuro(m);
      const vani = stato.aperture.filter(a => a.muroId === m.id && (!proposta || a.stato !== "da_demolire"));
      if (!lunghezza || vani.some(a => a.offset < 0 || a.offset+a.larghezza > lunghezza+0.01 ||
        a.davanzale < 0 || a.davanzale+a.altezza > m.altezza+0.01)) throw new Error("Verifica muri e aperture.");
      return { m, lunghezza, vani };
    });
    const locali = stato.locali.filter(eAmbienteInterno);
    if (locali.some(r => !areaPoligono(r.contorno))) throw new Error("Verifica i contorni degli ambienti.");
    const tipi = new Map([["pilastro","IFCCOLUMN"],["trave","IFCBEAM"],["solaio","IFCSLAB"]]);
    const elementi = stato.elementi.filter(e=>!proposta || e.stato!=="da_demolire");
    const strutture = elementi.flatMap(e=>{
      const tipo=tipi.get(e.tipo);
      if(!tipo || !e.altezza || e.quotaDaPavimento===undefined)return [];
      return [{tipo,id:e.id,nome:e.tipo,base:angoli(e),z:e.quotaDaPavimento,h:e.altezza}];
    });
    const falde=faldeDelLivello(stato,l.tetto).filter(f=>f.genere==="falda")
      .map(f=>f.vertici.map(p=>({x:p.x,y:-p.y,z:p.z})).reverse());
    const posizioni=new Map(elementi.map(e=>[e.id,e.posizione]));
    const reti=(stato.tracciatiImpianti??[]).flatMap(t=>{
      const a=posizioni.get(t.daId),b=posizioni.get(t.aId);
      if(!a||!b)return [];
      const punti=[a,...t.vertici,b].filter((p,i,v)=>!i||p.x!==v[i-1].x||p.y!==v[i-1].y);
      return punti.length>1?[{linea:t.linea,punti}]:[];
    });
    return { curveCad:l.curveCad, testi:stato.testi??[],strutture,falde,reti,id:l.id, nome:l.nome, quota:l.quota, muri, locali, originale: !proposta };
  });
  if (!livelli.some(l=>l.muri.length || l.locali.length || l.strutture.length)) throw new Error("Disegno vuoto.");
  return livelli;
}
type Modello = ReturnType<typeof modelloScambio>;
function profilo(m: Muro, da: number, a: number, extra=0): Punto[] {
  const {dir, normale} = assiDelMuro(m);
  const h = m.spessore/2+extra;
  return [[da,-h],[a,-h],[a,h],[da,h]].map(([x,y])=>({
    x:m.p1.x+x*dir.x+y*normale.x,y:m.p1.y+x*dir.y+y*normale.y,
  }));
}
function metri(cm: number) {
  if (!Number.isFinite(cm)) throw new Error("Coordinata non valida.");
  return (cm/100).toFixed(6);
}

// DXF R12 in metri. Facce a quote reali e contorni 3D chiusi su layer distinti per piano.
export function dxfModello(livelli: Modello) {
  const d:string[]=[];
  const scrivi=(...valori:(string|number)[])=>{d.push(...valori.map(String));};
  scrivi(0,"SECTION",2,"HEADER",9,"$ACADVER",1,"AC1009",0,"ENDSEC",0,"SECTION",2,"ENTITIES");
  livelli.forEach((l,i)=>{
    const layer="P"+(i+1);
        const blocco=(base:Punto[],z:number, alto:number,gruppo:string)=>{
          if(alto<=z) return;
          const punti=[z,alto].flatMap(h=>base.map(p=>[metri(p.x),metri(p.y),metri(l.quota+h)]));
          for(const faccia of [[3,2,1,0],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]){
            scrivi(0,"3DFACE",8,layer+gruppo);
            faccia.forEach((v,k)=>scrivi(10+k,punti[v][0],20+k,punti[v][1],30+k,punti[v][2]));
          }
        };
    for(const e of l.strutture)blocco(e.base,e.z,e.z+e.h,"_"+e.nome.toUpperCase());
    for(const f of l.falde){
      scrivi(0,"3DFACE",8,layer+"_TETTO");
      for(let k=0;k<4;k++){
        const p=f[Math.min(k,f.length-1)];
        scrivi(10+k,metri(p.x),20+k,metri(p.y),30+k,metri(l.quota+p.z));
      }
    }
    for(const t of l.reti){
      const nome=layer+"_RETE_"+t.linea.toUpperCase();
      scrivi(0,"POLYLINE",8,nome,66,1,10,0,20,0,30,0,70,8);
      for(const p of t.punti)scrivi(0,"VERTEX",8,nome,10,metri(p.x),20,metri(p.y),30,metri(l.quota),70,32);
      scrivi(0,"SEQEND",8,nome);
    }
    for(const r of l.locali){
      scrivi(0,"POLYLINE",8,layer+"_LOCALI",66,1,10,0,20,0,30,0,70,9);
      for(const p of r.contorno) scrivi(0,"VERTEX",8,layer+"_LOCALI",10,metri(p.x),20,metri(p.y),30,metri(l.quota),70,32);
      scrivi(0,"SEQEND",8,layer+"_LOCALI");
    }
    for(const {m,lunghezza,vani} of l.muri){
      const xs=[...new Set([0,lunghezza,...vani.flatMap(a=>[a.offset,Math.min(lunghezza,a.offset+a.larghezza)])])].sort((a,b)=>a-b);
      for(let j=1;j<xs.length;j++){
        const x=xs[j-1], fine=xs[j];
        const vuoti=vani.filter(a=>a.offset<fine && a.offset+a.larghezza>x).sort((a,b)=>a.davanzale-b.davanzale);
        const base=profilo(m,x,fine);
        let z=0;
        for(const a of vuoti){blocco(base,z,a.davanzale,"_MURI"); z=Math.max(z,a.davanzale+a.altezza);}
        blocco(base,z,m.altezza,"_MURI");
      }
    }
  });
  scrivi(0,"ENDSEC",0,"EOF","");
  return d.join("\r\n");
}

const testo=(s:string)=>"'"+s.replace(/'/g,"''").replace(/[^ -~]|\\/g,c=>"\\X2\\"+c.charCodeAt(0).toString(16).padStart(4,"0").toUpperCase()+"\\X0\\")+"'";
const alfabeto="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
// GUID IFC a 22 caratteri ripetibili tra esportazioni dello stesso oggetto.
async function identificativo(id:string){
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(id)));
  let valore=0n;
  for(const b of bytes.slice(0,16)) valore=valore*256n+BigInt(b);
  let guid="";
  for(let i=0;i<22;i++){guid=alfabeto[Number(valore%64n)]+guid; valore/=64n;}
  return "'"+guid+"'";
}

export async function ifcModello(livelli:Modello,id:string,titolo:string) {
  const righe:string[]=[];
  const aggiungi=(entita:string)=>"#"+righe.push("#"+(righe.length+1)+"="+entita+";");
  const riferimenti:Promise<string>[]=[];
  const guid=(...chiavi:string[])=>"$guid"+(riferimenti.push(identificativo(JSON.stringify([id,...chiavi])))-1)+"$";
  const origine=(z:number)=>aggiungi("IFCAXIS2PLACEMENT3D("+aggiungi("IFCCARTESIANPOINT((0.,0.,"+metri(z)+"))")+",$,$)");
  const asse=origine(0), verticale=aggiungi("IFCDIRECTION((0.,0.,1.))");
  const contesto=aggiungi("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-6,"+asse+",$)");
  const unita=aggiungi("IFCUNITASSIGNMENT(("+["LENGTHUNIT.,$,.METRE","AREAUNIT.,$,.SQUARE_METRE","VOLUMEUNIT.,$,.CUBIC_METRE"].map(u=>aggiungi("IFCSIUNIT(*,."+u+".)")).join(",")+"))");
  const progetto=aggiungi(`IFCPROJECT(${guid("progetto")},$,${testo(titolo)},$,$,$,$,(${contesto}),${unita})`);
  const pos=aggiungi("IFCLOCALPLACEMENT($,"+asse+")");
  const edificio=aggiungi(`IFCBUILDING(${guid("edificio")},$,${testo(titolo)},$,$,${pos},$,$,.ELEMENT.,$,$,$)`);
  const contiene=(padre:string,figli:string[],...chiavi:string[])=>{
    if(figli.length) aggiungi(`IFCRELAGGREGATES(${guid("rel",...chiavi)},$,$,$,${padre},(${figli.join(",")}))`);
  };
  contiene(progetto,[edificio],"edificio");
  function solido(punti:Punto[],z:number,h:number){
    const nodi=punti.map(p=>aggiungi(`IFCCARTESIANPOINT((${metri(p.x)},${metri(p.y)}))`));
    const linea=aggiungi("IFCPOLYLINE(("+[...nodi,nodi[0]].join(",")+"))");
    const sezione=aggiungi("IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,"+linea+")");
    const corpo=aggiungi(`IFCEXTRUDEDAREASOLID(${sezione},${z?origine(z):asse},${verticale},${metri(h)})`);
    const forma=aggiungi(`IFCSHAPEREPRESENTATION(${contesto},'Body','SweptSolid',(${corpo}))`);
    return aggiungi("IFCPRODUCTDEFINITIONSHAPE($,$,("+forma+"))");
  }
  const piani=livelli.map(l=>{
    const collocazione=aggiungi(`IFCLOCALPLACEMENT(${pos},${origine(l.quota)})`);
    const piano=aggiungi(`IFCBUILDINGSTOREY(${guid("piano",l.id)},$,${testo(l.nome)},$,$,${collocazione},$,$,.ELEMENT.,${metri(l.quota)})`);
    const locali=l.locali.map(r=>{
      const spazio=aggiungi(`IFCSPACE(${guid("locale",l.id,r.id)},$,${testo(r.nome)},$,$,${collocazione},${solido(r.contorno,0,r.altezza)},$,.ELEMENT.,.INTERNAL.,$)`);
      const area=aggiungi(`IFCQUANTITYAREA('NetFloorArea',$,$,${(areaPoligono(r.contorno)/10000).toFixed(6)},$)`);
      const volume=aggiungi(`IFCQUANTITYVOLUME('NetVolume',$,$,${(areaPoligono(r.contorno)*r.altezza/1e6).toFixed(6)},$)`);
      const q=aggiungi(`IFCELEMENTQUANTITY(${guid("q",l.id,r.id)},$,'Qto_SpaceBaseQuantities',$,$,(${area},${volume}))`);
      aggiungi(`IFCRELDEFINESBYPROPERTIES(${guid("superficie",l.id,r.id)},$,$,$,(${spazio}),${q})`);
      return spazio;
    });
    contiene(piano,locali,"locali",l.id);
    const muri=l.muri.map(({m,lunghezza,vani})=>{
      const muro=aggiungi(`IFCWALL(${guid("muro",l.id,m.id)},$,${testo(m.tipo)},$,$,${collocazione},${solido(profilo(m,0,lunghezza),0,m.altezza)},${testo(m.id)},.NOTDEFINED.)`);
      const lung=aggiungi(`IFCQUANTITYLENGTH('Length',$,$,${metri(lunghezza)},$)`);
      const lordo=lunghezza*m.altezza;
      const netto=lordo-vani.reduce((tot,v)=>tot+v.larghezza*v.altezza,0);
      if(netto<0 || vani.some((v,i)=>vani.slice(0,i).some(b=>v.offset<b.offset+b.larghezza && b.offset<v.offset+v.larghezza &&
        v.davanzale<b.davanzale+b.altezza && b.davanzale<v.davanzale+v.altezza)))throw new Error("Verifica le aperture sovrapposte prima di esportare.");
      const superficie=aggiungi(`IFCQUANTITYAREA('NetSideArea',$,$,${(netto/1e4).toFixed(6)},$)`);
      const volume=aggiungi(`IFCQUANTITYVOLUME('NetVolume',$,$,${(netto*m.spessore/1e6).toFixed(6)},$)`);
      const q=aggiungi(`IFCELEMENTQUANTITY(${guid("qMuro",l.id,m.id)},$,'Qto_WallBaseQuantities',$,$,(${lung},${superficie},${volume}))`);
      aggiungi(`IFCRELDEFINESBYPROPERTIES(${guid("quantitaMuro",l.id,m.id)},$,$,$,(${muro}),${q})`);
      for(const a of vani){
        const vano=aggiungi(`IFCOPENINGELEMENT(${guid("vano",l.id,a.id)},$,${testo(a.tipo)},$,$,${collocazione},${solido(profilo(m,a.offset,a.offset+a.larghezza,1),a.davanzale,a.altezza)},${testo(a.id)},.OPENING.)`);
        aggiungi(`IFCRELVOIDSELEMENT(${guid("foro",l.id,a.id)},$,$,$,${muro},${vano})`);
      }
      return muro;
    });
    for(const e of l.strutture){
      muri.push(aggiungi(`${e.tipo}(${guid("struttura",l.id,e.id)},$,${testo(e.nome)},$,$,${collocazione},${solido(e.base,e.z,e.h)},${testo(e.id)},.NOTDEFINED.)`));
    }
    const punto3=(p:Punto & {z?:number})=>aggiungi(`IFCCARTESIANPOINT((${metri(p.x)},${metri(p.y)},${metri(p.z??0)}))`);
    const forma3=(uso:string,tipo:string,corpo:string)=>{
      const forma=aggiungi(`IFCSHAPEREPRESENTATION(${contesto},'${uso}','${tipo}',(${corpo}))`);
      return aggiungi("IFCPRODUCTDEFINITIONSHAPE($,$,("+forma+"))");
    };
    l.falde.forEach((f,i)=>{
      const loop=aggiungi("IFCPOLYLOOP(("+f.map(punto3).join(",")+"))");
      const bordo=aggiungi("IFCFACEOUTERBOUND("+loop+",.T.)");
      const faccia=aggiungi("IFCFACE(("+bordo+"))");
      const shell=aggiungi("IFCOPENSHELL(("+faccia+"))");
      const corpo=aggiungi("IFCSHELLBASEDSURFACEMODEL(("+shell+"))");
      muri.push(aggiungi(`IFCROOF(${guid("falda",l.id,String(i))},$,'Falda',$,$,${collocazione},${forma3("Body","SurfaceModel",corpo)},$,.NOTDEFINED.)`));
    });
    l.reti.forEach((t,i)=>{
      const linea=aggiungi("IFCPOLYLINE(("+t.punti.map(punto3).join(",")+"))");
      muri.push(aggiungi(`IFCANNOTATION(${guid("rete",l.id,String(i))},$,${testo(t.linea)},$,$,${collocazione},${forma3("Annotation","Curve3D",linea)})`));
    });
    if(muri.length) aggiungi(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid("muri",l.id)},$,$,$,(${muri.join(",")}),${piano})`);
    return piano;
  });
  contiene(edificio,piani,"piani");
  const ids=await Promise.all(riferimenti);
  const dati=righe.map(r=>r.replace(/\$guid(\d+)\$/,(s,n)=>ids[Number(n)] ?? s)).join("\n");
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');
FILE_NAME('modello.ifc','${new Date().toISOString().slice(0,19)}',('Edilizia in Cloud'),('Edilizia in Cloud'),'EIC','EIC','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${dati}
ENDSEC;
END-ISO-10303-21;
`;
}
