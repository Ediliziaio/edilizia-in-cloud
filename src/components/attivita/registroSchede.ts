import { usePermissions } from "@/hooks/usePermissions";
import { linkContatto, linkOpportunita } from "@/lib/marketing/linkCrm";
import { dentroAttivita, type Evento } from "@/lib/attivita/registro";
import { taskRecordPath, useSchedeVisibili, type TaskKind } from "./TaskLinks";

/**
 * Dove si apre l'oggetto di una riga del registro. Il database restituisce l'id solo se la scheda c'è ancora;
 * qui si toglie il collegamento a chi non può vedere quella pagina. Le attività si aprono nella finestra, senza cambiare pagina.
 */
export function useSchedeRegistro(canOpenTeam: boolean, canOpenOrders: boolean) {
  const p = usePermissions();
  const visibili = useSchedeVisibili();
  const crm = "/azienda/marketing";
  return {
    attivita: (e: Evento) => (canOpenTeam && (e.tabella === "tasks" || dentroAttivita(e.tabella)) && e.record_id) || null,
    commessa: (e: Evento) => canOpenOrders && e.commessa_id ? "/azienda/ordini/" + e.commessa_id : null,
    scheda: (e: Evento): string | null => {
      const id = e.record_id;
      if (!id || e.azione === "delete" || e.tabella === "tasks" || dentroAttivita(e.tabella)) return null;
      const vede = (permesso: "canViewMarketingContacts" | "canViewMarketingOpportunities" | "canViewWarehouse") =>
        !p.isLoading && (p.isAdmin || p[permesso]);
      if (e.tabella === "task_projects") return (canOpenTeam ? "/azienda/attivita?tab=regia&vista=progetti" : "/azienda/attivita?vista=progetti") + "&progetto=internal:" + id;
      if (e.tabella === "orders") return canOpenOrders ? "/azienda/ordini/" + id : null;
      if (e.tabella === "campo_rapportini") return canOpenOrders && e.commessa_id ? `/azienda/ordini/${e.commessa_id}?rapportino=${id}` : null;
      if (e.tabella === "marketing_contacts") return vede("canViewMarketingContacts") ? linkContatto(crm, id) : null;
      if (e.tabella === "marketing_opportunities") return vede("canViewMarketingOpportunities") ? linkOpportunita(crm, id) : null;
      if (e.tabella === "warehouse_stock") return vede("canViewWarehouse") ? "/azienda/magazzino?articolo=" + id : null;
      if (!visibili.has(e.tabella) || (e.tabella === "appointments" && !e.giorno)) return null;
      const { path, search } = taskRecordPath(e.tabella as TaskKind, id);
      return path + search + (e.tabella === "suppliers" ? "&tab=operativo" : e.tabella === "appointments" ? "&giorno=" + e.giorno : "");
    },
  };
}
