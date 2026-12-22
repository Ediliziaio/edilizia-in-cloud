import { HardHat, LayoutDashboard, Package, Receipt, Wallet } from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ORDER_DETAIL_TABS } from "@/lib/orders/detailNavigation";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const icons = {
  panoramica: LayoutDashboard,
  cantiere: HardHat,
  articoli: Package,
  costi: Receipt,
  finanza: Wallet,
};

export function OrderDetailNavigation({operational=false,conCosti=true,onAnticipa}:{operational?:boolean;conCosti?:boolean;
  /** Il puntatore o il focus è sulla scheda: chi vuole ne prepara i dati prima del clic. */
  onAnticipa?:(tab:string)=>void}) {
  const t = useT();
  const schede = ORDER_DETAIL_TABS.filter(tab => (!operational || tab.value !== "finanza") && (conCosti || tab.value !== "costi"));
  return (
    <div
      id="order-detail-sections"
      data-order-navigation
      className="sticky top-0 z-20 -mx-3 bg-slate-50/95 px-3 py-1.5 backdrop-blur sm:-mx-6 sm:px-6 sm:py-2 scroll-mt-4"
    >
      <TabsList
        aria-label={t("Aree della commessa")}
        className="commessa-main-tabs flex h-auto w-full items-stretch gap-1"
      >
        {schede.map((tab) => {
          const Icon = icons[tab.value];
          return (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              onPointerEnter={onAnticipa && (() => onAnticipa(tab.value))}
              onFocus={onAnticipa && (() => onAnticipa(tab.value))}
              aria-label={t(tab.label)}
              className="min-h-11 min-w-0 flex-1 flex-col gap-0.5 whitespace-normal px-1 py-1.5 text-[11px] leading-tight sm:gap-1 sm:py-2 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-800 lg:flex-row lg:gap-1.5 lg:px-3 sm:text-sm"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="2xl:hidden">{t(tab.shortLabel)}</span>
              <span className="hidden 2xl:inline">{t(tab.label)}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
    </div>
  );
}
