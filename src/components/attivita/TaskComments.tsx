import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MessageSquare, Send, Trash2 } from "lucide-react";
import { ChipIcona } from "./SezioneCard";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { caricaProfiliPerId } from "@/lib/profilesLookup";

interface TaskCommentsProps {
  assignee?:string|null;assigneeName?:string;
  taskId: string;
  readOnly?: boolean;
  companyId?: string;
  taskTitle?: string;
}

export function TaskComments({ assignee,assigneeName,taskId, companyId, taskTitle, readOnly }: TaskCommentsProps) {
  const t = useT();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [notify,setNotify]=useState(false);
  const [content, setContent] = useState("");

  const queryKey = ["task-comments", taskId, companyId, user?.id];

  const { data: comments = [], isError, refetch } = useQuery({
    queryKey,
    refetchInterval: 30000,
    queryFn: async () => {
      // task_comments.user_id punta ad auth.users: l'embed `profiles!…` falliva
      // SEMPRE (400) e il vecchio fallback mostrava ogni autore come "Utente".
      const { data, error } = await supabase
        .from("task_comments")
        .select("*")
        .eq("task_id", taskId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      const righe = (data || []) as any[];
      const profili = await caricaProfiliPerId(righe.map((r) => r.user_id));
      return righe.map((r) => ({ ...r, profile: profili.get(r.user_id) ?? null }));
    },
  });

  const addMutation = useMutation({
    mutationFn: async (text: string) => {
      if (!user) throw new Error(t("Non autenticato"));
      const { error } = await supabase.from("task_comments").insert({
        task_id: taskId,
        user_id: user.id,...(notify&&assignee?{mention_user_id:assignee}:{}),
        content: text,
      } as any);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user.id,
        taskId,
        taskTitle,
        eventType: "task_comment_added",
        description: "ha aggiunto un commento",
        metadata: { preview: text.slice(0, 120) },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ["task-activity-log", companyId, taskId] });
      setContent("");setNotify(false);queryClient.invalidateQueries({queryKey:["registro-giornata"]});
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("task_comments").delete().eq("id", id);
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId,
        taskTitle,
        eventType: "task_comment_deleted",
        description: "ha eliminato un commento",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ["task-activity-log", companyId, taskId] });
    },
  });

  const handleSubmit = () => {
    if (readOnly || addMutation.isPending || !content.trim()) return;
    addMutation.mutate(content.trim());
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <ChipIcona icon={MessageSquare} tono="arancio" />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
          {t("Commenti")}
        </span>
        {comments.length > 0 && (
          <span className="text-[10px] text-muted-foreground ml-auto">{comments.length}</span>
        )}
      </div>

      {comments.length > 0 && (
        <div className="space-y-3 max-h-[300px] overflow-y-auto">
          {comments.map((c: any) => (
            <div key={c.id} className="flex gap-2 group">
              <Avatar className="w-6 h-6 shrink-0 mt-0.5">
                <AvatarFallback className="text-[10px]">
                  {(c.profile?.first_name?.[0] || c.user_id?.[0] || "?").toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-medium">
                    {c.profile ? `${c.profile.first_name} ${c.profile.last_name}` : t("Utente")}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {format(new Date(c.created_at), "d MMM HH:mm", { locale: dateFnsCampo() })}
                  </span>
                </div>
                <p dir="auto" className="text-sm text-foreground whitespace-pre-wrap">{c.content}</p>
              </div>
              {!readOnly && c.user_id === user?.id && (
                <button
                  onClick={() => deleteMutation.mutate(c.id)}
                  aria-label={t("Elimina commento")}
                  className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-all shrink-0 mt-1"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {isError && <Button onClick={()=>void refetch()} variant="outline">{t("Riprova")}</Button>}
      {!readOnly&&assignee&&assignee!==user?.id&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={notify} onChange={e=>setNotify(e.target.checked)}/>Notifica @{assigneeName}</label>}
      {!readOnly && <div className="flex gap-2">
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={t("Scrivi un commento...")}
          rows={2}
          className="text-sm min-h-[60px]"
          maxLength={1000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleSubmit();
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          className="h-auto px-2 self-end"
          onClick={handleSubmit}
          disabled={!content.trim() || addMutation.isPending}
          aria-label={t("Invia commento")}
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>}
    </div>
  );
}
