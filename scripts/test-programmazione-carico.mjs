// node scripts/test-programmazione-carico.mjs
// Cataloghi sintetici, stessi casi a ogni esecuzione. Durate locali, senza rete.
import { build } from "esbuild";
import assert from "node:assert/strict";
const { outputFiles } = await build({
  entryPoints: ["src/lib/programmazione/analisiNota.ts"],
  write: false,
  bundle: true,
  platform: "node",
  format: "esm",
});
const { analizza, prepara } = await import(
  "data:text/javascript;base64," +
    Buffer.from(outputFiles[0].contents).toString("base64")
);
const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const nomi = [
  "Marco",
  "Andrea",
  "Luca",
  "Mario",
  "Giulia",
  "Davide",
  "Sergio",
  "Carlo",
  "Ionut",
  "Nicola",
];
const cognomi = [
  "Neri",
  "Romano",
  "Ferrari",
  "Gallo",
  "Santini",
  "Barbieri",
  "Fontana",
  "Costa",
  "Grassi",
  "Moretti",
  "Pellegrini",
  "Gatti",
  "Martini",
  "Serra",
  "Vitali",
  "Longo",
  "Orlando",
  "Riva",
  "Rinaldi",
  "Mancini",
];
const persone = seq(200, (i) => ({
  id: "p" + i,
  nome: nomi[i % 10],
  cognome: cognomi[Math.floor(i / 10)],
  assenza: null,
}));
const commesse = seq(200, (i) => ({
  id: "c" + i,
  codice: "CM" + (1000 + i),
  cliente: "Condominio " + (1000 + i),
}));
const squadre = seq(50, (i) => ({
  id: "s" + i,
  nome: "Squadra " + (i + 1),
  componenti: persone.slice(i * 4, i * 4 + 4).map((p) => p.id),
}));
const mezzi = seq(50, (i) => ({
  id: "m" + i,
  nome: "Furgone " + (i + 1),
  targa: "AA" + (100 + i) + "ZZ",
}));
const catalogo = { persone, commesse, squadre, mezzi };
const alias = squadre
  .map((s, i) => "Gruppo" + (i + 1) + " = " + s.nome)
  .join("\n");
for (const n of [1, 5, 10, 25, 50]) {
  const tempi = [];
  let corrette = 0;
  for (let k = 0; k < 23; k++) {
    const g = {
      giorno: new Date(Date.UTC(2026, 11, k + 1)).toISOString().slice(0, 10),
      interventi: [],
    };
    const attese = seq(n, (i) => {
      const j = (i + k) % 50,
        c = commesse[(i + 7 * k) % 200],
        m = mezzi[j],
        s = squadre[j],
        p = persone[j * 4];
      const soggetto =
        i % 3 === 0
          ? p.nome + " " + p.cognome
          : i % 3 === 1
            ? s.nome
            : "Gruppo" + (j + 1);
      return {
        testo: [c.codice, soggetto, m.targa, "08:00-12:00"].join(" "),
        orderId: c.id,
        mezzi: [m.id],
        persone: i % 3 === 0 ? [p.id] : s.componenti,
      };
    });
    const t = performance.now();
    const righe = analizza(
      attese.map((a) => a.testo).join("\n\n"),
      catalogo,
      g.giorno,
      alias,
    );
    const r = prepara(g, righe, catalogo);
    if (k >= 3) tempi.push(performance.now() - t);
    assert.deepEqual(r.errori, []);
    assert.equal(r.giornata.interventi.length, n);
    r.giornata.interventi.forEach((x, i) => {
      for (const campo of ["orderId", "persone", "mezzi"])
        assert.deepEqual(x[campo], attese[i][campo]);
      if (k >= 3) corrette++;
    });
    assert.equal(prepara(r.giornata, righe, catalogo).giornata, r.giornata);
    const indisponibile = {
      ...catalogo,
      persone: persone.map((p) =>
        attese.at(-1).persone.includes(p.id)
          ? { ...p, assenza: "In ferie" }
          : p,
      ),
    };
    const bloccata = prepara(g, righe, indisponibile);
    assert.ok(bloccata.errori.length > 0);
    assert.equal(bloccata.giornata, g);
  }
  tempi.sort((a, b) => a - b);
  console.log({
    cantieri: n,
    corrette,
    p50: tempi[9].toFixed(2),
    p95: tempi[18].toFixed(2),
  });
}
assert.throws(
  () =>
    analizza(
      seq(51, (i) => "CM" + (1000 + i)).join("\n\n"),
      catalogo,
      "2026-12-14",
    ),
  /50 blocchi/,
);

// Trenta giornate per impresa. I blocchi testuali restano al massimo 50 per
// analisi, come nell'editor. Le schede confluiscono nella stessa giornata.
for (const organico of [5, 20, 50, 100, 300, 500]) {
  const numero = organico===500?200:Math.min(100, Math.ceil(organico / 3));
  const staff = seq(organico, (i) => ({
    id: "staff" + i,
    nome: nomi[i % 10],
    cognome: "Famiglia" + i,
    assenza: null,
  }));
  const gruppi = seq(numero, (i) => ({
    id: "g" + i,
    nome: "Equipaggio " + (i + 1),
    componenti: staff.slice(Math.floor(i*organico/numero), Math.floor((i+1)*organico/numero)).map((p) => p.id),
  }));
  const flotta = seq(numero, (i) => ({
    id: "auto" + i,
    nome: "Daily " + (i + 1),
    targa: "ZZ" + (100 + i) + "AA",
  }));
  const tenant = { commesse, persone: staff, squadre: gruppi, mezzi: flotta };
  const durate = [];
  let assegnazioni = 0;
  for (let d = 0; d < 30; d++) {
    const giorno = new Date(Date.UTC(2026, 11, 14 + d))
      .toISOString()
      .slice(0, 10);
    let piano = { giorno, interventi: [] };
    const t = performance.now();
    for (let offset = 0; offset < numero; offset += 50) {
      const frasi = gruppi
        .slice(offset, offset + 50)
        .map((s, k) =>
          [
            commesse[(d + offset + k) % 200].codice,
            s.nome,
            flotta[offset + k].targa,
            "08:00-16:00",
          ].join(" "),
        );
      const proposte = analizza(frasi.join("\n\n"), tenant, giorno);
      const esito = prepara(piano, proposte, tenant);
      assert.deepEqual(esito.errori, []);
      piano = esito.giornata;
      assert.equal(prepara(piano, proposte, tenant).giornata, piano);
    }
    durate.push(performance.now() - t);
    assert.equal(piano.interventi.length, numero);
    assert.equal(
      new Set(piano.interventi.flatMap((i) => i.persone)).size,
      organico,
    );
    for (const [k, i] of piano.interventi.entries()) {
      assert.deepEqual(i.persone, gruppi[k].componenti);
      assert.deepEqual(i.mezzi, [flotta[k].id]);
      assert.equal(i.orderId, commesse[(k + d) % 200].id);
      assegnazioni += i.persone.length;
    }
  }
  durate.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      organico,
      cantieri: numero,
      giornate: 30,
      assegnazioni,
      p95conRetryMs: +durate[28].toFixed(2),
    }),
  );
}
