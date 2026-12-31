import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dataBreve, giornoIso } from "@/lib/periodoReport";

type Argomenti = Record<string, unknown>;
async function chiama<T>(nome: string, p: Argomenti) {
  const { data, error } = await supabase.rpc(nome as never, p as never);
  if (error) throw error;
  return data as T;
}
const assente = (e: unknown) => ["PGRST202", "42883"].includes((e as { code?: string })?.code ?? "");
const errore = (e: unknown) =>
  toast.error(
    (e as { message?: string })?.message === "Promemoria non disponibili"
      ? "Promemoria non disponibili sul server. Disattivali per inviare la richiesta."
      : (e as { code?: string })?.code === "42501"
        ? "Permessi insufficienti o delega scaduta."
        : "Operazione non riuscita. Aggiorna i dati e verifica se un collega ha già modificato la scheda.",
  );
const box = "my-3 min-w-0 rounded-xl border bg-card p-3 text-sm print:hidden";
const titolo = "cursor-pointer font-semibold";
type Richiesta = {
  id: string;
  titolo: string;
  stato: "aperta" | "ricevuta" | "approvata";
  scadenza: string;
  prossimo: string | null;
  revisione: number;
};
function leggiPdf(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export function Fascicolo({
  studio,
  azienda,
  impresa = false,
  scrivi = false,
}: {
  studio: string;
  azienda: string;
  impresa?: boolean;
  scrivi?: boolean;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const base = { p_studio: studio, p_azienda: azienda, p_impresa: impresa };
  const key = ["portali", "fascicolo", user?.id, studio, azienda, impresa];
  const [nome, setNome] = useState("");
  const [data, setData] = useState("");
  const [giorni, setGiorni] = useState(0);
  const [file, setFile] = useState<{ id: string; pdf: File }>();
  const q = useQuery({
    queryKey: key,
    enabled: !!user?.id && !!studio && !!azienda && typeof supabase.rpc === "function",
    retry: false,
    queryFn: () => chiama<Richiesta[]>("portale_fascicolo", base),
  });
  const azione = useMutation({
    mutationFn: async ({ azione, r, pdf }: { azione: string; r?: Richiesta; pdf?: File }) => {
      const args: Argomenti = { ...base, p_azione: azione, p_id: r?.id, p_revisione: r?.revisione };
      if (azione === "crea") Object.assign(args, { p_titolo: nome.trim(), p_scadenza: data, p_ripeti: giorni });
      if (pdf) args.p_pdf = await leggiPdf(pdf);
      const x = await chiama<string | boolean>("portale_fascicolo", args);
      if (azione === "scarica" && typeof x === "string") {
        const url = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], { type: "application/pdf" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "documento-" + r?.id + ".pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    },
    onSuccess: (_, v) => {
      if (v.azione === "scarica") return;
      if (v.azione === "crea") setNome("");
      setFile(undefined);
      toast.success("Fascicolo aggiornato");
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({
        predicate: (q) => q.queryKey.some((v) => typeof v === "string" && v.includes("messaggi")),
      });
    },
    onError: (e) => {
      errore(e);
      void q.refetch();
    },
  });
  if (assente(q.error) || q.isPending) return null;
  if (q.isError)
    return (
      <Button variant="outline" onClick={() => void q.refetch()}>
        Riprova a leggere il fascicolo
      </Button>
    );
  if (!Array.isArray(q.data) || (!scrivi && !q.data.length)) return null;
  const n = q.data.filter((r) => r.stato === "aperta").length;
  return (
    <details className={box}>
      <summary className={titolo}>Fascicolo documenti · {n} da caricare</summary>
      <ul className="divide-y">
        {q.data.map((r) => (
          <li key={r.id} className="space-y-2 py-3">
            <strong className="break-words">{r.titolo}</strong>
            <p>
              {dataBreve(r.scadenza)} ·{" "}
              {{ aperta: "Da caricare", ricevuta: "In verifica", approvata: "Approvato" }[r.stato]}
            </p>
            {r.prossimo && <p className="text-xs">Prossimo promemoria il {dataBreve(r.prossimo)}</p>}
            {impresa && r.stato === "aperta" && (
              <>
                <Input
                  type="file"
                  accept="application/pdf"
                  aria-label={"PDF per " + r.titolo}
                  onChange={(e) => {
                    const pdf = e.target.files?.[0];
                    setFile(undefined);
                    if (pdf && (pdf.size > 4194304 || !pdf.size || pdf.type !== "application/pdf")) {
                      toast.error("Scegli un PDF fino a 4 MB.");
                      e.target.value = "";
                      return;
                    }
                    if (pdf) setFile({ id: r.id, pdf });
                  }}
                />
                {file?.id === r.id && (
                  <Button
                    disabled={azione.isPending}
                    onClick={() => azione.mutate({ azione: "carica", r, pdf: file.pdf })}
                  >
                    Carica e avvisa lo studio
                  </Button>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {r.stato !== "aperta" && (
                <Button
                  variant="outline"
                  disabled={azione.isPending}
                  onClick={() => azione.mutate({ azione: "scarica", r })}
                >
                  Scarica PDF
                </Button>
              )}
              {scrivi && r.stato === "ricevuta" && (
                <Button disabled={azione.isPending} onClick={() => azione.mutate({ azione: "approva", r })}>
                  Approva documento
                </Button>
              )}
              {scrivi && r.stato === "aperta" && (
                <Button
                  variant="outline"
                  disabled={azione.isPending}
                  onClick={() => azione.mutate({ azione: "annulla", r })}
                >
                  Annulla richiesta
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {scrivi && (
        <form
          className="mt-3 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            azione.mutate({ azione: "crea" });
          }}
        >
          <label>
            Documento richiesto
            <Input
              required
              maxLength={120}
              placeholder="Es. estratto conto di novembre"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </label>
          <label>
            Da ricevere entro
            <Input
              type="date"
              min={giornoIso(new Date())}
              required
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
          </label>
          <label>
            Promemoria dopo la scadenza
            <select
              className="block h-10 w-full rounded-md border bg-background"
              value={giorni}
              onChange={(e) => setGiorni(Number(e.target.value))}
            >
              {[0, 3, 7, 14].map((g) => (
                <option key={g} value={g}>
                  {g ? "Ogni " + g + " giorni" : "Disattivati"}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs">
            L’impresa riceve la richiesta nei messaggi dello studio. I promemoria si fermano al caricamento.
          </p>
          <Button disabled={azione.isPending || nome.trim().length < 3}>Invia richiesta in app</Button>
        </form>
      )}
    </details>
  );
}
export function Consegna({
  r,
  modificato,
}: {
  r: { id: string; commento: string; salvato_il: string };
  modificato: boolean;
}) {
  const { user } = useAuth();
  const [data, setData] = useState(giornoIso(new Date()));
  const q = useQuery({
    queryKey: ["portali", "consegna", user?.id, r.id, r.salvato_il, r.commento],
    retry: false,
    queryFn: () => chiama<string | null>("portale_consegna", { p_id: r.id }),
  });
  const m = useMutation({
    mutationFn: (azione: string) =>
      chiama("portale_consegna", {
        p_id: r.id,
        p_azione: azione,
        p_data: data,
        p_versione: r.salvato_il,
        p_commento: r.commento,
      }),
    onSuccess: () => {
      toast.success("Pubblicazione aggiornata");
      void q.refetch();
    },
    onError: errore,
  });
  if (assente(q.error) || q.isPending) return null;
  if (q.isError)
    return (
      <Button variant="outline" onClick={() => void q.refetch()}>
        Riprova a leggere la consegna
      </Button>
    );
  return (
    <details className={box}>
      <summary className={titolo}>
        {typeof q.data === "string"
          ? "Riepilogo visibile dal " + dataBreve(q.data)
          : "Approva e programma il riepilogo"}
      </summary>
      <p className="my-2">
        Il titolare dell’agenzia può condividere con gli amministratori del cliente il commento salvato, i lead e le
        vendite nel cruscotto marketing. Una modifica al report revoca la pubblicazione.
      </p>
      <label>
        Visibile dal
        <Input
          className="max-w-56"
          type="date"
          min={giornoIso(new Date())}
          value={data}
          onChange={(e) => setData(e.target.value)}
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          disabled={m.isPending || modificato || !data || data < giornoIso(new Date())}
          onClick={() => m.mutate("approva")}
        >
          Approva e pubblica in app
        </Button>
        {typeof q.data === "string" && (
          <Button variant="outline" disabled={m.isPending} onClick={() => m.mutate("revoca")}>
            Revoca
          </Button>
        )}
      </div>
    </details>
  );
}

type Sintesi = {
  id: string;
  agenzia: string;
  dal: string;
  al: string;
  commento: string;
  lead: number | null;
  vendite: number | null;
};
export function Ricevuti({ azienda }: { azienda: string }) {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["portali", "ricevuti", user?.id, azienda],
    retry: false,
    queryFn: () => chiama<Sintesi[]>("portale_report_ricevuti", { p_azienda: azienda }),
  });
  if (q.isError || !q.data?.length) return null;
  return (
    <details className={box}>
      <summary className={titolo}>Report dell’agenzia · {q.data.length}</summary>
      {q.data.map((r) => (
        <section key={r.id} className="my-3 break-words border-t pt-2">
          <h3 className="font-semibold">
            {r.agenzia} · {dataBreve(r.dal)} – {dataBreve(r.al)}
          </h3>
          <p>
            Lead {r.lead ?? "—"} · Vendite {r.vendite ?? "—"}
          </p>
          <p className="whitespace-pre-wrap">{r.commento}</p>
        </section>
      ))}
    </details>
  );
}
