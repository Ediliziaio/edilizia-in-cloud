/** I colori delle cartelle. L'arancione non c'è: dice quale è scelta. Il grigio nemmeno: dice che è vuota. */
export type TintaCartella = "blu" | "cielo" | "acqua" | "verde" | "oro";

const senzaAccenti = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** L'argomento lo dice il nome. L'ordine conta: «Fatture e contratti» è di soldi. */
const ARGOMENTI: [TintaCartella, RegExp][] = [
  ["oro", /fattur|pagament|contabil|ricevut|bonific|finanz|cost[io]|banc|\bsal\b|\biva\b|detrazion|bolle|\bddt\b/],
  ["verde", /certific|garanz|sicurezz|\bpos\b|\bpsc\b|durc|verbal|collaud|conformit|dichiaraz|manutenz/],
  ["cielo", /foto|render|immagin|video|media|rilievo|sopralluog|campion/],
  ["acqua", /pratic|permess|comune|\bcila\b|\bscia\b|progett|disegn|tavol|tecnic|planimetr|catalog|sched|prodott|manual/],
  ["blu", /contratt|preventiv|offert|ordin|client|commess|legal/],
];
const ALTRE: TintaCartella[] = ["blu", "acqua", "cielo", "verde"];

/** Sempre lo stesso colore per lo stesso nome, in ogni pagina: la cartella si ritrova a colpo d'occhio. */
export function tintaCartella(nome: string): TintaCartella {
  const n = senzaAccenti(nome);
  const argomento = ARGOMENTI.find(([, parole]) => parole.test(n));
  if (argomento) return argomento[0];
  let somma = 0;
  for (const c of n) somma = (somma * 31 + c.charCodeAt(0)) >>> 0;
  return ALTRE[somma % ALTRE.length];
}
