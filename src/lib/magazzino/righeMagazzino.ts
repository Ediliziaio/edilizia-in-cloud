import { supabase } from "@/integrations/supabase/client";

const comeTabella = (colonne: string) => supabase.from("order_items").select(colonne);
type Lettura = ReturnType<typeof comeTabella>;

/**
 * Gli articoli delle commesse che riguardano il magazzino, con lo stato che dicono ordini e bolle (magazzino_righe).
 * Si filtrano e si impaginano come una tabella: `status` è già quello vero, non quello scritto sulla riga, che
 * l'ordine e l'arrivo non aggiornano. Dell'azienda, e senza le commesse nel cestino, lo sono già.
 * Le date, lo stato e il magazzino della commessa sono colonne della riga (`expected_date`, `current_status_id`,
 * `destination_warehouse_id`…) e i suoi dati stanno in `commessa`: niente tabelle collegate, il server non le filtra.
 * Si ordina solo per colonne che si chiedono: per le altre il server risponde errore.
 */
export function righeMagazzino(companyId: string, colonne: string, conta = false): Lettura {
  const client = supabase as unknown as {
    rpc: (funzione: string, dati: { p_company: string }, opzioni: { get: true; count?: "exact" }) => { select: (colonne: string) => Lettura };
  };
  return client.rpc("magazzino_righe", { p_company: companyId }, conta ? { get: true, count: "exact" } : { get: true }).select(colonne);
}
