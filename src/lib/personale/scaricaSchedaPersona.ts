/** Prepara e scarica la scheda in PDF. Il motore dei PDF arriva al primo clic, come per il riepilogo F24. */
import { supabase } from "@/integrations/supabase/client";
import { formatDateIt } from "@/lib/formatters";
import { CONTRATTO_LABELS } from "@/lib/hr/etichetteContratto";
import { statiDocumenti } from "@/lib/personale/statiDocumenti";
import type { SchedaPersonaProps } from "@/components/personale/SchedaPersonaPDF";
import type { HrProfilo } from "@/types/hr";
import { categoriaLabel, type HrDocumento } from "@/types/hrDocumenti";
import { caricaDatiSocietari, righeSocietarie } from "../../../supabase/functions/_shared/datiSocietari";

const STATO: Record<string, string> = { valido: "Valido", in_scadenza: "In scadenza", scaduto: "Scaduto", senza_scadenza: "—", da_verificare: "Da verificare" };
const nomeDi = (p: HrProfilo) => `${p.nome ?? ""} ${p.cognome ?? ""}`.trim();

/** Ciò che va sul foglio. IBAN, costi, saldi e note interne restano fuori di proposito. */
export function datiSchedaPersona(p: HrProfilo, documenti: HrDocumento[], sede: string | undefined, mancano: string[]): Pick<SchedaPersonaProps, "nome" | "sotto" | "sezioni" | "documenti" | "mancano"> {
  const voci = (v: [string, string | null | undefined | false][]) => v.filter((x): x is [string, string] => !!x[1]);
  const stati = statiDocumenti(documenti);
  return {
    nome: nomeDi(p), sotto: [p.mansione, p.reparto].filter(Boolean).join(" · "), mancano,
    sezioni: [
      { titolo: "Dati personali", voci: voci([
        ["Codice fiscale", p.codice_fiscale],
        ["Nascita", p.data_nascita && [formatDateIt(p.data_nascita), p.luogo_nascita].filter(Boolean).join(" · ")],
        ["Nazionalità", p.nazionalita],
        ["Residenza", [p.indirizzo, [p.cap_residenza, p.citta_residenza].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
        ["Telefono", p.telefono || p.telefono_privato],
        ["Email", p.email || p.email_privata],
        ["In emergenza chiamare", [p.contatto_emergenza_nome, p.contatto_emergenza_telefono].filter(Boolean).join(" · ")],
      ]) },
      { titolo: "Contratto e orario", voci: voci([
        ["Contratto", CONTRATTO_LABELS[p.tipo_contratto] || p.tipo_contratto],
        ["Assunzione", p.data_assunzione && formatDateIt(p.data_assunzione)],
        ["Cessazione", p.data_cessazione && formatDateIt(p.data_cessazione)],
        ["Orario", p.orario_inizio && p.orario_fine && `${p.orario_inizio.slice(0, 5)}–${p.orario_fine.slice(0, 5)}`],
        ["Ore settimanali", Number(p.ore_settimanali) > 0 && String(p.ore_settimanali)],
        ["CCNL", p.ccnl], ["Livello", p.livello_ccnl], ["Matricola", p.matricola], ["Sede", sede],
      ]) },
    ],
    // Un documento già rinnovato non serve sul foglio: c'è il suo rinnovo.
    documenti: documenti.filter((d) => stati.get(d.id)!.stato !== "sostituito").map((d) => {
      const stato = stati.get(d.id)!.stato;
      return { nome: d.titolo || categoriaLabel(d.categoria), tipo: categoriaLabel(d.categoria), scade: d.data_scadenza ? formatDateIt(d.data_scadenza) : "—", stato: STATO[stato] ?? "—", attenzione: stato === "scaduto" || stato === "in_scadenza" };
    }),
  };
}

export async function scaricaSchedaPersona(p: HrProfilo, documenti: HrDocumento[], sede: string | undefined, mancano: string[]): Promise<void> {
  const [{ generaPdfDocumento }, { SchedaPersonaPDF }, societari, azienda, anagrafica] = await Promise.all([
    import("@/lib/pdf/generaPdfDocumento"),
    import("@/components/personale/SchedaPersonaPDF"),
    caricaDatiSocietari(supabase, p.company_id),
    supabase.from("companies").select("name, logo_url, brand_primary_color, brand_secondary_color").eq("id", p.company_id).maybeSingle(),
    supabase.from("anagrafica_azienda").select("logo_url").eq("company_id", p.company_id).maybeSingle(),
  ]);
  const blob = await generaPdfDocumento(SchedaPersonaPDF({
    ...datiSchedaPersona(p, documenti, sede, mancano), companyId: p.company_id, societarie: righeSocietarie(societari),
    stampata: new Date().toLocaleDateString("it-IT", { timeZone: "Europe/Rome" }),
    azienda: {
      name: societari?.ragioneSociale || azienda.data?.name || "", logo_url: anagrafica.data?.logo_url || azienda.data?.logo_url,
      colore: azienda.data?.brand_primary_color, coloreSecondario: azienda.data?.brand_secondary_color,
    },
  }));
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `Scheda-${nomeDi(p).replace(/\s+/g, "-")}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
