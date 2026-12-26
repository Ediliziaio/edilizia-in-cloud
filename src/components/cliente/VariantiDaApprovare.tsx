/**
 * Le varianti della commessa dentro il portale del committente: quelle che aspettano la sua firma, e com'è
 * finita per le altre.
 *
 * Il flusso di firma esiste già ed è pubblico, a token: l'impresa manda un link e il cliente firma. Ma se quel
 * messaggio si perde, il cliente non ha nessun posto dove trovare la variante che deve approvare — e il
 * cantiere si ferma aspettando una firma che nessuno sa dove sia.
 *
 * Qui le varianti compaiono con quanto costano e quanti giorni aggiungono, e il pulsante che porta alla stessa
 * pagina di firma. Non si firma da qui: la firma resta dove sta il suo audit.
 *
 * Che cosa arriva lo decide il database (regola `ordini_variazione_cliente_select`): mai le bozze, le annullate
 * solo se erano state mandate, mai le note interne.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FileSignature, CheckCircle2, Clock, CalendarPlus, Euro } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { format, parseISO } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { linkFirmaAttivo, VARIANTI_DECISE, type StatoVariante } from "@/lib/orders/statiVariante";

interface Variante {
  id: string;
  numero_odv: number;
  titolo: string;
  descrizione: string | null;
  /** Vuoto quando l'importo non è per chi guarda: si scrive «—», mai 0,00 €. */
  impatto_economico: number | null;
  impatto_giorni: number | null;
  status: StatoVariante;
  firma_token: string | null;
  link_expires_at: string | null;
  link_revoked_at: string | null;
  created_at: string;
  firmato_il: string | null;
  offline_signed_on: string | null;
}

/** `paginaFirma`: dove si firma, se la variante aspetta il cliente e c'è un link ancora buono. */
type VarianteCliente = Variante & { paginaFirma: string | null };

const STATI_CLIENTE: StatoVariante[] = ["in_attesa", ...VARIANTI_DECISE];

async function leggiVarianti(orderId: string): Promise<VarianteCliente[]> {
  const { data, error } = await supabase
    .from("ordini_variazione")
    .select("id, numero_odv, titolo, descrizione, impatto_economico, impatto_giorni, status, firma_token, link_expires_at, link_revoked_at, created_at, firmato_il, offline_signed_on")
    .eq("order_id", orderId)
    .in("status", STATI_CLIENTE)
    .order("numero_odv", { ascending: false })
    .limit(30);
  if (error) throw error;
  const varianti = (data ?? []) as Variante[];
  const inAttesa = varianti.filter((v) => v.status === "in_attesa").map((v) => v.id);

  // Dal 06/11/2026 l'impresa chiede la firma col codice: se c'è una richiesta aperta a suo nome si va lì, perché
  // firmando dal link classico quella resterebbe da firmare. Se non si legge, il link classico vale comunque.
  const conCodice = new Map<string, string>();
  if (inAttesa.length > 0) {
    const { data: richieste } = await supabase
      .from("signature_requests")
      .select("odv_id, token, expires_at")
      .in("odv_id", inAttesa)
      .in("status", ["pending", "otp_verified"])
      .order("created_at", { ascending: true });
    for (const r of richieste ?? []) {
      if (r.odv_id && (!r.expires_at || Date.parse(r.expires_at) > Date.now())) conCodice.set(r.odv_id, r.token);
    }
  }
  return varianti.map((v) => ({
    ...v,
    paginaFirma: conCodice.has(v.id) ? `/firma-fea/${conCodice.get(v.id)}` : linkFirmaAttivo(v) ? `/firma-odv/${v.firma_token}` : null,
  }));
}

/** Quello che la firma cambia in questa pagina e nelle rate: al ritorno si rilegge, non si aspettano cinque minuti. */
const CAMBIA_CON_LA_FIRMA = new Set(["cliente-varianti", "timeline-varianti", "customer-order-installments", "customer-installments", "customer-installments-due"]);

function Stato({ variante: v }: { variante: Variante }) {
  const t = useT();
  const giorno = v.offline_signed_on ?? v.firmato_il;
  const data = giorno ? format(parseISO(giorno), "d MMM yyyy", { locale: dateFnsCampo() }) : null;
  if (v.status === "in_attesa") {
    return (
      <Badge variant="destructive" className="shrink-0 gap-1 text-[10px]">
        <Clock className="h-3 w-3" /> {t("In attesa della tua firma")}
      </Badge>
    );
  }
  if (v.status === "approvato") {
    return (
      <Badge variant="secondary" className="shrink-0 gap-1 text-[10px]">
        <CheckCircle2 className="h-3 w-3" /> {data ? t("Approvato il {data}", { data }) : t("Approvato")}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="shrink-0 text-[10px]">
      {v.status === "annullato" ? t("Annullato dall'impresa") : data ? t("Rifiutato il {data}", { data }) : t("Rifiutato")}
    </Badge>
  );
}

export function VariantiDaApprovare({ orderId }: { orderId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data: varianti = [], isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ["cliente-varianti", orderId],
    enabled: !!orderId,
    staleTime: 30_000,
    queryFn: () => leggiVarianti(orderId),
  });

  if (!isLoading && !isLoadingError && varianti.length === 0) return null;

  const daFirmare = varianti.filter((v) => v.status === "in_attesa");
  const vaiAllaFirma = (): void => {
    void queryClient.invalidateQueries({ refetchType: "none", predicate: ({ queryKey }) => CAMBIA_CON_LA_FIRMA.has(String(queryKey[0])) });
  };

  return (
    <Card className={daFirmare.length > 0 ? "border-amber-300" : undefined}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <FileSignature className="h-5 w-5" /> {t("Lavori extra")}
          {daFirmare.length > 0 && (
            <Badge variant="destructive" className="text-[10px] leading-4">{t("{n} da approvare", { n: daFirmare.length })}</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading && <Skeleton className="h-20 w-full" />}
        {/* Una lettura non riuscita non è «nessuna variante»: il cliente deve sapere che manca qualcosa. */}
        {isLoadingError && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
            {t("Lavori extra non disponibili.")}
            <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button>
          </div>
        )}
        {daFirmare.length > 0 && (
          <p className="text-sm text-amber-800">
            {t("Finché non approvi, questi lavori non partono.")}
          </p>
        )}

        {varianti.map((v) => (
          <div key={v.id} className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t("Lavoro extra n. {numero_odv} — {titolo}", { numero_odv: String(v.numero_odv ?? ""), titolo: String(v.titolo ?? "") })}</p>
                {v.descrizione && (
                  <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{v.descrizione}</p>
                )}
              </div>
              <Stato variante={v} />
            </div>

            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <Euro className="h-3.5 w-3.5" />
                {v.impatto_economico == null ? "—" : `${v.impatto_economico >= 0 ? "+" : ""}${formatCurrency(v.impatto_economico)}`}
              </span>
              {v.impatto_giorni != null && v.impatto_giorni !== 0 && (
                <span className="flex items-center gap-1">
                  <CalendarPlus className="h-3.5 w-3.5" />
                  {t("{giorni} giorni sui tempi", { giorni: `${v.impatto_giorni > 0 ? "+" : ""}${v.impatto_giorni}` })}
                </span>
              )}
            </div>

            {v.paginaFirma ? (
              <Button asChild size="sm" className="min-h-11 w-full sm:min-h-0 sm:w-auto">
                <Link to={v.paginaFirma} onClick={vaiAllaFirma}>
                  <FileSignature className="mr-1.5 h-4 w-4" />
                  {t("Leggi e firma")}
                </Link>
              </Button>
            ) : v.status === "in_attesa" && (
              <p className="text-xs text-muted-foreground">
                {v.firma_token
                  ? t("Il link per firmare non è più valido: chiedi all'impresa di rimandartelo.")
                  : t("Il link per firmare non è ancora stato generato: chiedilo all'impresa.")}
              </p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
