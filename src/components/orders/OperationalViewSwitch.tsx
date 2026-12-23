import { Columns3, List } from "lucide-react";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** «Elenco | Pipeline»: stessa forma delle altre viste (`VisteElenco`), nella parte destra della barra. */
export function OperationalViewSwitch({ value, onChange, label = "Vista" }: {
  value: "pipeline" | "elenco";
  onChange: (value: "pipeline" | "elenco") => void;
  label?: string;
}) {
  const t = useT();
  return <VisteElenco valore={value} onCambia={onChange} label={t(label)}
    viste={[{ id: "elenco", nome: t("Elenco"), icona: List }, { id: "pipeline", nome: t("Pipeline"), icona: Columns3 }]} />;
}
