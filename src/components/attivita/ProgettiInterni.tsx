import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Link } from "react-router-dom";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ExternalLink, FolderPlus, FolderKanban } from "lucide-react";
const schema = z.array(
  z.object({
    id: z.string().uuid(),
    name: z.string(),
    tasks: z.array(z.string()),
  }),
);
type ProjectRpc = (
  name: "attivita_progetti" | "attivita_nuovo_progetto",
  params: { p_company: string; p_name?: string },
) => PromiseLike<{
  data: unknown;
  error: { message: string; code: string } | null;
}>;
const rpc: ProjectRpc = (name, args) =>
  (supabase.rpc.bind(supabase) as unknown as ProjectRpc)(name, args);
export function useInternalProjects(companyId: string, userId: string) {
  return useQuery({
    queryKey: ["tasks", "internal", companyId, userId],
    refetchInterval: 30000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await rpc("attivita_progetti", {
        p_company: companyId,
      });
      if (error) throw error;
      const list = schema.parse(data);
      return {
        list,
        byTask: new Map(
          list.flatMap((p) => p.tasks.map((id) => [id, p.id] as const)),
        ),
      };
    },
  });
}
export function ProjectPicker({
  companyId,
  userId,
  taskId,
  value,
  onChange,
}: {
  companyId: string;
  userId: string;
  taskId?: string;
  value?: string;
  onChange: (value: string) => void;
}) {
  const t = useT(),
    q = useInternalProjects(companyId, userId);
  if (!q.data?.list.length) return null;
  const scelto = value ?? q.data.byTask.get(taskId ?? "") ?? "";
  return (
    <div className="task-line">
      <span><FolderKanban size={15} aria-hidden className="task-line-icon" />{t("Progetto")}</span>
      <div className="flex min-w-0 items-center">
      <select
        aria-label={t("Progetto")}
        className="min-w-0 flex-1"
        value={scelto}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">—</option>
        {q.data.list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {scelto && <Link target="_blank" rel="noopener noreferrer" title={t("Apri progetto")} aria-label={t("Apri progetto")}
        to={(companyId === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita?vista=progetti" : "/azienda/attivita?tab=regia&vista=progetti") + "&progetto=internal:" + scelto}
        className="grid size-9 shrink-0 place-items-center text-muted-foreground hover:text-primary"><ExternalLink size={14} aria-hidden /></Link>}
      </div>
    </div>
  );
}
export function NewProject({
  companyId,
  onCreated,
}: {
  companyId: string;
  onCreated: (id: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState("");
  const t = useT(),
    client = useQueryClient();
  const add = useMutation({
    mutationFn: async () => {
      const { data, error } = await rpc("attivita_nuovo_progetto", {
        p_company: companyId,
        p_name: name.trim(),
      });
      if (error) throw error;
      return z.string().uuid().parse(data);
    },
    onSuccess: async (id) => {
      await client.invalidateQueries({
        queryKey: ["tasks", "internal", companyId],
      });
      setName("");
      setOpen(false);
      onCreated(id);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!add.isPending) {
          setOpen(v);
          add.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="h-9 gap-1.5 text-xs max-sm:w-9 max-sm:p-0 sm:h-8" aria-label={t("Nuovo progetto")} title={t("Nuovo progetto")}>
          <FolderPlus aria-hidden className="size-4" />
          <span className="max-sm:hidden">{t("Nuovo progetto")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Nuovo progetto")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && !add.isPending) add.mutate();
          }}
        >
          <label className="grid gap-2 text-sm">
            {t("Nome progetto")}
            <Input
              autoFocus
              required
              maxLength={90}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {add.isError && (
            <p role="alert" className="text-sm text-destructive">
              {(add.error as unknown as { code: string }).code === "23505"
                ? t("Nome già in uso")
                : t("Salvataggio non riuscito")}
            </p>
          )}
          <Button disabled={!name.trim() || add.isPending}>
            {t("Crea progetto")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
