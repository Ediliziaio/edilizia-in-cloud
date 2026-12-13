import { type HrDocumento } from "@/types/hrDocumenti";
export function statoDocumentoPersonale(doc: Pick<HrDocumento,"file_path"|"data_scadenza"|"alert_giorni_prima"|"scadenza_tipo"|"leggibilita_file">) {
  if (!doc.file_path?.trim()) return {label:"File da caricare",cls:"bg-amber-50 text-amber-800 border-amber-200"};
  if(doc.scadenza_tipo==="non_prevista")return {label:"Scadenza non prevista",cls:"bg-slate-50 text-slate-600 border-slate-200"};
  if(doc.leggibilita_file==="protetto")return {label:"PDF protetto · da verificare",cls:"bg-amber-50 text-amber-800 border-amber-200"};
  if(doc.leggibilita_file==="da_verificare")return {label:"File da verificare",cls:"bg-slate-100 text-slate-700 border-slate-200"};
  // Legacy null dates do not document that expiry is inapplicable.
  if (!doc.data_scadenza) return {label:"Scadenza da verificare",cls:"bg-slate-100 text-slate-700 border-slate-200"};
  return null;
}
