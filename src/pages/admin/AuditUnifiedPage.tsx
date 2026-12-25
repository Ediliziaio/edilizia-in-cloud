import { useState } from "react";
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
import { ElencoTabella, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { azioneLeggibile, senzaSegreti, TIPO_REGISTRO } from "@/lib/admin/registroLeggibile";
import { nomeRuolo } from "@/lib/admin/userDirectory";

import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuditUnified, type AuditUnifiedRow } from "@/hooks/superadmin/useAuditUnified";

const PAGE_SIZE = 50;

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

const COLONNE: ColonnaElenco<AuditUnifiedRow>[] = [
  { titolo: "Azione", classe: "max-w-96 truncate", suggerimento: (r) => r.azione, cella: (r) => (
    <span className="inline-flex max-w-full items-center gap-2">
      <span className="min-w-0 md:truncate">{azioneLeggibile(r.azione)}</span>
      {r.in_impersonation && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground"><UserCog aria-hidden="true" className="h-3.5 w-3.5" />assistenza</span>}
    </span>
  ) },
  { titolo: "Quando", telefono: "destra", classe: "tabular-nums", cella: (r) => <span className="whitespace-nowrap text-muted-foreground">{format(new Date(r.avvenuto_il), "d MMM HH:mm", { locale: it })}</span> },
  { titolo: "Azienda", classe: "max-w-64 truncate", suggerimento: (r) => r.azienda_nome, cella: (r) => r.azienda_nome ?? "—" },
  { titolo: "Operatore", classe: "max-w-64 truncate", suggerimento: (r) => r.attore_email, cella: (r) => r.attore_email ?? <span className="text-muted-foreground">non registrato</span> },
  { titolo: "Tipo", telefono: "no", cella: (r) => <span className="text-muted-foreground">{TIPO_REGISTRO[r.fonte] ?? TIPO_REGISTRO.central}</span> },
];

function Dettaglio({ riga }: { riga: AuditUnifiedRow }) {
  return (
    <div className="grid gap-3 whitespace-normal py-2 md:grid-cols-2">
      <div className="min-w-0">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Che cosa è cambiato</p>
        <DiffCampi riga={{ ...riga, prima: senzaSegreti(riga.prima) as AuditUnifiedRow["prima"], dopo: senzaSegreti(riga.dopo) as AuditUnifiedRow["dopo"] }} />
      </div>
      <dl className="min-w-0 space-y-1 text-xs">
        {[["Nome tecnico", riga.azione], ["Oggetto", riga.oggetto_tipo], ["Codice", riga.oggetto_id], ["Ruolo", riga.attore_ruolo && nomeRuolo(riga.attore_ruolo)], ["Indirizzo IP", riga.ip], ["Dispositivo", riga.dispositivo], ["Nota", riga.note]]
          .filter(([, valore]) => !!valore).map(([nome, valore]) => (
            <div key={nome}><dt className="inline text-muted-foreground">{nome}: </dt><dd className="inline break-all">{valore}</dd></div>
          ))}
      </dl>
    </div>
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
  const [aperte, setAperte] = useState<ReadonlySet<string>>(new Set());
  const apri = (id: string) => setAperte((prima) => { const dopo = new Set(prima); if (!dopo.delete(id)) dopo.add(id); return dopo; });
  const ricercaDebounced = useDebounce(ricerca, 350);
  const isMobile = useIsMobile();

  const { data, isLoading, isFetching, error, refetch } = useAuditUnified({
    search: ricercaDebounced,
    soloImpersonation,
    page: pagina,
    pageSize: PAGE_SIZE,
  });

  const righe = data?.rows ?? [];
  const totale = data?.total ?? 0;
  const pagineTotali = Math.max(1, Math.ceil(totale / PAGE_SIZE));

  const senzaAttore = righe.filter((r) => !r.attore_id).length;

  return (
    <PaginaAzienda titolo="Registro attività" icona={ScrollText}>
      <BarraElenco label="Cerca nel registro attività"
        destra={<span className="text-xs tabular-nums text-muted-foreground">{isLoading ? "Caricamento…" : !data ? "" : totale === 1 ? "1 evento" : `${totale.toLocaleString("it-IT", { useGrouping: "always" })} eventi`}</span>}>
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
          {senzaAttore === 1 ? "Un evento di questa pagina è" : `${senzaAttore} eventi di questa pagina sono`} senza operatore: {senzaAttore === 1 ? "l’ha fatto" : "li ha fatti"} il sistema, o {senzaAttore === 1 ? "è" : "sono"} di prima che venisse registrato.
        </p>
      )}
      {error && <AdminReadPanel title="Registro attività" error={error} fetching={isFetching} onRetry={() => void refetch()}>{data ? <></> : null}</AdminReadPanel>}

      {(isLoading || data) && <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? <div className="space-y-3 p-4" role="status" aria-label="Caricamento del registro">{[...Array(8)].map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}</div>
            : righe.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">{ricercaDebounced || soloImpersonation ? "Nessun evento corrisponde ai filtri" : "Nessun evento registrato"}</p>
            : <ElencoTabella nome="Registro attività" righe={righe} chiave={(r) => `${r.fonte}-${r.id}`} colonne={COLONNE} dettaglio={(r) => <Dettaglio riga={r} />} aperte={aperte} onApri={apri} onRiga={(r) => apri(`${r.fonte}-${r.id}`)} />}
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
      </Card>}
    </PaginaAzienda>
  );
}
