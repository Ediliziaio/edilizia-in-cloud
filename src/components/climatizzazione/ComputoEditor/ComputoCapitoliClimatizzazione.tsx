/** Le lavorazioni del computo Climatizzazione: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/climatizzazione/calcoli";
import type { ClmComputoVoce } from "@/types/climatizzazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<ClmComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "clm",
  capitoliFrequenti: ["Smontaggio impianto esistente", "Unità esterne", "Unità interne", "Canalizzazioni e condotte", "Impianto elettrico dedicato", "Opere murarie", "Collaudo e messa in funzione", "Finiture"],
  unita: ["mq", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliClimatizzazione(props: PropsTabellaCapitoli<ClmComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
