/**
 * CrmChannelResultsCard — risultati PER CANALE nel periodo scelto: email, SMS,
 * WhatsApp (Meta), WhatsApp dal telefono, telefono, Meta lead, sito.
 *
 * Per ogni canale tre numeri, sempre gli stessi: quanti messaggi/chiamate sono
 * partiti, quante risposte sono tornate, quanti lead nuovi ha portato. Dove un
 * numero non ha senso (un form del sito non «invia» niente) c'è il trattino.
 *
 * COUNT esatti (head: true); si leggono le righe solo dove contano le persone
 * (chat WhatsApp dal telefono, moduli del sito). Ogni conteggio è
 * fail-open: una tabella non leggibile dà «—», non rompe il riquadro.
 * Usato nella Dashboard CRM e nell'Outreach (tab Oggi): solo area admin.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { rispostePerChat, type MessaggioChat } from "@/lib/admin/dashboardCrm";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Mail, MessageSquare, MessageCircle, Smartphone, Phone, Facebook, Globe, Split } from "lucide-react";
import { Riquadro } from "./Riquadro";

type Num = number | null;

interface RigaCanale {
  key: string;
  label: string;
  icon: typeof Mail;
  to: string;
  inviati: Num;
  risposte: Num;
  lead: Num;
}

const DAY = 86_400_000;
const fmt = (n: Num) => (n == null ? "—" : n.toLocaleString("it-IT"));

export function CrmChannelResultsCard({ companyId, days }: { companyId: string; days: number }) {
  const [nowMs] = useState(() => Date.now());
  const sinceIso = useMemo(() => new Date(nowMs - days * DAY).toISOString(), [nowMs, days]);

  const q = useQuery({
    queryKey: ["crm-dash", "risultati-per-canale", companyId, sinceIso],
    staleTime: 60_000,
    queryFn: async () => {
      // Tabelle fuori dai tipi generati (outreach_*, openwa_*): cast locale.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const c = async (b: PromiseLike<{ count: number | null; error: unknown }>): Promise<Num> => {
        try {
          const { count, error } = await b;
          return error ? null : count ?? 0;
        } catch {
          return null;
        }
      };
      const head = (t: string) => sb.from(t).select("id", { count: "exact", head: true });

      const [
        emailInv, emailRisp,
        smsInv, smsRisp,
        waInv, waRisp,
        owa,
        tel, telRisp,
        metaLead,
        sitoLead,
      ] = await Promise.all([
        c(head("outreach_send_queue").eq("company_id", companyId).eq("channel", "email").eq("status", "sent").gte("sent_at", sinceIso)),
        // Senza le risposte automatiche (ferie, conferme): non sono risposte ottenute.
        c(head("outreach_replies").eq("company_id", companyId).eq("channel", "email").or("intent.is.null,intent.neq.auto_reply").gte("received_at", sinceIso)),
        c(head("sms_messages").eq("company_id", companyId).eq("direction", "outbound").gte("created_at", sinceIso)),
        c(head("sms_messages").eq("company_id", companyId).eq("direction", "inbound").gte("created_at", sinceIso)),
        c(head("whatsapp_messages").eq("company_id", companyId).eq("direction", "outbound").gte("created_at", sinceIso)),
        c(head("whatsapp_messages").eq("company_id", companyId).eq("direction", "inbound").gte("created_at", sinceIso)),
        // WhatsApp dal telefono (numeri collegati con QR): solo piattaforma.
        leggiTutteLeRighe<MessaggioChat>((da, a) =>
          sb.from("openwa_messages").select("wa_chat_id,direction,created_at").gte("created_at", sinceIso).order("id").range(da, a),
        ).then(rispostePerChat, (): null => null),
        c(head("human_call_logs").eq("company_id", companyId).gte("started_at", sinceIso)),
        c(head("human_call_logs").eq("company_id", companyId).gt("duration_seconds", 0).gte("started_at", sinceIso)),
        c(head("marketing_contacts").eq("company_id", companyId).or("source.ilike.%meta%,source.ilike.%facebook%,source.ilike.%instagram%").gte("created_at", sinceIso)),
        // Persone, non invii: chi compila due moduli resta un lead solo.
        leggiTutteLeRighe<{ contact_id: string | null }>((da, a) =>
          supabase
            .from("marketing_contact_activities")
            .select("contact_id")
            .eq("company_id", companyId)
            .in("activity_type", ["site_lead_submitted", "lead_form_submission"])
            .gte("created_at", sinceIso)
            .order("id")
            .range(da, a),
        ).then((righe) => new Set(righe.map((r) => r.contact_id).filter(Boolean)).size, (): null => null),
      ]);

      const righe: RigaCanale[] = [
        { key: "email", label: "Email", icon: Mail, to: "/admin/marketing", inviati: emailInv, risposte: emailRisp, lead: null },
        { key: "sms", label: "SMS", icon: MessageSquare, to: "/admin/marketing/sms", inviati: smsInv, risposte: smsRisp, lead: null },
        { key: "wa-meta", label: "WhatsApp (Meta)", icon: MessageCircle, to: "/admin/marketing/whatsapp", inviati: waInv, risposte: waRisp, lead: null },
        { key: "wa-tel", label: "WhatsApp dal telefono", icon: Smartphone, to: "/admin/marketing/whatsapp-locale", inviati: owa?.scritte ?? null, risposte: owa?.risposte ?? null, lead: null },
        { key: "tel", label: "Telefono", icon: Phone, to: "/admin/marketing/contatti", inviati: tel, risposte: telRisp, lead: null },
        { key: "meta", label: "Facebook e Instagram", icon: Facebook, to: "/admin/marketing/contatti", inviati: null, risposte: null, lead: metaLead },
        { key: "sito", label: "Sito", icon: Globe, to: "/admin/marketing/contatti", inviati: null, risposte: null, lead: sitoLead },
      ];
      return righe;
    },
  });

  const righe = q.data ?? [];
  const attive = righe.filter((r) => (r.inviati ?? 0) + (r.risposte ?? 0) + (r.lead ?? 0) > 0);

  return (
    <Riquadro titolo="Risultati per canale" icona={Split} nota={`ultimi ${days} giorni`} tabella inAttesa={q.isLoading}
      vuoto={attive.length === 0 && "Nessun invio, risposta o lead nel periodo. Prova un periodo più lungo."}
      piede="WhatsApp dal telefono: conta le chat, non i messaggi. Telefono: «risposte» = chiamate con conversazione. Sito: persone che hanno compilato un modulo, anche se già in rubrica.">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Canale</TableHead>
            <TableHead className="text-right">Inviati</TableHead>
            <TableHead className="text-right">Risposte</TableHead>
            <TableHead className="text-right">Tasso<span className="max-sm:hidden"> risposta</span></TableHead>
            <TableHead className="text-right">Lead</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((r) => {
            const tasso = r.inviati && r.risposte != null ? Math.round((r.risposte / r.inviati) * 100) : null;
            return (
              <TableRow key={r.key}>
                <TableCell>
                  <Link to={r.to} className="inline-flex items-center gap-2 font-medium hover:underline">
                    <r.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{r.label}
                  </Link>
                </TableCell>
                <TableCell className="text-right tabular-nums">{fmt(r.inviati)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmt(r.risposte)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{tasso == null ? "—" : `${tasso}%`}</TableCell>
                <TableCell className="text-right tabular-nums">{fmt(r.lead)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Riquadro>
  );
}
