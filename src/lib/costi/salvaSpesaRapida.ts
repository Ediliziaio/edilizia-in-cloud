import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { caricaAllegati } from "@/components/fatturazione/AllegatiFattura";
import { percorsoScontrino } from "@/lib/campo/spese";
import { copiaLeggibileDocumento } from "@/lib/files/qualitaDocumento";
import type { preparaSpesa } from "./speseRicevute";

type Preparata = ReturnType<typeof preparaSpesa>;

export class SpesaSimile extends Error {}

async function controllaDoppione(spesa: Preparata) {
  const { company_id: azienda, id } = spesa.riga;
  const [giorno, importo, nome] = spesa.tipo === "costo"
    ? [spesa.riga.documento_data, spesa.riga.amount, spesa.riga.name] as const
    : [spesa.riga.giorno, spesa.riga.importo, spesa.riga.descrizione] as const;
  const costo = await supabase.from("company_costs").select("id")
    .eq("company_id", azienda).eq("documento_data", giorno).eq("amount", importo)
    .eq("name", nome).is("annullato_il",null).neq("id",id).limit(1);
  if (costo.error) throw Error("Controllo dei costi non disponibile. Riprova");
  if (costo.data?.length) throw new SpesaSimile("Esiste già un costo con gli stessi dati.");
  const anticipo = await supabase.from("campo_spese").select("id")
    .eq("company_id", azienda).eq("giorno",giorno).eq("importo",importo)
    .eq("descrizione",nome).neq("stato","rifiutata").neq("id",id).limit(1);
  if (anticipo.error) throw Error("Controllo delle richieste non disponibile. Riprova");
  if (anticipo.data?.length) throw new SpesaSimile("Esiste già una richiesta con gli stessi dati.");
}

export async function salvaSpesaRapida(spesa: Preparata, foto: File | null, confermaSimile = false) {
  const { company_id: companyId, id } = spesa.riga;
  const attiva = await supabase.rpc("get_my_company_id");
  if (attiva.error || attiva.data !== companyId) throw Error("Verifica l’azienda attiva e riprova");
  if (!confermaSimile) await controllaDoppione(spesa);
  if (spesa.tipo === "richiesta") {
    const file = foto && await copiaLeggibileDocumento(foto);
    const path = file && percorsoScontrino(companyId, spesa.riga.user_id, id, file.name);
    if (file && path) {
      const { error } = await supabase.storage.from("campo-spese").upload(path, file, { upsert: false, contentType: file.type });
      if (error && String((error as {statusCode?: string}).statusCode) !== "409" && !/already exists/i.test(error.message))
        throw Error("Foto non caricata. Riprova");
    }
    const { error } = await supabase.from("campo_spese").insert({ ...spesa.riga, foto_path: path });
    if (error?.code === "23505") {
      const { data } = await supabase.from("campo_spese").select("id").eq("company_id", companyId)
        .eq("user_id", spesa.riga.user_id).eq("id", id).maybeSingle();
      if (data?.id === id) return { allegatoMancante: false };
    }
    if (error) throw Error("Richiesta non confermata. Riprova con gli stessi dati");
    return { allegatoMancante: false };
  }
  const costo: Database["public"]["Tables"]["company_costs"]["Insert"] = spesa.riga;
  const { error } = await supabase.from("company_costs").insert(costo);
  if (error) {
    if (error.code !== "23505") throw Error("Registrazione non confermata. Riprova con gli stessi dati");
    const { data } = await supabase.from("company_costs").select("id").eq("id", id).eq("company_id", companyId).maybeSingle();
    if (data?.id !== id) throw Error("Controlla se questa spesa è già presente");
  }
  if (foto) {
    try {
      await caricaAllegati({ companyId, madre: { costoId: id }, tipo: "foto", files: [foto] });
    } catch {
      // Il costo esiste già. Il recupero deve riguardare esclusivamente il file.
      return { allegatoMancante: true };
    }
  }
  return { allegatoMancante: false };
}
