import { leggiEffettiDaFile, MAX_FILE } from "./distintaLeggiFile";
import type { Fonte } from "./riscontriFornitori";

export async function leggiArchivio(files: File[], company: string) {
  const fonti: Fonte[] = [];
  const avvisi: string[] = [];
  let letti = 0,
    bytes = 0;
  if (
    files.length > 60 ||
    files.reduce((s, f) => s + f.size, 0) > 40 * 1024 * 1024
  )
    throw new Error("Selezione troppo grande");
  const formato = /\.(xlsx|xlsm|csv)$/i;
  async function tabella(file: File) {
    try {
      if (/scadenzario/i.test(file.name))
        throw new Error("Scadenzario escluso dalla ricerca dei pagamenti");
      if (/insolut/i.test(file.name)) throw new Error("Insoluti esclusi");
      const res = await leggiEffettiDaFile(file, company, null, (s, p) =>
        s.replace("{n}", p?.n ?? ""),
      );
      if (res.avviso) avvisi.push(file.name + " · " + res.avviso);
      letti++;
      for (const r of res.effetti) {
        if (r.importo <= 0) {
          avvisi.push(
            file.name + " · riga " + r.riga + " da verificare separatamente",
          );
          continue;
        }
        fonti.push({
          tipo: "Ri.Ba.",
          id: letti + "/" + r.riga,
          nome: r.fornitore ?? "",
          numero: r.numero,
          testo:
            file.name +
            " · riga " +
            r.riga +
            " · " +
            (r.numero ?? "senza numero"),
          importo: r.importo,
        });
      }
    } catch (e) {
      avvisi.push(
        file.name +
          " · " +
          (e instanceof Error ? e.message : "Lettura fallita"),
      );
    }
  }
  for (const file of files) {
    if (file.size > MAX_FILE) throw new Error("Limite di 18 MB per file");
    if (formato.test(file.name)) {
      await tabella(file);
      continue;
    }
    if (!/\.zip$/i.test(file.name)) throw new Error("Formato non supportato");
    const { unzipSync } = await import("fflate");
    let n = 0,
      esclusi = 0;
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter(entry) {
        if (/(__MACOSX|\/\._|\/$)/.test(entry.name)) return false;
        if (!formato.test(entry.name)) {
          esclusi++;
          return false;
        }
        bytes += entry.originalSize;
        if (
          ++n > 60 ||
          entry.originalSize > MAX_FILE ||
          bytes > 40 * 1024 * 1024
        )
          throw new Error("Archivio troppo grande");
        return true;
      },
    });
    if (esclusi)
      avvisi.push(
        esclusi +
          " file non tabellari esclusi. Per le contabili PDF usa Tesoreria.",
      );
    for (const [name, content] of Object.entries(entries))
      await tabella(new File([new Uint8Array(content)], name));
  }
  return { fonti, avvisi, letti };
}
