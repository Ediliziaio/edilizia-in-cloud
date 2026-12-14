import { risorsaSchema } from "./analisiCosti";
import { z } from "zod";
import { riferimentoPrezzoSchema } from "./provenienzaPrezzo";
import {
  modi,
  regole,
  settori,
  type Modello,
  type Riga,
} from "./modelliLavoro";
import type { PrezzarioFonte, PrezzarioVoce } from "@/lib/prezzario/tipi";

const numero = z.number().finite().min(0).max(1e9);
const testo = z.string().trim().min(1);
const chiavi = <T extends Record<string, string>>(v: T) =>
  z.enum(Object.keys(v) as [keyof T & string, ...(keyof T & string)[]]);
export const contenutoModello = z.object({
  misure: z.object({
    lunghezza: numero,
    larghezza: numero,
    altezza: numero,
    rivestimento: numero,
    aperture: numero,
    vaniRivestiti: numero,
    sfrido: numero,
  }),
  righe: z
    .array(
      z.object({
        nome: testo.max(3000),
        um: testo.max(24),
        settore: chiavi(settori),
        regola: chiavi(regole),
        q: numero,
        materiali: numero,
        lavoro: numero,
        extra: numero,
        modo: chiavi(modi),
        inclusa: z.boolean(),
        sfrido: z.boolean(),
        costo: numero.optional(),
        vendita: numero.optional(),
        venditaAziendale: numero.optional(),
        risorse: z.array(risorsaSchema).min(1).max(120).optional(),
        fonte: testo.max(300).optional(),
        origine: testo.max(1000).optional(),
        riferimento: riferimentoPrezzoSchema.optional(),
      }),
    )
    .min(1)
    .max(200),
});
export function ripristinaModello(nome: string, dati: unknown): Modello {
  return { nome, ...contenutoModello.parse(dati) };
}
export function daRegionale(f: PrezzarioFonte, v: PrezzarioVoce): Riga | null {
  const um = v.unita_misura?.trim(),
    nome = v.descrizione.trim(),
    codice = v.codice?.trim();
  if (
    f.stato !== "pubblicato" ||
    f.id !== v.fonte_id ||
    !um ||
    um === "%" ||
    !nome ||
    nome.length > 3000 ||
    !codice ||
    !(v.prezzo > 0)
  )
    return null;
  const ref = riferimentoPrezzoSchema.safeParse({
    sourceId: f.id,
    sourceName: f.nome,
    edition: [f.anno, f.versione].filter(Boolean).join(" "),
    id: v.id,
    code: codice,
    description: nome,
    unit: um,
    price: v.prezzo,
  });
  if (!ref.success) return null;
  return {
    nome,
    um,
    settore: "rst",
    regola: "manuale",
    q: 1,
    materiali: 0,
    lavoro: 0,
    extra: 0,
    modo: "interna",
    inclusa: true,
    sfrido: false,
    fonte: f.regione + " " + f.anno,
    origine: codice,
    riferimento: ref.data,
  };
}
