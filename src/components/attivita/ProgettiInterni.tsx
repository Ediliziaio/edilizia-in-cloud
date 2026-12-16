import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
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
import { FolderPlus } from "lucide-react";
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
  return (
    <label className="sm:col-span-2 grid gap-1 text-sm font-medium">
      {t("Progetto")}
      <UniformSelect
        className="h-10 rounded-lg border bg-background px-3"
        value={value ?? q.data.byTask.get(taskId ?? "") ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">—</option>
        {q.data.list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </UniformSelect>
    </label>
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
        <Button size="sm" variant="outline">
          <FolderPlus className="mr-2 size-4" />
          {t("Nuovo progetto")}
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
