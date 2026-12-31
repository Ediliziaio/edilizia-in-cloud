import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Button } from "@/components/ui/button";

type Evento = {
  origine: string;
  evento: string;
  istante: string;
  esito: string;
  secondi: number | null;
  contatto: string | null;
  nome: string;
};
const esiti: Record<string, string> = {
  answered: "Risposta",
  completed: "Conclusa",
  no_answer: "Senza risposta",
  callback: "Richiamo",
  wrong_number: "Numero errato",
  busy: "Occupato",
  failed: "Errore",
  active: "In corso",
  ringing: "Squillo",
};
export function RegistroVoce() {
  const company = useEffectiveCompanyId();
  const [open, show] = useState(false);
  const [offset, page] = useState(0);
  const [contact, filter] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["centralino-registro", company, offset, contact],
    enabled: !!company && open,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "centralino_registro" as never,
        { p_company: company, p_offset: offset, p_contact: contact } as never,
      );
      if (error) throw error;
      return (data ?? []) as unknown as Evento[];
    },
  });
  return (
    <details
      className="mb-3 rounded-xl border bg-card p-3 text-sm"
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">
        Registro unificato · CRM, telefono, AI e passaggi
      </summary>
      <p className="my-2 text-xs text-muted-foreground">
        Una chiamata può generare più eventi. Seleziona un nome per vedere il
        percorso del contatto.
      </p>
      {contact && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            filter(null);
            page(0);
          }}
        >
          Tutti i contatti
        </Button>
      )}
      {q.isError ? (
        <Button variant="outline" onClick={() => void q.refetch()}>
          Registro non disponibile · Riprova
        </Button>
      ) : q.isPending ? (
        "Caricamento…"
      ) : !q.data.length ? (
        "Nessun evento visibile"
      ) : (
        q.data.slice(0, 50).map((r) => (
          <div
            key={r.origine + r.evento}
            className="grid grid-cols-2 gap-2 border-b py-2 md:grid-cols-5"
          >
            <time>
              {new Date(r.istante).toLocaleString("it-IT", {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </time>
            <span>{r.origine}</span>
            {r.contatto ? (
              <button
                className="truncate text-left underline"
                onClick={() => {
                  filter(r.contatto);
                  page(0);
                }}
              >
                {r.nome || "Contatto"}
              </button>
            ) : (
              <span>—</span>
            )}
            <span>{esiti[r.esito] ?? r.esito}</span>
            <span>{r.secondi ? r.secondi + " s" : "—"}</span>
          </div>
        ))
      )}
      <div className="mt-2 flex gap-2">
        {offset > 0 && (
          <Button variant="outline" size="sm" onClick={() => page(offset - 50)}>
            Precedenti
          </Button>
        )}
        {(q.data?.length ?? 0) > 50 && (
          <Button variant="outline" size="sm" onClick={() => page(offset + 50)}>
            Altri eventi
          </Button>
        )}
      </div>
    </details>
  );
}
