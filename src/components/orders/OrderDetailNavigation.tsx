import { useEffect, useRef } from "react";
import { LayoutGroup, MotionConfig, motion } from "framer-motion";
import { HardHat, LayoutDashboard, Package, Receipt, Wallet } from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ORDER_DETAIL_TABS } from "@/lib/orders/detailNavigation";
import { seguiLuce } from "@/lib/luceVetro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "@/components/ui/fish-agent-pipeline.css";

const icons = {
  panoramica: LayoutDashboard,
  cantiere: HardHat,
  articoli: Package,
  costi: Receipt,
  finanza: Wallet,
};

export function OrderDetailNavigation({selected,operational=false,conCosti=true,onAnticipa}:{selected:string;operational?:boolean;conCosti?:boolean;
  /** Il puntatore o il focus è sulla scheda: chi vuole ne prepara i dati prima del clic. */
  onAnticipa?:(tab:string)=>void}) {
  const t = useT();
  const schede = ORDER_DETAIL_TABS.filter(tab => (!operational || tab.value !== "finanza") && (conCosti || tab.value !== "costi"));
  const barra = useRef<HTMLDivElement>(null);
  useEffect(() => seguiLuce(barra.current), []);
  return (
    <MotionConfig reducedMotion="user"><LayoutGroup id="aree-commessa">
    <div
      ref={barra}
      id="order-detail-sections"
      data-order-navigation
      className="eic-workspace commessa-fascia-ferma sticky top-0 z-[35] scroll-mt-4"
    >
      <TabsList
        aria-label={t("Aree della commessa")}
        className="commessa-main-tabs eic-workspace-tabs eic-barra-vetro flex h-auto w-full items-stretch gap-1"
      >
        {schede.map((tab) => {
          const Icon = icons[tab.value];
          return (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              data-guida-scheda={tab.value}
              onPointerEnter={onAnticipa && (() => onAnticipa(tab.value))}
              onFocus={onAnticipa && (() => onAnticipa(tab.value))}
              aria-label={t(tab.label)}
              title={t(tab.label)}
              className="eic-workspace-tab relative isolate min-h-11 min-w-0 flex-1 flex-col gap-0.5 whitespace-normal px-1 py-1.5 text-[11px] leading-tight sm:gap-1 sm:py-2 md:whitespace-nowrap lg:flex-row lg:gap-1.5 lg:px-3 sm:text-sm"
            >
              {selected === tab.value && <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="area-scelta"
                transition={{ type: "spring", stiffness: 500, damping: 38, mass: 0.65 }} />}
              <Icon className="h-4 w-4 shrink-0 max-md:hidden" aria-hidden="true" />
              {/* Nomi interi ovunque ci stiano (richiesta dell'utente): quelli corti solo sul telefono. */}
              <span className="md:hidden">{t(tab.shortLabel)}</span>
              <span className="hidden max-w-full truncate md:block"><span className="eic-scheda-testo" data-testo={t(tab.label)}>{t(tab.label)}</span></span>
            </TabsTrigger>
          );
        })}
      </TabsList>
    </div>
    </LayoutGroup></MotionConfig>
  );
}
