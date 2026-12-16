import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { associaImpiantoInstallato, cercaImpiantiInstallati, linkImpiantoInstallato, linkStoricoInstallato, nomeImpiantoInstallato, verbaliImpiantoInstallato } from "@/lib/planimetrie/installatoReale";
import type { InterventoEdilizio } from "../../../../shared/planimetrie/interventiEdilizi.ts";
import type { StatoPianta } from "../../../../shared/planimetrie/modello.ts";
const classe = "w-full rounded border bg-background px-2 py-1 text-sm";
export interface VerificaArchivioInstallato {
    impiantoId: string;
    verbaleId: string;
    stato: "verificato" | "non_verificato" | "non_disponibile";
}
export interface SelettoreInstallatoRealeProps {
    value: InterventoEdilizio["installato"];
    onChange: (value: NonNullable<InterventoEdilizio["installato"]>) => void;
    elementi: StatoPianta["elementi"];
    disabled?: boolean;
    versioneModello?: string;
    onVerificaArchivio?: (stato: VerificaArchivioInstallato) => void;
}
/** Il riferimento salvato viene sempre riscontrato nell'azienda corrente prima di mostrare link e dati. */
export function SelettoreInstallatoReale({ value, onChange, elementi, disabled = false, versioneModello, onVerificaArchivio }: SelettoreInstallatoRealeProps) {
    const t = useT();
    const id = useId(), { effectiveCompany, user } = useAuth(), permessi = usePermissions();
    const [ricerca, setRicerca] = useState(""), [termine, setTermine] = useState("");
    useEffect(() => { const timer = setTimeout(() => setTermine(ricerca), 250); return () => clearTimeout(timer); }, [ricerca]);
    const aziendaId = effectiveCompany?.id ?? "";
    const autorizzato = !!aziendaId && !!permessi.canViewManutenzione && (!permessi.onlyAssignedWork || !!user?.id);
    const ambito = { aziendaId, ...(permessi.onlyAssignedWork ? { soloAssegnatiA: user?.id ?? "" } : {}) };
    const impianti = useQuery({ queryKey: ["planimetrie-impianti-installati", aziendaId, ambito.soloAssegnatiA, termine], enabled: autorizzato,
        queryFn: () => cercaImpiantiInstallati(ambito, termine), staleTime: 30000 });
    const selezionato = useQuery({ queryKey: ["planimetrie-impianto-installato", aziendaId, ambito.soloAssegnatiA, value?.impiantoId], enabled: autorizzato && !!value?.impiantoId,
        queryFn: async () => (await cercaImpiantiInstallati(ambito, "", value!.impiantoId))[0] ?? null, staleTime: 30000 });
    const reale = autorizzato && selezionato.data?.company_id === aziendaId ? selezionato.data : undefined;
    const verbali = useQuery({ queryKey: ["planimetrie-verbali-installato", aziendaId, ambito.soloAssegnatiA, reale?.id], enabled: autorizzato && !!reale && !!permessi.canViewTickets,
        queryFn: () => verbaliImpiantoInstallato(ambito, reale!.id), staleTime: 30000 });
    const base = value ?? { elementoId: "", versioneModello: versioneModello ?? "", matricola: "", garanzia: "", verbale: "", asBuilt: "" };
    const scelte = (impianti.data ?? []).filter(i => i.company_id === aziendaId);
    if (reale && !scelte.some(i => i.id === reale.id))
        scelte.unshift(reale);
    const rapportini = (verbali.data ?? []).filter(v => v.company_id === aziendaId && v.impianto_id === reale?.id);
    const rapporto = rapportini.find(v => v.id === value?.verbaleId);
    const callbackVerifica = useRef(onVerificaArchivio);
    useLayoutEffect(() => { callbackVerifica.current = onVerificaArchivio; }, [onVerificaArchivio]);
    const esitoArchivio: VerificaArchivioInstallato["stato"] = !value?.impiantoId || !value?.verbaleId ? "non_verificato"
        : !autorizzato || !permessi.canViewTickets || selezionato.isError || verbali.isError ? "non_disponibile"
            : selezionato.isLoading || verbali.isLoading ? "non_verificato"
                : reale && rapporto ? "verificato" : "non_disponibile";
    useEffect(() => { callbackVerifica.current?.({ impiantoId: value?.impiantoId ?? "", verbaleId: value?.verbaleId ?? "", stato: esitoArchivio }); }, [value?.impiantoId, value?.verbaleId, esitoArchivio, aziendaId]);
    const elementoPresente = elementi.some(e => e.id === value?.elementoId && e.stato !== "da_demolire");
    if (!autorizzato)
        return <p className="text-xs text-muted-foreground">{aziendaId ? t("La consultazione degli impianti richiede il permesso Manutenzione.") : t("Scegli un'azienda per collegare l'installato ai suoi impianti.")}</p>;
    return <div className="space-y-3 rounded border p-3" aria-label={t("Collegamento all'impianto registrato")}>
    <label className="grid gap-1 text-sm" htmlFor={`${id}-ricerca`}>{t("Cerca impianto per codice, marca o matricola")}<input id={`${id}-ricerca`} className={classe} value={ricerca} onChange={e => setRicerca(e.target.value)} disabled={disabled}/></label>
    <label className="grid gap-1 text-sm" htmlFor={`${id}-impianto`}>{t("Impianto registrato nell'azienda")}<UniformSelect id={`${id}-impianto`} className={classe} disabled={disabled || impianti.isLoading} value={reale?.id ?? ""} onChange={e => {
            const scelto = scelte.find(i => i.id === e.target.value);
            if (scelto)
                onChange(associaImpiantoInstallato(base, scelto, aziendaId));
            else
                onChange({ ...base, impiantoId: undefined, verbaleId: undefined, verbale: "" });
        }}><option value="">{t("Nessun impianto collegato")}</option>{scelte.map(i => <option key={i.id} value={i.id}>{nomeImpiantoInstallato(i)}{i.attivo === false ? t(" · archiviato") : ""}</option>)}</UniformSelect></label>
    {impianti.isError && <p role="alert" className="text-xs text-destructive">{t("Non \u00E8 stato possibile leggere gli impianti. Il collegamento non \u00E8 verificato.")}</p>}
    {!impianti.isLoading && !impianti.isError && !scelte.length && <p className="text-xs text-muted-foreground">{t("Nessun impianto disponibile per questa ricerca e i tuoi permessi.")}</p>}
    {scelte.length >= 100 && <p className="text-xs text-muted-foreground">{t("Sono mostrati fino a 100 impianti: restringi la ricerca.")}</p>}
    {value?.impiantoId && !reale && !selezionato.isLoading && <p role="status" className="text-xs text-amber-900">{t("L'impianto salvato non \u00E8 disponibile nell'azienda corrente o non \u00E8 accessibile: riferimento da verificare.")}</p>}
    {reale && <p className="text-xs"><a href={linkImpiantoInstallato(reale.id)} target="_blank" rel="noopener noreferrer" className="underline">{t("Apri scheda impianto")}</a> · <a href={linkStoricoInstallato(reale.id)} target="_blank" rel="noopener noreferrer" className="underline">{t("Storico e rapportini")}</a><span className="block text-muted-foreground">{t("Impianto riscontrato nell'azienda corrente. Questo collegamento non certifica l'installazione.")}</span></p>}
    <label className="grid gap-1 text-sm" htmlFor={`${id}-elemento`}>{t("Elemento installato nella pianta")}<UniformSelect id={`${id}-elemento`} className={classe} value={elementoPresente ? value?.elementoId : ""} disabled={disabled} onChange={e => onChange({ ...base, elementoId: e.target.value, versioneModello: versioneModello ?? base.versioneModello })}><option value="">{t("Scegli elemento")}</option>{elementi.filter(e => e.stato !== "da_demolire").map(e => <option key={e.id} value={e.id}>{e.etichetta || e.tipo}</option>)}</UniformSelect></label>
    {value?.elementoId && !elementoPresente && <p className="text-xs text-amber-900">{t("L'elemento collegato non \u00E8 presente nello stato corrente della pianta.")}</p>}
    {versioneModello && <p className="text-xs text-muted-foreground">{t("Versione corrente: ")}{versioneModello}</p>}
    {reale && permessi.canViewTickets && <label className="grid gap-1 text-sm" htmlFor={`${id}-verbale`}>{t("Rapportino dell'impianto")}<UniformSelect id={`${id}-verbale`} className={classe} disabled={disabled || verbali.isLoading || verbali.isError} value={rapportini.some(v => v.id === value?.verbaleId) ? value?.verbaleId : ""} onChange={e => {
                const scelto = rapportini.find(v => v.id === e.target.value);
                onChange({ ...base, verbaleId: scelto?.id, verbale: scelto ? `Rapportino ${scelto.numero} · ${scelto.data_intervento}` : "" });
            }}><option value="">{t("Nessun rapportino associato")}</option>{rapportini.map(v => <option key={v.id} value={v.id}>{t("Rapportino ")}{v.numero} · {v.data_intervento}{v.firmato_tecnico_at ? t(" · firmato") : t(" · firma non registrata")}</option>)}</UniformSelect></label>}
    {rapporto && permessi.canViewTickets && <a className="block text-xs underline" href={`/azienda/assistenza/${encodeURIComponent(rapporto.ticket_id)}`} target="_blank" rel="noopener noreferrer">{t("Apri intervento del rapportino")}</a>}
    {verbali.isError && <p role="alert" className="text-xs text-destructive">{t("I rapportini non sono disponibili. Nessun verbale \u00E8 stato confermato.")}</p>}
    {value?.verbaleId && reale && !verbali.isLoading && !rapportini.some(v => v.id === value.verbaleId) && <p className="text-xs text-amber-900">{t("Il rapportino salvato non \u00E8 riscontrato tra quelli accessibili di questo impianto.")}</p>}
  </div>;
}
