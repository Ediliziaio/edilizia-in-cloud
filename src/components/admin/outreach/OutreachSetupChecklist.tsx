import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Check, Rocket } from "lucide-react";
import { Avviso, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { cn } from "@/lib/utils";

/**
 * Checklist di setup del motore outreach — trasforma il cockpit "tutto a zero"
 * in un percorso guidato. Legge lo stato REALE (brand/domini/caselle/sequenze/
 * arruolamenti) dalle tabelle esistenti e mostra cosa manca. Si auto-nasconde
 * (slim banner) quando il setup è completo. Solo lettura, nessun deploy.
 */

interface SetupState { brands: number; domains: number; senders: number; sequences: number; enrollments: number }

export function OutreachSetupChecklist({ companyId }: { companyId: string }) {
  const setup = useQuery({
    queryKey: ["outreach-setup", companyId],
    staleTime: 30_000,
    queryFn: async (): Promise<SetupState> => {
      const [brands, domains, senders, sequences, enrollments] = await Promise.all([
        supabase.from("outreach_brands").select("id", { count: "exact", head: true }).eq("company_id", companyId),
        supabase.from("outreach_sending_domains").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "active"),
        supabase.from("outreach_sender_accounts").select("id", { count: "exact", head: true }).eq("company_id", companyId).in("status", ["active", "warming"]),
        supabase.from("outreach_sequences").select("id", { count: "exact", head: true }).eq("company_id", companyId),
        supabase.from("outreach_enrollments").select("id", { count: "exact", head: true }).eq("company_id", companyId),
      ]);
      const errore = [brands, domains, senders, sequences, enrollments].find((r) => r.error)?.error;
      if (errore) throw errore;
      return {
        brands: brands.count ?? 0,
        domains: domains.count ?? 0,
        senders: senders.count ?? 0,
        sequences: sequences.count ?? 0,
        enrollments: enrollments.count ?? 0,
      };
    },
  });

  if (setup.isLoading) return <div className="h-24 animate-pulse rounded-xl border bg-card" />;
  // Conteggi non letti: meglio tacere che dire «configura tutto» a motore avviato.
  if (setup.isError) return null;
  const d = setup.data ?? { brands: 0, domains: 0, senders: 0, sequences: 0, enrollments: 0 };

  const steps = [
    { done: d.brands > 0, label: "Crea un brand", hint: "Deliverability → + Brand", why: "Pool isolato di domini e caselle (reputazione separata per marchio)." },
    { done: d.domains > 0, label: "Verifica un dominio", hint: "Deliverability → + Dominio, poi configura SPF/DKIM/DMARC", why: "Senza DNS a posto le email finiscono in spam." },
    { done: d.senders > 0, label: "Attiva una casella", hint: "Deliverability → + Casella sul dominio", why: "È il mittente da cui parte il cold (con warm-up)." },
    { done: d.sequences > 0, label: "Crea una sequenza", hint: "Sequenze → + Nuova sequenza", why: "La cadenza multi-step che il contatto riceverà." },
    { done: d.enrollments > 0, label: "Arruola una lista", hint: "Lead & Liste → Arruola", why: "Mette i contatti in cadenza: da qui partono gli invii." },
  ];
  const done = steps.filter((s) => s.done).length;
  const total = steps.length;
  // Indice del primo step non completato → "step corrente" del wizard.
  const currentIdx = steps.findIndex((s) => !s.done);

  // Già avviato: lo stepper non serve più. Se gli invii sono partiti o fermi lo
  // dice OutreachInviiFermi; qui resta solo, in una riga, quello che manca.
  if (d.enrollments > 0) {
    if (done === total) return null;
    return (
      <Avviso>
        <strong>Configurazione da completare ({done}/{total}):</strong> {steps[currentIdx]?.label.toLowerCase()} ({steps[currentIdx]?.hint}).
      </Avviso>
    );
  }

  return (
    <Riquadro titolo="Configura il motore" icona={Rocket} nota="Completa questi passaggi per avviare il primo invio." destra={<span className="text-xs font-semibold tabular-nums text-muted-foreground">{done}/{total}</span>} tabella>
      <ol className="divide-y text-[13px]">
        {steps.map((s, i) => (
          <li key={s.label} className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-3 py-2", i === currentIdx && "bg-orange-50/60 dark:bg-orange-500/10")}>
            <span className="flex h-5 w-5 shrink-0 items-center justify-center text-xs font-semibold tabular-nums text-muted-foreground">
              {s.done ? <Check className="h-4 w-4 text-emerald-600" aria-label="Fatto" /> : i + 1}
            </span>
            <span className={cn(s.done ? "text-muted-foreground" : "font-medium")}>{s.label}</span>
            {!s.done && <span className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{s.hint}</span> — {s.why}</span>}
          </li>
        ))}
      </ol>
    </Riquadro>
  );
}
