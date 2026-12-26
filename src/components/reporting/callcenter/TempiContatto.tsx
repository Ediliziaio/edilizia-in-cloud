/** I tempi della prima chiamata, contatto per contatto. Legge solo quando la riga si apre. */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Timer } from "lucide-react";
import { Link } from "react-router-dom";
import { Attesa, DatoNonLetto, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Approfondimento, SceltaConConto, TABELLA_REPORT, numeroReport, useDurata } from "@/components/reporting/PezziReport";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiReport, perContatti } from "@/lib/reporting/reportRows";
import { fasceRisposte, minuti, tempiContatto } from "@/lib/reporting/tempiContatto";

type Finestra = { azienda: string; da: string; a: string; operatore?: string };

export function TempiContatto(p: Finestra) {
  const { user } = useAuth();
  const permessi = usePermissions();
  const t = useT();
  if (!permessi.canViewMarketingContacts || !permessi.canViewMarketingReports || permessi.isLoading || permessi.loadError || !user) return null;
  return (
    <Approfondimento icona={Timer} titolo={t("Chi aspetta la prima chiamata")} nota={t("nomi, tempi in orario di lavoro e quando rispondono")}>
      <Tempi {...p} />
    </Approfondimento>
  );
}

function Tempi({ azienda, da, a, operatore }: Finestra) {
  const { user, role, viewAsUserId } = useAuth();
  const t = useT();
  const durata = useDurata();
  const prefix = useMarketingRoutePrefix();
  const [orario, cambia] = useState({ inizio: "09:00", fine: "18:00", sabato: false });
  const [filtro, seleziona] = useState("Mai chiamati");
  const [limite, mostra] = useState(10);
  const q = useQuery({
    queryKey: ["report-primo-contatto", azienda, user?.id, role, viewAsUserId, operatore, da, a],
    staleTime: 60000,
    queryFn: async () => {
      const lead = await leggiReport((from, to) => {
        let req = supabase.from("marketing_contacts").select("id,first_name,last_name,created_at").eq("company_id", azienda)
          .is("deleted_at", null).gte("created_at", da).lte("created_at", a);
        if (operatore) req = req.eq("call_center_id", operatore);
        return req.order("created_at").order("id").range(from, to);
      });
      const eventi = await perContatti(lead.map((c) => c.id), (ids) => leggiReport((from, to) => supabase.from("call_logs")
        .select("id,contact_id,started_at,outcome").eq("company_id", azienda).in("contact_id", ids).gte("started_at", da).lte("started_at", a).order("id").range(from, to)));
      return { lead, eventi };
    },
  });
  const righe = useMemo(() => (q.data ? tempiContatto(q.data.lead, q.data.eventi, orario) : []), [q.data, orario]);
  const fasce = useMemo(() => (q.data ? fasceRisposte(q.data.lead, q.data.eventi) : []), [q.data]);

  if (q.isError) return <DatoNonLetto testo={t("I tempi delle chiamate non sono arrivati.")} onRiprova={() => void q.refetch()} />;
  if (q.isLoading) return <Attesa righe={4} />;

  const gruppi: Record<string, typeof righe> = { "Mai chiamati": righe.filter((r) => !r.tentativi), "Chiamati una volta sola": righe.filter((r) => r.tentativi === 1) };
  for (const n of [5, 15, 30, 60]) gruppi["Dopo più di " + n + " minuti"] = righe.filter((r) => r.lavoro !== null && r.lavoro > n);
  const lista = gruppi[filtro];
  const orarioGiusto = minuti(orario.inizio) < minuti(orario.fine);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span>{t("Orario di lavoro")}</span>
        {(["inizio", "fine"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1.5">{t(k === "inizio" ? "Dalle" : "Alle")}
            <Input type="time" className="h-8 w-28" value={orario[k]} aria-invalid={!orarioGiusto} onChange={(e) => cambia({ ...orario, [k]: e.target.value })} />
          </label>
        ))}
        <label className="flex items-center gap-1.5"><Checkbox checked={orario.sabato} onCheckedChange={(v) => cambia({ ...orario, sabato: v === true })} />{t("Anche il sabato")}</label>
      </div>
      {!orarioGiusto ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">{t("L'ora di fine deve venire dopo quella di inizio.")}</p> : (
        <>
          <SceltaConConto voci={Object.entries(gruppi).map(([id, v]) => ({ id, nome: t(id), conta: v.length }))} scelta={filtro} onScegli={(id) => { seleziona(id); mostra(10); }} />
          {lista.length === 0 ? <Vuoto>{t("Nessun contatto in questo gruppo.")}</Vuoto> : (
            <div className={TABELLA_REPORT}>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>{t("Contatto")}</TableHead><TableHead>{t("Arrivato")}</TableHead><TableHead className="text-right">{t("Chiamate")}</TableHead>
                  <TableHead className="text-right">{t("Attesa in orario di lavoro")}</TableHead><TableHead className="text-right">{t("Attesa in tutto")}</TableHead>
                </TableRow></TableHeader>
                <TableBody>{lista.slice(0, limite).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><Link className="font-medium text-foreground hover:underline" to={prefix + "/contatti/" + r.id}>{[r.first_name, r.last_name].filter(Boolean).join(" ").trim() || t("Senza nome")}</Link></TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{r.ingresso}</TableCell>
                    <TableCell className="text-right tabular-nums">{numeroReport(r.tentativi)}</TableCell>
                    <TableCell className="text-right tabular-nums">{durata(r.lavoro)}</TableCell>
                    <TableCell className="text-right tabular-nums">{durata(r.lavoro === null ? null : r.solari)}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </div>
          )}
          {limite < lista.length && <Button variant="outline" size="sm" onClick={() => mostra(limite + 20)}>{t("Mostra altri")}</Button>}
        </>
      )}
      <div>
        <p className="font-semibold">{t("Quando rispondono i nuovi contatti")}</p>
        <p className="text-xs text-muted-foreground">{t("Risposte sulle chiamate fatte, per giorno e ora italiana.")}</p>
        <div className={TABELLA_REPORT}>
          <table className="mt-2 w-full min-w-[380px] text-center text-xs tabular-nums">
            <thead><tr>{["Giorno", "0–9", "9–13", "13–18", "18–24"].map((x) => <th className="p-2 font-medium text-muted-foreground" key={x} scope="col">{t(x)}</th>)}</tr></thead>
            <tbody>{fasce.map((r, i) => (
              <tr key={i}>
                <th scope="row" className="font-medium text-muted-foreground">{t(["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"][i])}</th>
                {r.map(({ totale, risposte }, j) => (
                  <td key={j} className="border" style={{ background: totale ? `color-mix(in srgb, var(--tinta-acqua) ${Math.round(6 + 34 * risposte / totale)}%, transparent)` : undefined }}>
                    {totale ? t("{risposte} su {totale}", { risposte, totale }) : "—"}
                  </td>
                ))}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("Contatti creati nel periodo. Conta la prima chiamata registrata, chiunque l'abbia fatta. I gruppi si sovrappongono; i giorni festivi contano come lavorativi.")}</p>
    </>
  );
}
