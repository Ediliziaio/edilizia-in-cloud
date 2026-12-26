import { useMemo } from "react";
import { TRIGGER_CATALOG, TRIGGER_CATALOG_ITEMS, type CatalogItem } from "@/lib/flow-node-catalog";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { ElencoCatalogo } from "./ElencoCatalogo";
import { PIU_USATI_PARTENZE } from "./nomiPassi";

const ORDINE = ["crm", "preventivi", "ordini", "cantieri", "fatturazione", "marketing", "assistenza", "task", "magazzino", "hr", "comunicazione", "generale"];
const NOMI: Record<string, string> = {
  crm: "Contatti, trattative e appuntamenti", preventivi: "Preventivi", ordini: "Commesse e ordini", cantieri: "Cantieri", fatturazione: "Fatture e pagamenti",
  marketing: "Messaggi ricevuti e campagne", assistenza: "Assistenza", task: "Attività", magazzino: "Magazzino", hr: "Personale", comunicazione: "Messaggi",
  generale: "A orari fissi e altro", piattaforma: "Piattaforma",
};
const IN_ARRIVO = new Set(TRIGGER_CATALOG.filter((p) => p.inArrivo).map((p) => p.id));

/** Da cosa può partire un'automazione, per argomento. */
export function TriggerCatalogList({ search, onSelect, onDragStart, isAdmin = false, companyId }: {
  search: string;
  onSelect: (item: CatalogItem) => void;
  onDragStart: (item: CatalogItem) => void;
  isAdmin?: boolean;
  companyId?: string;
}) {
  const companyWa = useCompanyWhatsappLocale(companyId, !isAdmin);
  const whatsappLocale = !isAdmin && companyWa.data?.enabled === true && !companyWa.data.record_only;
  const gruppi = useMemo(() => (isAdmin ? ["piattaforma", "crm", "marketing", "comunicazione", "task", "generale"] : ORDINE).map((categoria) => ({
    nome: NOMI[categoria],
    voci: TRIGGER_CATALOG_ITEMS.filter((v) => v.category === categoria && !IN_ARRIVO.has(v.id) && (v.id !== "whatsapp_locale_azienda_ricevuto" || whatsappLocale)),
  })), [isAdmin, whatsappLocale]);
  return <ElencoCatalogo gruppi={gruppi} piuUsati={PIU_USATI_PARTENZE} memoria="flow_recent_triggers" search={search} onSelect={onSelect} onDragStart={onDragStart} />;
}
