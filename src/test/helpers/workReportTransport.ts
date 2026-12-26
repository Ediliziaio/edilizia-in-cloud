import type { DbMinimo } from "./edgeFinto";

/** Receipt transport for pre-existing inherited form/queue scenarios only. */
export function inheritedWorkReportReceipt(actor:string,args:Record<string,unknown>):{data:{actor:string;company:unknown;order:unknown;report:unknown;create:boolean;edit:boolean;send:boolean};error:null} {
 return {data:{actor,company:args._company,order:args._order,report:args._report,create:true,edit:true,send:true},error:null};
}

/** Old transport fixtures keep their original native outcomes. Real permission
 * decisions and service writes are tested on PostgreSQL, never by this mock. */
export function installWorkReportTransport(db: DbMinimo) {
  const original = db.rpc.bind(db);
  db.rpc = async (name, args = {}) => {
    if (name !== "authorization_work_report_whatsapp_save") return original(name, args);
    db.rpcChiamate.push({ nome: name, args });
    const patch = args._patch as Record<string, unknown>;
    if (args._id) {
      let query = db.from("campo_rapportini").update({ ...patch }).is("annullato_at", null)
        .eq("id", args._id).eq("company_id", args._company).eq("user_id", args._actor).eq("order_id", args._order)
        .in("stato", patch.stato === "inviato" ? ["bozza", "rifiutato", "inviato"] : ["bozza", "rifiutato"]);
      query = args._expected_updated_at == null ? query.is("updated_at", null) : query.eq("updated_at", args._expected_updated_at);
      return await query.select("id").maybeSingle();
    }
    return await db.from("campo_rapportini").insert({ ...patch, company_id: args._company, user_id: args._actor, order_id: args._order, source: "whatsapp" }).select("id").single();
  };
}
