import { useEffect, useRef } from "react";
import { BarChart3, ClipboardList, CreditCard, Gauge, LifeBuoy, Users, type LucideIcon } from "lucide-react";
import { AccantoPagina, type SchedePagina } from "@/components/shared/PaginaAzienda";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { COMPANY_AREAS, companyAreaFor } from "@/lib/companyDetailNavigation";

type Scelta = { value: string; onChange: (section: string) => void };

const ICONE: Record<(typeof COMPANY_AREAS)[number]["id"], LucideIcon> = {
  riepilogo: Gauge, relazione: LifeBuoy, azienda: Users, piano: CreditCard, consumi: BarChart3, registro: ClipboardList,
};

/** Le sei aree nella barra delle schede: tornando su un'area si riapre l'ultima sezione vista. */
export function useAreeAzienda({ value, onChange }: Scelta): SchedePagina {
  const area = companyAreaFor(value);
  const ultima = useRef<Record<string, string>>({});
  useEffect(() => { ultima.current[area.id] = value; }, [area.id, value]);
  return {
    label: "Aree della scheda azienda",
    voci: COMPANY_AREAS.map(({ id, label, description }) => ({ id, label, title: description, icon: ICONE[id] })),
    scelta: area.id,
    onCambia: (id) => onChange(ultima.current[id] ?? COMPANY_AREAS.find((a) => a.id === id)!.sections[0].id),
  };
}

/** Le sezioni dell'area aperta, accanto al titolo. */
export function CompanyDetailNavigation({ value, onChange }: Scelta) {
  const area = companyAreaFor(value);
  return (
    <AccantoPagina>
      <VisteElenco comeSchede label={`Sezioni: ${area.label}`} valore={value} onCambia={onChange}
        viste={area.sections.map(({ id, label }) => ({ id: id as string, nome: label }))}
        className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" />
    </AccantoPagina>
  );
}
