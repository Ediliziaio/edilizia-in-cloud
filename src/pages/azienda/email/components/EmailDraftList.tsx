import { useInfiniteQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ComposeContext, ComposeAttachment } from "./EmailComposeDialog";
import { cleanMailText } from "../lib/mailPresentation";

type Props = {
  userId: string; companyId: string; accounts: string[];
  search: string; onOpen: (draft: ComposeContext) => void;
};

function restoreFiles(value: unknown): ComposeAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(file => file && typeof file.storage_path === "string" ? [{
    name: file.filename || file.name || "Allegato", size: Number(file.size) || 0,
    mime: file.mime || "application/octet-stream", storage_path: file.storage_path,
    bucket: file.bucket,
  }] : []);
}

export function EmailDraftList({userId, companyId, accounts, search, onOpen}: Props) {
  const pageSize = 30;
  const query = useInfiniteQuery({
    queryKey: ["email-drafts", userId, companyId, accounts, search],
    initialPageParam: 0,
    queryFn: async ({pageParam, signal}) => {
      if (!userId || !companyId || !accounts.length) return [];
      let request = supabase.from("email_outbox")
        .select("id,oauth_connection_id,subject,body_html,body_text,to_emails,cc_emails,bcc_emails,attachments,thread_id,in_reply_to_id,updated_at")
        .eq("company_id",companyId).eq("user_id",userId).eq("status","draft")
        .in("oauth_connection_id",accounts);
      const term = search.replace(/[^\p{L}\p{N}\s@.+-]/gu," ").trim().slice(0,100);
      if (search && !term) return [];
      if (term) request = request.or(`subject.ilike.%${term}%,body_text.ilike.%${term}%`);
      const {data,error} = await request.order("updated_at",{ascending:false}).order("id")
        .range(pageParam,pageParam+pageSize).abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
    getNextPageParam: (last, pages) => last.length > pageSize ? pages.length * pageSize : undefined,
  });
  const rows = query.data?.pages.flatMap(page => page.slice(0,pageSize)) ?? [];
  return <section className="min-h-0 flex-1 divide-y overflow-auto bg-white" aria-label="Bozze personali">
    {query.isLoading ? <p className="p-4">Caricamento bozze…</p> :
      !rows.length && !query.isError && <p className="p-6 text-sm text-slate-500">{search ? "Nessuna bozza trovata" : "Nessuna bozza in questa casella"}</p>}
    {rows.map(row => {
      const files = restoreFiles(row.attachments);
      return <button type="button" className="block w-full px-4 py-3 text-left hover:bg-blue-50 focus-visible:bg-blue-50" key={row.id}
        onClick={() => onOpen({
          mode:"new", initialOutboxId:row.id, initialAccountId:row.oauth_connection_id ?? undefined,
          initialTo:row.to_emails, initialCc:row.cc_emails ?? [], initialBcc:row.bcc_emails ?? [],
          initialSubject:row.subject, initialBody:row.body_text ?? "", initialBodyHtml:row.body_html ?? undefined,
          initialAttachments:files, draftThread:row.thread_id, draftReply:row.in_reply_to_id,
        })}>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="truncate">{row.to_emails.join(", ") || "Destinatario da aggiungere"}</span>
          <time className="ml-auto shrink-0">{new Date(row.updated_at).toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short"})}</time>
        </div>
        <p className="truncate text-sm font-semibold">{row.subject}</p>
        <p className="truncate text-xs text-slate-600">{cleanMailText(row.body_text || "")}</p>
        {!!files.length && <span className="text-xs text-blue-700">Allegati · {files.length}</span>}
      </button>;
    })}
    {query.isError ? <button className="p-4 text-red-700" onClick={()=>void query.refetch()}>Bozze non disponibili · Riprova</button> :
      query.hasNextPage && <button className="p-4 text-blue-700" disabled={query.isFetchingNextPage} onClick={()=>void query.fetchNextPage()}>Mostra altre bozze</button>}
  </section>;
}
