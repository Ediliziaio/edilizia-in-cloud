/** Le lavorazioni del computo Piscine: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/piscine/calcoli";
import type { PisComputoVoce } from "@/types/piscine";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<PisComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "pis",
  capitoliFrequenti: ["Scavo e movimento terra", "Struttura e impermeabilizzazione", "Impianti idraulici e filtrazione", "Rivestimenti e finiture", "Bordi e pavimentazione perimetrale", "Impianto elettrico e illuminazione", "Copertura e accessori", "Collaudi"],
  unita: ["mq", "mc", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliPiscine(props: PropsTabellaCapitoli<PisComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
