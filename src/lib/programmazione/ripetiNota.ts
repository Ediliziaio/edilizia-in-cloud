import {
  copiaGiornata,
  spostaGiorno,
  siSovrappongonoDiSicuro,
  type Giornata,
} from "./giornata";

// La sorgente è sempre lo snapshot salvato, mai il testo ancora da confermare.
// «Feriali» sono i giorni dal lunedì al venerdì che non sono festa né chiusura (`chiusure`).
export function ripetiNota(
  testo: string,
  base: Giornata,
  chiusure: ReadonlySet<string> = new Set(),
) {
  const normalizzato = testo
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const esclusione = normalizzato.match(
    / tranne (lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)$/,
  );
  const escludi = esclusione
    ? [
        "domenica",
        "lunedi",
        "martedi",
        "mercoledi",
        "giovedi",
        "venerdi",
        "sabato",
      ].indexOf(esclusione[1])
    : -1;
  const comando = normalizzato.slice(
    0,
    esclusione?.index ?? normalizzato.length,
  );
  const m =
    /^ripeti (?:la )?giornata (?:per ([1-9]\d?) giorni|fino al (\d{2})\/(\d{2})\/(\d{4}))( feriali)?$/.exec(
      comando,
    );
  if (!m)
    throw Error(
      "Usa “Ripeti giornata per 3 giorni” oppure “Ripeti giornata fino al 31/12/2026 feriali” come unico comando.",
    );
  const fino = m[2] ? [m[4], m[3], m[2]].join("-") : null;
  const interventi = base.interventi.filter(
    (i) =>
      i.tipo === "commessa" ||
      i.tipo === "altro" ||
      (i.tipo === "commissione" && !i.fonteId),
  );
  if (!interventi.length) throw Error("Nessuna scheda salvata da ripetere.");
  if (
    interventi.some((i, k) =>
      interventi
        .slice(k + 1)
        .some(
          (j) =>
            i.mezzi.some((id) => j.mezzi.includes(id)) &&
            siSovrappongonoDiSicuro(i, j),
        ),
    )
  )
    throw Error(
      "Controlla le sovrapposizioni dei mezzi nella giornata di origine.",
    );
  const giorni: Giornata[] = [];
  for (let n = 1; n <= 90; n++) {
    const data = spostaGiorno(base.giorno, n);
    const dow = new Date(data + "T12:00:00Z").getUTCDay();
    const feriale = dow !== 6 && dow !== 0 && !chiusure.has(data);
    if (dow !== escludi && (!m[5] || feriale))
      giorni.push(copiaGiornata({ ...base, interventi }, data, new Set()));
    if (giorni.length > 62) break;
    if (fino ? data === fino : giorni.length === Number(m[1])) {
      if (!giorni.length) break;
      return giorni;
    }
  }
  throw Error(
    "Scegli da 1 a 62 giornate nei prossimi 90 giorni con una data valida.",
  );
}
