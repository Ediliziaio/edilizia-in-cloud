import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { fiscalCommand } from "@/lib/fatturazione/fiscalCommands";
import { fotografaMese } from "@/lib/controlloGestione/strutturaStorica";
import { leggiStrutturaAzienda } from "@/hooks/controlloGestione/useCompanyStructure";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FiscalQueryState } from "./FiscalQueryState";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export function FiscalHistory({
  companyId,
  table,
  recordId,
}: {
  companyId: string;
  table: string;
  recordId: string;
}) {
  const t = useT();
  const q = useQuery({
    queryKey: ["fiscal-history", companyId, table, recordId],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("fiscalita_storico" as never)
        .select("id,azione,attore,registrato_il,prima,dopo")
        .eq("company_id", companyId)
        .eq("tabella", table)
        .eq("record_id", recordId)
        .order("registrato_il", { ascending: false })
        .order("id")
        .limit(20)
        .abortSignal(signal);
      if (error) throw error;
      return data as unknown as Array<{
        id: string;
        azione: string;
        attore: string;
        registrato_il: string;
        prima: Record<string, unknown> | null;
        dopo: Record<string, unknown>;
      }>;
    },
  });
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary>{t("Storico delle ultime 20 operazioni")}</summary>
      {q.isLoading || q.isError ? (
        <FiscalQueryState
          loading={q.isLoading}
          error={q.isError}
          onRetry={() => void q.refetch()}
        />
      ) : !q.data?.length ? (
        <p className="mt-2 text-muted-foreground">
          {t("Nessuna operazione tracciata dal nuovo registro. Lo storico precedente non viene ricostruito.")}
        </p>
      ) : (
        <ul className="mt-2 space-y-3">
          {q.data.map((r) => (
            <li key={r.id}>
              <p>
                {new Date(r.registrato_il).toLocaleString(intlCampo())} ·{" "}
                {r.azione === "INSERT" ? t("Creazione") : t("Aggiornamento")} ·{" "}
                {String(r.prima?.stato ?? "—")} → {String(r.dopo.stato ?? "—")}
              </p>
              <p className="break-words text-muted-foreground">
                {String(r.dopo.motivo ?? r.dopo.note ?? "")}
              </p>
              <p className="text-xs text-muted-foreground">{t("Utente: {attore}", { attore: r.attore ?? "" })}</p>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function FiscalPeriodControl({
  anno,
  mese,
  canManage,
}: {
  anno: number;
  mese: number;
  canManage: boolean;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const date = `${anno}-${String(mese).padStart(2, "0")}-01`;
  const qc = useQueryClient();
  const [reason, setReason] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const q = useQuery({
    queryKey: ["fiscal-period", companyId, date],
    enabled: !!companyId && canManage,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("fiscalita_periodi" as never)
        .select("stato,revisione,motivo,aggiornato_il")
        .eq("company_id", companyId!)
        .eq("mese", date)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as {
        stato: "aperto" | "chiuso";
        revisione: number;
        motivo: string;
        aggiornato_il: string;
      } | null;
    },
  });
  const foto = useQuery({
    queryKey: ["fiscal-period", companyId, date, "struttura"],
    enabled: !!companyId && canManage,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("struttura_mesi_foto" as never)
        .select("calcolata_il")
        .eq("company_id", companyId!)
        .eq("mese", date)
        .is("superata_il", null)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as { calcolata_il: string } | null;
    },
  });
  if (!canManage || !companyId) return null;
  const closed = q.data?.stato === "chiuso";
  const completed =
    date <
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .format(new Date())
      .slice(0, 7) +
      "-01";
  const run = async (action: () => Promise<void>) => {
    setPending(true);
    setError("");
    try {
      await action();
      setReason("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("Operazione non riuscita. Aggiorna e verifica lo stato."),
      );
    } finally {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["fiscal-period", companyId, date] }),
        qc.invalidateQueries({ queryKey: ["fiscal-history", companyId] }),
        qc.invalidateQueries({ queryKey: ["economics", "company-structure"] }),
      ]);
      setPending(false);
    }
  };
  // La quota di struttura si legge adesso, non dalla cache: è quella che resterà nel mese chiuso.
  const fotografia = async () => {
    const struttura = await leggiStrutturaAzienda(companyId, undefined, date.slice(0, 7));
    const mesePronto = fotografaMese(struttura.storico, date.slice(0, 7));
    if (!mesePronto) throw Error(t("Struttura del mese non calcolabile. Riprova."));
    return mesePronto;
  };
  const change = () =>
    run(async () => {
      const comune = { p_company: companyId, p_mese: date, p_revisione: q.data?.revisione ?? 0, p_motivo: reason.trim() };
      const result = closed
        ? await fiscalCommand("fiscalita_transizione_periodo", { ...comune, p_stato: "aperto" })
        : await fiscalCommand("struttura_chiudi_mese", { ...comune, p_foto: await fotografia() });
      if (result.stato !== (closed ? "aperto" : "chiuso"))
        throw Error(t("Conferma non ricevuta"));
    });
  const congela = () =>
    run(async () => {
      await fiscalCommand("struttura_fotografa_mese", {
        p_company: companyId, p_mese: date, p_revisione: q.data?.revisione ?? 0, p_foto: await fotografia(),
      });
    });
  return (
    <details className="rounded-xl border bg-white p-4">
      <summary className="cursor-pointer text-sm font-medium">
        {t("Gestione del mese")} ·{" "}
        {q.isLoading
          ? t("Verifica…")
          : q.isError
            ? t("Stato non disponibile")
            : closed
              ? t("Chiuso")
              : t("Aperto")}
      </summary>
      <div className="mt-4 space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("Chiusura amministrativa, non certificazione fiscale. Blocca rettifiche agli importi e alle date del mese: una rettifica tardiva richiede riapertura autorizzata, con motivo e storico. Occorrono registrazioni F24 verificate; non si chiude un mese ancora in corso.")}
        </p>
        {q.isLoading || q.isError ? (
          <FiscalQueryState
            loading={q.isLoading}
            error={q.isError}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <>
            {q.data && (
              <p className="text-sm">{t("Revisione {revisione}: {motivo}", { revisione: q.data.revisione ?? "", motivo: q.data.motivo ?? "" })}</p>
            )}
            <p className="text-sm">
              {foto.isError
                ? t("Stato della quota di struttura non disponibile.")
                : foto.data
                  ? t("Quota di struttura congelata il {data}: commesse e costi inseriti dopo non la cambiano.", {
                      data: new Date(foto.data.calcolata_il).toLocaleString(intlCampo()),
                    })
                  : closed
                    ? t("Il mese è chiuso ma la quota di struttura non è congelata: si ricalcola ogni volta.")
                    : t("Alla chiusura si congela anche la quota di struttura di ogni commessa. Riaprendo il mese torna ricalcolata.")}
            </p>
            {closed && foto.isSuccess && !foto.data && (
              <Button variant="outline" disabled={pending} onClick={() => void congela()}>
                {t("Congela la quota di struttura")}
              </Button>
            )}
            <label className="block text-sm">
              {t("Motivo e riferimento della verifica")}
              <Input
                value={reason}
                maxLength={2000}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("Riferimento al controllo del consulente…")}
              />
            </label>
            <Button
              variant="outline"
              disabled={
                pending || reason.trim().length < 5 || (!closed && !completed)
              }
              onClick={() => void change()}
            >
              {pending
                ? t("Verifica in corso…")
                : closed
                  ? t("Riapri mese con motivo")
                  : t("Conferma chiusura mese")}
            </Button>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <FiscalHistory
              companyId={companyId}
              table="fiscalita_periodi"
              recordId={date}
            />
          </>
        )}
      </div>
    </details>
  );
}
