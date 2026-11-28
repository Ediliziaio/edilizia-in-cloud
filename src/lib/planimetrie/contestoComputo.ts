import { supabase } from "@/integrations/supabase/client";
import { leggiContestoNuovoComputo } from "@/lib/computo/contestoNuovoComputo";
import type { BozzaComputo } from "@/lib/computo/editorNativo";
import { fontiVisibili, type PermessiScelta } from "@/lib/preventivatore/selezionaCliente";
import { testoIndirizzo } from "@/lib/preventivatore/indirizzoLavori";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import type { RigaPlanimetria } from "./archivio";

type Permessi = PermessiScelta & { canViewPreventivi?: boolean };

export async function contestoComputoDaPianta(companyId: string, pianta: RigaPlanimetria, documento: Planimetria, permessi: Permessi) {
  if (pianta.company_id !== companyId) throw new Error("Scegli una planimetria di questa azienda.");
  const commessa = pianta.order_id && (permessi.isAdmin || permessi.canViewOrders)
    ? await supabase.from("orders").select("id,order_code,description,customer_id,client_company,client_name,work_address,indirizzo_lavori")
      .eq("company_id", companyId).eq("id", pianta.order_id).is("deleted_at", null).maybeSingle() : null;
  if (commessa?.error) throw new Error("Non riesco a leggere la commessa collegata alla planimetria.");
  const ordine = commessa?.data;
  const fonti = fontiVisibili(permessi);
  const clienteId = pianta.customer_id || ordine?.customer_id;
  const leggiDestinatario = (campo: "customer_id" | "contact_id", id: string) => leggiContestoNuovoComputo(
    companyId, new URLSearchParams({ [campo]: id }), permessi, { saltaDestinatarioAssente: true },
  );
  let dati: Partial<BozzaComputo> = {};
  if (clienteId && fonti.clienti) dati = await leggiDestinatario("customer_id", clienteId);
  if (!dati.clienteAnagraficaId && fonti.contatti) {
    let contattoId = pianta.contact_id;
    if (!contattoId && pianta.quote_id && (permessi.isAdmin || permessi.canViewPreventivi)) {
      const { data, error } = await supabase.from("quotes").select("contact_id").eq("company_id", companyId).eq("id", pianta.quote_id).is("deleted_at", null).maybeSingle();
      if (error) throw new Error("Non riesco a leggere il preventivo collegato alla planimetria.");
      contattoId = data?.contact_id ?? null;
    }
    if (contattoId) dati = await leggiDestinatario("contact_id", contattoId);
  }
  // La residenza del cliente non identifica necessariamente il cantiere.
  const via = (documento.urbanistica?.indirizzo?.trim() || documento.riferimenti?.indirizzo?.trim() || ordine?.work_address?.trim() || ordine?.indirizzo_lavori?.trim() || "").slice(0, 200);
  const citta = (documento.urbanistica?.comune?.trim() || "").slice(0, 120);
  const committente = dati.committente || (!pianta.customer_id && !pianta.contact_id ? (ordine?.client_company || ordine?.client_name || "").slice(0, 160) : "");
  return {
    ...dati, ...(committente ? { committente } : {}),
    cantiere_indirizzo: via, cantiere_citta: citta, cantiere_cap: "", cantiere_provincia: "",
    indirizzo: testoIndirizzo({ indirizzo: via, citta, cap: "", provincia: "" }).slice(0, 300),
    ...(ordine ? { commessaOrigine: { id: ordine.id, nome: (ordine.order_code || ordine.description || "Commessa").slice(0, 200) } } : {}),
  } satisfies Partial<BozzaComputo>;
}

const cliente = ["committente", "clienteId", "clienteAnagraficaId", "clienteEmail", "clienteTelefono", "clienteTipo", "clienteCodiceFiscale", "clientePartitaIva", "clientePec", "clienteSdi"] as const;
const cantiere = ["indirizzo", "cantiere_indirizzo", "cantiere_citta", "cantiere_cap", "cantiere_provincia"] as const;

/** Una scheda già intestata o un indirizzo manuale costituiscono un insieme coerente. */
export function completaContestoComputo(bozza: BozzaComputo, contesto: Partial<BozzaComputo>): BozzaComputo {
  const nuova = { ...bozza };
  if (bozza.clienteTipo === "privato" && !cliente.some(k => k !== "clienteTipo" && bozza[k])) {
    for (const k of cliente) if (contesto[k] !== undefined) Object.assign(nuova, { [k]: contesto[k] });
  }
  if (!cantiere.some(k => bozza[k])) for (const k of cantiere) if (contesto[k] !== undefined) nuova[k] = contesto[k];
  if (!bozza.commessaOrigine && contesto.commessaOrigine) nuova.commessaOrigine = contesto.commessaOrigine;
  return nuova;
}

/** Una vecchia bozza conserva la versione della pianta sulla quale erano state calcolate le misure. */
export async function completaBozzaDaFonte(companyId: string, bozza: BozzaComputo, permessi: Permessi) {
  if (bozza.contestoPiantaAcquisito) return bozza;
  const planimetriaId = bozza.fontePlanimetria?.planimetriaId ?? bozza.piantaOrigine?.id;
  const numero = bozza.fontePlanimetria?.versione ?? bozza.piantaOrigine?.versione;
  if (!planimetriaId || !numero) return bozza;
  const { caricaPlanimetria, caricaVersione } = await import("./archivio");
  const { riga, versione } = await caricaPlanimetria(planimetriaId);
  if (riga.company_id !== companyId) return bozza;
  const doc = versione.numero === numero ? versione : await caricaVersione(planimetriaId, numero);
  const aggiornata = completaContestoComputo(bozza, await contestoComputoDaPianta(companyId, riga, doc.documento, permessi));
  if (JSON.stringify(aggiornata) === JSON.stringify(bozza)) return bozza;
  return { ...aggiornata, contestoPiantaAcquisito: true as const };
}
