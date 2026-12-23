/** Aspetto illustrativo condiviso tra editor e documento, separato dalle misure. */
export type CoperturaFv = "tegole" | "antracite" | "lamiera";
export const copertureFv: ReadonlyArray<{ valore: CoperturaFv; nome: string }> = [
  { valore: "tegole", nome: "Tegole naturali" },
  { valore: "antracite", nome: "Tegole antracite" },
  { valore: "lamiera", nome: "Lamiera grigia" },
];
export function coperturaValidaFv(v: unknown): v is CoperturaFv {
  return copertureFv.some(c => c.valore === v);
}
export function aspettoTettoFv(copertura?: CoperturaFv, industriale = false) {
  const tipo = copertura ?? (industriale ? "lamiera" : "tegole");
  return { tipo, colore: tipo === "tegole" ? "#ba6845" : tipo === "antracite" ? "#515963" : "#829099", parete: "#eee9dd", pannello: "#122332", cornice: "#88959f" };
}
/** La prima inquadratura privilegia la falda con più pannelli, poi l’area. */
export function azimutVistaTettoFv(falde: Array<{ id: string; azimut: number | null; area: number; pendenza?: number | null }>, pannelli: Array<{ faldaId: string }>) {
  const conta = new Map<string, number>();
  for (const p of pannelli) conta.set(p.faldaId, (conta.get(p.faldaId) ?? 0) + 1);
  const principale = [...falde].sort((a, b) => (conta.get(b.id) ?? 0) - (conta.get(a.id) ?? 0) || b.area - a.area)[0];
  // Un tetto piano o quasi (i capannoni hanno 1-3 gradi per l'acqua) non guarda da nessuna parte: si parte da sud, come le file sui supporti.
  return ((principale?.pendenza ?? 90) < 5 ? 180 : principale?.azimut ?? 180) + 25;
}

/** Motivi illustrativi in metri, condivisi tra facciate WebGL e tavole SVG. */
export function dettagliFacciata(l: number, h: number, industriale: boolean) {
  const parti: Array<{ x: number; z: number; w: number; a: number; colore: string }> = [];
  function rett(x: number, z: number, w: number, a: number, colore: string) {
    parti.push({ x, z, w, a, colore });
  }
  if (h < 2.5 || l < 3.5) return parti;
  rett(0, 0, l, .34, "#979c9c");
  rett(0, h - .18, l, .18, "#485867");
  function vetro(x: number, z: number, w: number, a: number) {
    rett(x, z, w, a, "#374c59");
    rett(x+.065, z+.065, w-.13, a-.13, "#678ba1");
    rett(x+.065, z+a*.56, w-.13, a*.44-.08, "#a2c2d1");
    rett(x+w/2-.025, z, .05, a, "#e5e9e9");
    rett(x-.06, z-.07, w+.12, .07, "#b8b8b2");
  }
  if (industriale) {
    const n = Math.min(64, Math.ceil(l/3));
    for (let i=0; i<n; i++) {
      const w=l/n;
      rett(i*w, .34, .04, h-.52, "#a3afb5");
      vetro(i*w+.16, h*.71, w-.32, Math.min(1.25,h*.17));
    }
    if (l>=9 && h>=5) {
      const x=l/2-2, a=Math.min(4.5,h*.62);
      rett(x-.13,0,4.26,a+.13,"#394a56");
      rett(x,0,4,a,"#8395a0");
      for(let z=.4;z<a-.04;z+=.4) rett(x,z,4,.034,"#526673");
    }
  } else {
    const n=Math.max(1,Math.min(5,Math.floor(l/4.2))), livelli=Math.min(8,Math.max(1,Math.floor((h+.35)/3)));
    for(let i=0;i<n;i++) for(let j=0;j<livelli;j++) {
      const x=l*(i+.5)/n, z=j*h/livelli;
      if (j===0 && n>=3 && i===Math.floor(n/2)) {
        const a=Math.min(2.2,h/livelli-.3);
        rett(x-.61,0,1.22,a+.1,"#e6dfd1");
        rett(x-.52,0,1.04,a,"#425654");
        rett(x-.41,a*.54,.82,a*.4,"#9eb8bc");
        rett(x+.36,.96,.08,.08,"#d1b582");
        continue;
      }
      vetro(x-.57,z+.86,1.14,Math.min(1.35,h/livelli*.8-.86));
      for(const lato of [-.88,.61]) rett(x+lato,z+.86,.27,Math.min(1.35,h/livelli*.8-.86),"#49615e");
    }
  }
  return parti;
}
