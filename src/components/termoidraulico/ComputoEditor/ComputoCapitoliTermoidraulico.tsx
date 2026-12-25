/** Le lavorazioni del computo Termoidraulico: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/termoidraulico/calcoli";
import type { IdrComputoVoce } from "@/types/termoidraulico";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<IdrComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "idr",
  capitoliFrequenti: ["Demolizioni", "Impianto idraulico", "Riscaldamento", "Caldaia e produzione calore", "Climatizzazione", "Scarichi e fognature", "Opere murarie", "Collaudi e certificazioni"],
  unita: ["mq", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliTermoidraulico(props: PropsTabellaCapitoli<IdrComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
