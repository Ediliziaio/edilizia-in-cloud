import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Interlocutore } from "@/lib/conversazioni/aziendali";
const Thread = lazy(() =>
  import("@/components/conversazioni/ConversazioniAziendali").then((m) => ({
    default: m.ConversazioniAziendali,
  })),
);
export default function TaskExternal({
  company,
  id,
}: {
  company: string;
  id: string;
}) {
  const t = useT(),
    { user, role, effectiveCompany } = useAuth(),
    p = usePermissions();
  const [chosen, setChosen] = useState("");
  const admin = role === "company_admin" && p.isAdmin;
  const enabled =
    !!user &&
    effectiveCompany?.id === company &&
    !p.isLoading &&
    !p.solaLettura &&
    (admin || p.canViewOrders);
  const q = useQuery({
    queryKey: [
      "task-external",
      company,
      user?.id,
      role,
      id,
      p.canManageSuppliers,
      p.canViewOrders,
    ],
    enabled,
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
    queryFn: async () => {
      const { data: raw, error } = await supabase
        .from("tasks")
        .select("order_id,source_kind,source_id")
        .eq("company_id", company)
        .eq("id", id)
        .single();
      if (error) throw error;
      const task = raw as unknown as {
        order_id: string | null;
        source_id: string | null;
        source_kind: string | null;
      };
      const result: Interlocutore[] = [];
      if (task.order_id) {
        const { data: order, error } = await supabase
          .from("orders")
          .select("customer_id")
          .eq("company_id", company)
          .eq("id", task.order_id)
          .is("deleted_at", null)
          .maybeSingle();
        if (error) throw error;
        if (order?.customer_id) {
          const { data: c, error } = await supabase
            .from("profiles")
            .select("id,first_name,last_name,email,business_name")
            .eq("id", order.customer_id)
            .eq("company_id", company)
            .is("deleted_at", null)
            .maybeSingle();
          if (error) throw error;
          if (c)
            result.push({
              tipo: "cliente",
              id: c.id,
              nome:
                c.business_name ||
                [c.first_name, c.last_name].filter(Boolean).join(" ") ||
                t("Cliente"),
              email: c.email,
            });
        }
      }
      if (
        (admin || p.canManageSuppliers) &&
        (task.order_id || task.source_kind === "purchase_orders")
      ) {
        let po = supabase
          .from("purchase_orders")
          .select("supplier_id")
          .eq("company_id", company)
          .neq("status", "annullato");
        if (task.source_kind === "purchase_orders" && task.source_id)
          po = po.eq("id", task.source_id);
        else if (task.order_id) po = po.eq("order_id", task.order_id);
        else return result;
        const { data, error } = await po;
        if (error) throw error;
        const ids = [
          ...new Set(
            data.flatMap((v) => (v.supplier_id ? [v.supplier_id] : [])),
          ),
        ];
        if (ids.length) {
          const { data: list, error } = await supabase
            .from("suppliers")
            .select("id,name,email,email_ordini")
            .eq("company_id", company)
            .in("id", ids)
            .eq("is_active", true);
          if (error) throw error;
          for (const s of list)
            result.push({
              tipo: "fornitore",
              id: s.id,
              nome: s.name,
              email: s.email_ordini || s.email,
            });
        }
      }
      return result;
    },
  });
  if (!enabled) return <p>{t("Accesso non disponibile")}</p>;
  if (q.isError)
    return (
      <button type="button" onClick={() => q.refetch()}>
        {t("Riprova")}
      </button>
    );
  if (q.isPending) return <p>{t("Caricamento…")}</p>;
  const person = q.data.find((x) => x.tipo + ":" + x.id === chosen);
  return (
    <>
      <p>{t("Conversazioni aziendali separate dai commenti interni.")}</p>
      {!q.data.length && <p>{t("Nessun interlocutore collegato")}</p>}
      {q.data.map((x) => (
        <button
          type="button"
          className="block min-h-11 w-full rounded-lg border bg-background p-3 text-start"
          key={x.tipo + x.id}
          onClick={() => setChosen(x.tipo + ":" + x.id)}
        >
          {t(x.tipo === "cliente" ? "Cliente" : "Fornitore")} · {x.nome}
        </button>
      ))}
      {person && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) setChosen("");
          }}
        >
          <DialogContent ampiezza="spazio" className="flex h-[90dvh] flex-col">
            <DialogHeader>
              <DialogTitle>
                {t("Conversazioni")} · {person.nome}
              </DialogTitle>
            </DialogHeader>
            <Suspense fallback={<p>{t("Caricamento…")}</p>}>
              <Thread
                key={chosen}
                companyId={company}
                iniziale={person}
                soloFilo
                onIndietro={() => setChosen("")}
              />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
