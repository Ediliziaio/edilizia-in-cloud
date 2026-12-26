/**
 * La barra in basso da telefono, area azienda (25/12/2026, richiesta di Florin: «cambialo, non serve avere Silvio in
 * mezzo»). Cinque posti sempre uguali, in qualunque pagina: Oggi, due sezioni del proprio lavoro, «+» in mezzo, Altro.
 * Prima le due sezioni cambiavano passando da Commesse a Marketing: il dito trovava ogni volta un'altra cosa.
 */
import type { Permissions } from "@/hooks/usePermissions";
import { canEnterOrderCreation } from "@/lib/authorization/orderAccess";

export type IconaBarra = "commesse" | "programma" | "opportunita" | "calendario" | "clienti" | "magazzino" | "fatture" | "email" | "chat" | "prima_nota" | "tesoreria";
export interface VoceBarraTelefono { id: IconaBarra; nome: string; url: string }
export type IconaCrea = "programma" | "rapportino" | "arrivo" | "attivita" | "commessa" | "cliente";
export interface VoceCrea { id: IconaCrea; nome: string; url: string }

type Diritti = Partial<Permissions>;
const VOCI: Record<IconaBarra, VoceBarraTelefono> = {
  commesse: { id: "commesse", nome: "Commesse", url: "/azienda/ordini" },
  programma: { id: "programma", nome: "Programma", url: "/azienda/ordini?tab=programmazione" },
  opportunita: { id: "opportunita", nome: "Opportunità", url: "/azienda/marketing/opportunita" },
  calendario: { id: "calendario", nome: "Calendario", url: "/azienda/calendario?tipo=commerciali" },
  clienti: { id: "clienti", nome: "Clienti", url: "/azienda/clienti" },
  magazzino: { id: "magazzino", nome: "Magazzino", url: "/azienda/magazzino" },
  fatture: { id: "fatture", nome: "Fatture", url: "/azienda/documenti" },
  email: { id: "email", nome: "Email", url: "/azienda/email" },
  chat: { id: "chat", nome: "Chat", url: "/azienda/chat" },
  prima_nota: { id: "prima_nota", nome: "Prima Nota", url: "/azienda/prima-nota" },
  tesoreria: { id: "tesoreria", nome: "Tesoreria", url: "/azienda/tesoreria" },
};
const CONTABILITA: IconaBarra[] = ["prima_nota", "fatture", "tesoreria"];
const DIRITTO_CONTABILITA: Partial<Record<IconaBarra, keyof Permissions>> = { prima_nota: "canViewPrimaNota", fatture: "canViewBilling", tesoreria: "canViewTesoreria" };

/** Chi vende: vede le trattative e i lavori non li organizza. */
export const eCommerciale = (p: Diritti) => !p.isAdmin && !!p.canViewMarketingOpportunities && !p.canEditOrders;

/** Le due sezioni del proprio lavoro, dalla più usata. `apribili`: gli indirizzi del menu che questa persona può aprire. */
export function sezioniBarra(p: Diritti, apribili: ReadonlySet<string>, soloContabilita = false): VoceBarraTelefono[] {
  if (soloContabilita) return CONTABILITA.filter((id) => p.isAdmin || p[DIRITTO_CONTABILITA[id]!] === true).slice(0, 2).map((id) => VOCI[id]);
  const ordine: IconaBarra[] = eCommerciale(p)
    ? ["opportunita", "calendario", "clienti", "commesse", "email", "chat"]
    : ["commesse", "programma", "magazzino", "opportunita", "clienti", "fatture", "email", "chat"];
  // Il calendario dei commerciali non è una voce del menu: vale il suo permesso.
  const puo = (id: IconaBarra) => id === "calendario" ? !!p.isAdmin || !!p.canViewMarketingAppointments : apribili.has(VOCI[id].url);
  return ordine.filter(puo).slice(0, 2).map((id) => VOCI[id]);
}

/** Quello che si crea dal «+», dal più usato in cantiere. Chi è in sola lettura non ha il «+». */
export function creazioni(p: Diritti, apribili: ReadonlySet<string>, soloContabilita = false): VoceCrea[] {
  if (p.isLoading || p.loadError || p.solaLettura || soloContabilita) return [];
  const commesse = !!p.canEditOrders && apribili.has(VOCI.commesse.url);
  const voci: (VoceCrea | false)[] = [
    commesse && { id: "programma", nome: "Programma un lavoro", url: "/azienda/ordini?tab=programmazione&programma=1" },
    commesse && { id: "rapportino", nome: "Rapportino", url: "/azienda/ordini?tab=rapportini&scrivi=1" },
    !!p.canEditWarehouse && apribili.has(VOCI.magazzino.url) && { id: "arrivo", nome: "Arrivo merce", url: "/azienda/magazzino?arrivo=1" },
    { id: "attivita", nome: "Attività o promemoria", url: "/azienda/attivita?nuova=1" },
    commesse && canEnterOrderCreation(p as Permissions) && { id: "commessa", nome: "Commessa", url: "/azienda/ordini/nuovo" },
    !!p.canEditCustomers && apribili.has(VOCI.clienti.url) && { id: "cliente", nome: "Cliente", url: "/azienda/clienti/nuovo" },
  ];
  return voci.filter((v): v is VoceCrea => !!v);
}

/** Quale posto è acceso. Una sezione che è una scheda di un'altra («Programma» sta dentro Commesse) vince sulla madre. */
export function postoAcceso(voci: readonly { url: string }[], pathname: string, search: string): number {
  const qui = new URLSearchParams(search);
  let migliore = -1, punti = -1;
  voci.forEach((v, n) => {
    const [via, coda] = v.url.split("?");
    if (pathname !== via && !pathname.startsWith(`${via}/`)) return;
    const chiesti = [...new URLSearchParams(coda ?? "")];
    if (!chiesti.every(([k, val]) => qui.get(k) === val)) return;
    if (via.length * 10 + chiesti.length > punti) { migliore = n; punti = via.length * 10 + chiesti.length; }
  });
  return migliore;
}
