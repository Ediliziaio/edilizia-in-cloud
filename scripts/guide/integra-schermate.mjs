import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const durate = JSON.parse(readFileSync(new URL("./durate.json", import.meta.url), "utf8"));
const immagini = JSON.parse(readFileSync(new URL("./schermate-integrative.json", import.meta.url), "utf8"));
const note = JSON.parse(readFileSync(new URL("./note-schermate.json", import.meta.url), "utf8"));
const tempi = JSON.parse(readFileSync(new URL("./schermate.json", import.meta.url), "utf8"));

// Un riferimento tra guide vale solo nella stessa sezione, per la ripresa
// esatta e se la guida sorgente è ancora verificata.
export function integraSchermate(voci) {
  const archivio = new Map(voci.map(v => [v.indice.id, v]));
  for (const { indice: i, dettaglio: d } of voci) {
    if (i.id === "1714" || i.id === "1721") {
      d.passi = d.passi.map(p => p.replace("«Da controllare»", "«Messaggi e segnalazioni»"));
    }
    delete i.durata;
    delete i.lettura;
    if (d.video && durate[d.video]) i.durata = durate[d.video];
    else i.lettura = Math.max(15, Math.ceil(d.passi.join(" ").trim().split(/\s+/).length * 60 / 160));
    const s = tempi[i.id];
    if (s && s.video === d.video && s.passi.length === d.passi.length) d.schermate = s.passi;
    else delete d.schermate;
    delete d.noteSchermate;
    for (const [pos, [hash, testo]] of Object.entries(note[i.id] ?? {})) {
      if (createHash("sha256").update(d.passi[pos] ?? "").digest("hex").slice(0, 16) === hash) {
        (d.noteSchermate ??= {})[pos] = testo;
      }
    }
    delete d.immagini;
    for (const [pos, [hash, fonte]] of Object.entries(immagini[i.id] ?? {})) {
      const passo = d.passi[pos];
      if (!passo || createHash("sha256").update(passo).digest("hex").slice(0, 16) !== hash || d.schermate?.[pos]) {
        console.warn("Schermata da ricontrollare", i.id, pos);
        continue;
      }
      if (typeof fonte === "string") {
        if (!/^[a-z0-9-]+$/.test(fonte) || !existsSync(new URL("../../public/guide/schermate/" + fonte + ".jpg", import.meta.url))) {
          throw new Error("Schermata assente " + fonte);
        }
      } else {
        const [id, file, secondo] = fonte;
        const sorgente = archivio.get(id);
        if (!sorgente?.indice.verificata || sorgente.dettaglio.video !== file ||
            sorgente.indice.percorso.split("?")[0] !== i.percorso.split("?")[0] || !(secondo > 0)) continue;
      }
      (d.immagini ??= {})[pos] = fonte;
    }
  }
}
