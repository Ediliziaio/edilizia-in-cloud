import { clienteUtente } from "./aziendaTools.ts";
import { type KeyCtx, type ToolDef, ToolError } from "./lib.ts";
import { firmaAcq, idAcq, revAcq, schemaAcq } from "./acquisti.ts";

const giornoTurno = {
  type: "string",
  format: "date",
  pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$",
};
const oraTurno = { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" };
const profiliTurno = { type: "array", items: idAcq, maxItems: 50 };
type TurnoCantiere = {
  id: string;
  tipo: string;
  orderId: string;
  titolo: string;
  persone: string[];
  capoId?: string | null;
  inizio: string | null;
  fine: string | null;
  momento?: string | null;
  servono?: number | null;
  mezzi?: string[];
  esterni?: string[];
};
type GiornoPiano = {
  giorno: string;
  interventi: TurnoCantiere[];
  parziale: boolean;
};
type VerificaPiano = { tipo: string; personaId?: string };
async function programmaTurno(
  ctx: KeyCtx,
  a: Record<string, unknown>,
  pubblica: boolean,
  scrivi: boolean,
  prepara?: (g: GiornoPiano, problemi: VerificaPiano[]) => void,
) {
  const db = clienteUtente(ctx),
    cid = ctx.company_id!,
    giorno = String(a.giorno);
  const stop = () =>
    new ToolError(
      "Rileggi la giornata. Verifica gli accessi, la versione e la disponibilità degli interventi.",
    );
  const rpc = (nome: string, dati: Record<string, unknown>) =>
    db.rpc(nome, { p_company_id: cid, ...dati }).setHeader(
      "x-azienda-scheda",
      cid,
    );
  if (
    !Number.isFinite(Date.parse(giorno)) ||
    new Date(giorno).toISOString().slice(0, 10) !== giorno ||
    giorno <
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(
        new Date(),
      )
  ) throw new ToolError("Scegli una giornata valida da oggi in avanti.");
  let lettura = await rpc(
    pubblica ? "programmazione_lettura_operativa" : "programmazione_leggi",
    { p_giorno: giorno },
  );
  // Lo stesso ripiego della pagina per le aziende con ambito commerciale ristretto.
  if (
    !pubblica && lettura.error?.code === "42501" &&
    lettura.error.message ===
      "permission denied for table programmazione_giornate"
  ) {
    lettura = await rpc("programmazione_lettura_operativa", {
      p_giorno: giorno,
    });
    if (lettura.data?.letturaVerificata !== true) throw stop();
  }
  const g = lettura.data;
  if (
    lettura.error || !Number.isSafeInteger(g?.versione) ||
    !Array.isArray(g.interventi) || g.stato !== "bozza" ||
    g.completa !== true || g.pubblicata_at || g.interventi.length > 100 ||
    (pubblica &&
      (!g.esiste || !g.interventi.length || g.letturaVerificata !== true))
  ) {
    throw new ToolError(
      "Serve una giornata in bozza, completa e non ancora pubblicata. Per pubblicare deve essere attiva la programmazione operativa.",
    );
  }
  const prima: TurnoCantiere[] = g.interventi;
  if (
    prima.some((t) =>
      t.tipo !== "commessa" || !t.orderId || !t.id || !Array.isArray(t.persone)
    )
  ) {
    throw new ToolError(
      "Giornata con interventi misti. Verifica la programmazione nel gestionale.",
    );
  }
  const interventi = [...prima];
  let precedente: TurnoCantiere | undefined, turno: TurnoCantiere | undefined;
  if (!pubblica) {
    const inizio = String(a.inizio), fine = String(a.fine);
    if (inizio >= fine) {
      throw new ToolError(
        "La fine deve seguire l’inizio nella stessa giornata.",
      );
    }
    const aggiungi = (a.aggiungi ?? []) as string[],
      togli = (a.togli ?? []) as string[];
    if (
      new Set([...aggiungi, ...togli]).size !== aggiungi.length + togli.length
    ) throw new ToolError("Indica ciascuna persona una sola volta.");
    if (a.intervento_id) {
      precedente = prima.find((t) => t.id === a.intervento_id);
      if (!precedente || precedente.orderId !== a.commessa_id) throw stop();
    } else if (prima.some((t) => t.orderId === a.commessa_id)) {
      throw new ToolError(
        "Per questa commessa esiste già un intervento. Sceglilo dal calendario di squadra.",
      );
    }
    const ordine = await db.from("orders").select("id,order_code").eq(
      "company_id",
      cid,
    ).eq("id", a.commessa_id).is("deleted_at", null).maybeSingle();
    if (ordine.error || !ordine.data) throw stop();
    const attuali = precedente?.persone ?? [];
    if (
      aggiungi.some((p) => attuali.includes(p)) ||
      togli.some((p) => !attuali.includes(p))
    ) throw stop();
    const persone = [...attuali.filter((p) => !togli.includes(p)), ...aggiungi];
    const capoId = (a.capo_id ?? precedente?.capoId ?? null) as string | null;
    if (!persone.length || (capoId && !persone.includes(capoId))) {
      throw new ToolError(
        "Assegna almeno una persona e scegli un responsabile tra gli addetti del turno.",
      );
    }
    // ID stabile anche dopo una seconda lettura della stessa proposta.
    const k = await firmaAcq(ctx, [giorno, a.commessa_id, g.versione]);
    const id = [
      k.slice(0, 8),
      k.slice(8, 12),
      "4" + k.slice(13, 16),
      "a" + k.slice(17, 20),
      k.slice(20, 32),
    ].join("-");
    const base = precedente ??
      {
        id,
        tipo: "commessa",
        orderId: ordine.data.id,
        titolo: ordine.data.order_code || "Cantiere",
        codice: ordine.data.order_code,
        mezzi: [],
        esterni: [],
        richiede: [],
      };
    turno = { ...base, inizio, fine, momento: null, persone, capoId };
    if (precedente) interventi[prima.indexOf(precedente)] = turno;
    else interventi.push(turno);
  }
  const ids = [...new Set([...interventi, ...prima].flatMap((t) => t.persone))]
    .sort();
  if (!ids.length || ids.length > 200) throw stop();
  const profili = await db.from("hr_profili").select("id,nome,cognome").eq(
    "company_id",
    cid,
  ).eq("attivo", true).in("id", ids);
  if (profili.error || !profili.data) throw stop();
  const nomi = new Map(
    profili.data.map(
      (p) => [p.id, [p.nome, p.cognome].filter(Boolean).join(" ")],
    ),
  );
  if (ids.some((id) => !nomi.get(id))) {
    throw new ToolError(
      "La squadra contiene profili non disponibili. Verifica i nominativi nel gestionale.",
    );
  }
  const giornate = [{ giorno, interventi, parziale: false }];
  const controllo = await rpc("programmazione_verifica_giorni", {
    p_giornate: giornate,
  });
  const v = controllo.data;
  if (
    controllo.error || v?.versioni?.[giorno] !== g.versione ||
    !Array.isArray(v.problemi)
  ) throw stop();
  const problemi: string[] = v.problemi.map((p: { tipo: string }) => p.tipo);
  for (const [index, t] of interventi.entries()) {
    if (!t.persone.length || Number(t.servono ?? 0) > t.persone.length) {
      problemi.push("squadra_incompleta");
    }
    for (const u of interventi.slice(index + 1)) {
      if (
        t.inizio && t.fine && u.inizio && u.fine &&
        (t.fine <= u.inizio || u.fine <= t.inizio)
      ) continue;
      if (t.persone.some((id) => u.persone.includes(id))) {
        problemi.push("sovrapposizione");
      }
      if (
        t.mezzi?.some((m) => u.mezzi?.includes(m)) ||
        t.esterni?.some((e) => u.esterni?.includes(e))
      ) problemi.push("mezzo_o_squadra_esterna_sovrapposti");
    }
  }
  const riepilogo = (t: TurnoCantiere) => ({
    intervento_id: t.id,
    commessa_id: t.orderId,
    titolo: t.titolo,
    inizio: t.inizio,
    fine: t.fine,
    addetti: t.persone.map((id) => ({
      profilo_id: id,
      nome: nomi.get(id),
      responsabile: id === t.capoId,
    })),
    mezzi: t.mezzi?.length ?? 0,
    esterni: t.esterni?.length ?? 0,
  });
  const info = {
    giorno,
    versione: g.versione,
    problemi: [...new Set(problemi)],
    confermabile: !problemi.length,
    ...(pubblica
      ? {
        interventi: interventi.map(riepilogo),
        avviso:
          "Pubblica l’intera giornata. Il gestionale può abilitare accessi ai cantieri e inviare avvisi agli addetti sui canali configurati.",
      }
      : {
        prima: precedente ? riepilogo(precedente) : null,
        dopo: riepilogo(turno!),
        altri_interventi: interventi.length - 1,
      }),
  };
  const revisione = await firmaAcq(ctx, [pubblica, info, prima, interventi]);
  prepara?.(giornate[0], v.problemi);
  if (!scrivi) return { ...info, revisione };
  if (!ctx.requestId || a.revisione !== revisione || problemi.length) {
    throw stop();
  }
  if (pubblica) {
    if (a.autorizza_avvisi !== true) {
      throw new ToolError(
        "Richiedi conferma per pubblicazione, accessi e avvisi agli addetti.",
      );
    }
    const { data, error } = await rpc("programmazione_pubblica_operativa", {
      p_giorno: giorno,
      p_versione: g.versione,
    });
    if (error || !Number.isInteger(data?.avvisati)) {
      throw new ToolError(
        "Esito da verificare nella giornata. Non ripubblicare senza controllare gli avvisi.",
      );
    }
    return {
      giorno,
      pubblicata: true,
      avvisati: data.avvisati,
      senza_app: data.senza_app,
      accessi: data.accessi,
    };
  }
  const { data, error } = await rpc("programmazione_salva_giorni", {
    p_giornate: giornate,
    p_versioni: { [giorno]: g.versione },
    p_richiesta: ctx.requestId,
  });
  if (error || data?.versioni?.[giorno] !== g.versione + 1) {
    throw new ToolError(
      "Salvataggio non verificato. Rileggi la giornata prima di riprovare.",
    );
  }
  return {
    giorno,
    versione: data.versioni[giorno],
    commessa_id: turno!.orderId,
    intervento_id: turno!.id,
    pubblicata: false,
  };
}
export const TURNI_MCP: ToolDef[] = [{
  name: "addetti_programmazione",
  scope: "hr:read",
  description:
    "Elenca i profili attivi per pianificare i turni. Usa profilo_id e verifica gli omonimi. La disponibilità viene verificata in anteprima.",
  inputSchema: {
    ...schemaAcq({ offset: { type: "integer", minimum: 0, maximum: 1000000 } }),
    required: [],
  },
  handler: async (_, ctx, a) => {
    const offset = Number(a.offset ?? 0);
    const { data, error } = await clienteUtente(ctx).from("hr_profili").select(
      "id,nome,cognome",
    ).eq("company_id", ctx.company_id!).eq("attivo", true).order("cognome")
      .order("id").range(offset, offset + 50);
    if (error || !data) throw new ToolError("Elenco addetti non disponibile.");
    return {
      addetti: data.slice(0, 50).map(({ id, nome, cognome }) => ({
        profilo_id: id,
        nome,
        cognome,
      })),
      prossimo_offset: data.length > 50 ? offset + 50 : null,
    };
  },
}];
for (const scrivi of [false, true]) {
  TURNI_MCP.push({
    name: scrivi ? "salva_turno_cantiere" : "anteprima_turno_cantiere",
    scope: scrivi ? "appointments:write" : "appointments:read",
    ...(scrivi ? { conferma: true } : {}),
    description:
      "Crea o modifica un intervento in bozza, senza pubblicare. Indica giorno, commessa, orari locali HH:MM e per modifiche intervento_id dal calendario di squadra. Usa profilo_id in aggiungi, togli e capo_id. I campi omessi preservano la squadra." +
      (scrivi
        ? " Mostra prima e dopo, chiedi conferma e riusa i dati di anteprima_turno_cantiere."
        : " Verifica problemi e addetti prima di salvare."),
    inputSchema: {
      ...schemaAcq({
        giorno: giornoTurno,
        commessa_id: idAcq,
        intervento_id: idAcq,
        inizio: oraTurno,
        fine: oraTurno,
        aggiungi: profiliTurno,
        togli: profiliTurno,
        capo_id: idAcq,
        ...(scrivi ? { revisione: revAcq } : {}),
      }),
      required: [
        "giorno",
        "commessa_id",
        "inizio",
        "fine",
        ...(scrivi ? ["revisione"] : []),
      ],
    },
    handler: (_, ctx, a) => programmaTurno(ctx, a, false, scrivi),
  }, {
    name: scrivi
      ? "pubblica_programma_cantieri"
      : "anteprima_pubblicazione_cantieri",
    scope: scrivi ? "actions:sensitive" : "appointments:read",
    ...(scrivi ? { conferma: true } : {}),
    description: scrivi
      ? "Prima pubblicazione di tutta la giornata in modalità operativa. Mostra anteprima_pubblicazione_cantieri completa e chiedi espressamente conferma per accessi e avvisi reali. Mai come parte automatica del salvataggio."
      : "Controlla tutte le commesse e gli addetti prima di pubblicare una giornata in modalità operativa. Nessun avviso inviato.",
    inputSchema: schemaAcq({
      giorno: giornoTurno,
      ...(scrivi
        ? { revisione: revAcq, autorizza_avvisi: { type: "boolean" } }
        : {}),
    }),
    handler: (_, ctx, a) => programmaTurno(ctx, a, true, scrivi),
  });
}

const campiPiano = {
  giorni: { type: "array", items: giornoTurno, minItems: 1, maxItems: 7 },
  commessa_id: idAcq,
  inizio: oraTurno,
  fine: oraTurno,
  profili: { ...profiliTurno, minItems: 1 },
};
function datePiano(a: Record<string, unknown>) {
  const giorni = [...a.giorni as string[]].sort();
  if (
    !giorni.length || giorni.length > 7 ||
    new Set(giorni).size !== giorni.length
  ) {
    throw new ToolError("Indica da una a sette date distinte.");
  }
  return giorni;
}

TURNI_MCP.push({
  name: "disponibilita_squadra",
  scope: "appointments:read",
  description:
    "Verifica fino a 50 profili su 1–7 date in bozza senza interventi già inseriti per la commessa. Mostra chi non ha conflitti registrati nella fascia e su tutte le date. Verifica a parte qualifiche e impegni esterni.",
  inputSchema: schemaAcq(campiPiano),
  handler: async (_, ctx, a) => {
    const profili = a.profili as string[];
    const giornate = [];
    let comuni = [...profili];
    for (const giorno of datePiano(a)) {
      const occupati = new Set<string>();
      let incerto = false;
      const ante = await programmaTurno(
        ctx,
        { ...a, giorno, aggiungi: profili },
        false,
        false,
        (g, problemi) => {
          const nuovo = g.interventi.at(-1)!;
          for (const t of g.interventi.slice(0, -1)) {
            if (
              t.inizio && t.fine &&
              (t.fine <= nuovo.inizio! || nuovo.fine! <= t.inizio)
            ) continue;
            for (const id of t.persone) occupati.add(id);
          }
          for (const p of problemi) {
            if (p.personaId) occupati.add(p.personaId);
            else if (p.tipo !== "sovrapposizione") incerto = true;
          }
        },
      );
      if (!("dopo" in ante) || !ante.dopo) {
        throw new ToolError("Verifica incompleta.");
      }
      if (
        ante.problemi.includes("sovrapposizione") &&
        !profili.some((id) => occupati.has(id))
      ) incerto = true;
      const liberi = ante.dopo.addetti.filter((p) =>
        !incerto && !occupati.has(p.profilo_id)
      ).map((p) => p.profilo_id);
      comuni = comuni.filter((id) => liberi.includes(id));
      giornate.push({
        giorno,
        senza_conflitti: liberi,
        da_verificare: profili.filter((id) => !liberi.includes(id)),
        verifica_incompleta: incerto,
      });
    }
    return {
      giornate,
      senza_conflitti_su_tutte_le_date: comuni,
      limite:
        "Solo turni e indisponibilità registrati. Ripeti il controllo in anteprima prima di salvare.",
    };
  },
});
for (const scrivi of [false, true]) {
  TURNI_MCP.push({
    name: scrivi ? "salva_piano_squadra" : "anteprima_piano_squadra",
    scope: scrivi ? "appointments:write" : "appointments:read",
    ...(scrivi ? { conferma: true } : {}),
    description:
      "Aggiunge la stessa squadra e fascia oraria a una commessa su 1–7 date in bozza senza interventi per questa commessa. Un unico salvataggio senza pubblicazione né avvisi. " +
      (scrivi
        ? "Richiedi conferma del piano completo e riusa la revisione dell’anteprima."
        : "Mostra tutte le date, il responsabile e i conflitti."),
    inputSchema: {
      ...schemaAcq({
        ...campiPiano,
        capo_id: idAcq,
        ...(scrivi ? { revisione: revAcq } : {}),
      }),
      required: [...Object.keys(campiPiano), ...(scrivi ? ["revisione"] : [])],
    },
    handler: async (_, ctx, a) => {
      const giornate: GiornoPiano[] = [], anteprime = [];
      const versioni: Record<string, number> = {};
      for (const giorno of datePiano(a)) {
        const ante = await programmaTurno(
          ctx,
          { ...a, giorno, aggiungi: a.profili },
          false,
          false,
          (g) => giornate.push(g),
        );
        if (!("revisione" in ante)) {
          throw new ToolError("Anteprima incompleta.");
        }
        versioni[giorno] = ante.versione;
        anteprime.push(ante);
      }
      const revisione = await firmaAcq(ctx, [
        "piano_squadra",
        anteprime.map((x) => x.revisione),
      ]);
      const confermabile = anteprime.every((x) => x.confermabile);
      if (!scrivi) return { giornate: anteprime, confermabile, revisione };
      if (!ctx.requestId || !confermabile || a.revisione !== revisione) {
        throw new ToolError(
          "Piano cambiato o in conflitto. Ripeti l’anteprima completa.",
        );
      }
      const cid = ctx.company_id!;
      const { data, error } = await clienteUtente(ctx).rpc(
        "programmazione_salva_giorni",
        {
          p_company_id: cid,
          p_giornate: giornate,
          p_versioni: versioni,
          p_richiesta: ctx.requestId,
        },
      ).setHeader("x-azienda-scheda", cid);
      if (
        error ||
        giornate.some((g) =>
          data?.versioni?.[g.giorno] !== versioni[g.giorno] + 1
        )
      ) {
        throw new ToolError(
          "Esito non verificato. Rileggi tutte le date prima di riprovare.",
        );
      }
      return {
        pubblicata: false,
        commessa_id: a.commessa_id,
        giornate: giornate.map((g) => ({
          giorno: g.giorno,
          versione: data.versioni[g.giorno],
          intervento_id: g.interventi.at(-1)!.id,
        })),
      };
    },
  });
}
