import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { freeUpgradeSlugs } from "../../../shared/freemium";

export function FreePlans() {
  const { effectiveCompany, role } = useAuth();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["free-catalog", effectiveCompany?.id],
    queryFn: async () => {
      const result = await supabase.from("subscription_plans").select(
        "id,name,slug,price_monthly,stripe_price_monthly_id",
      ).in("slug", freeUpgradeSlugs).eq("is_active", true).is(
        "produttore_id" as never,
        null,
      ).order("price_monthly");
      if (result.error) throw result.error;
      return result.data.filter((p) =>
        p.stripe_price_monthly_id && Number(p.price_monthly) > 0
      );
    },
  });
  async function checkout(id: string) {
    if (busy || role !== "company_admin" || !effectiveCompany?.id) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await supabase.functions.invoke(
        "create-checkout-session",
        {
          body: {
            company_id: effectiveCompany.id,
            plan_id: id,
            billing_period: "monthly",
          },
        },
      );
      if (response.error) throw response.error;
      const target = new URL(response.data.url);
      if (target.origin !== "https://checkout.stripe.com") throw new Error();
      window.location.assign(target.href);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 p-5">
      <h1 className="text-xl font-semibold">
        Dal piano Free a un piano mensile
      </h1>
      <p>
        Ambiente di prova. Mantieni la stessa azienda e i tuoi documenti. Il
        piano cambia solo dopo la conferma del pagamento.
      </p>
      {isLoading
        ? <p>Caricamento…</p>
        : isError || !data?.length
        ? <p>Catalogo temporaneamente non disponibile.</p>
        : data.map((p) => (
          <div
            key={p.id}
            className="flex flex-wrap gap-3 justify-between items-center border rounded-lg p-4"
          >
            <strong>{p.name}</strong>
            <span>
              {Number(p.price_monthly).toLocaleString("it-IT", {
                style: "currency",
                currency: "EUR",
              })} + IVA al mese
            </span>
            {role === "company_admin" && (
              <Button
                disabled={busy}
                onClick={() => checkout(p.id)}
              >
                Prova il checkout
              </Button>
            )}
          </div>
        ))}
      {role !== "company_admin" && (
        <p>Per cambiare piano rivolgiti all’amministratore dell’azienda.</p>
      )}
      {failed && (
        <p role="alert">Checkout non disponibile. Riprova più tardi.</p>
      )}
    </section>
  );
}
