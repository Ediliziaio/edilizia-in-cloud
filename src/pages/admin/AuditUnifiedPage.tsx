import { useMemo, useState } from "react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { ChevronLeft, ChevronRight, ScrollText, UserCog } from "lucide-react";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";

import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuditUnified, type AuditUnifiedRow } from "@/hooks/superadmin/useAuditUnified";

const PAGE_SIZE = 50;

const ETICHETTA_FONTE: Record<string, string> = { central: "Dato", admin: "Admin", flag: "Flag" };

function valoreLeggibile(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "Sì" : "No";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Mostra solo i campi realmente cambiati, non l'intera riga. */
function DiffCampi({ riga }: { riga: AuditUnifiedRow }) {
  const campi = riga.campi_modificati ?? [];
  if (campi.length === 0) {
    if (!riga.dopo) return <span className="text-muted-foreground">—</span>;
    return (
      <pre className="text-[11px] whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
        {JSON.stringify(riga.dopo, null, 2)}
      </pre>
    );
  }
  return (
    <div className="space-y-1">
      {campi.slice(0, 12).map((campo) => (
        <div key={campo} className="text-[11px] font-mono">
          <span className="text-muted-foreground">{campo}: </span>
          <span className="text-muted-foreground line-through">
            {valoreLeggibile(riga.prima?.[campo])}
          </span>
          {" → "}
          <span className="font-medium">{valoreLeggibile(riga.dopo?.[campo])}</span>
        </div>
      ))}
      {campi.length > 12 && (
        <p className="text-[11px] text-muted-foreground">e altri {campi.length - 12} campi</p>
      )}
    </div>
  );
}

function RigaAudit({ riga }: { riga: AuditUnifiedRow }) {
  const [aperta, setAperta] = useState(false);

  return (
    <>
      <TableRow className="cursor-pointer whitespace-nowrap" aria-expanded={aperta} onClick={() => setAperta((v) => !v)}>
        <TableCell className="tabular-nums text-muted-foreground">
          {format(new Date(riga.avvenuto_il), "d MMM HH:mm", { locale: it })}
        </TableCell>
        <TableCell className="text-muted-foreground">{ETICHETTA_FONTE[riga.fonte] ?? ETICHETTA_FONTE.central}</TableCell>
        <TableCell className="font-medium">
          <span className="inline-flex max-w-96 items-center gap-2">
            <span className="truncate" title={riga.azione}>{riga.azione}</span>
            {riga.in_impersonation && (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground"><UserCog className="h-3.5 w-3.5" />assistenza</span>
            )}
          </span>
        </TableCell>
        <TableCell className="max-w-64 truncate" title={riga.azienda_nome ?? undefined}>{riga.azienda_nome ?? "—"}</TableCell>
        <TableCell className="max-w-64 truncate" title={riga.attore_email ?? undefined}>
          {riga.attore_email ?? <span className="italic text-muted-foreground">non tracciato</span>}
        </TableCell>
        <TableCell className="font-mono text-xs text-muted-foreground">{riga.ip ?? "—"}</TableCell>
      </TableRow>
      {aperta && (
        <TableRow>
          <TableCell colSpan={6} className="bg-muted/30">
            <div className="grid gap-3 py-2 md:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  Cosa è cambiato
                </p>
                <DiffCampi riga={riga} />
              </div>
              <div className="space-y-1 text-xs">
                <p><span className="text-muted-foreground">Oggetto: </span>{riga.oggetto_tipo ?? "—"}</p>
                <p className="font-mono break-all">
                  <span className="text-muted-foreground font-sans">ID: </span>{riga.oggetto_id ?? "—"}
                </p>
                <p><span className="text-muted-foreground">Ruolo: </span>{riga.attore_ruolo ?? "—"}</p>
                {riga.dispositivo && (
                  <p className="break-all"><span className="text-muted-foreground">Dispositivo: </span>{riga.dispositivo}</p>
                )}
                {riga.note && <p className="text-orange-700 dark:text-orange-400">{riga.note}</p>}
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/**
 * Registro attività unificato (F1-07).
 *
 * Sostituisce le due schermate che mostravano due tabelle diverse e ignoravano
 * la terza — quella con lo stato precedente e successivo di ogni modifica.
 */
export default function AuditUnifiedPage() {
  const [ricerca, setRicerca] = useState("");
  const [soloImpersonation, setSoloImpersonation] = useState(false);
  const [pagina, setPagina] = useState(0);
  const ricercaDebounced = useDebounce(ricerca, 350);
  const isMobile = useIsMobile();

  const { data, isLoading, error } = useAuditUnified({
    search: ricercaDebounced,
    soloImpersonation,
    page: pagina,
    pageSize: PAGE_SIZE,
  });

  const righe = data?.rows ?? [];
  const totale = data?.total ?? 0;
  const pagineTotali = Math.max(1, Math.ceil(totale / PAGE_SIZE));

  const senzaAttore = useMemo(
    () => righe.filter((r) => !r.attore_id).length,
    [righe],
  );

  return (
    <PaginaAzienda titolo="Registro attività" icona={ScrollText}>
      <BarraElenco label="Cerca nel registro attività"
        destra={<span className="text-xs tabular-nums text-muted-foreground">{isLoading ? "Caricamento…" : `${totale.toLocaleString("it-IT")} eventi`}</span>}>
        <CampoRicerca etichetta="Cerca nel registro" placeholder="Azione, operatore, azienda…" valore={ricerca} onCambia={(v) => { setRicerca(v); setPagina(0); }} />
        <Label htmlFor="solo-assistenza" className="flex h-8 items-center gap-2 whitespace-nowrap text-xs">
          <Switch
            id="solo-assistenza"
            checked={soloImpersonation}
            onCheckedChange={(v) => { setSoloImpersonation(v); setPagina(0); }}
          />
          Solo assistenza
        </Label>
      </BarraElenco>
      {senzaAttore > 0 && !isLoading && (
        <p className="text-xs text-muted-foreground">
          {senzaAttore} eventi in questa pagina risalgono a prima che l'operatore venisse
          registrato: da ora ogni azione amministrativa porta operatore e indirizzo.
        </p>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {error && (
            <p className="p-3 text-sm text-destructive">
              Errore nel caricamento: {(error as Error).message}
            </p>
          )}

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quando</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Azione</TableHead>
                <TableHead>Azienda</TableHead>
                <TableHead>Operatore</TableHead>
                <TableHead>Indirizzo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [...Array(8)].map((_, i) => (
                  <TableRow key={i}>
                    {[...Array(6)].map((__, j) => (
                      <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                    ))}
                  </TableRow>
                ))}

              {!isLoading && !error && righe.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-10">
                    Nessun evento corrisponde ai filtri
                  </TableCell>
                </TableRow>
              )}

              {!isLoading &&
                righe.map((riga) => <RigaAudit key={`${riga.fonte}-${riga.id}`} riga={riga} />)}
            </TableBody>
          </Table>
        </CardContent>

        {pagineTotali > 1 && (
          <div className="flex items-center justify-between border-t px-3 py-2">
            <p className="text-xs text-muted-foreground">
              Pagina {pagina + 1} di {pagineTotali}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline" size="sm" className="h-8" aria-label="Pagina precedente" disabled={pagina === 0}
                onClick={() => setPagina((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                {!isMobile && <span className="ml-1">Precedente</span>}
              </Button>
              <Button
                variant="outline" size="sm" className="h-8" aria-label="Pagina successiva" disabled={pagina + 1 >= pagineTotali}
                onClick={() => setPagina((p) => p + 1)}
              >
                {!isMobile && <span className="mr-1">Successiva</span>}
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </PaginaAzienda>
  );
}
