/** Le lavorazioni del computo Ristrutturazione: la tabella è quella comune (`TabellaCapitoli`), qui c'è solo ciò che cambia. */
import { TabellaCapitoli, type ConfigTabellaCapitoli, type PropsTabellaCapitoli } from "@/components/preventivatore/TabellaCapitoli";
import { calcRigaImporto } from "@/lib/ristrutturazione/calcoli";
import type { RstComputoVoce } from "@/types/ristrutturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import AddVocePicker from "./AddVocePicker";
import { pickedToComputoVoce, type PickedVoce } from "./types";

const CONFIG: Omit<ConfigTabellaCapitoli<RstComputoVoce, PickedVoce>, "esempio"> = {
  prefisso: "rst",
  capitoliFrequenti: ["Demolizioni", "Opere murarie", "Impianto idraulico", "Impianto elettrico", "Infissi e serramenti", "Pavimenti e rivestimenti", "Tinteggiature e finiture", "Pulizia finale"],
  unita: ["mq", "mc", "ml", "cad", "corpo", "kg", "h", "a corpo"],
  importoRiga: calcRigaImporto,
  Selettore: AddVocePicker,
  daListino: pickedToComputoVoce,
};

export default function ComputoCapitoliRistrutturazione(props: PropsTabellaCapitoli<RstComputoVoce>) {
  const t = useT();
  return <TabellaCapitoli config={{ ...CONFIG, esempio: t("Es. Demolizioni") }} {...props} />;
}
