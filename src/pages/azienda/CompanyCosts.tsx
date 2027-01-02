// ============================================================================
// /azienda/costi — Costi aziendali
// ============================================================================
//   Panoramica       → dove vanno i soldi, mese per mese (ripartizione per voce)
//   Personale        → costo per dipendente: orario, ore, straordinari, commesse
//   Spese fisse      → la struttura: affitti, leasing, utenze, ricorrenti
//   Spese variabili  → i cantieri: materiali, subappalti, provvigioni
//   Pianificazione   → regia integrazioni, statistiche, budget
//   Utenze           → contatori luce/gas dalle bollette e dove va il loro costo (15/11/2026)
// La tab attiva è sincronizzata in URL (?tab=) per link condivisibili.
// ============================================================================

import { useAziendaDelServer } from "@/hooks/useAziendaDelServer";
import { useState,lazy,Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { startOfMonth } from "date-fns";
import { Building2, HardHat, Landmark, ListChecks, PieChart, Plug, ReceiptText, Target, TrendingDown } from "lucide-react";

import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import CompanyCostsManager from "@/components/forecast/CompanyCostsManager";
import CostsOverviewTab from "@/components/costi/CostsOverviewTab";
import PersonnelCostsTab from "@/components/costi/PersonnelCostsTab";
import UtenzeTab from "@/components/costi/UtenzeTab";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import {proiezioneStipendi} from "@/lib/authorization/consultazioniAccess";
import {usePermissions} from "@/hooks/usePermissions";
import {useAuth} from "@/contexts/AuthContext";
const SpeseRicevute=lazy(()=>import("@/components/costi/SpeseRicevute"));
const RipartoStruttura=lazy(()=>import("@/components/costi/RipartoStruttura"));
const VerificaCosti=lazy(()=>import("@/components/costi/VerificaCosti"));
const VALID_TABS = ["ricevute","verifica","struttura","panoramica", "personale", "spese-fisse", "spese-variabili", "pianificazione", "utenze"] as const;
type CostsTab = (typeof VALID_TABS)[number];
// Su mobile sono disponibili anche le simulazioni della struttura.
// 15/11/2026: le linguette nascoste sotto i 768 px (max-md), come useIsMobile: con max-sm
// tra 640 e 767 px si vedevano, ma un clic riportava alla panoramica.
const TABS_MOBILE: CostsTab[] = ["ricevute","verifica","struttura","panoramica", "spese-fisse", "spese-variabili"];

export default function CompanyCosts() {
  const t = useT();
  const p=usePermissions();
  const company=useAuth().effectiveCompany?.id;
  const puoVederePersonale=p.canViewEmployees && proiezioneStipendi(p);
  const {esito,ricontrolla}=useAziendaDelServer(company??null);
  const puoRipartire=company&&p.canViewCosts&&p.canViewMargins&&puoVederePersonale&&p.canViewControlloGestione;
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  // La vecchia tab unica "spese" ora e' divisa in due: i link storici
  // atterrano sulle variabili se portavano un preset operativo, sulle
  // fisse altrimenti.
  const legacySpese: CostsTab = searchParams.get("preset") ? "spese-variabili" : "spese-fisse";
  // Un link a un costo (?costo=<id>) apre la sua scheda dentro le spese.
  const schedaRichiesta: CostsTab = searchParams.get("costo") && rawTab !== "spese-fisse" && rawTab !== "spese-variabili"
    ? "spese-variabili"
    : rawTab === "spese"
    ? legacySpese
    : VALID_TABS.includes(rawTab as CostsTab)
      ? (rawTab as CostsTab)
      : "panoramica";
  // Mobile: un indirizzo verso una scheda che qui non c'è apre la panoramica.
  const activeTab: CostsTab = (schedaRichiesta==="struttura"&&!puoRipartire)||(schedaRichiesta==="personale"&&!puoVederePersonale)||isMobile && !TABS_MOBILE.includes(schedaRichiesta) ? "panoramica" : schedaRichiesta;

  // Mese condiviso tra Panoramica e Personale: cambi mese in una tab e lo
  // ritrovi nell'altra.
  const [month, setMonth] = useState(() => startOfMonth(new Date()));

  if(esito.stato!=="allineata") return (
    <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
      <h1 className="text-lg font-semibold">{t("Costi temporaneamente sospesi")}</h1>
      <p>{t("L’azienda attiva è cambiata. Riallineala nella barra in alto e ricontrolla.")}</p>
      <button type="button" className="rounded-lg border px-3 py-2" onClick={()=>void ricontrolla()}>{t("Ricontrolla azienda")}</button>
    </div>
  );

  const handleTabChange = (value: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", value);
        next.delete("preset");
        next.delete("costo");
        return next;
      },
      { replace: true },
    );
  };

  const voci = [
    { id: "panoramica", label: t("Panoramica"), icon: PieChart },
    { id: "ricevute", label: t("Spese e ricevute"), shortLabel: isMobile ? t("Ricevute") : undefined, icon: ReceiptText },
    { id: "verifica", label: t("Verifica"), icon: ListChecks },
    ...(puoRipartire ? [{ id: "struttura", label: t("Struttura"), icon: Building2 }] : []),
    ...(puoVederePersonale ? [{ id: "personale", label: t("Personale"), icon: HardHat }] : []),
    { id: "spese-fisse", label: t("Spese fisse"), shortLabel: isMobile ? t("Fisse") : undefined, icon: Landmark },
    { id: "spese-variabili", label: t("Spese variabili"), shortLabel: isMobile ? t("Variabili") : undefined, icon: ReceiptText },
    { id: "pianificazione", label: t("Pianificazione"), icon: Target },
    { id: "utenze", label: t("Utenze"), icon: Plug },
  ].filter((v) => !isMobile || TABS_MOBILE.includes(v.id as CostsTab));

  return (
    <PaginaAzienda
      titolo={t("Costi Aziendali")}
      icona={TrendingDown}
      schede={{ label: t("Costi Aziendali"), voci, scelta: activeTab, onCambia: handleTabChange, fitta: true }}
    >
        <TabsContent value="ricevute" className="mt-0">
          {company && p.canViewCosts && <Suspense fallback={<p role="status">{t("Caricamento spese…")}</p>}>
            <SpeseRicevute key={company} company={company} month={month} onMonth={setMonth}/>
          </Suspense>}
        </TabsContent>
        <TabsContent value="verifica" className="mt-0 space-y-3">
          {company && p.canViewCosts && <Suspense fallback={<p role="status">Carico la verifica…</p>}><VerificaCosti key={company} company={company} month={month} onMonth={setMonth}/></Suspense>}
        </TabsContent>
        <TabsContent value="panoramica" className="mt-0 space-y-3">
          <CostsOverviewTab month={month} onMonthChange={setMonth} />
        </TabsContent>
        {puoRipartire&&company&&<TabsContent value="struttura" className="mt-0 space-y-3"><Suspense fallback={<p role="status">Carico la struttura…</p>}><RipartoStruttura key={company} company={company} puoFatture={p.canViewBilling}/></Suspense></TabsContent>}
        {puoVederePersonale&&<TabsContent value="personale" className="mt-0 space-y-3">
          <PersonnelCostsTab month={month} onMonthChange={setMonth} />
        </TabsContent>}
        <TabsContent value="spese-fisse" className="mt-0 space-y-3">
          <CompanyCostsManager view="spese" typeLock="fixed" />
        </TabsContent>
        <TabsContent value="spese-variabili" className="mt-0 space-y-3">
          <CompanyCostsManager view="spese" typeLock="variable" />
        </TabsContent>
        <TabsContent value="pianificazione" className="mt-0 space-y-3">
          <CompanyCostsManager view="pianificazione" />
        </TabsContent>
        <TabsContent value="utenze" className="mt-0 space-y-3">
          <UtenzeTab />
        </TabsContent>
    </PaginaAzienda>
  );
}
