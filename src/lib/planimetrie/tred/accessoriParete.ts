import type { TipoAccessorio, TipoFinituraElemento, TipoSicurezza } from "../../../../shared/planimetrie/accessoriParete";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

/** x, z fra -0.5 e 0.5; y è una frazione dell'altezza fisica, partendo dal bordo superiore. */
export function costruisciAccessorio(tipo: TipoAccessorio | TipoFinituraElemento | TipoSicurezza, centro: {x: number; z: number}, r: number,
  l: number, p: number, h: number, mesh: (materiale: string) => CostruttoreMesh) {
  if (Math.min(l, p, h) <= 0) return;
  const spessori = { portarotolo: .14, portasciugamani: .36, appendino: .065, cestello_doccia: .075, cappa: .62, cappa_integrata:.065, nicchia_doccia:.36, soglia:h, coprifilo:h, controsoffitto:.12, rilevatore_fumo:.045, rilevatore_co:.09, sensore_allagamento:.025 };
  const spessore = Math.min(h, spessori[tipo]);
  const c = Math.cos(r), s = Math.sin(r);
  const punto = ([x, y, z]: V3): V3 => [centro.x + x*l*c - z*p*s, h+y*spessore, centro.z + x*l*s + z*p*c];
  const tubo = (mat: string, punti: V3[], raggio: number, passi = 12) =>
    mesh(mat).tubo(punti.map(punto), raggio, passi);
  const box = (mat: string, x: number, y: number, z: number, w: number, d: number, a: number) =>
    mesh(mat).scatola(centro.x, centro.z, h+y*spessore, w*l, d*p, a*spessore, r, x*l, z*p, 0,
      Math.min(.003, w*l/8, d*p/8, a*spessore/8));
  const raggio = Math.min(.006, l*.045, p*.07, spessore*.09);
  switch (tipo) {
    case "portarotolo": {
      box("inox", -.40, -.53, -.46, .20, .08, .30);
      tubo("inox", [[-.40,-.38,-.42],[-.40,-.38,.08],[.44,-.38,.08],[.44,-.30,.08]], raggio);
      const rRotolo = Math.min(.42*p, spessore*.38, l*.32);
      tubo("carta", [[-.28,-.40,.07],[.34,-.40,.07]], rRotolo, 36);
      tubo("rovere_chiaro", [[.34,-.40,.07],[.345,-.40,.07]], rRotolo*.31, 20);
      box("carta", .03, -.93, .07 + rRotolo/p, .60, .008, .51);
      return;
    }
    case "portasciugamani": {
      for (const x of [-.45,.45]) {
        box("inox", x, -.15, -.47, .09, .06, .15);
        tubo("inox", [[x,-.075,-.45],[x,-.075,.28]], raggio);
      }
      tubo("inox", [[-.47,-.075,.28],[.47,-.075,.28]], raggio);
      box("lino_avorio", -.07,-1,.37,.55,.18,.92);
      box("lino_avorio", -.07,-.72,.17,.55,.15,.66);
      box("tessuto", -.07,-.93,.471,.55,.012,.035);
      return;
    }
    case "appendino":
      box("rovere_chiaro", 0,-1,-.45,.94,.10,1);
      tubo("inox", [[0,-.57,-.43],[0,-.57,.27],[0,-.25,.40]], raggio*1.25, 18);
      return;
    case "cestello_doccia": {
      for (const x of [-.40,.40]) box("inox", x,-.58,-.47,.11,.06,.57);
      for (const y of [-.13,-.88]) {
        tubo("inox", [[-.47,y,-.45],[-.47,y,.37],[-.43,y,.44],[.43,y,.44],[.47,y,.37],[.47,y,-.45],[-.47,y,-.45]], raggio*.75);
      }
      for (const x of [-.40,-.30,-.20,-.10,0,.10,.20,.30,.40]) {
        tubo("inox", [[x,-.16,-.43],[x,-.92,-.43],[x,-.92,.40],[x,-.14,.40]], raggio*.46, 8);
      }
      return;
    }
    case "soglia":
      box("bordo_travertino",0,-1,0,1,1,1);
      return;
    case "coprifilo": {
      const fascia = Math.min(.06,l/6);
      for (const segno of [-1,1]) box("rovere_chiaro",segno*(.5-fascia/l/2),-1,0,fascia/l,1,1-fascia/h);
      box("rovere_chiaro",0,-fascia/h,0,1,1,fascia/h);
      return;
    }
    case "controsoffitto":
      box("soffitto",0,-1,0,1,1,1);
      return;
    case "rilevatore_fumo": {
      const anello = (y: number, raggio: number) => Array.from({length: 40}, (_,i) => {
        const a = 2*Math.PI*i/40;
        return punto([raggio*Math.cos(a),y,raggio*Math.sin(a)]);
      });
      const corpo = mesh("ceramica"), base = anello(0,.5), sotto = anello(-1,.41);
      corpo.poligono(base,[0,1,0]);
      corpo.poligono(sotto,[0,-1,0]);
      for (let i=0;i<base.length;i++) {
        const j=(i+1)%base.length;
        corpo.quad(base[i],base[j],sotto[j],sotto[i],[base[i][0]-centro.x,0,base[i][2]-centro.z]);
      }
      for (let i=0;i<8;i++) {
        const a=Math.PI*i/4;
        tubo("grafite", [[.33*Math.cos(a),-1,.33*Math.sin(a)],[.33*Math.cos(a+.38),-1,.33*Math.sin(a+.38)]],.0015);
      }
      return;
    }
    case "rilevatore_co":
      box("ceramica",0,-1,0,1,1,1);
      box("grafite",0,-.5,.45,.58,.11,.31);
      for (let i=0;i<4;i++) box("grafite",-.22+i*.15,-.79,.5,.065,.025,.13);
      return;
    case "sensore_allagamento":
      box("ceramica",0,-.88,0,1,1,.88);
      box("grafite",0,-.02,-.12,.13,.13,.022);
      for (const x of [-.33,.33]) box("inox",x,-1,.23,.12,.24,.13);
      return;
    case "nicchia_doccia":
      // Elemento prefabbricato in una controparete: il fondo arretrato resta dentro il suo ingombro.
      box("bordo_travertino",0,-1,-.48,1,.04,1);
      for (const x of [-.47,.47]) box("bordo_travertino",x,-1,0,.06,1,1);
      for (const y of [-1,-.07]) box("bordo_travertino",0,y,0,.88,1,.07);
      box("luce_calda",0,-.085,.33,.78,.025,.015);
      return;
    case "cappa_integrata":
      box("inox",0,-.90,0,1,1,.90);
      box("grafite",0,-1,.03,.80,.75,.10);
      for(let i=0;i<14;i++) box("inox",(i-6.5)*.047,-1,.03,.014,.67,.016);
      for(const x of [-.44,.44]) box("luce_calda",x,-.96,.27,.055,.12,.06);
      return;
    case "cappa": {
      // Canopy con quattro falde continue fra camino e visiera.
      const inferiore: V3[] = [[-.5,-.80,-.5],[.5,-.80,-.5],[.5,-.80,.5],[-.5,-.80,.5]];
      const superiore: V3[] = [[-.17,-.58,-.495],[.17,-.58,-.495],[.17,-.58,-.105],[-.17,-.58,-.105]];
      const inox = mesh("inox");
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const a = punto(inferiore[i]), b = punto(superiore[i]), c = punto(superiore[j]), d = punto(inferiore[j]);
        inox.quad(a, b, c, d, [0, 0, 0]);
      }
      box("inox",0,-.58,-.30,.34,.39,.58);
      box("inox",0,-.97,0,1,1,.17);
      box("grafite",0,-1,.01,.69,.59,.032);
      for (let i=0;i<14;i++) box("inox", (i-6.5)*.045,-1,.01,.014,.57,.013);
      for (const x of [-.39,.39]) box("luce_calda", x,-.995,.18,.06,.14,.025);
      for (let i=0;i<3;i++) box("grafite", .31+i*.045,-.92,.497,.025,.006,.025);
      return;
    }
  }
}
