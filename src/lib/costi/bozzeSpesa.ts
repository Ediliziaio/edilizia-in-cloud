import { del, get, getMany, keys, set } from "idb-keyval";
import type { SpesaRapida } from "./speseRicevute";

export type BozzaSpesa = {
  id: string;
  foto: File | null;
  form?: SpesaRapida;
  tentativo?: string;
  fornitore?: string;
};
type Locale = Omit<BozzaSpesa, "foto"> & {
  file?: { nome: string; tipo: string; data: number; bytes: ArrayBuffer };
};
const prefisso = (company: string, user: string) => "bozza-spesa:" + company + ":" + user + ":";
export function archivioBozze(company: string, user: string) {
  const k = prefisso(company, user);
  return {
    async salva({ foto, ...b }: BozzaSpesa) {
      // Memorizza i byte anche su WebKit quando il file del selettore è temporaneo.
      const file = foto
        ? { nome: foto.name, tipo: foto.type, data: foto.lastModified, bytes: await foto.arrayBuffer() }
        : undefined;
      await set(k + b.id, { ...b, file });
    },
    elimina: (id: string) => del(k + id),
    async apri(id: string): Promise<BozzaSpesa> {
      const b = await get<Locale>(k + id);
      if (!b) throw Error("Bozza non disponibile");
      const { file, ...campi } = b;
      return {
        ...campi,
        foto: file ? new File([file.bytes], file.nome, { type: file.tipo, lastModified: file.data }) : null,
      };
    },
    async elenco() {
      const ids = (await keys()).filter((id) => typeof id === "string" && id.startsWith(k));
      const v: { id: string; titolo: string }[] = [];
      for (let i = 0; i < ids.length; i += 3) {
        const lotto = await getMany<Locale>(ids.slice(i, i + 3));
        for (const b of lotto)
          if (b) v.push({ id: b.id, titolo: b.form?.nome || b.file?.nome || b.form?.data || "Bozza" });
      }
      return v;
    },
  };
}
