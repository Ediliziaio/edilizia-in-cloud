// Livello «Propone»: chi può approvare lo deve sapere subito.
//
// Fino al 18/12/2026 un'azione proposta dall'assistente restava in coda in
// silenzio: l'amministratore la trovava solo aprendo Impostazioni → Da approvare,
// o nel riepilogo del mattino. Chi aveva chiesto «creami la commessa» aspettava
// senza che nessuno sapesse di dover fare qualcosa.
//
// Avvisa nella campanella gli amministratori dell'azienda (gli stessi che
// agente_azione_decidi accetta: mcp_e_admin_azienda). L'avviso dice QUALE azione
// e CHI l'ha chiesta, mai gli argomenti: quelli si leggono nella pagina, con i
// permessi di chi apre. Non lancia mai: un avviso non deve far fallire la coda.
// deno-lint-ignore-file no-explicit-any
import { avvisaSuperAdmin } from "../_shared/avvisaSuperAdmin.ts";

export const PAGINA_DA_APPROVARE = "/azienda/impostazioni/da-approvare";

export function testoAvvisoProposta(strumento: string, chi: string | null, collegamento: string) {
  const azione = strumento.replaceAll("_", " ");
  return {
    titolo: `Assistente AI: da approvare «${azione}»`,
    testo: `${chi || "Un collaboratore"} ha chiesto a ${collegamento} un'azione che aspetta il tuo via libera. Finché non la approvi non viene eseguita.`,
  };
}

export async function avvisaPropostaInAttesa(admin: any, p: {
  ambito: string; companyId: string | null; attoreId: string | null;
  strumento: string; propostaId: string; collegamento: string;
}): Promise<number> {
  try {
    let chi: string | null = null;
    if (p.attoreId) {
      const { data } = await admin.from("profiles").select("first_name,last_name").eq("id", p.attoreId).maybeSingle();
      chi = [data?.first_name, data?.last_name].filter(Boolean).join(" ").trim() || null;
    }
    const { titolo, testo } = testoAvvisoProposta(p.strumento, chi, p.collegamento);
    if (p.ambito === "piattaforma" || !p.companyId) {
      await avvisaSuperAdmin(admin, {
        tipo: "sicurezza_assistente_ai", tag: `mcp-proposta-${p.propostaId}`, entityType: "mcp", entityId: p.propostaId,
        titolo, testo, url: "/admin/impostazioni/integrazioni",
      });
      return 1;
    }
    const { data: profili } = await admin.from("profiles").select("id").eq("company_id", p.companyId).limit(500);
    const ids = (profili ?? []).map((r: any) => r.id as string);
    if (!ids.length) return 0;
    const { data: ruoli } = await admin.from("user_roles").select("user_id").eq("role", "company_admin").in("user_id", ids);
    const candidati: string[] = [...new Set<string>((ruoli ?? []).map((r: any) => r.user_id as string))].slice(0, 20);
    const destinatari: string[] = [];
    for (const uid of candidati) {
      if (uid === p.attoreId) continue;
      const { data: ok } = await admin.rpc("mcp_e_admin_azienda", { p_user: uid, p_company: p.companyId });
      if (ok === true) destinatari.push(uid);
    }
    if (!destinatari.length) return 0;
    await admin.from("notifications").insert(destinatari.map((uid) => ({
      company_id: p.companyId, user_id: uid, type: "generic", title: titolo, body: testo,
      entity_type: "mcp_proposta", entity_id: p.propostaId, action_url: PAGINA_DA_APPROVARE,
    })));
    return destinatari.length;
  } catch (e) {
    console.error("[avvisaPropostaInAttesa]", (e as Error)?.message);
    return 0;
  }
}
