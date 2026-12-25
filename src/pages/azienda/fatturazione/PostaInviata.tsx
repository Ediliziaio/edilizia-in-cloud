import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { AlertTriangle, ArrowLeft, Mail, MailCheck, MailOpen, Paperclip, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * «Posta inviata» — tutto quello che l'azienda ha mandato ai clienti (30/11/2026).
 *
 * Nasce dalla prima domanda del titolare: «c'è un modo per vedere le fatture inviate
 * tramite mail?». Lo storico si vedeva sulla singola fattura, in colonna nell'elenco e
 * nella scheda del cliente — mai tutto insieme. Qui c'è l'elenco, con il documento, chi
 * l'ha ricevuto, se è stato consegnato e aperto, e cosa portava in allegato.
 *
 * La riga che conta davvero è quella in rosso: un documento partito **senza allegato**.
 * È il guasto che per mesi nessuno ha visto, e adesso si cerca con un filtro.
 */

interface RigaPosta {
  inviata_il: string;
  destinatario: string | null;
  oggetto: string | null;
  stato: string | null;
  consegnata_il: string | null;
  aperta_il: string | null;
  errore: string | null;
  allegati: string[] | null;
  documento_id: string | null;
  documento: string | null;
  tipo_invio: string | null;
}

const ESITI = [
  { valore: "", etichetta: "Tutti gli esiti" },
  { valore: "consegnata", etichetta: "Consegnate" },
  { valore: "aperta", etichetta: "Aperte dal cliente" },
  { valore: "respinta", etichetta: "Respinte" },
  { valore: "senza_allegato", etichetta: "Senza allegato" },
] as const;

const PERIODI = [
  { valore: "30", etichetta: "Ultimi 30 giorni" },
  { valore: "7", etichetta: "Ultimi 7 giorni" },
  { valore: "90", etichetta: "Ultimi 3 mesi" },
  { valore: "", etichetta: "Tutto" },
] as const;

const giorniFa = (giorni: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - giorni);
  return d.toLocaleDateString("sv-SE");
};

function Esito({ riga }: { riga: RigaPosta }) {
  const t = useT();
  if (riga.stato === "bounced" || riga.stato === "failed") {
    return <Badge variant="destructive">{t("Respinta")}</Badge>;
  }
  if (riga.aperta_il) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
        <MailOpen className="h-3.5 w-3.5" />
        {t("Aperta")}
      </span>
    );
  }
  if (riga.consegnata_il) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <MailCheck className="h-3.5 w-3.5" />
        {t("Consegnata")}
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">{t("Inviata")}</span>;
}

export default function PostaInviata() {
  const t = useT();
  const telefono = useIsMobile();
  const [periodo, setPeriodo] = useState<string>("30");
  const [esito, setEsito] = useState<string>("");
  const [cerca, setCerca] = useState("");
  const [cercaAttiva, setCercaAttiva] = useState("");

  const da = useMemo(() => (periodo ? giorniFa(Number(periodo)) : null), [periodo]);

  const { data: righe = [], isLoading, isError } = useQuery({
    queryKey: ["posta-inviata", da, esito, cercaAttiva],
    queryFn: async (): Promise<RigaPosta[]> => {
      const { data, error } = await (supabase as any).rpc("azienda_posta_inviata", {
        p_da: da,
        p_a: null,
        p_esito: esito || null,
        p_cerca: cercaAttiva || null,
        p_limite: 300,
      });
      if (error) throw error;
      return (data ?? []) as RigaPosta[];
    },
  });

  const senzaAllegato = righe.filter((r) => (r.allegati ?? []).length === 0 && r.documento).length;

  return (
    <div className="space-y-4 p-4 max-md:space-y-3 max-md:p-0">
      {telefono ? <TestataScheda titolo={t("Posta inviata")} icona={Mail} /> : <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="gap-1.5">
            <Link to="/azienda/documenti"><ArrowLeft className="h-4 w-4" />{t("Documenti")}</Link>
          </Button>
          <h1 className="text-xl font-semibold">{t("Posta inviata")}</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("I documenti che avete mandato ai clienti, con l'esito e l'allegato.")}
        </p>
      </div>}

      {senzaAllegato > 0 && esito !== "senza_allegato" && (
        <button
          type="button"
          onClick={() => setEsito("senza_allegato")}
          className="flex w-full items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {senzaAllegato === 1
            ? t("Un documento è partito senza allegato: il cliente ha ricevuto solo il testo. Guardalo.")
            : t("{n} documenti sono partiti senza allegato: i clienti hanno ricevuto solo il testo. Guardali.", { n: String(senzaAllegato) })}
        </button>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-sm">
          <span className="font-medium">{t("Periodo")}</span>
          <UniformSelect value={periodo} onChange={(e) => setPeriodo(e.target.value)} className="h-9 min-w-40 rounded-md border bg-background px-2 text-sm">
            {PERIODI.map((p) => <option key={p.valore} value={p.valore}>{t(p.etichetta)}</option>)}
          </UniformSelect>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium">{t("Esito")}</span>
          <UniformSelect value={esito} onChange={(e) => setEsito(e.target.value)} className="h-9 min-w-44 rounded-md border bg-background px-2 text-sm">
            {ESITI.map((e) => <option key={e.valore} value={e.valore}>{t(e.etichetta)}</option>)}
          </UniformSelect>
        </label>
        <form
          className="flex items-end gap-1.5"
          onSubmit={(e) => { e.preventDefault(); setCercaAttiva(cerca.trim()); }}
        >
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("Cerca")}</span>
            <Input
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
              placeholder={t("destinatario, oggetto o numero")}
              className="h-9 w-56"
            />
          </label>
          <Button type="submit" variant="secondary" size="sm" className="h-9 gap-1.5">
            <Search className="h-4 w-4" />{t("Cerca")}
          </Button>
        </form>
      </div>

      <Card>
        <CardContent className="p-0">
          {isError ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t("Non riesco a leggere gli invii. Serve il permesso «Fatturazione».")}
            </p>
          ) : isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded bg-muted" />)}
            </div>
          ) : righe.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <Mail className="h-9 w-9 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">{t("Nessun documento inviato in questo periodo")}</p>
              <p className="text-xs text-muted-foreground">
                {t("Le fatture spedite da «Invia per e-mail» compaiono qui, con l'esito.")}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="whitespace-nowrap">{t("Quando")}</TableHead>
                  <TableHead>{t("Documento")}</TableHead>
                  <TableHead>{t("Destinatario")}</TableHead>
                  <TableHead>{t("Allegato")}</TableHead>
                  <TableHead>{t("Esito")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {righe.map((r, i) => {
                  const allegati = r.allegati ?? [];
                  const manca = allegati.length === 0 && !!r.documento;
                  return (
                    <TableRow key={`${r.inviata_il}-${i}`} className={manca ? "bg-amber-50/60 dark:bg-amber-950/20" : undefined}>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                        {format(new Date(r.inviata_il), "d MMM, HH:mm", { locale: it })}
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.documento_id && r.documento ? (
                          <Link to={`/azienda/documenti/${r.documento_id}/dettaglio`} className="font-medium hover:underline">
                            {r.documento}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">{r.oggetto || r.tipo_invio || "—"}</span>
                        )}
                        {r.documento && r.tipo_invio && (
                          <span className="block text-[11px] text-muted-foreground">{r.tipo_invio}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{r.destinatario || "—"}</TableCell>
                      <TableCell className="text-xs">
                        {allegati.length > 0 ? (
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            <Paperclip className="h-3 w-3" />{allegati.join(", ")}
                          </span>
                        ) : manca ? (
                          <span className="font-medium text-amber-700 dark:text-amber-400">{t("senza allegato")}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Esito riga={r} />
                        {r.errore && <span className="block text-[11px] text-destructive">{r.errore}</span>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
