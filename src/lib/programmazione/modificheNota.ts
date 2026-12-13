import {
  sposta,
  togliIntervento,
  siSovrappongono,
  type Giornata,
  type Intervento,
  type Risorsa,
} from "./giornata";
import type { Catalogo } from "./analisiNota";

type Esito = {
  giornata: Giornata;
  descrizione: string;
  errore?: string;
  avvisi: string[];
};
const chiave = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const pulisci = (s: string) =>
  chiave(s).replace(/^(?:il |la |al |nel )?(?:cantiere |commessa )?/, "");
export function modificaNota(
  testo: string,
  g: Giornata,
  c: Catalogo,
  alias = "",
): Esito | null {
  const comando = chiave(testo);
  if (
    !/\b(sposta|annulla|togli|rimuovi|inverti|sostituisci|svuota|lascia tutto uguale)\b/.test(
      comando,
    )
  )
    return null;
  const avvisi: string[] = [];
  const errore = (messaggio: string): Esito => ({
    giornata: g,
    descrizione: "",
    errore: messaggio,
    avvisi,
  });
  const istruzioni = testo
    .trim()
    .split(
      /(?:\n+|;|\s+(?:e poi|poi|e)\s+(?=sposta\b|sostituisci\b|rimuovi\b|togli\b|annulla\b|inverti\b))/i,
    )
    .map((s) => s.trim())
    .filter(Boolean);
  if (istruzioni.length > 1) {
    if (istruzioni.length > 12 || /\bsvuota\b/.test(comando))
      return errore(
        "Usa al massimo 12 comandi. Per svuotare la giornata usa una nota separata.",
      );
    let corrente = g;
    const passaggi: string[] = [];
    for (const [k, riga] of istruzioni.entries()) {
      const esito = modificaNota(riga, corrente, c, alias);
      if (!esito || esito.errore)
        return errore(
          "Passaggio " +
            (k + 1) +
            " · " +
            (esito?.errore ??
              "Separa le nuove assegnazioni dai comandi di modifica."),
        );
      corrente = esito.giornata;
      passaggi.push(k + 1 + ". " + esito.descrizione);
      avvisi.push(...esito.avvisi);
    }
    if (JSON.stringify(g.interventi) === JSON.stringify(corrente.interventi))
      return errore("I comandi si annullano a vicenda.");
    return {
      giornata: corrente,
      descrizione: passaggi.join("\n"),
      avvisi: [...new Set(avvisi)],
    };
  }
  function risolvi(s: string) {
    const key = pulisci(s);
    const valori = alias
      .split("\n")
      .map((l) => l.split("="))
      .filter((a) => a.length === 2 && pulisci(a[0]) === key);
    if (valori.length > 1)
      throw Error("Alias ambiguo. Indica il nome completo.");
    return valori.length ? pulisci(valori[0][1]) : key;
  }
  function scheda(s: string) {
    const k = risolvi(s);
    const risultati = g.interventi.filter(
      (i) =>
        i.tipo === "commessa" &&
        [i.titolo, i.codice, i.indirizzo].some((v) => v && pulisci(v) === k),
    );
    if (!k || risultati.length !== 1)
      throw Error("Indica il codice di un solo cantiere già programmato.");
    return risultati[0];
  }
  function risorsa(s: string): Risorsa {
    const k = risolvi(s);
    const opzioni: Risorsa[] = [
      ...c.persone
        .filter((p) =>
          [p.nome, p.nome + " " + p.cognome].some((n) => chiave(n) === k),
        )
        .map((p) => ({ tipo: "persona" as const, id: p.id })),
      ...c.mezzi
        .filter((m) => [m.nome, m.targa].some((n) => n && chiave(n) === k))
        .map((m) => ({ tipo: "mezzo" as const, id: m.id })),
    ];
    if (!k || opzioni.length !== 1)
      throw Error(
        "Nome ambiguo o non trovato. Usa nome e cognome oppure la targa.",
      );
    return opzioni[0];
  }
  function campo(r: Risorsa) {
    return r.tipo === "persona" ? "persone" : "mezzi";
  }
  function nome(r: Risorsa) {
    const p = c.persone.find((x) => x.id === r.id);
    return r.tipo === "persona" && p
      ? p.nome + " " + p.cognome
      : (c.mezzi.find((m) => m.id === r.id)?.nome ?? "Risorsa");
  }
  function origine(r: Risorsa) {
    const righe = g.interventi.filter((i) => i[campo(r)].includes(r.id));
    if (righe.length !== 1 || righe[0].tipo !== "commessa")
      throw Error(
        "La risorsa deve essere assegnata a un solo cantiere. Usa le schede per scegliere il turno.",
      );
    return righe[0];
  }
  function valida(nuova: Giornata, descrizione: string): Esito {
    for (const i of nuova.interventi) {
      const prima = g.interventi.find((x) => x.id === i.id);
      if (i === prima) continue;
      if (c.commesse.some((x) => x.id === i.orderId && x.chiusa))
        return errore("Commessa chiusa");
      for (const k of ["persone", "mezzi"] as const)
        for (const id of i[k]) {
          if (prima?.[k].includes(id)) continue;
          if (
            k === "persone"
              ? !c.persone.some((p) => p.id === id && !p.assenza)
              : !c.mezzi.some((m) => m.id === id)
          )
            return errore("Risorsa assente o non disponibile");
          for (const altra of nuova.interventi) {
            if (altra === i || !altra[k].includes(id)) continue;
            if (!altra.inizio || !altra.fine || !i.inizio || !i.fine)
              avvisi.push("Verifica gli orari con " + altra.titolo);
            else if (siSovrappongono(i, altra))
              return errore("Sovrapposizione con " + altra.titolo);
          }
        }
    }
    return { giornata: nuova, descrizione, avvisi: [...new Set(avvisi)] };
  }
  try {
    let m = comando.match(/^sposta (.+?) (?:al|nel|a) (.+)$/);
    if (m) {
      const r = risorsa(m[1]),
        da = origine(r),
        a = scheda(m[2]);
      if (a === da) return errore("Assegnazione già presente.");
      return valida(
        sposta(g, r, da.id, a.id),
        nome(r) + " · da " + da.titolo + " a " + a.titolo,
      );
    }
    m = comando.match(/^sostituisci (.+?) con (.+)$/);
    if (m) {
      const da = risorsa(m[1]),
        a = risorsa(m[2]),
        i = origine(da);
      if (da.tipo !== a.tipo || i[campo(a)].includes(a.id))
        return errore(
          "La sostituzione richiede una risorsa dello stesso tipo non ancora assegnata alla scheda.",
        );
      return valida(
        sposta(sposta(g, da, i.id, null), a, null, i.id),
        i.titolo +
          " · rimuovi " +
          nome(da) +
          " e aggiungi " +
          nome(a) +
          (i.capoId === da.id ? ". Scegli un nuovo capo." : ""),
      );
    }
    m = comando.match(
      /^(?:annulla|rimuovi|togli) (?:il |la )?(?:cantiere|commessa) (?:di )?(.+)$/,
    );
    if (m) {
      const i = scheda(m[1]);
      return valida(
        togliIntervento(g, i.id),
        "Rimuovi dalla giornata " +
          i.titolo +
          " con " +
          i.persone.length +
          " persone e " +
          i.mezzi.length +
          " mezzi. La commessa resta aperta.",
      );
    }
    m = comando.match(/^(?:togli|rimuovi) (.+?) (?:dal|da) (.+)$/);
    if (m) {
      const i = scheda(m[2]),
        r = risorsa(m[1]);
      if (!i[campo(r)].includes(r.id))
        return errore("Assegnazione non presente.");
      return valida(
        sposta(g, r, i.id, null),
        "Rimuovi " + nome(r) + " da " + i.titolo,
      );
    }
    m = comando.match(/^inverti (?:le )?squadre(?: (?:tra|di) (.+?) e (.+))?$/);
    if (m) {
      const coppia = m[1]
        ? [scheda(m[1]), scheda(m[2])]
        : g.interventi.filter((i) => i.tipo === "commessa");
      const [a, b] = coppia;
      if (
        coppia.length !== 2 ||
        a === b ||
        !a.persone.length ||
        !b.persone.length
      )
        return errore("Specifica due cantieri diversi con persone assegnate.");
      const scambia = (x: Intervento, y: Intervento) => ({
        ...x,
        persone: [...y.persone],
        capoId: y.capoId,
      });
      return valida(
        {
          ...g,
          interventi: g.interventi.map((i) =>
            i === a ? scambia(a, b) : i === b ? scambia(b, a) : i,
          ),
        },
        "Scambia persone e capi tra " +
          a.titolo +
          " e " +
          b.titolo +
          ". Mezzi e orari restano invariati.",
      );
    }
    if (comando === "svuota giornata" && g.interventi.length)
      return valida(
        { ...g, interventi: [] },
        "Rimuovi tutti i " +
          g.interventi.length +
          " interventi del " +
          g.giorno +
          ".",
      );
    return errore(
      "Modifica non univoca. Indica una sola operazione oppure usa le schede.",
    );
  } catch (e) {
    return errore((e as Error).message);
  }
}
