import type { HrDocumento } from "@/types/hrDocumenti";
import type { RigaRegistro, DocumentoLocale } from "./registroEdile";
export function unisciDocumenti(
  originali: HrDocumento[],
  registro: RigaRegistro<DocumentoLocale>[],
  includiArchiviati = false,
) {
  const map = new Map(
    originali.map((d) => [
      d.id,
      {
        ...d,
        registro_revisione: 0,
        versioni: [
          {
            file_path: d.file_path,
            file_name: d.file_name,
            updated_at: d.updated_at,
          },
        ],
      },
    ]),
  );
  for (const row of registro
    .slice()
    .sort((a, b) => a.revisione - b.revisione)) {
    const doc = row.dati;
    const previous = map.get(row.entita_id);
    const versioni = row.revisione===1&&doc.originale?[doc.originale]:[...(previous?.versioni ?? [])];
    if (versioni.at(-1)?.file_path !== doc.file_path || versioni.length === 0)
      versioni.push({
        file_path: doc.file_path,
        file_name: doc.file_name,
        updated_at: row.created_at,
      });
    map.set(row.entita_id, {
      ...doc,
      id: row.entita_id,
      registro_revisione: row.revisione,
      versioni,
    } as HrDocumento & {
      registro_revisione: number;
      versioni: typeof versioni;
    });
  }
  return [...map.values()].filter((d) => includiArchiviati || !d.archiviato);
}
