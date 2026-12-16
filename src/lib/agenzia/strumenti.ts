import type { MultiCompanyAccess } from "@/types/auth";

/** Gli strumenti di un cliente che l'agenzia apre dall'area: ogni voce è una pagina del gestionale del cliente, coi permessi che lui ha dato. */
export interface Strumento { nome: string; pagina: string }
export const STRUMENTI: readonly { gruppo: string; voci: readonly Strumento[] }[] = [
  { gruppo: "Crea", voci: [
    { nome: "Nuova campagna Meta", pagina: "/azienda/marketing/pubblicita?mode=create&platform=meta" },
    { nome: "Nuova campagna Google", pagina: "/azienda/marketing/pubblicita?mode=create&platform=google" },
    { nome: "Nuova automazione", pagina: "/azienda/marketing/automazioni/nuova" },
    { nome: "Nuovo preventivo", pagina: "/azienda/marketing/preventivi/nuovo" },
  ] },
  { gruppo: "Gestisci", voci: [
    { nome: "Dashboard marketing", pagina: "/azienda/marketing" },
    { nome: "Contatti e lead", pagina: "/azienda/marketing/contatti" },
    { nome: "Opportunità", pagina: "/azienda/marketing/opportunita" },
    { nome: "Pubblicità", pagina: "/azienda/marketing/pubblicita" },
    { nome: "Moduli lead", pagina: "/azienda/impostazioni/lead-forms" },
    { nome: "Email marketing", pagina: "/azienda/marketing/email" },
    { nome: "WhatsApp", pagina: "/azienda/whatsapp" },
    { nome: "Automazioni", pagina: "/azienda/automazioni" },
    { nome: "Social", pagina: "/azienda/marketing/social" },
    { nome: "Appuntamenti", pagina: "/azienda/marketing/calendario" },
    { nome: "Preventivi", pagina: "/azienda/marketing/preventivi" },
    { nome: "Recensioni", pagina: "/azienda/marketing/reputazione" },
    { nome: "Reportistica", pagina: "/azienda/marketing/reportistica" },
  ] },
];

type Accesso = Pick<MultiCompanyAccess, "company_id" | "access_role" | "company">;
/** Le aziende dove si può lavorare: stesse due qualifiche che aprono il quadro marketing dal cambio azienda. */
export function aziendeGestibili(accessi: readonly Accesso[]): { id: string; nome: string }[] {
  return accessi.filter((a) => a.access_role === "company_admin" || a.access_role === "company_staff")
    .map((a) => ({ id: a.company_id, nome: a.company?.name || "Azienda" })).sort((x, y) => x.nome.localeCompare(y.nome, "it"));
}
/** Il cliente che si sta guardando, se l'indirizzo ne dice uno. */
export const clienteDaIndirizzo = (pathname: string, search: string) => /^\/agenzia\/clienti\/([^/]+)/.exec(pathname)?.[1] ?? new URLSearchParams(search).get("cliente");
