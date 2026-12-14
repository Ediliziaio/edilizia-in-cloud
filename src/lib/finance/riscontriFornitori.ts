export interface Debito {
  id: string;
  nome: string;
  numero: string;
  data: string;
  residuo: number;
  rate: number[];
  pagata?: boolean;
  fornitore?: string | null;
  piva?: string | null;
}
export interface Fonte {
  tipo: "Banca" | "Prima nota" | "Ri.Ba." | "Nota di credito";
  id: string;
  nome: string;
  testo: string;
  data?: string;
  importo: number;
  numero?: string | null;
  fornitore?: string | null;
  piva?: string | null;
  vincolata?: boolean;
}
const parole = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
const compatto = (s: string) => parole(s).replaceAll(" ", "");
const nome = (s: string) => compatto(s).replace(/(SRLS|SRL|SPA|SAS|SNC)$/, "");
const cent = (x: number) => Math.round(x * 100);
const giorno = (d: string) => Date.parse(d) / 86400000;

// Gli importi sono un indice di ricerca, mai una prova di pagamento.
function variante(n: string, r: string) {
  const parti = n.toUpperCase().match(/[0-9]+/g) ?? [];
  const esteso = compatto(n)
    .replace(/^FPR|^FTV/, "")
    .replace(/^0+/, "");
  const breve = compatto(r).replace(/^0+/, "");
  if (!breve || breve === "26" || breve === "2026") return false;
  return (
    esteso === breve ||
    (breve.length >= 4 && esteso.endsWith(breve)) ||
    (parti.length > 0 &&
      String(Number(parti[0])) === breve &&
      breve.length >= 2)
  );
}

export function confrontaFornitori(debiti: Debito[], fonti: Fonte[]) {
  const indice = new Map<number, Fonte[]>();
  for (const f of fonti) {
    const k = cent(f.importo);
    if (!Number.isSafeInteger(k) || k <= 0) continue;
    if (!indice.has(k)) indice.set(k, []);
    indice.get(k)!.push(f);
  }
  const usi = new Map<string, Set<string>>();
  const righe = debiti
    .filter((d) => cent(d.residuo) > 0)
    .map((d) => {
      const importi = new Set(
        [d.residuo, ...d.rate]
          .map(cent)
          .filter((n) => n > 0 && n <= cent(d.residuo)),
      );
      const prove = [...importi].flatMap((k) =>
        (indice.get(k) ?? []).flatMap((f) => {
          if (f.fornitore && d.fornitore && f.fornitore !== d.fornitore)
            return [];
          if (f.piva && d.piva && f.piva !== d.piva) return [];
          const anticipo = f.data ? giorno(d.data) - giorno(f.data) : 0;
          if (anticipo > 90 || (f.tipo === "Nota di credito" && anticipo > 0))
            return [];
          const a = nome(d.nome),
            b = nome(f.nome);
          const identita = Boolean(
            (d.fornitore && f.fornitore === d.fornitore) ||
            (d.piva && d.piva === f.piva),
          );
          const causale = " " + parole(f.testo) + " ";
          const ragione = parole(d.nome).replace(
            / (?:S ?R ?L ?S?|S ?P ?A|S ?N ?C|S ?A ?S)$/,
            "",
          );
          const inCausale =
            !b && ragione.length >= 4 && causale.includes(" " + ragione + " ");
          const parziale =
            a !== b &&
            Math.min(a.length, b.length) >= 5 &&
            (a.startsWith(b) || b.startsWith(a));
          if (!identita && !(a && a === b) && !inCausale && !parziale)
            return [];
          const num = compatto(d.numero);
          const numero = f.numero ? compatto(f.numero) : "";
          const esatto =
            !!num &&
            (numero
              ? num === numero
              : new RegExp(
                  "(?:^| )(?:FATTURA|FATT|FT|FAT|FATTURE) (?:N |NR )?" +
                    parole(d.numero).replaceAll(" ", " +") +
                    "(?: |$)",
                ).test(causale));
          const breve = !!numero && variante(d.numero, numero) && !esatto;
          // Una quota ricorrente dello stesso fornitore può appartenere a decine di fatture.
          if (f.tipo === "Ri.Ba." && !esatto && !breve) return [];
          const key = f.tipo + ":" + f.id;
          if (!usi.has(key)) usi.set(key, new Set());
          usi.get(key)!.add(d.id);
          const motivi: string[] = [];
          if (f.vincolata)
            motivi.push("Già collegato o parzialmente utilizzato");
          if (parziale && !identita) motivi.push("Nome abbreviato");
          if (anticipo > 0) motivi.push("Anticipo di " + anticipo + " giorni");
          if (f.tipo === "Nota di credito")
            motivi.push("Verifica il riferimento della nota");
          if (f.tipo !== "Nota di credito")
            motivi.push(
              esatto
                ? "Numero coincidente"
                : breve
                  ? "Numero abbreviato"
                  : numero
                    ? "Numero diverso"
                    : "Numero non confermato",
            );
          if (k !== cent(d.residuo)) motivi.push("Importo di una rata");
          return [{ fonte: f, motivi, key }];
        }),
      );
      return { debito: d, prove };
    });
  for (const { debito, prove } of righe) {
    for (const p of prove) {
      if (usi.get(p.key)!.size > 1) p.motivi.push("Più fatture candidate");
      if (
        debito.pagata ||
        prove.some(
          (q) => q !== p && cent(q.fonte.importo) === cent(p.fonte.importo),
        )
      )
        p.motivi.push("Verifica possibile doppione");
    }
  }
  return righe.sort(
    (a, b) =>
      Number(!!b.prove.length) - Number(!!a.prove.length) ||
      a.debito.data.localeCompare(b.debito.data),
  );
}

interface Scadenza {
  fattura_ricevuta_id: string | null;
  stato: string;
  importo: number | null;
  scadenza: string | null;
  pagata_il: string | null;
}

// Due rate uguali. La data del pagamento della prima coincide con la seconda ancora aperta.
export function controllaRate(rate: Scadenza[]) {
  const chiuse = new Map<string, Scadenza>();
  const chiave = (r: Scadenza, data: string) =>
    [r.fattura_ricevuta_id, cent(Number(r.importo)), data].join("/");
  for (const r of rate) {
    if (
      r.stato === "pagata" &&
      r.fattura_ricevuta_id &&
      r.pagata_il &&
      r.scadenza &&
      r.scadenza !== r.pagata_il &&
      Number(r.importo) > 0
    )
      chiuse.set(chiave(r, r.pagata_il), r);
  }
  const avvisi = new Map<string, string>();
  for (const r of rate) {
    if (!r.fattura_ricevuta_id || r.stato !== "da_pagare" || !r.scadenza)
      continue;
    const altra = chiuse.get(chiave(r, r.scadenza));
    if (altra)
      avvisi.set(
        r.fattura_ricevuta_id,
        "Il pagamento del " +
          r.scadenza +
          " risulta sulla rata del " +
          altra.scadenza +
          ". Verifica le due quote di pari importo prima di registrare altri pagamenti.",
      );
  }
  return avvisi;
}
