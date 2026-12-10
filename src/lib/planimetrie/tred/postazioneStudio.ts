import type { CostruttoreMesh } from "./costruttore";
import { cuscinoImbottito } from "./divanoLino";
import type { V3 } from "./tipi";

type Centro = { x: number; z: number };
type Materiale = (nome: string) => CostruttoreMesh;

/** Una postazione guarda verso +Z, sia in pianta sia nella stanza. */
function spazio(centro: Centro, rotazione: number, materiale: Materiale) {
  const c = Math.cos(rotazione), s = Math.sin(rotazione);
  const punto = (x: number, y: number, z: number): V3 => [centro.x + x*c - z*s, y, centro.z + x*s + z*c];
  const scatola = (mat: string, x: number, base: number, z: number, l: number, h: number, p: number, r = 0) =>
    materiale(mat).scatola(centro.x, centro.z, base, l, p, h, rotazione, x, z, 0, r);
  const tubo = (mat: string, linea: V3[], raggio: number, lati = 10) =>
    materiale(mat).tubo(linea.map(([x,y,z]) => punto(x,y,z)), raggio, lati);
  return { punto, scatola, tubo };
}

export function costruisciScrivaniaStudio(modello: "rovere_monitor" | "scrittoio_cannettato", centro: Centro, r: number,
  l: number, p: number, h: number, materiale: Materiale) {
  const { scatola, tubo } = spazio(centro, r, materiale);
  const spessore = Math.min(.032, h * .07);
  const pc = modello === "rovere_monitor";
  scatola(pc ? "rovere_chiaro" : "legno", 0, h-spessore, 0, l, spessore, p, Math.min(.018, p*.04));
  if (pc) {
    for (const lato of [-1, 1]) {
      const x = lato*l*.40;
      scatola("grafite", x, 0, 0, l*.062, h*.038, p*.85, .012);
      scatola("grafite", x, h*.038, 0, l*.038, h*.53, p*.115, .006);
      scatola("inox", x, h*.568, 0, l*.030, h*.432-spessore, p*.095, .004);
    }
    const mw = Math.min(.68, l*.64), mh = mw*9/16;
    const z = -p*.26, basso = h + mh*.24;
    scatola("inox", 0, h, z, mw*.36, .012, p*.21, .006);
    scatola("grafite", 0, h+.012, z-.005, mw*.085, basso-h+mh*.52-.012, p*.054, .004);
    scatola("grafite", 0, basso, z, mw, mh, p*.035, .009);
    scatola("schermo", 0, basso+mh*.026, z+p*.018, mw*.97, mh*.931, p*.003, .004);
    const kw = Math.min(.43, l*.36), kd = Math.min(.145, p*.28);
    scatola("grafite", -.015*l, h, p*.16, kw, .012, kd, .005);
    for (let i=0; i<4; i++) for (let j=0; j<10; j++) {
      scatola("guarnizione", -.015*l + (j-4.5)*kw*.091, h+.012, p*.16+(i-1.5)*kd*.22, kw*.078, .003, kd*.174, .001);
    }
    scatola("guarnizione", l*.212, h, p*.16, Math.min(.062,l*.075), .027, Math.min(.106,p*.18), .012);
    return;
  }

  // Scrittoio leggero: quattro gambe rastremate, cassetto frontale e sottomano.
  const g = Math.min(.024, l*.031, p*.05);
  for (const lato of [-1, 1]) for (const segno of [-1, 1]) {
    tubo("ottone", [[lato*l*.432,g,segno*p*.407],[lato*l*.428,h*.08,segno*p*.402]], g*.67);
    tubo("legno", [[lato*l*.428,h*.08,segno*p*.402],[lato*l*.394,h-spessore,segno*p*.354]], g);
  }
  scatola("legno", 0, h*.78, 0, l*.84, h*.22-spessore, p*.78, .009);
  const n = Math.max(6, Math.min(48, Math.round(l/.035)));
  for (let i=0; i<n; i++) {
    const x = ((i+.5)/n-.5)*l*.83;
    scatola("rovere_chiaro", x, h*.785, p*.396, l*.70/n, h*.21-spessore, p*.023, .003);
  }
  scatola("ottone", 0, h*.866, p*.417, l*.115, h*.020, p*.025, .003);
  scatola("tessuto_cuscino", -.03*l, h, p*.06, l*.54, .005, p*.58, .002);
  scatola("carta", -.294*l, h+.006, -.19*p, l*.16, .012, p*.30, .002);
  scatola("libro_verde", -.294*l, h+.018, -.19*p, l*.166, .002, p*.31);
  tubo("ottone", [[.32*l,h+.005,p*.11],[.35*l,h+.005,-p*.13]], Math.min(.004,p*.012));
}

export function costruisciSediaOperativa(centro: Centro, r: number, l: number, p: number, h: number, materiale: Materiale) {
  const { punto, scatola, tubo } = spazio(centro, r, materiale);
  const unita = Math.min(l,p,h);
  const ruota = unita*.048;
  for (let i=0; i<5; i++) {
    const a = Math.PI*2*i/5+Math.PI/2, x = Math.cos(a)*l*.435, z = Math.sin(a)*p*.435;
    tubo("grafite", [[0,h*.14,0],[x*.6,h*.105,z*.6],[x,ruota*1.65,z]],unita*.030);
    tubo("guarnizione", [[x-ruota*.48,ruota,z],[x+ruota*.48,ruota,z]],ruota,16);
  }
  tubo("inox", [[0,h*.12,0],[0,h*.44,0]],unita*.034);
  scatola("grafite", 0,h*.38,-p*.015,l*.53,h*.051,p*.52,.015);
  cuscinoImbottito(materiale("tessuto"), punto(0,h*.452,0),r,[l*.79,h*.092,p*.77]);
  for (const segno of [-1,1]) {
    const x = segno*l*.433;
    tubo("grafite",[[segno*l*.33,h*.42,-p*.05],[x,h*.49,-p*.05],[x,h*.62,-p*.05]],unita*.018);
    scatola("guarnizione",x,h*.617,0,l*.094,h*.032,p*.37,.012);
  }
  // Telaio curvo e maglia attraversabile dalla luce; i fili seguono la stessa superficie.
  const dorso = (u: number, t: number): V3 => [
    u*l*(.332+.047*Math.sin(Math.PI*t)), h*(.49+t*.494),
    p*(-.362-.082*t+.085*Math.sin(Math.PI*t)+.086*u*u),
  ];
  const filo = unita*.0026;
  for (let i=0; i<=16; i++) {
    const u = i/8-1;
    tubo(i===0 || i===16 ? "grafite" : "tessuto_divano",
      Array.from({length:8},(_,j)=>dorso(u,j/7)),i===0 || i===16 ? unita*.019 : filo,6);
  }
  for (let i=0;i<=13;i++) {
    const t = i/13;
    tubo(i===0 || i===13 ? "grafite" : "tessuto_divano",
      Array.from({length:9},(_,j)=>dorso(j/4-1,t)),i===0 || i===13 ? unita*.019 : filo,6);
  }
  tubo("grafite", [[0,h*.405,-p*.14],[0,h*.46,-p*.38],dorso(0,.27)],unita*.026);
}
