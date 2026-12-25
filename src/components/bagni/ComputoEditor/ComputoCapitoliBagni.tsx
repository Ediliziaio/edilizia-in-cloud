/** Le lavorazioni del computo Bagni: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/bagni/calcoli";
import type { BgnComputoVoce } from "@/types/bagni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<BgnComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "bgn",
  capitoliFrequenti: ["Demolizioni", "Idraulica e scarichi", "Impianto elettrico", "Opere murarie", "Rivestimenti", "Sanitari", "Box doccia", "Finiture"],
  unita: ["mq", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliBagni(props: PropsTabellaCapitoli<BgnComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
