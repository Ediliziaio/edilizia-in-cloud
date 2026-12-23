import { memo } from "react";
import { Pannello } from "@/components/dashboard/PezziCruscotti";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { PackagePlus, UserPlus, Receipt, BarChart3 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  hasOrders: boolean;
  hasLeads: boolean;
  hasCosts: boolean;
}

const GUIDES = [
  {
    key: "orders",
    check: (p: Props) => !p.hasOrders,
    icon: PackagePlus,
    title: "Crea il tuo primo ordine",
    desc: "Inserisci una commessa per iniziare a monitorare fatturato, consegne e pagamenti.",
    link: "/azienda/ordini",
    cta: "Nuovo Ordine",
  },
  {
    key: "leads",
    check: (p: Props) => !p.hasLeads,
    icon: UserPlus,
    title: "Importa i tuoi lead",
    desc: "Aggiungi contatti commerciali per monitorare pipeline, conversioni e performance vendite.",
    link: "/azienda/marketing/contatti",
    cta: "Aggiungi Lead",
  },
  {
    key: "costs",
    check: (p: Props) => !p.hasCosts,
    icon: Receipt,
    title: "Registra i tuoi costi",
    desc: "Inserisci le spese aziendali per avere il cash flow e il margine sempre sotto controllo.",
    link: "/azienda/costi",
    cta: "Registra Costo",
  },
];

export const EmptyStateGuide = memo(function EmptyStateGuide(props: Props) {
  const t = useT();
  const visible = GUIDES.filter(g => g.check(props));
  if (visible.length === 0) return null;

  // Un elenco solo, un solo bottone pieno: il primo passo.
  return (
    <Pannello icona={BarChart3} titolo={t("Il cruscotto si popola con i tuoi dati")}>
      <ul className="divide-y divide-border/60">
        {visible.map((g, i) => {
          const Icon = g.icon;
          return (
            <li key={g.key} className="flex flex-wrap items-center gap-3 py-3 first:pt-1 last:pb-1">
              <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1 basis-60">
                <div className="text-sm font-semibold">{t(g.title)}</div>
                <div className="text-xs text-muted-foreground max-sm:hidden">{t(g.desc)}</div>
              </div>
              <Button asChild size="sm" variant={i === 0 ? "default" : "outline"}>
                <Link to={g.link}>{t(g.cta)}</Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </Pannello>
  );
});
