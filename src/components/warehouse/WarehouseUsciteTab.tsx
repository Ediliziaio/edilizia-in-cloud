/**
 * WarehouseUsciteTab — elenco delle USCITE merce registrate (Fase 1) con il
 * "doppio controllo": ogni uscita registrata può poi diventare un DDT (Fase 2)
 * tramite il bottone "Crea DDT" (RPC create_ddt_from_uscita).
 *
 * Le uscite con DDT già creato mostrano il link al documento. In testa, quante
 * uscite non hanno ancora il documento: al 29/10/2026 erano 53 su 53, perché
 * il secondo passo non lo ricordava nessuno.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, Search, User, HardHat, PencilLine, ExternalLink, Truck, Undo2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useWarehouseUscite, type UscitaRow } from "@/hooks/warehouse/useWarehouseUscita";
import { CreaDdtDaUscitaDialog } from "@/components/warehouse/CreaDdtDaUscitaDialog";
import { AnnullaUscitaDialog } from "@/components/warehouse/AnnullaUscitaDialog";
import { destinatarioLabel, uscitaPerDdt, type UscitaPerDdt } from "@/lib/magazzino/usciteDdt";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { useMagazzinoAuthorization } from "@/hooks/useMagazzinoAuthorization";

type Filtro = "tutte" | "senza_ddt" | "con_ddt";

const STATO_BADGE: Record<UscitaRow["stato"], { label: string; variant: "default" | "secondary" | "outline"; colore: string }> = {
  registrata: { label: "Registrata", variant: "outline", colore: "border-orange-200 bg-orange-50 text-orange-800" },
  ddt_creato: { label: "Bolla creata", variant: "outline", colore: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  annullata: { label: "Annullata", variant: "outline", colore: "border-slate-200 bg-slate-50 text-slate-500" },
};

const TIPO_ICON = { cliente: User, cantiere: HardHat, libero: PencilLine } as const;

export function WarehouseUsciteTab({ warehouseFilter, readOnly = false, sottoViste }: { warehouseFilter: string | null; readOnly?: boolean; /** Bolle in arrivo | Uscite, a destra nella barra. */ sottoViste?: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const magazzino = useMagazzinoAuthorization();
  const canWrite = !readOnly && magazzino.scarico;
  // Annullare fa rientrare la merce: serve anche il permesso di carico, come sul server.
  const puoAnnullare = canWrite && magazzino.carico;
  const [daAnnullare, setDaAnnullare] = useState<UscitaRow | null>(null);
  const { data: uscite = [], isLoading, isError, refetch } = useWarehouseUscite(warehouseFilter);
  const [search, setSearch] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const [perDdt, setPerDdt] = useState<UscitaPerDdt | null>(null);

  const senzaDdt = useMemo(() => uscite.filter((u) => u.stato === "registrata").length, [uscite]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return uscite.filter((u) => {
      if (filtro === "senza_ddt" && u.stato !== "registrata") return false;
      if (filtro === "con_ddt" && u.stato !== "ddt_creato") return false;
      return !q || `${u.numero} ${destinatarioLabel(u)}`.toLowerCase().includes(q);
    });
  }, [uscite, search, filtro]);

  return (
    <div className="space-y-3">
      <BarraElenco label={t("Uscite merce")} destra={sottoViste}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input className="h-8 pl-8 sm:text-xs" placeholder={t("Cerca per numero o destinatario…")} aria-label={t("Cerca per numero o destinatario…")} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <VisteElenco label={t("Filtra le uscite")} valore={filtro} onCambia={setFiltro} viste={[
          { id: "tutte", nome: `${t("Tutte")} · ${isLoading || isError ? "—" : uscite.length}` },
          { id: "senza_ddt", nome: `${t("Senza bolla")} · ${isLoading || isError ? "—" : senzaDdt}` },
          { id: "con_ddt", nome: `${t("Con bolla")} · ${isLoading || isError ? "—" : uscite.filter((u) => u.stato === "ddt_creato").length}` },
        ]} />
        {/* Era una striscia gialla sopra l'elenco (23/12/2026). */}
        {!isLoading && !isError && senzaDdt > 0 && (
          <p className="min-w-0 text-xs text-orange-700 dark:text-orange-300" title={t("La merce che viaggia su strada deve avere il suo documento: crealo con «Crea bolla».")}>
            {senzaDdt === 1
              ? t("1 uscita è partita senza bolla.")
              : t("{senzaDdt} uscite sono partite senza bolla.", { senzaDdt: String(senzaDdt ?? "") })}
          </p>
        )}
      </BarraElenco>
    <Card>
      <CardContent className="p-0">
        <div className="divide-y">
          {isLoading && <div className="py-10 text-center text-sm text-muted-foreground">{t("Caricamento…")}</div>}
          {!isLoading && !isError && filtered.length === 0 && (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {uscite.length === 0 ? (
                t("Nessuna uscita registrata. Usa \"Uscita merce\" per registrarne una.")
              ) : (
                t("Nessuna uscita con questi filtri.")
              )}
            </div>
          )}
          {isError && <div role="alert" className="p-4 text-sm">{t("Impossibile caricare le uscite.")} <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova uscite")}</Button></div>}
          {!isError && filtered.map((u) => {
            const Icon = TIPO_ICON[u.destinatario_tipo] ?? PencilLine;
            const badge = STATO_BADGE[u.stato];
            const nRighe = Array.isArray(u.righe) ? u.righe.length : 0;
            return (
              <div key={u.id} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-medium">{u.numero}</span>
                    <Badge variant={badge.variant} className={`px-1.5 py-0 text-[10px] font-medium ${badge.colore}`}>{t(badge.label)}</Badge>
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon className="h-3 w-3" /> {destinatarioLabel(u)}
                    </span>
                    {u.vettore && u.vettore.tipo !== "mittente" && (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Truck className="h-3 w-3" /> {"ragione_sociale" in u.vettore ? u.vettore.ragione_sociale : t("vettore")}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {new Date(u.data).toLocaleDateString(intlCampo())} · {nRighe === 1 ? t("{n} articolo", { n: 1 }) : t("{n} articoli", { n: nRighe })}
                    {u.note ? ` · ${u.note}` : ""}
                    {u.stato === "annullata" && u.motivo_annullo ? ` · ${t("Motivo")}: ${u.motivo_annullo}` : ""}
                  </div>
                </div>
                {u.stato === "registrata" && canWrite ? (
                  <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => setPerDdt(uscitaPerDdt(u))}>
                    <FileText className="h-3.5 w-3.5" /> {t("Crea bolla")}
                  </Button>
                ) : u.documento_id ? (
                  <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => navigate(`/azienda/documenti/${u.documento_id}`)}>
                    <ExternalLink className="h-3.5 w-3.5" /> {t("Apri bolla")}
                  </Button>
                ) : null}
                {puoAnnullare && u.stato !== "annullata" && (
                  <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-muted-foreground" aria-label={t("Annulla l'uscita {numero}", { numero: u.numero })} title={t("Annulla uscita")} onClick={() => setDaAnnullare(u)}>
                    <Undo2 className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
      {puoAnnullare && daAnnullare && <AnnullaUscitaDialog uscita={daAnnullare} onChiudi={() => setDaAnnullare(null)} />}
      <CreaDdtDaUscitaDialog uscita={canWrite ? perDdt : null} onOpenChange={(open) => !open && setPerDdt(null)} />
    </Card>
    </div>
  );
}
