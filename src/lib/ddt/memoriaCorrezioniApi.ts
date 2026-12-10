import { supabase } from "@/integrations/supabase/client";
import { campoMemoria, type CorrezioneDaRicordare, type RegolaCorrezione } from "./memoriaCorrezioni";

async function chiama(nome: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const richiesta = supabase.rpc(nome as never, args as never);
  const { data, error } = await (signal ? richiesta.abortSignal(signal) : richiesta);
  if (error) throw new Error(error.message);
  return data;
}
export async function leggiMemoriaCorrezioni(companyId: string, supplierId: string, signal?: AbortSignal): Promise<RegolaCorrezione[]> {
  const righe: RegolaCorrezione[] = [];
  for (let da = 0; ; da += 250) {
    const data = await chiama("ocr_correzioni_elenca", { p_company: companyId, p_supplier: supplierId, p_da: da }, signal);
    if (!Array.isArray(data)) throw new Error("Memoria delle correzioni non leggibile.");
    for (const r of data) if (r && campoMemoria(r.campo) && r.company_id === companyId && r.supplier_id === supplierId
      && typeof r.id === "string" && typeof r.originale === "string" && typeof r.corretto === "string") righe.push(r as RegolaCorrezione);
    if (data.length < 250) return righe;
    if (da >= 10_000) throw new Error("Troppe regole: controlla la memoria del fornitore.");
  }
}
export async function salvaMemoriaCorrezione(companyId: string, supplierId: string, r: CorrezioneDaRicordare): Promise<void> {
  await chiama("ocr_correzione_salva", { p_company: companyId, p_supplier: supplierId, p_campo: r.campo, p_originale: r.originale, p_corretto: r.corretto });
}
export async function togliMemoriaCorrezione(companyId: string, supplierId: string, id: string): Promise<void> {
  const tolta = await chiama("ocr_correzione_togli", { p_company: companyId, p_supplier: supplierId, p_id: id });
  if (tolta !== true) throw new Error("Regola non rimossa: controlla i permessi o aggiorna l’elenco.");
}
