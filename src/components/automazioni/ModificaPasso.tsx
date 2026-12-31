import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Dati = Record<string, unknown>;
const unita = { minuto:"minuti", minuti:"minuti", ora:"ore", ore:"ore", giorno:"giorni", giorni:"giorni", settimana:"settimane", settimane:"settimane" } as const;
const minuti = { minuti:1, ore:60, giorni:1440, settimane:10080 };

// Solo comandi completi. Una seconda istruzione o un passo incompatibile
// annullano l'intera proposta, senza inviare dati del flusso a servizi esterni.
export function modificaPasso(tipo: string, dati: Dati, testo: string) {
  const frase = testo.trim().toLowerCase().replace(/\s+/g," ").replace(/\.$/,"");
  const priorita = /^priorità (alta|media|bassa)$/.exec(frase);
  if (tipo === "crea_task" && priorita && dati.task_priority == null)
    return { prima: String(dati.priorita ?? "—"), dopo: priorita[1], patch: { priorita: priorita[1] } };
  const parti = /^(attendi|aspetta|scadenza fra|scadenza tra|verifica dopo) (\d{1,6}) (minut[oi]|or[ae]|giorn[oi]|settiman[ae])$/.exec(frase);
  if (!parti) return;
  const [, verbo, cifra, nome] = parti;
  const numero = Number(cifra);
  const misura = unita[nome as keyof typeof unita];
  if (numero * minuti[misura] > 525600) return;
  const dopo = numero + " " + nome;
  if (tipo === "attendi" && (verbo === "attendi" || verbo === "aspetta") && numero && dati.delay_tipo === "attendi")
    return { prima: [dati.delay_durata,dati.delay_unita].join(" ").trim() || "—", dopo, patch: {delay_durata:numero, delay_unita:misura} };
  if (misura !== "giorni") return;
  if (tipo === "crea_task" && verbo.startsWith("scadenza") && dati.task_due_days == null)
    return { prima: String(dati.scadenza_giorni ?? "—"), dopo, patch: {scadenza_giorni:numero} };
  if (tipo === "preventivo_senza_risposta" && verbo === "verifica dopo" && numero >= 1 && numero <= 60)
    return { prima: String(dati.giorni_senza_risposta ?? "—"), dopo, patch: {giorni_senza_risposta:numero} };
}

export function ModificaPasso({tipo,dati,applica}: {tipo:string; dati:Dati; applica:(patch:Dati)=>void}) {
  const t = useT();
  const [testo,scrivi] = useState("");
  const esempio = tipo === "crea_task" ? "Scadenza tra 3 giorni / Priorità alta" :
    tipo === "preventivo_senza_risposta" ? "Verifica dopo 5 giorni" :
    tipo === "attendi" && dati.delay_tipo === "attendi" ? "Attendi 2 ore" : null;
  if (!esempio) return null;
  const modifica = modificaPasso(tipo,dati,testo);
  return <details className="space-y-2 text-sm">
    <summary className="cursor-pointer">{t("Modifica con una frase")}</summary>
    <p>{t(esempio)}</p>
    <Input value={testo} aria-label={t("Descrivi la modifica")} maxLength={100} onChange={e=>scrivi(e.target.value)} />
    {modifica ? <div className="flex flex-wrap items-center justify-between gap-2">
      <span>{modifica.prima} → {modifica.dopo}</span>
      <Button type="button" size="sm" onClick={()=>{applica(modifica.patch); scrivi("");}}>{t("Applica al passo")}</Button>
    </div> : testo.trim() && <p>{t("Usa una sola istruzione come nell’esempio, con una durata valida.")}</p>}
  </details>;
}
