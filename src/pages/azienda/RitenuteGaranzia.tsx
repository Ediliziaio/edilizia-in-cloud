import { NuovaRitenutaDialog } from "@/components/ritenute/NuovaRitenutaDialog";
// ============================================================================
// Ritenute di Garanzia — il registro dei soldi parcheggiati (capp. 29, 73-74)
// ============================================================================
// Due direzioni: ATTIVE (il committente le trattiene a noi sui SAL — soldi
// gia' maturati che tornano solo se il rapporto finisce bene) e PASSIVE
// (quelle che noi tratteniamo ai subappaltatori, back-to-back). Il registro
// esiste perche' senza nessuno le va a riprendere: svincolo previsto,
// scaduto da svincolare, fideiussione come alternativa.
// ============================================================================
import { useMemo, useState } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import {
  FiscalLegacyRedirect,
  FiscalStandaloneWorkspace,
} from "@/components/fatturazione/FiscalWorkspace";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { usePermissions } from "@/hooks/usePermissions";
import { readAllPages } from "@/lib/personale/readAllPages";
import { useFiscalPeriod } from "@/hooks/useFiscalPeriod";
import { FiscalReleaseDialog } from "@/components/fatturazione/FiscalReleaseDialog";
import { RitenutaBadge } from "@/components/ritenute/RitenutaBadge";
import {
  FiscalSectionHeader,
  FiscalMetric,
  FiscalSelectFilter,
} from "@/components/fatturazione/FiscalSectionLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CheckCircle2, Plus, ShieldCheck } from "lucide-react";
import { fiscalAmountTotal } from "@/lib/fatturazione/fiscalWorkspace";
import {
  fiscalDate,
  fiscalDue,
  fiscalMatch,
  fiscalToday,
} from "@/lib/fatturazione/fiscalInsights";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Ritenuta {
  id: string;
  contratto_id: string | null;
  order_id: string | null;
  direzione: "attiva" | "passiva";
  controparte: string | null;
  importo: number;
  percentuale_applicata: number | null;
  stato: "trattenuta" | "svincolata" | "persa";
  data_svincolo_prevista: string | null;
  data_svincolo_effettiva: string | null;
  fideiussione: boolean;
  note: string | null;
  created_at: string;
  orders?: { order_code: string | null; description: string | null } | null;
  contratti_subappalto?: {
    subappaltatori_sicurezza: { ragione_sociale: string | null } | null;
  } | null;
}

const OGGI = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export default function RitenuteGaranzia({
  embedded = false,
}: { embedded?: boolean } = {}) {
  return embedded ? (
    <RitenuteContent />
  ) : (
    <FiscalLegacyRedirect
      section="ritenute"
      fallback={<FiscalStandaloneWorkspace section="ritenute" />}
    />
  );
}
function RitenuteContent() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions(),
    period = useFiscalPeriod();
  const canEdit =
    permissions.isAdmin && !permissions.solaLettura && !permissions.isLoading;
  const queryClient = useQueryClient();
  const direzione =
    period.params.get("direzione") === "passiva" ? "passiva" : "attiva";
  const [nuovaOpen, setNuovaOpen] = useState(false);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const search = period.params.get("q_ritenute") ?? "";
  const rawStatus = period.params.get("stato_ritenute") ?? "tutti";
  const status = [
    "tutti",
    "trattenuta",
    "svincolata",
    "svincolata_anno",
    "persa",
  ].includes(rawStatus)
    ? rawStatus
    : "tutti";
  const rawDue = period.params.get("scadenza_ritenute") ?? "tutte";
  const due = ["tutte", "raggiunta", "prossimi", "mancante"].includes(rawDue)
    ? rawDue
    : "tutte";
  const applyFilter = (changes: Record<string, string>) => {
    period.set(changes);
    setPage(0);
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["ritenute-garanzia", "all", companyId],
    enabled: !!companyId,
    queryFn: async ({ signal }) =>
      readAllPages((from, to) =>
        supabase
          .from("ritenute_garanzia")
          .select(
            "id, contratto_id, order_id, direzione, controparte, importo, percentuale_applicata, stato, data_svincolo_prevista, data_svincolo_effettiva, fideiussione, note, created_at, orders(order_code, description), contratti_subappalto(subappaltatori_sicurezza(ragione_sociale))",
          )
          .eq("company_id", companyId!)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to)
          .abortSignal(signal),
      ) as Promise<Ritenuta[]>,
  });

  const ritenute = useMemo(() => data ?? [], [data]);
  const attive = ritenute.filter((r) => r.direzione === "attiva");
  const passive = ritenute.filter((r) => r.direzione === "passiva");
  const lista = direzione === "attiva" ? attive : passive;
  const filtered = lista.filter(
    (r) =>
      fiscalMatch(
        search,
        r.controparte,
        r.orders?.order_code,
        r.orders?.description,
        r.contratti_subappalto?.subappaltatori_sicurezza?.ragione_sociale,
      ) &&
      (status === "tutti" ||
        (status === "svincolata_anno"
          ? r.stato === "svincolata" &&
            (r.data_svincolo_effettiva ?? "").slice(0, 4) ===
              String(period.anno)
          : r.stato === status)) &&
      (due === "tutte" ||
        (r.stato === "trattenuta" &&
          (due === "raggiunta"
            ? fiscalDue(r.data_svincolo_prevista) !== "mancante" &&
              !!r.data_svincolo_prevista &&
              r.data_svincolo_prevista <= fiscalToday()
            : due === "prossimi"
              ? fiscalDue(r.data_svincolo_prevista) === "prossima"
              : fiscalDue(r.data_svincolo_prevista) === "mancante"))),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 50)),
    current = Math.min(page, pages - 1);

  const aperteAttive = attive.filter((r) => r.stato === "trattenuta");
  const sum = (items: Ritenuta[]) =>
    fiscalAmountTotal(items.map((r) => r.importo));
  const money = (value: number | null) =>
    value === null ? "Da verificare" : formatCurrency(value);
  const trattenutoAttivo = sum(aperteAttive);
  const trattenutoPassivo = sum(
    passive.filter((r) => r.stato === "trattenuta"),
  );
  const daSvincolare = aperteAttive.filter(
    (r) =>
      fiscalDue(r.data_svincolo_prevista) !== "mancante" &&
      r.data_svincolo_prevista &&
      r.data_svincolo_prevista <= OGGI(),
  );
  const svincolatoAnno = sum(
    ritenute.filter(
      (r) =>
        r.direzione === "attiva" &&
        r.stato === "svincolata" &&
        (r.data_svincolo_effettiva ?? "").slice(0, 4) === String(period.anno),
    ),
  );

  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const TESTA = "h-12 px-4 align-middle font-medium text-muted-foreground";
  const colonneRit = useTabellaAScelta<Ritenuta>(`ritenute_${direzione}`, [
    { chiave: "controparte", titolo: direzione === "attiva" ? t("Commessa · committente") : t("Subappaltatore"), prima: true, classe: TESTA,
      valore: (r) => r.orders?.order_code ?? r.contratti_subappalto?.subappaltatori_sicurezza?.ragione_sociale ?? r.controparte ?? null },
    { chiave: "importo", titolo: t("Importo"), destra: true, valore: (r) => Number(r.importo), classe: TESTA },
    { chiave: "percentuale", titolo: "%", destra: true, valore: (r) => r.percentuale_applicata, classe: TESTA },
    { chiave: "stato", titolo: t("Stato"), valore: (r) => r.stato, classe: TESTA },
    { chiave: "svincolo", titolo: t("Svincolo previsto"), valore: (r) => r.data_svincolo_prevista, classe: TESTA },
    { chiave: "azioni", titolo: t("Azioni"), ultima: true, destra: true, classe: TESTA },
  ]);
  const ordinate = colonneRit.ordina(filtered);

  if (isLoading || isError)
    return (
      <FiscalQueryState
        loading={isLoading}
        error={isError}
        onRetry={() => void refetch()}
      />
    );
  return (
    <div className="space-y-4">
      <FiscalSectionHeader
        title={t("Ritenute di garanzia")}
        description={t("Garanzie contrattuali, non ritenute fiscali. Saldi aperti di tutti gli anni; svincoli dell’anno selezionato.")}
        actions={
          <Button
            size="sm"
            disabled={!canEdit}
            onClick={() => setNuovaOpen(true)}
            className="bg-orange-500 text-white hover:bg-orange-600"
          >
            <Plus className="mr-1 h-4 w-4" />
            {t("Nuova ritenuta")}
          </Button>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <FiscalMetric
          label={t("Trattenuto a te")}
          value={money(trattenutoAttivo)}
          onClick={() =>
            applyFilter({
              direzione: "attiva",
              stato_ritenute: "trattenuta",
              scadenza_ritenute: "tutte",
              q_ritenute: "",
            })
          }
          active={
            direzione === "attiva" && status === "trattenuta" && due === "tutte"
          }
          description={t(aperteAttive.length === 1 ? "{n} ritenuta aperta sui tuoi SAL · tutti gli anni" : "{n} ritenute aperte sui tuoi SAL · tutti gli anni", { n: aperteAttive.length })}
        />
        <FiscalMetric
          label={t("Da svincolare")}
          value={daSvincolare.length}
          onClick={() =>
            applyFilter({
              direzione: "attiva",
              stato_ritenute: "trattenuta",
              scadenza_ritenute: "raggiunta",
              q_ritenute: "",
            })
          }
          active={direzione === "attiva" && due === "raggiunta"}
          warning={daSvincolare.length > 0}
          description={
            daSvincolare.length > 0
              ? t("{valore} con data prevista raggiunta", { valore: String(money(sum(daSvincolare)) ?? "") })
              : t("Nessuna ritenuta aperta con data prevista raggiunta")
          }
        />
        <FiscalMetric
          label={t("Trattenuto ai subappaltatori")}
          value={money(trattenutoPassivo)}
          onClick={() =>
            applyFilter({
              direzione: "passiva",
              stato_ritenute: "trattenuta",
              scadenza_ritenute: "tutte",
              q_ritenute: "",
            })
          }
          active={
            direzione === "passiva" &&
            status === "trattenuta" &&
            due === "tutte"
          }
          description={t("Solo garanzie ancora aperte · tutti gli anni")}
        />
        <FiscalMetric
          label={t("Svincolato nel {anno}", { anno: String(period.anno ?? "") })}
          value={money(svincolatoAnno)}
          onClick={() =>
            applyFilter({
              direzione: "attiva",
              stato_ritenute: "svincolata_anno",
              scadenza_ritenute: "tutte",
              q_ritenute: "",
            })
          }
          active={direzione === "attiva" && status === "svincolata_anno"}
          description={t("Svincolo dichiarato a tuo favore, non prova d’incasso")}
        />
      </div>
      <details className="rounded-xl border bg-white p-4">
        <summary className="cursor-pointer text-sm font-medium">
          {t("Criteri di lettura e verifica")}
        </summary>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("Le garanzie aperte sono mostrate per tutti gli anni; il riepilogo svincoli riguarda l’anno selezionato. Importi, durata e percentuali dipendono dal contratto. Lo svincolo non prova l’incasso e non genera un movimento bancario. Ogni svincolo richiede data, riferimento verificato e conferma esplicita, conservando lo storico delle modifiche. Il conteggio nei filtri comprende anche le garanzie già svincolate o perse, escluse dai saldi aperti.")}
        </p>
      </details>

      {/* Selettore direzione + tabella */}
      <div
        role="group"
        aria-label={t("Direzione delle garanzie")}
        className="flex flex-wrap items-center gap-2"
      >
        {(
          [
            ["attiva", t("Trattenute a te ({n})", { n: attive.length })],
            ["passiva", t("Ai subappaltatori ({n})", { n: passive.length })],
          ] as const
        ).map(([val, label]) => (
          <Button
            key={val}
            type="button"
            variant={direzione === val ? "default" : "outline"}
            aria-pressed={direzione === val}
            onClick={() =>
              applyFilter({
                direzione: val,
                stato_ritenute: "tutti",
                scadenza_ritenute: "tutte",
              })
            }
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t("Cerca nelle garanzie")}
          placeholder={t("Commessa o controparte…")}
          className="min-w-48 flex-1"
          value={search}
          onChange={(e) => {
            period.set({ q_ritenute: e.target.value }, true);
            setPage(0);
          }}
        />
        <FiscalSelectFilter
          label={t("Stato delle garanzie")}
          value={status}
          onChange={(value) => applyFilter({ stato_ritenute: value })}
          options={[
            { value: "tutti", label: t("Tutti gli stati") },
            { value: "trattenuta", label: t("Aperte") },
            { value: "svincolata", label: t("Svincolate · tutti gli anni") },
            {
              value: "svincolata_anno",
              label: t("Svincolate nel {anno}", { anno: String(period.anno ?? "") }),
            },
            { value: "persa", label: t("Perse") },
          ]}
        />
        <FiscalSelectFilter
          label={t("Scadenza delle garanzie")}
          value={due}
          onChange={(value) => applyFilter({ scadenza_ritenute: value })}
          options={[
            { value: "tutte", label: t("Tutte le scadenze") },
            { value: "raggiunta", label: t("Data prevista raggiunta") },
            { value: "prossimi", label: t("Entro 30 giorni · aperte") },
            { value: "mancante", label: t("Senza data valida · aperte") },
          ]}
        />
        {(search || status !== "tutti" || due !== "tutte") && (
          <Button
            variant="ghost"
            onClick={() =>
              applyFilter({
                q_ritenute: "",
                stato_ritenute: "tutti",
                scadenza_ritenute: "tutte",
              })
            }
          >
            {t("Azzera filtri")}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("I riepiloghi mantengono il loro periodo di riferimento; i filtri cambiano solo l’elenco.")}
      </p>

      <div className="flex justify-end">
        <SceltaColonne colonne={colonneRit.scelta} compatto />
      </div>
      <Card className="overflow-hidden rounded-xl bg-white shadow-none">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>{colonneRit.teste("h-12 px-4 align-middle font-medium text-muted-foreground")}</TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: colonneRit.quante }).map((_, j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-4 w-full" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={colonneRit.quante}
                    className="py-12 text-center text-muted-foreground"
                  >
                    <ShieldCheck className="mx-auto mb-2 h-8 w-8 opacity-40" />
                    {lista.length > 0 ? (
                      <p>{t("Nessuna garanzia corrisponde ai filtri selezionati.")}</p>
                    ) : direzione === "attiva" ? (
                      <>
                        <p className="mb-1 font-medium text-foreground">
                          {t("Nessuna ritenuta registrata sui tuoi SAL")}
                        </p>
                        <p className="text-sm">
                          {t("Quando un committente trattiene una quota su un pagamento, registralo qui: è l'unico modo per andarselo a riprendere alla scadenza.")}
                        </p>
                      </>
                    ) : (
                      <p>{t("Nessuna ritenuta trattenuta ai subappaltatori.")}</p>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                ordinate.slice(current * 50, (current + 1) * 50).map((r) => {
                  const scaduta =
                    r.stato === "trattenuta" &&
                    r.data_svincolo_prevista &&
                    r.data_svincolo_prevista <= OGGI();
                  return (
                    <TableRow
                      key={r.id}
                      className={scaduta ? "bg-orange-50/60" : undefined}
                    >
                      {colonneRit.celle({
                        controparte: (
                      <TableCell>
                        <p className="font-medium">
                          {r.orders?.order_code ??
                            r.contratti_subappalto?.subappaltatori_sicurezza
                              ?.ragione_sociale ??
                            r.controparte ??
                            "—"}
                          {r.fideiussione && (
                            <Badge
                              variant="outline"
                              className="ml-2 border-sky-300 text-[10px] text-sky-700"
                            >
                              {t("fideiussione")}
                            </Badge>
                          )}
                        </p>
                        <p className="max-w-[260px] truncate text-xs text-muted-foreground">
                          {r.orders?.order_code
                            ? (r.controparte ?? r.orders?.description ?? "")
                            : (r.note ?? "")}
                        </p>
                      </TableCell>
                        ),
                        importo: (
                      <TableCell className="text-right font-medium tabular-nums">
                        {money(fiscalAmountTotal([r.importo]))}
                      </TableCell>
                        ),
                        percentuale: (
                      <TableCell className="text-right tabular-nums">
                        {r.percentuale_applicata != null
                          ? `${Number(r.percentuale_applicata).toLocaleString(intlCampo())}%`
                          : "—"}
                      </TableCell>
                        ),
                        stato: (
                      <TableCell>
                        <RitenutaBadge stato={r.stato} />
                      </TableCell>
                        ),
                        svincolo: (
                      <TableCell
                        className={
                          scaduta ? "font-medium text-orange-700" : undefined
                        }
                      >
                        {r.data_svincolo_prevista
                          ? fiscalDate(r.data_svincolo_prevista)
                          : "—"}
                        {scaduta && (
                          <span className="block text-[10px]">
                            {t("da riprendere")}
                          </span>
                        )}
                      </TableCell>
                        ),
                        azioni: (
                      <TableCell className="text-right">
                        {canEdit && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1 border-blue-200 text-xs text-blue-700 hover:bg-blue-50"
                            onClick={() => setReleaseId(r.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                            {r.stato === "trattenuta"
                              ? t("Verifica svincolo")
                              : t("Dettagli e storico")}
                          </Button>
                        )}
                      </TableCell>
                        ),
                      })}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p>
          {t(filtered.length === 1 ? "{n} garanzia · pagina {pagina} di {pagine}" : "{n} garanzie · pagina {pagina} di {pagine}", { n: filtered.length, pagina: current + 1, pagine: pages })}
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t("Precedenti")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t("Successivi")}
          </Button>
        </div>
      </div>

      <NuovaRitenutaDialog
        open={nuovaOpen}
        onOpenChange={setNuovaOpen}
        companyId={companyId}
        onCreated={() =>
          queryClient.invalidateQueries({ queryKey: ["ritenute-garanzia"] })
        }
      />
      {releaseId && companyId && canEdit && (
        <FiscalReleaseDialog
          key={`${companyId}:${releaseId}`}
          companyId={companyId}
          id={releaseId}
          onClose={() => setReleaseId(null)}
        />
      )}
    </div>
  );
}
