/** Le lavorazioni del computo Elettrico: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/elettrico/calcoli";
import type { EleComputoVoce } from "@/types/elettrico";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<EleComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "ele",
  capitoliFrequenti: ["Demolizioni e tracce", "Quadro elettrico", "Impianto di terra", "Punti luce e prese", "Cablaggi e canaline", "Domotica e automazioni", "Opere murarie", "Collaudi e certificazioni"],
  unita: ["mq", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliElettrico(props: PropsTabellaCapitoli<EleComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
