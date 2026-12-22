import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useState, lazy, Suspense } from "react";
import {
  completabileDaBusta,
  incoerenzaBusta,
  profiloBusta,
} from "@/lib/paghe/profiloBusta";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { supabase } from "@/integrations/supabase/client";
import { type Doc, useBusteMese } from "@/lib/paghe/useBusteMese";
import { formatCurrency } from "@/lib/formatters";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { toast } from "sonner";
const Sheet = lazy(() =>
  import("@/components/hr/HrProfiloSheet").then((m) => ({
    default: m.HrProfiloSheet,
  })),
);
const eur = (n: number) => formatCurrency(n / 100);
function netto(d: Doc) {
  const v = (d.dati as { netto?: unknown } | null)?.netto;
  return typeof v === "number" && Number.isFinite(v)
    ? Math.round(v * 100)
    : null;
}
export function ScartoPaghe({
  company,
  anno,
  mese,
  netti,
  diagnosi,
  pdf,
}: {
  company: string;
  anno: number;
  mese: number;
  netti: number;
  diagnosi?: { totale: number; mancanti: number };
  pdf?: number;
}) {
  const q = useBusteMese(company, anno, mese);
  if (q.isError)
    return <p role="alert">Confronto con i documenti non disponibile.</p>;
  if (!q.data) return <p>Verifico i documenti del mese…</p>;
  const extra = q.data.filter((d) => !d.cedolino_id);
  if (!extra.length) return null;
  const sum = extra.reduce((n, d) => n + (netto(d) ?? 0), 0);
  const ok = extra.every((d) => netto(d) !== null);
  const diff = pdf === undefined ? undefined : pdf - netti - sum;
  return (
    <section className="space-y-1 rounded-lg border bg-white p-3 text-slate-800">
      <strong>
        {q.data.length} buste in archivio · {extra.length} senza cedolino
        collegato
      </strong>
      {diagnosi && (
        <p>
          {diagnosi.totale} cedolini emessi o pagati ·{" "}
          {diagnosi.totale - diagnosi.mancanti} con scadenza ·{" "}
          {diagnosi.mancanti} senza scadenza
        </p>
      )}
      {extra.map((d) => (
        <p key={d.id}>
          {d.nome_letto ||
            (d.hr_profilo_id
              ? "Profilo associato"
              : "Persona da identificare")}{" "}
          · {netto(d) == null ? "Netto da leggere" : eur(netto(d)!)}
        </p>
      ))}
      {ok && (
        <p>
          Simulazione dei netti · {eur(netti)} + {eur(sum)} ={" "}
          <b>{eur(netti + sum)}</b>
          {diff === undefined
            ? null
            : diff === 0
              ? " · Lo scarto con il PDF è interamente spiegato."
              : " · Differenza residua " + eur(diff)}
        </p>
      )}
      <p className="text-xs">
        Verifica originali e possibili duplicati in Cedolini. La simulazione non
        aggiunge scadenze né scritture.
      </p>
    </section>
  );
}
export function BusteSospese({
  docs,
  company,
  edit,
}: {
  docs: Doc[];
  company: string;
  edit: boolean;
}) {
  return (
    <section
      aria-label="Buste senza cedolino collegato"
      className="rounded-lg border bg-white text-sm divide-y max-h-40 overflow-y-auto"
    >
      {docs.map((d) => (
        <div
          key={d.id}
          className="flex whitespace-nowrap overflow-x-auto gap-3 items-center py-1.5 px-3 [&>*]:shrink-0"
        >
          <span
            className="h-2 w-2 rounded-full bg-blue-500"
            aria-hidden="true"
          />
          <span className="font-medium">Busta senza cedolino</span>
          <span className="text-muted-foreground">
            {String(d.mese).padStart(2, "0")}/{d.anno} {d.nome_letto}
          </span>
          <strong className="tabular-nums">
            {netto(d) == null ? "Netto da leggere" : eur(netto(d)!)}
          </strong>
          <button
            type="button"
            className="ml-auto font-medium text-primary hover:underline"
            onClick={() =>
              void apriDocumentoPaghe(d.id).catch(() =>
                toast.error("PDF non disponibile"),
              )
            }
          >
            Apri PDF
          </button>
          {d.employee_id || d.hr_profilo_id ? (
            "Profilo associato · verifica la registrazione"
          ) : edit ? (
            <Associa company={company} d={d} />
          ) : (
            <span className="rounded bg-slate-100 px-2 py-1 text-xs">
              Da associare
            </span>
          )}
        </div>
      ))}
    </section>
  );
}
function Associa({ company, d }: { company: string; d: Doc }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="text-primary underline">
          Associa profilo
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>
          Associa profilo · {d.mese}/{d.anno} {d.nome_letto}
        </DialogTitle>
        <DialogDescription>
          Verifica il PDF. L’associazione resta in archivio e non pubblica la
          busta né crea scritture o scadenze.
        </DialogDescription>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Scelta company={company} d={d} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
function Scelta({ company, d }: { company: string; d: Doc }) {
  const [id, set] = useState(""),
    [busy, B] = useState(false),
    [newP, N] = useState(false);
  const { data: profili = [], refetch, isError } = useAllHrProfili();
  const codice = useQuery({
    queryKey: ["paghe-cf", company, d.id],
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("hr_paghe_documenti")
        .select("codice_fiscale_letto")
        .eq("company_id", company)
        .eq("id", d.id)
        .eq("tipo", "cedolino")
        .is("sostituito_da", null)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data?.codice_fiscale_letto ?? null;
    },
  });
  const proposta = profiloBusta(profili, codice.data, d.nome_letto);
  const scelto = profili.find((p) => p.id === id);
  const copiaCf =
    !!scelto &&
    proposta?.persona.id === scelto.id &&
    completabileDaBusta(profili, proposta, codice.data);
  const incoerenza = scelto
    ? incoerenzaBusta(d.dati, scelto.tipo_contratto)
    : null;
  const verificato =
    proposta?.esatto &&
    proposta.persona.id === id &&
    !codice.isError &&
    !isError;
  const client = useQueryClient();
  async function completaCf() {
    const cf = codice.data?.trim().toUpperCase();
    if (
      busy ||
      !copiaCf ||
      !scelto ||
      !cf ||
      !window.confirm(
        `Scrivere il codice fiscale ${cf} letto sulla busta nel profilo di ${scelto.cognome ?? ""} ${scelto.nome ?? ""}? Controllalo prima sul PDF: diventa il codice della persona.`,
      )
    )
      return;
    B(true);
    try {
      const { error } = await supabase.rpc(
        "paghe_completa_cf_da_busta" as never,
        { p_company: company, p_documento: d.id, p_profilo: scelto.id } as never,
      );
      if (error) throw error;
      toast.success(
        "Codice fiscale scritto nel profilo. Ora puoi confermare l’associazione.",
      );
    } catch (e) {
      toast.error((e as Error).message || "Profilo non aggiornato");
    } finally {
      await refetch();
      B(false);
    }
  }
  async function save() {
    if (
      busy ||
      !verificato ||
      !id ||
      !window.confirm(
        "Associa solo in archivio alla persona selezionata? Controlla prima il codice fiscale sul PDF.",
      )
    )
      return;
    B(true);
    try {
      const { error } = await supabase.rpc(
        "paghe_associa_archivio" as never,
        { p_company: company, p_documento: d.id, p_profilo: id } as never,
      );
      if (error) throw error;
      toast.success(
        "Profilo associato in archivio. Verifica gli importi prima di registrare.",
      );
    } catch (e) {
      toast.error((e as Error).message || "Associazione non riuscita");
    } finally {
      await Promise.all(
        ["paghe-documenti", "paghe-scarto", "paghe-profili-nomi"].map((k) =>
          client.invalidateQueries({ queryKey: [k, company] }),
        ),
      );
      B(false);
    }
  }
  return (
    <>
      {codice.isError ? (
        <span role="alert">
          Codice non disponibile.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void codice.refetch()}
          >
            Riprova
          </button>
        </span>
      ) : codice.isPending ? (
        <span>Verifico il documento…</span>
      ) : proposta ? (
        <div className="basis-full">
          {proposta.esatto
            ? "Codice fiscale corrispondente"
            : "Possibile corrispondenza dalle prime sei lettere del codice fiscale. Controlla il PDF"}{" "}
          ·{" "}
          <b>
            {proposta.persona.nome} {proposta.persona.cognome}
          </b>{" "}
          {id !== proposta.persona.id && (
            <button
              type="button"
              disabled={busy}
              className="underline"
              onClick={() => set(proposta.persona.id)}
            >
              Seleziona profilo
            </button>
          )}
        </div>
      ) : (
        <span>
          Nessuna corrispondenza univoca. Controlla il codice completo e gli
          eventuali duplicati.
        </span>
      )}
      <select
        aria-label="Profilo della busta"
        disabled={busy}
        className="max-w-full border rounded p-2"
        value={id}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">
          {isError ? "Profili non disponibili" : "Scegli il profilo"}
        </option>
        {profili.map((p) => (
          <option disabled={!p.employee_id} key={p.id} value={p.id}>
            {p.cognome} {p.nome}
            {!p.employee_id ? " · manca anagrafica" : ""}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy || !verificato}
        className="text-primary disabled:opacity-50"
        onClick={save}
      >
        Conferma associazione
      </button>
      <button
        type="button"
        disabled={busy || isError || (!scelto && !!proposta)}
        className="underline"
        onClick={() => N(true)}
      >
        {scelto
          ? scelto.codice_fiscale?.trim()
            ? "Modifica profilo"
            : "Completa profilo"
          : "Nuovo profilo"}
      </button>
      {copiaCf && (
        <button
          type="button"
          disabled={busy}
          className="text-primary underline"
          onClick={completaCf}
        >
          Completa il profilo con il CF letto
        </button>
      )}
      {scelto && !scelto.codice_fiscale?.trim() && (
        <span>
          {copiaCf
            ? "Codice fiscale assente sul profilo. Se sul PDF è quello giusto, copialo dalla busta."
            : "Codice fiscale assente. Verificalo sul PDF e completa il profilo esistente."}
        </span>
      )}
      {incoerenza && (
        <span role="alert" className="basis-full text-amber-700">
          {incoerenza}
        </span>
      )}
      {scelto?.codice_fiscale?.trim() && !verificato && (
        <span>Codice fiscale non verificato per questo profilo.</span>
      )}
      {newP && (
        <Suspense fallback="Caricamento…">
          <Sheet
            open
            profilo={scelto ?? null}
            allProfili={profili}
            onOpenChange={(v) => {
              N(v);
              if (!v) void refetch();
            }}
          />
        </Suspense>
      )}
    </>
  );
}
