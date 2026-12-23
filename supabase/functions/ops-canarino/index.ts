/**
 * ops-canarino — il rapporto mattutino sui segnali vitali della piattaforma.
 *
 * Il nome interno resta "canarino" (canary in the coal mine); quello che legge
 * il super-admin si chiama "Stato piattaforma".
 *
 * Esiste perche' qui i guasti muoiono in silenzio: il dunning non e' mai
 * partito per quattro mesi, la CI e' rimasta in 401 per giorni, un cron
 * rispondeva 500 mentre il registro diceva "succeeded". Nessuno di questi
 * ha mai avvisato nessuno.
 *
 * Ogni mattina: una chiamata a canarino_vitali() (tutta la logica sta nel
 * database) e UNA email al super-admin. Si invia SEMPRE, anche quando e'
 * tutto regolare: un canarino che tace solo quando va tutto bene e' un
 * canarino di cui non ti accorgi quando muore. L'oggetto dice subito se
 * c'e' da aprirla.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { oraDiRoma, rapportoClientiMarketing, ricordaPriorita } from "./clienti-marketing.ts";
import { statoPiattaforma } from "./stato.ts";
import { controllaCreditoAI, provaAvvisoCreditoAI } from "./creditoAI.ts";
import { controllaGuasti } from "./guasti.ts";
import { inviaConRipiego } from "../_shared/invioConRipiego.ts";
import { controllaBackupMancanti, provaAvvisoBackup } from "./backupMancanti.ts";
import { controllaAllegatiMancanti, provaAvvisoAllegati } from "./allegatiMancanti.ts";
import { controllaQuadratura, type EsitoQuadratura, provaAvvisoQuadratura } from "./quadratura.ts";
import { appuntamentiDiOggi, giornoLungo } from "./appuntamenti.ts";
import { type CorpoAvviso, spedisciAvvisoDatabase } from "./avvisoDatabase.ts";
import { sendViaProvider } from "../_shared/emailProvider.ts";
import { componiMattino, rigaSegnale } from "../_shared/mattino.ts";
import { componiRiepilogo } from "../_shared/outreachRiepilogo.ts";
import { raccogliRiepilogoOutreach } from "../_shared/outreachRiepilogoDati.ts";
import { logRun } from "../_shared/outreachAlert.ts";

// Risposta rapida ai cron (25/09/2026): l'email unica del mattino legge tre
// aree insieme e può superare i pochi secondi; pg_net non deve restare fermo.
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

serveConMetricheRapida("ops-canarino", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  const corsH = getCorsHeaders(req);

  const cronSecret = Deno.env.get("INTERNAL_CRON_SECRET");
  if (!cronSecret || req.headers.get("x-cron-secret") !== cronSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsH });
  }

  // Destinatari: i super-admin della piattaforma.
  const destinatariSuperAdmin = async (): Promise<string[]> => {
    const { data: admins } = await supabase
      .from("user_roles").select("user_id").eq("role", "super_admin").limit(5);
    const { data: profiles } = await supabase
      .from("profiles").select("email").in("id", (admins ?? []).map((a: { user_id: string }) => a.user_id));
    return (profiles ?? []).map((p: { email: string | null }) => p.email).filter(Boolean) as string[];
  };

  // Ai super admin si aggiungono gli indirizzi scritti in platform_settings
  // (chiave clienti_marketing_rapporto_destinatari: lista JSON o testo con
  // virgole): il titolare lo vuole sulla sua casella personale.
  const destinatariRapporto = async (): Promise<string[]> => {
    const { data: impostazione } = await supabase
      .from("platform_settings").select("value").eq("key", "clienti_marketing_rapporto_destinatari").maybeSingle();
    const grezzo = impostazione?.value;
    const extra: string[] = Array.isArray(grezzo)
      ? grezzo.map(String)
      : typeof grezzo === "string"
        ? grezzo.split(/[,;\s]+/)
        : Array.isArray((grezzo as { emails?: unknown })?.emails)
          ? ((grezzo as { emails: unknown[] }).emails).map(String)
          : [];
    return [...new Set([...(await destinatariSuperAdmin()), ...extra.map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@"))])];
  };

  // Stessa funzione, secondo rapporto: alle 08:00 il cron clienti-marketing-mattino
  // chiede il riepilogo dei clienti seguiti nel marketing (lead di ieri, fermi,
  // spesa, CPL, cose da fare). Una funzione in più non si può pubblicare (tetto
  // delle edge function), e il canarino ha già destinatari e mittente.
  let modo = "";
  let oraRoma: number | null = null;
  // Anteprima: il rapporto vero, restituito invece che spedito, senza
  // ricordare le priorità. Serve a vederlo prima di cambiarne la forma.
  let anteprima = false;
  // Prova: l'email vera, con «[Prova]» nell'oggetto, senza ricordare le
  // priorità né segnare il giro (regola del founder: prima di attivare un
  // invio automatico, un test vero).
  let prova = false;
  let avviso: CorpoAvviso = {};
  try {
    const corpo = await req.json();
    avviso = corpo ?? {};
    modo = String(corpo?.modo ?? "");
    oraRoma = corpo?.ora_roma == null ? null : Number(corpo.ora_roma);
    anteprima = corpo?.anteprima === true;
    prova = corpo?.prova === true;
  } catch {
    // corpo vuoto: rapporto di piattaforma
  }
  // Gli avvisi scritti dal database («Edilizia in Cloud non risponde», guasti delle
  // integrazioni). Primo della fila, e senza letture: vedi avvisoDatabase.ts.
  if (modo === "avviso") {
    const { stato, esito } = await spedisciAvvisoDatabase(avviso, Deno.env.get("EMAIL_MARKETING_API_KEY") ?? "", sendViaProvider);
    if (!esito.ok) console.error("[ops-canarino avviso]", esito.error);
    return new Response(JSON.stringify(esito), { status: stato, headers: corsH });
  }

  // Il credito AI (05/10/2026): ogni 5 minuti, e a ogni primo errore di credito
  // che una funzione vede. Sonda a OpenRouter, saldo, apertura e chiusura degli
  // allarmi, email con il MOTIVO. Il perché e le regole stanno in creditoAI.ts.
  // `anteprima` restituisce gli avvisi senza spedire né prendere in carico;
  // `prova` spedisce una sola email «[Prova]» con dati di esempio.
  if (modo === "credito-ai") {
    try {
      if (prova) {
        const p = await provaAvvisoCreditoAI(supabase);
        return new Response(JSON.stringify({ ok: p.inviata, prova: true, oggetto: p.oggetto }), { headers: corsH });
      }
      const esito = await controllaCreditoAI(supabase, { anteprima });
      return new Response(JSON.stringify({ ok: true, ...esito }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino credito-ai]", err);
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), { status: 500, headers: corsH });
    }
  }

  // Email ferme e funzioni ferme (22/12/2026): ogni 15 minuti. Il piano Elastic
  // scaduto per un mese non l'ha detto nessuno, perché il rapporto partiva da lì.
  // Le regole stanno in guastiRegole.ts. `anteprima` non registra e non spedisce.
  if (modo === "guasti") {
    try {
      // `prova` non esiste per questo modo: non deve diventare un giro vero.
      const esito = await controllaGuasti(supabase, { anteprima: anteprima || prova, riservaDestinatari: destinatariRapporto });
      return new Response(JSON.stringify({ ok: true, ...esito }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino guasti]", err);
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), { status: 500, headers: corsH });
    }
  }

  // I backup mancanti (23/11/2026): una volta al giorno, dopo il giro notturno.
  // Quattordici aziende sono state senza copia per quindici giorni mentre il
  // rapporto del mattino lo diceva ogni mattina, in una riga fra i segnali
  // vitali. Qui l'avviso è dedicato e si ripete finché non è risolto: il perché
  // e le regole stanno in backupMancanti.ts.
  if (modo === "backup") {
    try {
      if (prova) {
        const p = await provaAvvisoBackup(supabase);
        return new Response(JSON.stringify({ ok: p.inviata, prova: true, oggetto: p.oggetto }), { headers: corsH });
      }
      const esito = await controllaBackupMancanti(supabase, { anteprima });
      return new Response(JSON.stringify({ ok: true, ...esito }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino backup]", err);
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), { status: 500, headers: corsH });
    }
  }

  // I documenti partiti senza allegato (30/11/2026): l'email della fattura è andata ai
  // clienti senza il PDF per mesi e l'abbiamo saputo da loro, non dal sistema. Un test
  // protegge il codice; questo guarda quello che è davvero uscito. Il perché e le regole
  // stanno in allegatiMancanti.ts.
  if (modo === "allegati") {
    try {
      if (prova) {
        const p = await provaAvvisoAllegati(supabase);
        return new Response(JSON.stringify({ ok: p.inviata, prova: true, oggetto: p.oggetto }), { headers: corsH });
      }
      const esito = await controllaAllegatiMancanti(supabase, { anteprima });
      return new Response(JSON.stringify({ ok: true, ...esito }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino allegati]", err);
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), { status: 500, headers: corsH });
    }
  }

  // La quadratura dello scadenzario (30/11/2026): le Ri.Ba. che risultano a noi
  // contro le distinte che la banca ha davvero addebitato. Su Impresa Vulcano la
  // differenza era di 24.671 € dal 31 agosto e l'ha scoperta il titolare da
  // solo, a fine novembre, guardando l'estratto conto. Un'azienda per riga, con
  // la cifra; soglia tarabile e spegnibile per azienda, e un avviso quando una
  // distinta nuova non quadra. Il perché e le regole stanno in quadratura.ts.
  if (modo === "quadratura") {
    try {
      if (prova) {
        const p = await provaAvvisoQuadratura(supabase);
        return new Response(JSON.stringify({ ok: p.inviata, prova: true, oggetto: p.oggetto }), { headers: corsH });
      }
      const esito = await controllaQuadratura(supabase, { anteprima });
      return new Response(JSON.stringify({ ok: true, ...esito }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino quadratura]", err);
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), { status: 500, headers: corsH });
    }
  }

  // L'email unica del mattino (25/09/2026): rapporto marketing, outreach di
  // ieri e stato piattaforma in una sola email alle 06:00, con in cima cosa
  // fare oggi. Le tre aree si leggono insieme; una che non risponde lascia il
  // motivo al suo posto e l'email parte lo stesso.
  if (modo === "mattino") {
    if (!anteprima && !prova && oraRoma != null && oraDiRoma() !== oraRoma) {
      return new Response(JSON.stringify({ ok: true, saltato: true, motivo: `ora di Roma ${oraDiRoma()}, atteso ${oraRoma}` }), { headers: corsH });
    }
    const avvio = new Date();
    const base = Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com";
    const urlMarketing = `${base}/admin/marketing/clienti-servizio?vista=marketing`;
    const urlOutreach = `${base}/admin/marketing?tab=posta`;
    const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e));
    try {
      const [mk, out, st, app] = await Promise.allSettled([
        rapportoClientiMarketing(supabase, urlMarketing),
        raccogliRiepilogoOutreach(supabase, avvio),
        statoPiattaforma(supabase, { anteprima }),
        appuntamentiDiOggi(supabase, avvio),
      ]);
      const mkOk = mk.status === "fulfilled" ? mk.value : null;
      const outOk = out.status === "fulfilled" ? out.value : null;
      const stOk = st.status === "fulfilled" ? st.value : null;
      const daSistemare = [
        ...(outOk?.dati.urgenze ?? []),
        ...(stOk ? stOk.problemi.map((p) => rigaSegnale(p.titolo, p.items.length)) : [`Stato piattaforma non leggibile: ${motivo((st as PromiseRejectedResult).reason)}`]),
      ];
      const { subject, html } = componiMattino({
        giorno: giornoLungo(avvio),
        chiamate: outOk?.dati.daChiamare ?? [],
        appuntamenti: app.status === "fulfilled" ? app.value : [],
        erroreAppuntamenti: app.status === "rejected" ? motivo(app.reason) : null,
        priorita: (mkOk?.priorita ?? []).map((p) => ({
          cliente_nome: p.cliente_nome, titolo: p.titolo, azione: p.azione, responsabile: p.responsabile, scadenza: p.scadenza,
        })),
        daSistemare,
        marketing: mkOk ? { html: mkOk.corpo } : { html: null, errore: motivo((mk as PromiseRejectedResult).reason) },
        outreachRighe: outOk ? componiRiepilogo(outOk.dati).righe : null,
        outreachChiHaRisposto: outOk?.dati.chiHaRisposto ?? [],
        outreachErrore: outOk ? null : motivo((out as PromiseRejectedResult).reason),
        piattaforma: stOk
          ? { html: stOk.corpoHtml + stOk.piedeHtml }
          : { html: null, errore: motivo((st as PromiseRejectedResult).reason) },
        urlMarketing,
        urlOutreach,
        prova,
      });
      if (anteprima) {
        return new Response(JSON.stringify({ ok: true, anteprima: true, subject, html }), { headers: corsH });
      }

      const destinatari = await destinatariRapporto();
      if (!destinatari.length) {
        return new Response(JSON.stringify({ ok: false, reason: "nessun super_admin con email" }), { headers: corsH });
      }
      // Se il provider del marketing non spedisce, il rapporto esce dall'altro
      // (22/12/2026: trenta mattine perse col piano Elastic scaduto).
      const sendResult = await inviaConRipiego({
        to: destinatari,
        subject,
        html,
        templateName: prova ? "mattino_prova" : "mattino",
        adminClient: supabase,
        // 08/11/2026, deciso dal founder: le email del mattino partono dal provider del
        // marketing (Elastic Email, mittente sul dominio marketing), non da Resend.
        // Restano email di servizio: regole di soppressione e conteggi del transazionale.
        viaMarketingProvider: true,
        metadata: {
          chiamate: outOk?.dati.daChiamare?.length ?? null,
          appuntamenti: app.status === "fulfilled" ? app.value.length : null,
          priorita: mkOk?.priorita.length ?? null,
          da_sistemare: daSistemare.length,
          aree_mancanti: [mkOk ? "" : "marketing", outOk ? "" : "outreach", stOk ? "" : "piattaforma"].filter(Boolean),
        },
      });
      if (!sendResult.ok) {
        throw new Error(String((sendResult.body as { error?: unknown })?.error ?? `status ${sendResult.status}`));
      }
      // Dopo l'invio vero, come facevano le due email di prima: le priorità
      // mostrate (domani il rapporto dice com'è andata) e il giro
      // dell'outreach nel suo registro. La prova non lascia tracce.
      if (!prova) {
        if (mkOk) {
          try {
            await ricordaPriorita(supabase, mkOk.giorno, mkOk.priorita);
          } catch (e) {
            console.error("[ops-canarino mattino] priorità non salvate:", e);
          }
        }
        if (outOk) {
          await logRun(supabase, "outreach-riepilogo", avvio, {
            giorno: outOk.etichetta, da: outOk.da, a: outOk.a, via: "email del mattino",
            risposte: outOk.risposte, da_chiamare: outOk.dati.daChiamare?.length ?? 0,
          });
        }
      }
      // La quadratura dello scadenzario, dopo l'email del mattino (30/11/2026).
      // Non ha un cron suo: i movimenti bancari arrivano col giro di notte, e
      // alle 06:00 sono freschi. Il controllo decide da sé se c'è da spedire —
      // primo allarme, distinta nuova che non quadra, o promemoria dovuto — e
      // non manda niente quando le distinte fuori soglia sono le stesse di ieri.
      // Qui si avvisa comunque anche nel rapporto (sezione «Scadenzario che non
      // torna con la banca»): questa è l'email col MOTIVO e la cifra.
      let quadratura: EsitoQuadratura | { errore: string } | null = null;
      if (!prova) {
        try {
          quadratura = await controllaQuadratura(supabase);
        } catch (e) {
          quadratura = { errore: motivo(e) };
          console.error("[ops-canarino mattino] quadratura:", e);
        }
      }
      return new Response(JSON.stringify({ ok: true, subject, destinatari: destinatari.length, prova, da_sistemare: daSistemare.length, quadratura, ripiego: sendResult.ripiego, stesso_provider: sendResult.stessoProvider }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino mattino]", err);
      return new Response(JSON.stringify({ ok: false, error: motivo(err) }), { status: 500, headers: corsH });
    }
  }

  if (modo === "clienti-marketing") {
    // Due cron in UTC (04:00 e 05:00) coprono ora legale e solare: parte solo
    // quello che cade davvero all'ora di Roma chiesta (06:00).
    if (anteprima) {
      try {
        const urlAnteprima = `${Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com"}/admin/marketing/clienti-servizio?vista=marketing`;
        const r = await rapportoClientiMarketing(supabase, urlAnteprima);
        return new Response(JSON.stringify({ ok: true, anteprima: true, subject: r.subject, html: r.html, priorita: r.priorita }), { headers: corsH });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), { status: 500, headers: corsH });
      }
    }
    if (oraRoma != null && oraDiRoma() !== oraRoma) {
      return new Response(JSON.stringify({ ok: true, saltato: true, motivo: `ora di Roma ${oraDiRoma()}, atteso ${oraRoma}` }), { headers: corsH });
    }
    try {
      const destinatari = await destinatariRapporto();
      if (!destinatari.length) {
        return new Response(JSON.stringify({ ok: false, reason: "nessun super_admin con email" }), { headers: corsH });
      }
      const urlConsole = `${Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com"}/admin/marketing/clienti-servizio?vista=marketing`;
      const r = await rapportoClientiMarketing(supabase, urlConsole);
      const sendResult = await sendEmailUnified({
        companyId: null,
        stream: "transactional",
        to: destinatari,
        subject: r.subject,
        html: r.html,
        templateName: "clienti_marketing_mattino",
        skipCredits: true,
        adminClient: supabase,
        viaMarketingProvider: true, // come l'email del mattino (08/11/2026)
        metadata: { cose: r.cose, clienti: r.clienti },
      });
      if (!sendResult.ok) {
        throw new Error(String((sendResult.body as { error?: unknown })?.error ?? `status ${sendResult.status}`));
      }
      // Le priorità di stamattina, per dire domani com'è andata. Se non si
      // riesce l'email è comunque partita: domani manca solo quella riga.
      let prioritaRicordate = true;
      try {
        await ricordaPriorita(supabase, r.giorno, r.priorita);
      } catch (e) {
        prioritaRicordate = false;
        console.error("[ops-canarino clienti-marketing] priorità non salvate:", e);
      }
      return new Response(JSON.stringify({ ok: true, cose: r.cose, clienti: r.clienti, destinatari: destinatari.length, priorita_ricordate: prioritaRicordate }), { headers: corsH });
    } catch (err) {
      console.error("[ops-canarino clienti-marketing]", err);
      return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), { status: 500, headers: corsH });
    }
  }

  // Un modo che non esiste NON deve ricadere nel rapporto di piattaforma: un
  // cron con il nome sbagliato (o una versione della funzione che non conosce
  // ancora il modo nuovo) spedirebbe il rapporto completo a ogni chiamata, una
  // ogni cinque minuti. Il rapporto «vecchio» si chiede con il corpo vuoto.
  if (modo !== "") {
    return new Response(JSON.stringify({ ok: false, error: `modo sconosciuto: ${modo}` }), { status: 400, headers: corsH });
  }

  try {
    const stato = await statoPiattaforma(supabase);

    const destinatari = await destinatariSuperAdmin();
    if (!destinatari.length) {
      return new Response(JSON.stringify({ ok: false, reason: "nessun super_admin con email" }), { headers: corsH });
    }
    const { subject, totale } = stato;

    const html = `<div style="max-width:640px;margin:0 auto;padding:24px;">
      <h2 style="font-family:sans-serif;font-size:18px;color:#111827;">${subject}</h2>
      ${stato.corpoHtml}
      ${stato.piedeHtml}
      <p style="font-family:sans-serif;font-size:11px;color:#9ca3af;margin-top:24px;">
        Rapporto generato alle ${stato.generatoAlle} — ogni mattina alle 06:02, ora di Roma.
        Arriva anche quando e' tutto regolare: se smette di arrivare, il problema e' il controllo stesso.
      </p>
    </div>`;

    const sendResult = await sendEmailUnified({
      companyId: null,
      stream: "transactional",
      to: destinatari,
      subject,
      html,
      templateName: "ops_canarino_daily",
      skipCredits: true,
      adminClient: supabase,
      metadata: { totale_segnali: totale },
    });
    if (!sendResult.ok) {
      throw new Error(String((sendResult.body as { error?: unknown })?.error ?? `status ${sendResult.status}`));
    }

    return new Response(JSON.stringify({ ok: true, segnali: totale, destinatari: destinatari.length }), { headers: corsH });
  } catch (err) {
    console.error("[ops-canarino]", err);
    return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), { status: 500, headers: corsH });
  }
});
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).
