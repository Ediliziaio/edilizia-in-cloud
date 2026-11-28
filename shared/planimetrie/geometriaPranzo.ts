import { FINITURE_PRANZO, sediaDaCatalogo, tavoloDaCatalogo } from "./catalogoPranzo.ts";
import type { Punto } from "./modello.ts";

type Finitura = keyof typeof FINITURE_PRANZO;
type Tavolo = NonNullable<ReturnType<typeof tavoloDaCatalogo>>;
type Sedia = NonNullable<ReturnType<typeof sediaDaCatalogo>>;
type FormaPiano = Tavolo["forma"];
type Sezione = { quota: number; contorno: Punto[] };
/** Quote e coordinate normalizzate rispetto all'ingombro. Il retro è a y negativo. */
export interface PezzoPranzo { materiale: Finitura; sezioni: Sezione[]; mostraInPianta: boolean }

const rettangolo: Punto[] = [{x:-.5,y:-.5},{x:.5,y:-.5},{x:.5,y:.5},{x:-.5,y:.5}];
function profilo(forma: FormaPiano): Punto[] {
  if (forma === "ottagono") {
    return [[-.26,-.5],[.26,-.5],[.5,-.26],[.5,.26],[.26,.5],[-.26,.5],[-.5,.26],[-.5,-.26]].map(([x,y])=>({x,y}));
  }
  if (forma === "semicerchio") {
    return Array.from({length: 33}, (_, i) => ({ x: .5*Math.cos(i*Math.PI/32), y: -.5+Math.sin(i*Math.PI/32) }));
  }
  if (forma === "triangolo") {
    // Chaikin sugli angoli del triangolo: vertici raccordati, lati lunghi leggibili.
    let punti = [{x:0,y:-.6},{x:.60,y:.40},{x:-.60,y:.40}];
    for (let n=0; n<3; n++) punti = punti.flatMap((a,i,lista) => {
      const b = lista[(i+1)%lista.length];
      return [.16,.84].map(t=>({x:a.x*(1-t)+b.x*t,y:a.y*(1-t)+b.y*t}));
    });
    const x = punti.map(p=>p.x), y = punti.map(p=>p.y);
    const xmin=Math.min(...x), xmax=Math.max(...x), ymin=Math.min(...y), ymax=Math.max(...y);
    return punti.map(p=>({x:(p.x-xmin)/(xmax-xmin)-.5, y:(p.y-ymin)/(ymax-ymin)-.5}));
  }
  if (forma === "capsula") {
    return [1,-1].flatMap(s=>Array.from({length: 21},(_,i)=>{
      const a = Math.PI*((i/20)-.5) + (s===1 ? 0 : Math.PI);
      return {x:s*.26+.24*Math.cos(a), y:.5*Math.sin(a)};
    }));
  }
  const potenza = forma==="tondo" ? 1 : forma==="botte" ? .57 : forma==="quadrato" ? .21 : .12;
  return Array.from({length:48}, (_,i) => {
    const a = i*Math.PI/24;
    const arrotonda = (v: number) => Math.abs(v)<1e-10 ? 0 : .5*Math.sign(v)*Math.pow(Math.abs(v),potenza);
    return {x:arrotonda(Math.cos(a)), y:arrotonda(Math.sin(a))};
  });
}
const disco = profilo("tondo").filter((_,i)=>i%4===0);
function sezione(bordo: Punto[], quota: number, x: number, y: number, l: number, p: number): Sezione {
  return { quota, contorno: bordo.map(v => ({x:x+v.x*l, y:y+v.y*p})) };
}
function pezzo(materiale: Finitura, sezioni: Sezione[], mostraInPianta = true): PezzoPranzo {
  return { materiale, sezioni, mostraInPianta };
}
function prisma(mat: Finitura, bordo: Punto[], x: number, y: number, l: number, p: number, sotto: number, sopra: number, visibile = true) {
  return pezzo(mat,[sezione(bordo,sotto,x,y,l,p),sezione(bordo,sopra,x,y,l,p)],visibile);
}
function asta(mat: Finitura, x: number, y: number, x2: number, y2: number, h0: number, h1: number, l: number, p: number,
  arrotondata=false, visibile=true) {
  const contorno = arrotondata ? disco : rettangolo;
  return pezzo(mat,[sezione(contorno,h0,x,y,l,p),sezione(contorno,h1,x2,y2,l,p)],visibile);
}

function pezziTavolo(m: Tavolo): PezzoPranzo[] {
  const pezzi: PezzoPranzo[] = [];
  const struttura=m.struttura, mostra=m.superficie==="vetro";
  const trave = (x: number,y: number,l: number,p: number,b: number,h: number) =>
    pezzi.push(prisma(struttura,rettangolo,x,y,l,p,b,h,mostra));
  const gamba = (x: number,y: number,x2: number,y2: number,l: number,p: number) =>
    pezzi.push(asta(struttura,x,y,x2,y2,0,.95,l,p,true,mostra));
  switch(m.base) {
    case "tulipano": {
      const livelli=[[0,.54],[.027,.54],[.065,.38],[.12,.21],[.20,.14],[.34,.095],[.76,.095],[.85,.13],[.95,.23]];
      pezzi.push(pezzo(struttura,livelli.map(([h,r])=>sezione(profilo("tondo"),h,0,0,r,r)),mostra));
      break;
    }
    case "treppiede": {
      const gambe=m.forma==="semicerchio" ? [[-.36,-.39],[.36,-.39],[0,.34]] : [[0,-.38],[-.39,.37],[.39,.37]];
      for(const [x,y] of gambe) gamba(x,y,.82*x,.82*y,.034,.049);
      break;
    }
    case "quattro":
      for(const x of [-.34,.34]) for(const y of [-.32,.32]) gamba(x,y,.89*x,.89*y,.030,.063);
      break;
    case "pannelli":
      for(const x of [-.245,.245]) trave(x,0,.066,.62,0,.95);
      break;
    case "slitte":
      for(const x of [-.35,.35]) {
        trave(x,0,.046,.79,0,.044);
        for(const y of [-.367,.367]) trave(x,y,.046,.056,.038,.95);
      }
      break;
    case "traversa":
      for(const x of [-.32,.32]) for(const k of [-1,1]) {
        pezzi.push(asta(struttura,x,k*.37,x,k*.11,0,.92,.052,.084,false,mostra));
      }
      trave(0,0,.70,.075,.38,.47);
      for(const x of [-.32,.32]) trave(x,0,.065,.80,.90,.95);
  }
  const forma = profilo(m.forma);
  if (m.id==="doghe_loggia") {
    for(let i=0;i<6;i++) {
      // Bordo esterno a filo dell'ingombro e luce reale fra le doghe.
      pezzi.push(prisma(m.superficie,rettangolo,0,(i-2.5)*.17,1,.15,.95,1));
    }
  } else {
    pezzi.push(pezzo(m.superficie,[[.944,.971],[.969,1],[.993,1],[1,.995]].map(([h,k])=>sezione(forma,h,0,0,k,k))));
    if (m.id==="allungabile_capsula") {
      for(const x of [-.095,.095]) pezzi.push(prisma("grafite",rettangolo,x,0,.0018,.988,.998,1));
    }
  }
  return pezzi;
}

/** Il bordo curvo dello schienale abbraccia le ali, fino ai braccioli del modello a forcella. */
function fasciaSchienale(l: number,p: number): Punto[] {
  const curva=Array.from({length:17},(_,i)=>{
    const u=i/8-1;
    return {x:l*.5*u,y:-.50+p*u*u};
  });
  return [...curva,...curva.slice().reverse().map(a=>({x:a.x*.96,y:a.y+.052}))];
}
function pezziSedia(m: Sedia): PezzoPranzo[] {
  const stile=m.schienale, legno=m.struttura, stoffa=m.seduta;
  const pezzi: PezzoPranzo[]=[];
  const tubo = (x:number,y:number,x2:number,y2:number,b:number,h:number,l:number,p:number,materiale=legno) =>
    pezzi.push(asta(materiale,x,y,x2,y2,b,h,l,p,true));
  const blocco = (x:number,y:number,l:number,p:number,b:number,h:number,materiale=legno) =>
    pezzi.push(prisma(materiale,rettangolo,x,y,l,p,b,h));
  if (stile==="paglia") {
    for(const x of [-.41,.41]) {
      blocco(x,.015,.05,.77,0,.035);
      tubo(x,.38,x,.31,.025,.53,.045,.045);
      blocco(x,-.01,.05,.70,.50,.535);
      tubo(x,-.33,x,-.454,.51,.955,.045,.045);
    }
    blocco(0,-.35,.84,.05,0,.035);
  } else if(stile==="fasce") {
    for(const x of [-.42,.42]) for(const k of [-1,1]) tubo(x,.39*k,x,-.34*k,0,.59,.060,.064);
  } else {
    for(const x of [-1,1]) for(const y of [-1,1]) tubo(.399*x,.404*y,.326*x,.285*y,0,.515,.060,.061);
  }

  const forma = stile==="croce" || stile==="pannello" ? "tondo" : stile==="y" || stile==="fusi" ? "botte" : "quadrato";
  if(stile==="doghe") {
    for(let i=0;i<5;i++) pezzi.push(prisma(stoffa,rettangolo,0,-.288+i*.176,1,.168,.485,.53));
  } else if (stile==="paglia") {
    const cornice = "legno";
    for (const x of [-.47,.47]) blocco(x,.04,.06,.92,.478,.54,cornice);
    for (const y of [-.39,.47]) blocco(0,y,.88,.06,.478,.54,cornice);
    // Listelli sottili su due livelli: la seduta conserva i vuoti reali dell’intreccio.
    for (let i=-5;i<=5;i++) blocco(i*.08,.04,.025,.81,.515,.531,stoffa);
    for (let i=-5;i<=5;i++) blocco(0,.04+i*.074,.88,.022,.527,.54,stoffa);
  } else {
    const bordo=profilo(forma);
    pezzi.push(pezzo(stoffa,[[.48,.93],[.492,1],[.523,1],[.540,.956]].map(([h,k])=>sezione(bordo,h,0,.04,k,k*.92))));
  }

  const alto = stile==="pannello" ? .78 : stile==="fasce" ? .73 : .96;
  for(const x of [-1,1]) tubo(.325*x,-.29,.403*x,-.454,.51,alto,.067,.069);
  if (stile==="fusi" || stile==="y" || stile==="croce") {
    const n = stile==="fusi" ? 7 : 2;
    if (stile==="y") tubo(0,-.298,0,-.36,.532,.71,.073,.066);
    for(let i=0; i<n; i++) {
      const u=2*i/(n-1)-1;
      const partenza=stile==="y" ? 0 : stile==="croce" ? -.36*u : .25*u;
      const fine=u*.365;
      const forcella = stile==="y";
      tubo(partenza,forcella ? -.36 : -.298,fine,forcella ? -.35 : -.46+.074*u*u,forcella ? .71 : .532,.955,.045,.052);
    }
    pezzi.push(prisma(legno,fasciaSchienale(stile==="y"?1:.92,stile==="y"?.25:.1),0,0,1,1,.937,1));
  } else if(stile==="scala" || stile==="doghe" || stile==="feritoia") {
    const fasce=stile==="doghe" ? [[.62,.68],[.72,.78],[.82,.88],[.94,1]]
      : stile==="scala" ? [[.63,.697],[.78,.847],[.925,1]] : [[.60,.886],[.944,1]];
    for(const [sopraSeduta,sommo] of fasce)
      pezzi.push(prisma(stile==="feritoia"?stoffa:legno,fasciaSchienale(.90,.07),0,0,1,1,sopraSeduta,sommo));
  } else if(stile==="pannello") {
    const livelli=[[.64,.28],[.67,.54],[.73,.76],[.81,.82],[.90,.73],[.97,.48],[1,.24]];
    pezzi.push(pezzo(legno,livelli.map(([h,l])=>sezione(disco,h,0,-.424,l,.152))));
    pezzi.push(pezzo(stoffa,livelli.map(([h,l])=>sezione(disco,.82+(h-.82)*.88,0,-.382,l*.85,.101))));
  } else if(stile==="imbottito") {
    pezzi.push(prisma(stoffa,fasciaSchienale(.94,.082),0,0,1,1,.555,.986));
    for(let i=0;i<5;i++) {
      const x=(i-2)*.171, y=-.425+.055*(i/2-1)**2;
      pezzi.push(pezzo(stoffa,[[.57,.83],[.594,1],[.974,1],[1,.82]].map(([h,k])=>sezione(disco,h,x,y,.185*k,.131*k))));
    }
  } else if(stile==="paglia") {
    // Griglia aperta fra le traverse: lascia vedere quello che sta dietro la sedia.
    for(const h of [.64,.97]) blocco(0,-.455,.86,.09,h,h+.03,"legno");
    for(let i=-4;i<=4;i++) blocco(i*.084,-.450,.019,.016,.66,.98,stoffa);
    for(let i=0;i<5;i++) blocco(0,-.441,.80,.012,.69+i*.059,.703+i*.059,stoffa);
  } else {
    pezzi.push(prisma(stoffa,fasciaSchienale(.95,.058),0,0,1,1,.744,1));
  }
  if(m.braccioli) {
    for(const x of [-.459,.459]) {
      tubo(x,.21,x,.19,.515,.711,.055,.057);
      blocco(x,-.085,.082,.65,.705,.743);
      tubo(x,-.35,x,-.30,.72,stile==="y"?.956:.82,.061,.055);
    }
  }
  // I modelli hanno una seduta da pranzo a 46 cm anche con schienali di altezze diverse.
  // Se si personalizza l’altezza dell’oggetto, il mobile conserva le proprie proporzioni.
  const quotaSeduta = 46 / m.misure!.altezza;
  for (const pezzo of pezzi) for (const sezione of pezzo.sezioni) {
    const q = sezione.quota;
    sezione.quota = q <= .54 ? q * quotaSeduta / .54 : quotaSeduta + (q - .54) * (1 - quotaSeduta) / .46;
  }
  return pezzi;
}

export function partiPranzo(tipo: string, id?: string): PezzoPranzo[] | undefined {
  if(!id) return;
  if(tipo==="tavolo") {
    const m=tavoloDaCatalogo(id);
    if(m) return pezziTavolo(m);
  } else if(tipo==="sedia") {
    const m=sediaDaCatalogo(id);
    if(m) return pezziSedia(m);
  }
}
