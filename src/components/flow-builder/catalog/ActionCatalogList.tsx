import { useMemo } from "react";
import { ACTION_CATALOG_ITEMS, CONDITION_CATALOG_ITEMS, NOTE_CATALOG_ITEM, type CatalogItem } from "@/lib/flow-node-catalog";
import { useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { ElencoCatalogo } from "./ElencoCatalogo";
import { PIU_USATI_PASSI, SCOPI, scopoDi } from "./nomiPassi";

/** Tutto ciò che si può aggiungere dopo la partenza: messaggi, attività, attese e condizioni in un elenco solo. */
export function ActionCatalogList({ search, onSelect, onDragStart, isAdmin = false, companyId }: {
  search: string;
  onSelect: (item: CatalogItem) => void;
  onDragStart: (item: CatalogItem) => void;
  isAdmin?: boolean;
  companyId?: string;
}) {
  const companyWa = useCompanyWhatsappLocale(companyId, !isAdmin);
  const whatsappLocale = !isAdmin && companyWa.data?.enabled === true && !companyWa.data.record_only;
  const gruppi = useMemo(() => {
    const voci = [...ACTION_CATALOG_ITEMS, ...CONDITION_CATALOG_ITEMS, NOTE_CATALOG_ITEM]
      // Nell'azienda non compaiono i passi della piattaforma. «Più condizioni» si fa dallo stesso «Se… allora…».
      .filter((v) => (isAdmin || v.category !== "piattaforma") && v.id !== "condition_multi" && (v.id !== "invia_whatsapp_locale_azienda" || whatsappLocale));
    return (isAdmin ? ["Piattaforma", ...SCOPI.filter((s) => s !== "Piattaforma")] : SCOPI)
      .map((nome) => ({ nome, voci: voci.filter((v) => scopoDi(v.id, v.category) === nome) }));
  }, [isAdmin, whatsappLocale]);
  return <ElencoCatalogo gruppi={gruppi} piuUsati={PIU_USATI_PASSI} memoria="flow_recent_actions" search={search} onSelect={onSelect} onDragStart={onDragStart} />;
}
