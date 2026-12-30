import { useEffect, useRef, useState } from "react";
import { Monitor, MonitorUp, ShieldCheck } from "lucide-react";
import type { SupportThread } from "@/integrations/supabase/appDatabase";

type Props = {
  ticket: SupportThread;
  operatore: boolean;
  utente: string;
  verifica: () => Promise<boolean>;
};

export function AssistenzaDesktop(props: Props) {
  const { ticket, operatore, utente } = props;
  return <SessioneDesktop key={[ticket.id, ticket.owner_id, ticket.status, operatore, utente].join("/")} {...props} />;
}

function SessioneDesktop({ ticket, operatore, utente, verifica }: Props) {
  const pannello = useRef<HTMLDialogElement>(null);
  const [confermo, conferma] = useState(false);
  const [stato, cambia] = useState<"scelta" | "verifica" | "pronto" | "negato" | "aperto">("scelta");
  const verificaId = useRef(0);
  const scadenza = useRef(0);
  const valido = !!utente && !!ticket.owner_id && !["resolved", "closed"].includes(ticket.status) &&
    (operatore ? ticket.owner_id === utente : ticket.owner_id !== utente);
  useEffect(() => {
    if (stato !== "pronto") return;
    const scaduta = () => { scadenza.current = 0; cambia("negato"); conferma(false); };
    const timer = setTimeout(scaduta, 60000);
    return () => clearTimeout(timer);
  }, [stato]);
  useEffect(() => {
    const revoca = () => {
      if (!document.hidden || !pannello.current?.open) return;
      verificaId.current++;
      scadenza.current = 0;
      conferma(false);
      cambia(s => s === "aperto" ? s : "negato");
    };
    document.addEventListener("visibilitychange", revoca);
    return () => document.removeEventListener("visibilitychange", revoca);
  }, []);
  if (!valido) return null;

  function reset() {
    scadenza.current = 0;
    verificaId.current++;
    conferma(false);
    cambia("scelta");
  }
  async function controlla() {
    const id = ++verificaId.current;
    cambia("verifica");
    let ok = false;
    try { ok = await verifica(); } catch { /* Il pulsante rimane bloccato. */ }
    if (id !== verificaId.current || !pannello.current?.open) return;
    scadenza.current = Date.now() + 60000;
    cambia(ok && !document.hidden ? "pronto" : "negato");
  }
  return <>
    <button data-silvio-assistenza="" type="button" className="inline-flex min-h-11 items-center gap-1 rounded-md border px-2 font-medium"
      onClick={() => { reset(); pannello.current?.showModal(); }}>
      <Monitor size={16} aria-hidden /> Assistenza schermo
    </button>
    <dialog ref={pannello} onClose={reset} aria-labelledby="titolo-desktop"
      className="m-auto max-h-[88dvh] w-[min(94vw,30rem)] overflow-y-auto rounded-2xl border bg-background p-5 text-left text-sm text-foreground shadow-xl backdrop:bg-black/50">
      <p className="mb-1 text-xs text-muted-foreground">Richiesta #{ticket.id.slice(0,8)} · Operatore #{ticket.owner_id?.slice(0,8)}</p>
      <h2 id="titolo-desktop" className="mb-2 text-lg font-semibold">Assistenza sul computer</h2>
      <p className="mb-4 break-words">{ticket.subject}</p>
      <section className="rounded-xl border p-3">
        <h3 className="flex items-center gap-2 font-semibold"><MonitorUp size={17} /> Mostrare una scheda</h3>
        <p className="mt-1">{operatore ? "Crea una riunione e condividi il link nella richiesta. Chiedi di mostrare solo la scheda interessata." : "Apri il link Meet concordato nella richiesta e presenta solo la scheda del gestionale. Mouse e tastiera restano a te."}</p>
        {operatore && <a className="inline-flex min-h-11 items-center underline" href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">Apri Meet</a>}
      </section>
      <section className="mt-3 space-y-3 rounded-xl border p-3">
        <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck size={17} /> Controllo completo tramite Google</h3>
        <p>Chrome Remote Desktop consente all’operatore di usare mouse e tastiera e di accedere anche a file, posta e altre applicazioni.</p>
        <p>{operatore
          ? "Concorda la finalità per telefono. Comunica il tuo indirizzo Google al cliente, poi inserisci il codice monouso in «Fornisci assistenza». Non chiedere password o accesso permanente."
          : "Chiudi i dati riservati. In «Ricevi assistenza» segui le istruzioni per generare il codice monouso. Comunicalo solo a voce al tecnico verificato. Controlla la sua email prima di premere «Condividi»."}</p>
        <p className="rounded-lg bg-muted p-2 font-medium">Non scrivere il codice in chat. Per terminare usa «Interrompi condivisione» in Chrome Remote Desktop. Chiudere questo pannello non interrompe la sessione esterna.</p>
        {stato === "aperto" ? <p role="status">Pagina esterna aperta. Verifica lì se la sessione è attiva o terminata.</p> : <>
          <label className="flex min-h-11 items-start gap-2">
            <input type="checkbox" className="mt-1 size-4 shrink-0" checked={confermo}
              onChange={event => { reset(); conferma(event.target.checked); }} />
            {operatore ? "Ho concordato con il cliente l’intervento per questa richiesta." : "Ho verificato il tecnico e voglio preparare un intervento con controllo completo."}
          </label>
          {stato === "negato" && <p role="alert">Verifica scaduta o richiesta cambiata. Controlla la presa in carico e riprova.</p>}
          {stato === "pronto" && confermo ?
            <a className="inline-flex min-h-11 items-center rounded-md bg-primary px-3 text-primary-foreground"
              href="https://remotedesktop.google.com/support" target="_blank" rel="noopener noreferrer"
              onClick={event => {
                if (Date.now() >= scadenza.current) { event.preventDefault(); cambia("negato"); return; }
                cambia("aperto");
              }}>Apri Chrome Remote Desktop</a>
            : <button type="button" disabled={!confermo || stato === "verifica"}
                className="min-h-11 rounded-md bg-primary px-3 text-primary-foreground disabled:opacity-50"
                onClick={() => void controlla()}>{stato === "verifica" ? "Verifica in corso…" : "Verifica richiesta"}</button>}
        </>}
      </section>
      <button type="button" className="mt-3 min-h-11 w-full rounded-md border" onClick={() => pannello.current?.close()}>Chiudi pannello</button>
    </dialog>
  </>;
}
