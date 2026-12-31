export const tipiMovimento = [
  "Incasso",
  "Costo",
  "Rimborso",
  "Storno costo",
] as const;
export type Movimento = {
  id: string;
  pratica: string;
  giorno: string;
  importo: number;
  tipo: (typeof tipiMovimento)[number];
  servizio: string;
  titolo: string;
  voce: string;
  partner: string;
};
export function centesimi(valore: string) {
  const s = valore.trim().replace(",", ".");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null;
  const [e, c = ""] = s.split(".");
  const n = Number(e) * 100 + Number(c.padEnd(2, "0"));
  return n > 2147483647 ? null : n;
}
export function saldo(righe: Movimento[]) {
  let incassi = 0,
    rimborsi = 0,
    costi = 0;
  const pagate = new Set<string>(),
    registrate = new Set<string>();
  for (const m of righe) {
    switch (m.tipo) {
      case "Incasso":
        incassi += m.importo;
        pagate.add(m.pratica);
        break;
      case "Rimborso":
        rimborsi += m.importo;
        break;
      case "Costo":
        costi += m.importo;
        registrate.add(m.pratica);
        break;
      case "Storno costo":
        costi -= m.importo;
        break;
    }
  }
  const ricavi = incassi - rimborsi,
    margine = ricavi - costi;
  const mancanti = [...pagate].filter((p) => !registrate.has(p)).length;
  return {
    incassi,
    rimborsi,
    ricavi,
    costi,
    margine,
    mancanti,
    percentuale: ricavi > 0 && !mancanti ? margine / ricavi : null,
  };
}
