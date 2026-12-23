import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { rules, type Rule } from "@/lib/attivita/operazioni";
import { procedureRules, procedures } from "@/lib/attivita/procedure";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { tendina } from "./taskViewStyles";

const MASSIMO = 12;
const giorniValidi = (n: number, massimo: number) => Number.isInteger(n) && n >= 0 && n <= massimo;
const campo = "h-9 min-w-0 rounded-md border bg-background px-2 text-sm";

/** Le attività che nascono da sole quando un cliente accetta un preventivo. */
export function RegolePreventivo({ company, user }: { company: string; user: string }) {
  const t = useT(), qc = useQueryClient(), key = ["automation", company, user];
  const staff = useCompanyStaffUsers(company);
  const config = useQuery({ queryKey: key, queryFn: () => rules(company, "read"), refetchInterval: 30000, retry: false });
  const [modello, setModello] = useState<keyof typeof procedures>("Ristrutturazione");
  const [intervallo, setIntervallo] = useState(1);
  const [bozza, setBozza] = useState<Rule[] | null>(null);
  const passaggi = bozza ?? config.data?.steps ?? [];
  const salva = useMutation({
    meta: { avvisoProprio: true },
    mutationFn: (azione: "save" | "run") => rules(company, azione, azione === "save" ? passaggi : undefined),
    onSuccess: dati => {
      qc.setQueryData(key, dati);
      setBozza(null);
      invalidateOfficeWorkspace(qc);
      toast.success(dati.created ? t("Regole aggiornate · {n} attività create", { n: dati.created }) : t("Regole aggiornate"));
    },
    onError: () => toast.error(t("Operazione non riuscita. Controlla incaricati e permessi.")),
  });
  const cambia = (i: number, nuovo: Partial<Rule>) => setBozza(passaggi.map((s, j) => i === j ? { ...s, ...nuovo } : s));
  if (config.isError) return <p role="alert" className="flex items-center gap-3 text-sm">{t("Regole non disponibili")}
    <Button size="sm" variant="outline" onClick={() => void config.refetch()}>{t("Riprova")}</Button></p>;
  if (!config.data) return <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>;
  const colleghi = staff.data?.filter(p => p.id !== user && (!p.roles?.length || p.roles.some(x => x === "company_admin" || x === "company_staff"))) ?? [];
  const valida = passaggi.every(r => r.title.trim() && r.title.length <= 150 && giorniValidi(r.days, 365));
  return <fieldset disabled={salva.isPending} className="min-w-0 space-y-3 text-sm">
    <p className="text-muted-foreground">{t("Quando un cliente accetta un preventivo, queste attività si creano da sole.")}</p>
    {config.data.pending > 0 && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-200">
      <span className="min-w-0 flex-1">{t(config.data.pending === 1 ? "1 accettazione aspetta le sue attività" : "{n} accettazioni aspettano le loro attività", { n: config.data.pending })}</span>
      <Button size="sm" variant="outline" disabled={bozza !== null} onClick={() => salva.mutate("run")}>{t("Crea adesso")}</Button></div>}
    {passaggi.length > 0 && <table className="w-full text-start">
      <thead className="text-xs text-muted-foreground"><tr>
        <th scope="col" className="pb-1 text-start font-medium">{t("Attività")}</th><th scope="col" className="w-48 pb-1 text-start font-medium">{t("Incaricato")}</th>
        <th scope="col" className="w-24 pb-1 text-start font-medium">{t("Dopo giorni")}</th><th className="w-9" />
      </tr></thead>
      <tbody>
        {passaggi.map((r, i) => <tr key={i}>
          <td className="py-1 pe-2"><Input aria-label={t("Attività") + " " + (i + 1)} maxLength={150} value={r.title} onChange={e => cambia(i, { title: e.target.value })} className="h-9" /></td>
          <td className="py-1 pe-2"><select aria-label={t("Incaricato") + " " + (i + 1)} value={r.owner} onChange={e => cambia(i, { owner: e.target.value })} className={tendina + " " + campo + " w-full"}>
            <option value={user}>{t("Io")}</option>
            {colleghi.map(p => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
          </select></td>
          <td className="py-1 pe-2"><Input aria-label={t("Dopo giorni") + " " + (i + 1)} type="number" min={0} max={365} value={r.days} onChange={e => cambia(i, { days: Number(e.target.value) })} className="h-9" /></td>
          <td className="py-1"><Button type="button" size="icon" variant="ghost" className="size-8" aria-label={t("Rimuovi") + " · " + (r.title || i + 1)} title={t("Rimuovi")} onClick={() => setBozza(passaggi.filter((_, j) => i !== j))}><X aria-hidden className="size-4" /></Button></td>
        </tr>)}
      </tbody>
    </table>}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" className="gap-1" disabled={passaggi.length >= MASSIMO} onClick={() => setBozza([...passaggi, { owner: user, title: "", days: 1 }])}><Plus aria-hidden className="size-4" />{t("Passaggio")}</Button>
      <span className="ms-auto text-xs text-muted-foreground">{t("Parti da")}</span>
      <select aria-label={t("Procedura")} value={modello} onChange={e => setModello(e.target.value as keyof typeof procedures)} className={tendina + " " + campo}>
        {Object.keys(procedures).map(k => <option key={k} value={k}>{t(k)}</option>)}
      </select>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">{t("un passaggio ogni")}
        <Input type="number" min={0} max={90} value={intervallo} onChange={e => setIntervallo(Number(e.target.value))} className="h-9 w-16" />{t("giorni")}</label>
      <Button type="button" size="sm" variant="outline" disabled={passaggi.length + procedures[modello].length > MASSIMO || !giorniValidi(intervallo, 90)}
        onClick={() => setBozza([...passaggi, ...procedureRules(modello, user, intervallo)])}>{t("Aggiungi")}</Button>
    </div>
    {bozza && <div className="flex items-center justify-end gap-2 border-t pt-3">
      <Button type="button" size="sm" variant="ghost" onClick={() => setBozza(null)}>{t("Annulla")}</Button>
      <Button type="button" size="sm" disabled={!valida} onClick={() => salva.mutate("save")}>{passaggi.length ? t("Salva regole") : t("Disattiva")}</Button>
    </div>}
  </fieldset>;
}
