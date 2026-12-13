import type { PresetModulo } from "./moduliPreset";
import { validaSchema, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

// La guida completa il modulo aperto. Non sostituisce le regole aziendali con i default di settore.
export function propostaRapportino(base: ModuloSchema, modello?: PresetModulo) {
  const campi = [...base.campi];
  const errori: string[] = [];
  const normalizza = (nome: string) => nome.trim().toLocaleLowerCase("it");
  for (const campo of modello?.schema.campi ?? []) {
    if (campo.archiviato) continue;
    const esistente = campi.find(c => c.chiave === campo.chiave || normalizza(c.etichetta) === normalizza(campo.etichetta));
    if (!esistente) campi.push(campo);
    else if (esistente.archiviato || esistente.tipo !== campo.tipo || esistente.livello !== campo.livello ||
      esistente.unita !== campo.unita || esistente.chiave !== campo.chiave ||
      normalizza(esistente.etichetta) !== normalizza(campo.etichetta)) {
      errori.push(`Verifica «${campo.etichetta}» nei campi personalizzati prima di aggiungere questo modello.`);
    }
  }
  const aggiunti = campi.slice(base.campi.length);
  const schema = aggiunti.length ? { ...base, campi } : base;
  if (modello) {
    if (!schema.blocchi.fasi && aggiunti.some(c => c.livello === "fase")) {
      errori.push("Attiva Fasi e lavorazioni per usare i campi per fase.");
    }
    if (modello.id === "trasporti" && !schema.blocchi.mezzi) {
      errori.push("Attiva Mezzi e attrezzi per registrare i viaggi.");
    }
    errori.push(...validaSchema(schema));
  }
  return { schema, aggiunti, errori };
}
