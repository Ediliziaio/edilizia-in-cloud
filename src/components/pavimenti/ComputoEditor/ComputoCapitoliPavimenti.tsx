/** Le lavorazioni del computo Pavimenti: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/pavimenti/calcoli";
import type { PavComputoVoce } from "@/types/pavimenti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<PavComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "pav",
  capitoliFrequenti: ["Demolizione pavimento esistente", "Massetto e sottofondo", "Impermeabilizzazione", "Posa pavimento", "Battiscopa e profili", "Giunti e stuccature", "Opere murarie", "Pulizia finale"],
  unita: ["mq", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliPavimenti(props: PropsTabellaCapitoli<PavComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizione pavimento esistente") }} {...props} />;
}
