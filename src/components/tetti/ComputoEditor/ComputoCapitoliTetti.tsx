/** Le lavorazioni del computo Tetti: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/tetti/calcoli";
import type { TetComputoVoce } from "@/types/tetti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<TetComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "tet",
  capitoliFrequenti: ["Demolizione manto esistente", "Struttura e orditura", "Impermeabilizzazione", "Manto di copertura", "Coibentazione", "Lattoneria e grondaie", "Lucernari e abbaini", "Opere di completamento"],
  unita: ["mq", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliTetti(props: PropsTabellaCapitoli<TetComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
