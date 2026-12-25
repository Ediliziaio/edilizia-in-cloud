import { useIsMobile } from "@/hooks/use-mobile";
import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { AccantoPagina, ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useState, useMemo } from "react";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { useNavigate } from "react-router-dom";
import { useAnagraficheNative } from "@/hooks/useAnagraficheNative";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { PartnerReconciliationPanel } from "@/components/fatturazione/PartnerReconciliationPanel";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { BookUser, Search, Truck, Link2, Users } from "lucide-react";
import type { AnagraficaNative } from "@/types/fatturazione";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { ClientiFiscaliImportatiTable } from "@/components/fatturazione/HubEsterno";
import { PaDaConfermare } from "@/components/fatturazione/PaDaConfermare";
import { etichettaTipoCliente } from "@/lib/clienti/clienteFiscale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TIPO_COLORS: Record<string, string> = {
  B2B: "bg-blue-100 text-blue-700",
  B2C: "bg-green-100 text-green-700",
  PA: "bg-violet-100 text-violet-700",
  Estero: "bg-amber-100 text-amber-700",
};

type TipoTab = "tutti" | "cliente" | "fornitore";

function getInitials(name?: string | null): string {
  if (!name) return "?";
  return name
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

type AnagraficheListProps = {
  embedded?: boolean;
};

export default function AnagraficheList({
  embedded = false,
}: AnagraficheListProps = {}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const navigate = useNavigate();
  const permissions = usePermissions();
  const [mainTab, setMainTab] = useState<"anagrafiche" | "riconciliazione">(
    "anagrafiche",
  );
  // Chi fattura con un altro programma: i clienti vengono dalle fatture importate.
  const esterna = useBillingMode({ facoltativo: true })?.isExternal ?? false;

  const contenuto = (
    <>
      <AccantoPagina>
        <VisteElenco
          label={t("Clienti fiscali")}
          valore={mainTab}
          onCambia={setMainTab}
          comeSchede
          viste={[
            { id: "anagrafiche", nome: t("Anagrafiche") },
            { id: "riconciliazione", nome: t("Riconciliazione clienti e fornitori") },
          ]}
        />
      </AccantoPagina>
      <ComandiPagina azioni={<>
        {(permissions.isAdmin || permissions.canViewCustomers) && (
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => navigate("/azienda/clienti")}>
            <Users />
            {t("Clienti dei cantieri")}
          </Button>
        )}
        {(permissions.isAdmin || permissions.canViewSettingsSuppliers || permissions.canEditSettingsSuppliers) && (
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => navigate("/azienda/impostazioni/fornitori")}>
            <Truck />
            {t("Fornitori operativi")}
          </Button>
        )}
      </>} />
      {mainTab === "anagrafiche"
        ? (esterna ? <ClientiFiscaliImportatiTable /> : <AnagraficheTable />)
        : <PartnerReconciliationPanel companyId={companyId} />}
    </>
  );
  return embedded ? contenuto : <PaginaAzienda titolo={t("Clienti fiscali")} icona={BookUser}>{contenuto}</PaginaAzienda>;
}

// ─── Anagrafiche Table (existing) ──────────────────────────────

function AnagraficheTable() {
  const telefono = useIsMobile();
  const t = useT();
  const navigate = useNavigate();
  const [tipoTab, setTipoTab] = useState<TipoTab>("tutti");
  const [search, setSearch] = useState("");
  const [tipoCliente, setTipoCliente] = useState<string>("all");
  const [soloAttivi, setSoloAttivi] = useState(true);
  const [page, setPage] = useState(0);

  const {
    data: rawData,
    isLoading,
    isError,
    refetch,
  } = useAnagraficheNative(search || undefined, !soloAttivi, true);
  const anagrafiche = useMemo(
    () => (rawData ?? []) as unknown as AnagraficaNative[],
    [rawData],
  );

  const filtered = useMemo(() => {
    return anagrafiche.filter((a) => {
      if (
        tipoTab === "cliente" &&
        a.tipo !== "cliente" &&
        a.tipo !== "entrambi"
      )
        return false;
      if (
        tipoTab === "fornitore" &&
        a.tipo !== "fornitore" &&
        a.tipo !== "entrambi"
      )
        return false;
      if (tipoCliente !== "all" && a.tipo_cliente !== tipoCliente) return false;
      if (soloAttivi && !a.attivo) return false;
      return true;
    });
  }, [anagrafiche, tipoTab, tipoCliente, soloAttivi]);
  const filteredKey = JSON.stringify([
    search,
    tipoTab,
    tipoCliente,
    soloAttivi,
  ]);
  const [lastFilters, setLastFilters] = useState(filteredKey);
  if (lastFilters !== filteredKey) {
    setLastFilters(filteredKey);
    setPage(0);
  }
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 30) - 1),
  );

  return (
    <>
      <BarraElenco
        label={t("Clienti fiscali")}
        destra={<>
          <PaDaConfermare />
          <VisteElenco
            label={t("Tipo")}
            valore={tipoTab}
            onCambia={setTipoTab}
            viste={[{ id: "tutti", nome: t("Tutti") }, { id: "cliente", nome: t("Clienti") }, { id: "fornitore", nome: t("Fornitori") }]}
          />
        </>}
      >
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("Cerca per nome, P.IVA, email...")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Select value={tipoCliente} onValueChange={setTipoCliente}>
          <SelectTrigger aria-label={t("Tipo")} className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs">
            <SelectValue placeholder={t("Tipo")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tutti i tipi")}</SelectItem>
            <SelectItem value="B2B">{t("Azienda")}</SelectItem>
            <SelectItem value="B2C">{t("Privato")}</SelectItem>
            <SelectItem value="PA">{t("Pubblica Amministrazione")}</SelectItem>
            <SelectItem value="Estero">{t("Estero")}</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex shrink-0 items-center gap-2 max-sm:hidden">
          <Switch id="attivi" checked={soloAttivi} onCheckedChange={setSoloAttivi} />
          <Label htmlFor="attivi" className="text-xs">{t("Solo attivi")}</Label>
        </div>
      </BarraElenco>

      {isLoading ? (
        <Card>
          <CardContent className="divide-y p-0">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 p-3">
                <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                <Skeleton className="h-4 w-40" />
                <Skeleton className="hidden h-4 w-24 sm:block" />
                <Skeleton className="ml-auto h-4 w-20" />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : isError ? (
        <div role="alert" className="rounded-xl border p-4">
          {t("Anagrafiche non disponibili: nessun risultato viene mostrato come vuoto.")}
          <Button variant="outline" onClick={() => void refetch()}>
            {t("Riprova")}
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          {t("Nessuna anagrafica trovata")}
        </div>
      ) : telefono ? (
        <ElencoTelefono etichetta={t("Clienti fiscali")}>
          {filtered.slice(currentPage * 30, currentPage * 30 + 30).map((a) => (
            <RigaElenco key={a.id} href={`/azienda/documenti/anagrafiche/${a.id}`} spenta={!a.attivo}
              titolo={a.ragione_sociale ?? `${a.nome ?? ""} ${a.cognome ?? ""}`.trim()}
              nota={note(a.partita_iva, etichettaTipoCliente(a.tipo_cliente), a.ultima_fattura_at && `${t("Ultima fattura")} ${formatDateShort(a.ultima_fattura_at.substring(0, 10))}`)}
              valore={formatCurrency(a.fatturato_totale ?? 0)}
              stato={a.attivo ? t("{n} fatture", { n: a.numero_fatture ?? 0 }) : <StatoRiga>{t("Inattivo")}</StatoRiga>} />
          ))}
        </ElencoTelefono>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="p-3 text-left font-medium">{t("Anagrafica")}</th>
                  <th className="p-3 text-left font-medium">P.IVA</th>
                  <th className="p-3 text-left font-medium">{t("Tipo")}</th>
                  <th className="p-3 text-right font-medium">{t("Fatturato")}</th>
                  <th className="p-3 text-right font-medium">{t("N. fatture")}</th>
                  <th className="p-3 text-left font-medium">{t("Ultima fattura")}</th>
                  <th className="p-3 text-left font-medium">{t("Stato")}</th>
                </tr>
              </thead>
              <tbody>
                {filtered
                  .slice(currentPage * 30, currentPage * 30 + 30)
                  .map((a) => (
                    <tr
                      key={a.id}
                      className="border-b hover:bg-muted/30 cursor-pointer"
                      onClick={() =>
                        navigate(`/azienda/documenti/anagrafiche/${a.id}`)
                      }
                    >
                      <td className="p-3">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarFallback className="text-xs bg-primary/10 text-primary">
                              {getInitials(
                                a.ragione_sociale ?? `${a.nome} ${a.cognome}`,
                              )}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">
                              {a.ragione_sociale ??
                                `${a.nome ?? ""} ${a.cognome ?? ""}`.trim()}
                            </span>
                            {a.cliente_id && (
                              <Link2 className="h-3.5 w-3.5 text-primary" />
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-3 font-mono text-xs">
                        {a.partita_iva ?? "—"}
                      </td>
                      <td className="p-3">
                        <Badge
                          variant="secondary"
                          className={TIPO_COLORS[a.tipo_cliente] ?? ""}
                        >
                          {etichettaTipoCliente(a.tipo_cliente)}
                        </Badge>
                      </td>
                      <td className="p-3 text-right font-mono">
                        {formatCurrency(a.fatturato_totale ?? 0)}
                      </td>
                      <td className="p-3 text-right">
                        {a.numero_fatture ?? 0}
                      </td>
                      <td className="p-3 text-xs text-muted-foreground">
                        {a.ultima_fattura_at
                          ? a.ultima_fattura_at.substring(0, 10)
                          : "—"}
                      </td>
                      <td className="p-3">
                        <Badge variant={a.attivo ? "default" : "secondary"}>
                          {a.attivo ? t("Attivo") : t("Inattivo")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      {!isLoading && !isError && filtered.length > 0 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <span>{t("{n} anagrafiche · pagina {currentPage} di {valore}", { n: filtered.length, currentPage: currentPage + 1, valore: Math.ceil(filtered.length / 30) })}</span>
          <Button
            variant="outline"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            {t("Precedenti")}
          </Button>
          <Button
            variant="outline"
            disabled={(currentPage + 1) * 30 >= filtered.length}
            onClick={() => setPage(currentPage + 1)}
          >
            {t("Successivi")}
          </Button>
        </div>
      )}
    </>
  );
}
