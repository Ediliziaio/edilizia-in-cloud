/** I documenti scelti mentre si crea una persona: si caricano appena la scheda esiste. */
import { salvaDocumentoPersona, uploadHrFile } from "@/hooks/useHrDocumenti";
import { CATEGORIA_DOC, type HrDocumentoCategoria } from "@/types/hrDocumenti";

export interface DocumentoDaCaricare { id: string; file: File; categoria: HrDocumentoCategoria; data_scadenza: string }

const PAROLE: [RegExp, HrDocumentoCategoria][] = [
  [/unilav/, "unilav"], [/durc/, "durc"], [/patent/, "patente"], [/soggiorno/, "permesso_soggiorno"],
  [/idone/, "idoneita"], [/visita/, "visita_medica"], [/corso|attestat|formazione|sicurezza/, "corso_sicurezza"],
  [/identit|passaporto|\bci\b|fronte|retro/, "documento_identita"], [/contratt|assunzion|lettera/, "contratto"],
];
/** Dal nome del file si capisce quasi sempre che documento è; chi carica lo corregge dal menu. */
export function categoriaDalNome(nome: string): HrDocumentoCategoria {
  const pulito = nome.toLowerCase().replace(/[_\-.]+/g, " ");
  return PAROLE.find(([prova]) => prova.test(pulito))?.[1] ?? "altro";
}

/** Uno alla volta: se uno non parte gli altri sì. Restituisce i nomi di quelli rimasti fuori. */
export async function caricaDocumentiPersona(companyId: string, profiloId: string, documenti: readonly DocumentoDaCaricare[]): Promise<string[]> {
  const fuori: string[] = [];
  for (const d of documenti) {
    try {
      const { path, name, leggibilita } = await uploadHrFile(companyId, profiloId, d.file, true);
      await salvaDocumentoPersona(companyId, profiloId, {
        id: d.id, categoria: d.categoria, titolo: name, file_path: path, file_name: name, leggibilita_file: leggibilita,
        alert_giorni_prima: CATEGORIA_DOC.find((c) => c.value === d.categoria)?.alert ?? 30,
        ...(d.data_scadenza ? { data_scadenza: d.data_scadenza, scadenza_tipo: "data" as const } : { scadenza_tipo: "da_verificare" as const }),
      });
    } catch { fuori.push(d.file.name); }
  }
  return fuori;
}
