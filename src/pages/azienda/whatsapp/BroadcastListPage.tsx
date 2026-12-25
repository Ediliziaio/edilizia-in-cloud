// MP-FINAL — Lista campagne broadcast.

import { useIsMobile } from "@/hooks/use-mobile";
import { NuovoInTestata, TestataScheda } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Loader2, Megaphone, Plus, Eye } from "lucide-react";
import { AlertTriangle, RefreshCw, Search } from "lucide-react";
import { useWABroadcasts } from "@/hooks/whatsapp/useWABroadcasts";
import { useWhatsAppBase } from "./useWhatsAppBase";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { invioFermo, nomeModello, statoInvio } from "@/lib/whatsapp/modelli";

/** nelHub: dentro la scheda «Broadcast» dell'hub WhatsApp (che c'è solo da 768). */
export default function BroadcastListPage({ nelHub = false }: { nelHub?: boolean }) {
  const t = useT();
  const telefono = useIsMobile();
  const { base: waBase } = useWhatsAppBase();
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const { data: broadcasts, isLoading, isError, error, refetch, isFetching } = useWABroadcasts(
    statusFilter === "all" ? undefined : { status: statusFilter },
  );

  const filteredBroadcasts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return broadcasts ?? [];
    return (broadcasts ?? []).filter((b) =>
      [b.nome, b.template_name, nomeModello(b.template_name), t(statoInvio(b.status).nome)].some((value) => (value ?? "").toLowerCase().includes(q)),
    );
  }, [broadcasts, search, t]);

  const navigate = useNavigate();
  const bottoneNuova = (
    <Button asChild aria-label={t("Nuovo invio")}>
      <Link to={`${waBase}/broadcast/nuovo`}>
        <Plus className="mr-2 h-4 w-4" />
        {t("Nuovo invio")}
      </Link>
    </Button>
  );

  return (
    // Da 768 niente p-6: il margine lo dà già il layout (o l'hub).
    <div className="space-y-6 max-md:space-y-3">
      {/* Nell'hub titolo, frase («template Meta APPROVED») e il secondo titolo
          «Campagne» ripetevano la scheda: resta una riga con ricerca, stato e
          «Nuovo invio». */}
      {!nelHub && (telefono ? <TestataScheda titolo={t("Invii di massa")} icona={Megaphone} nuovo={{ etichetta: t("Nuovo invio"), onClick: () => navigate(`${waBase}/broadcast/nuovo`) }} /> : <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl font-semibold">{t("Invii di massa")}</h1>
          </div>
          {bottoneNuova}
        </div>
      )}

      <Card>
        <CardHeader className="gap-3 md:flex-row md:items-center md:justify-between">
          {!nelHub && <CardTitle>{t("Invii di massa")}</CardTitle>}
          <div className={`flex flex-col gap-2 sm:flex-row ${nelHub ? "sm:flex-1 sm:items-center" : ""}`}>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" placeholder={t("Cerca un invio…")} />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder={t("Stato")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
                <SelectItem value="scheduled">{t("Programmate")}</SelectItem>
                <SelectItem value="sending">{t("In invio")}</SelectItem>
                <SelectItem value="completed">{t("Completate")}</SelectItem>
                <SelectItem value="failed">{t("Non riuscite")}</SelectItem>
                <SelectItem value="cancelled">{t("Annullate")}</SelectItem>
              </SelectContent>
            </Select>
            {nelHub && <NuovoInTestata dati={{ etichetta: t("Nuovo invio"), onClick: () => navigate(`${waBase}/broadcast/nuovo`) }}><div className="sm:ml-auto">{bottoneNuova}</div></NuovoInTestata>}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading && (
            <div className="flex items-center justify-center py-12" aria-live="polite">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              <span className="sr-only">{t("Caricamento invii")}</span>
            </div>
          )}
          {!isLoading && isError && (
            <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-6 text-center">
              <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-destructive" />
              <p className="font-medium">{t("Invii non caricati")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {(error as Error)?.message || t("Riprova tra poco.")}
              </p>
              <Button className="mt-4" variant="outline" onClick={() => refetch()} disabled={isFetching}>
                <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
                {t("Riprova")}
              </Button>
            </div>
          )}
          {!isLoading && !isError && (broadcasts?.length ?? 0) === 0 && (
            <div className="text-center py-12 text-sm text-muted-foreground">
              {t("Nessun invio. Crea il primo con «Nuovo invio».")}
            </div>
          )}
          {!isLoading && !isError && broadcasts && broadcasts.length > 0 && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Nome")}</TableHead>
                    <TableHead>{t("Modello")}</TableHead>
                    <TableHead>{t("Quando")}</TableHead>
                    <TableHead>{t("Inviati su totale")}</TableHead>
                    <TableHead>{t("Stato")}</TableHead>
                    <TableHead className="text-right">{t("Dettaglio")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBroadcasts.map((b) => (
                    <TableRow key={b.id} className="cursor-pointer whitespace-nowrap" onClick={() => navigate(`${waBase}/broadcast/${b.id}`)}>
                      <TableCell className="font-medium">{b.nome ?? "—"}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {nomeModello(b.template_name)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {b.scheduled_at
                          ? new Date(b.scheduled_at).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" })
                          : "—"}
                      </TableCell>
                      <TableCell>
                        {(b.sent_count ?? 0)} / {(b.total_contacts ?? 0)}
                        {(b.failed_count ?? 0) > 0 && (
                          <span className="text-red-600 text-xs ml-2">{t("· {n} non riusciti", { n: b.failed_count ?? 0 })}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {invioFermo(b)
                          ? <Badge className="bg-orange-100 text-orange-800 hover:bg-orange-100 dark:bg-orange-500/20 dark:text-orange-200">{t("Non ancora partito")}</Badge>
                          : <Badge className={statoInvio(b.status).tono}>{t(statoInvio(b.status).nome)}</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          asChild
                          variant="ghost"
                          size="sm"
                          aria-label={t("Dettaglio invio {nome}", { nome: b.nome ?? "" })}
                        >
                          <Link to={`${waBase}/broadcast/${b.id}`} onClick={(e) => e.stopPropagation()}>
                            <Eye className="h-4 w-4" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {filteredBroadcasts.length === 0 && (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {t("Nessun invio corrisponde ai filtri.")}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
