import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Mail, MessageCircle, RefreshCw, UserRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyWhatsappContextPermission } from "@/hooks/useCompanyWhatsappContextPermission";
import { CompanyWhatsappContextHistory } from "@/components/whatsapp-locale/CompanyWhatsappContextHistory";
import type { cronologia } from "../../../../supabase/functions/quote-send-history/history";

type Storico = { autore: string | null; invii: ReturnType<typeof cronologia>; altri: boolean };
type Documento = {
  id: string;
  sent_at: string | null;
  created_at: string | null;
  viewed_at: string | null;
  signed_at: string | null;
  revision_number: number | null;
};
const stati: Record<string, string> = {
  sent: "Inviato",
  delivered: "Consegnato",
  opened: "Email aperta",
  clicked: "Link aperto",
  bounced: "Respinto",
  queued: "In coda",
  failed: "Invio fallito",
  unknown: "Da verificare",
};
const data = (d: string) =>
  new Date(d).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });
export function CronologiaInvii(
  { company, q, commerciale }: { company: string; q: Documento; commerciale: string | null },
) {
  const { user } = useAuth();
  const [mostraWA, apriWA] = useState(false);
  const wa = useCompanyWhatsappContextPermission("quote");
  const storico = useQuery({
    queryKey: ["preventivo-invii", company, q.id, user?.id],
    enabled: !!user?.id,
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke<Storico>("quote-send-history", {
        body: { quote_id: q.id, company_id: company },
      });
      if (error || !Array.isArray(data?.invii)) throw Error("Cronologia non disponibile");
      return data;
    },
  });
  const invii = storico.data?.invii ?? [];
  const ultimo = invii.find((i) => ["sent", "delivered", "opened", "clicked"].includes(i.esito));
  const errore = invii[0] && ["failed", "bounced"].includes(invii[0].esito);
  const eventi = invii.map((i) => ({
    id: i.id,
    quando: i.quando,
    titolo: stati[i.esito] ?? "Da verificare",
    nota: [
      i.tipo,
      i.versione != null ? "Rev. " + i.versione : null,
      i.mittente || "Mittente non disponibile",
      i.destinatario,
    ].filter(Boolean).join(" · "),
  }));
  for (
    const [id, titolo, quando] of [["firma", "Firmato", q.signed_at], [
      "lettura",
      "Preventivo visualizzato",
      q.viewed_at,
    ], ["creazione", "Creato", q.created_at]] as const
  ) {
    if (quando) {
      eventi.push({
        id,
        titolo,
        quando,
        nota: id === "creazione" ? storico.data?.autore ?? "Autore non disponibile" : "",
      });
    }
  }
  if (!invii.length && q.sent_at) {
    eventi.push({
      id: "storico",
      titolo: "Data di invio registrata",
      quando: q.sent_at,
      nota: "Mittente non disponibile",
    });
  }
  eventi.sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando));
  return (
    <section className="space-y-3" aria-label="Invii del preventivo">
      <div className="rounded-lg border p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <Mail className="size-4 text-primary" />Ultimo invio email
          </h3>
          <button
            type="button"
            className="rounded p-2 hover:bg-muted"
            aria-label="Aggiorna cronologia"
            disabled={storico.isFetching}
            onClick={() => void storico.refetch()}
          >
            <RefreshCw className={storico.isFetching ? "size-4 animate-spin" : "size-4"} />
          </button>
        </div>
        {storico.isLoading ? <p role="status">Verifica in corso…</p> : (
          <>
            {storico.isError && (
              <p role="alert" className="text-orange-800 dark:text-orange-300">
                Storico non disponibile. Riprova ad aggiornare.
              </p>
            )}
            {errore && (
              <p role="alert" className="mb-2 text-destructive">
                {stati[invii[0].esito]} · {data(invii[0].quando)} · {invii[0].destinatario}
              </p>
            )}
            {ultimo
              ? (
                <>
                  <p className="font-medium">
                    {ultimo.mittente ? "Inviato da " + ultimo.mittente : "Mittente non disponibile"}
                  </p>
                  <p className="text-muted-foreground">
                    {data(ultimo.quando)} · {ultimo.tipo} · {stati[ultimo.esito]}
                  </p>
                  <p className="break-all">{ultimo.destinatario}</p>
                  {ultimo.versione != null && q.revision_number != null &&
                    ultimo.versione < q.revision_number && (
                    <p className="mt-2 text-orange-800 dark:text-orange-300">
                      La revisione attuale è successiva a quella inviata.
                    </p>
                  )}
                </>
              )
              : !invii.length && q.sent_at
              ? <p>{data(q.sent_at)} · Mittente non disponibile</p>
              : !storico.isError && <p className="text-muted-foreground">Nessun invio confermato</p>}
          </>
        )}
        {commerciale && (
          <p className="mt-3 flex items-center gap-2 border-t pt-3">
            <UserRound className="size-4" />Commerciale · {commerciale}
          </p>
        )}
      </div>
      {!!eventi.length && (
        <div>
          <h3 className="mb-3 font-semibold">Cronologia</h3>
          {storico.data?.altri && <p>Ultimi 50 tentativi di invio</p>}
          <ol className="ml-1 border-l pl-4">
            {eventi.map((e) => (
              <li key={e.id} className="relative pb-3 last:pb-0">
                <span className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-primary" />
                <div className="flex flex-wrap justify-between gap-x-2">
                  <b className="font-medium">{e.titolo}</b>
                  <time dateTime={e.quando} className="text-xs tabular-nums text-muted-foreground">
                    {data(e.quando)}
                  </time>
                </div>
                {e.nota && <p className="text-xs leading-5 text-muted-foreground">{e.nota}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {wa && (
        <>
          <button
            type="button"
            aria-expanded={mostraWA}
            onClick={() => apriWA(!mostraWA)}
            className="flex w-full items-center gap-2 rounded-md border p-3"
          >
            <MessageCircle className="size-4" />Storico
            WhatsApp<ChevronDown className="ml-auto size-4" />
          </button>
          {mostraWA && (
            <CompanyWhatsappContextHistory
              companyId={company}
              context={{ type: "quote", id: q.id }}
              open
            />
          )}
        </>
      )}
    </section>
  );
}
