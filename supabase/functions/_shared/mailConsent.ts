// In assenza di configurazione o in caso di errore nessun modello può partire.
export async function mailConsent(db: {from:(table:string)=>any}, id: string | null | undefined, background=false) {
  if (!id) return false;
  try {
    const {data,error}=await db.from("mail_silvio_settings").select("enabled,background").eq("company_id",id).maybeSingle();
    return !error && data?.enabled===true && (!background || data.background===true);
  } catch { return false; }
}
