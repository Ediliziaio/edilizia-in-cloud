export type GruppoPbx = {
  nome: string;
  interni: string;
  modalita: "linear" | "ringall";
  squillo: number;
  attesa: number;
};

export function preparaPbx(gruppi: GruppoPbx[]) {
  if (!gruppi.length || gruppi.length > 9)
    throw Error("Scegli da uno a nove reparti.");
  const targets = new Set<string>();
  const queues: string[] = [];
  const menu: string[] = [];
  const routes: string[] = [];
  const labels = new Set<string>();
  const entry = [
    "[eic-ingresso]",
    "exten => s,1,Answer()",
    " same => n,Set(__TRANSFER_CONTEXT=eic-interni)",
  ];
  if (gruppi.length > 1)
    entry.push(" same => n,Read(EIC_KEY,custom/eic-menu,1,,2,5)");
  gruppi.forEach((g, i) => {
    const key = i + 1;
    const name = g.nome.trim();
    if (
      !name ||
      name.length > 60 ||
      /[\r\n]/.test(name) ||
      labels.has(name.toLowerCase())
    )
      throw Error("Indica un nome diverso per ogni reparto.");
    labels.add(name.toLowerCase());
    const ids = g.interni.trim().split(/[ ,]+/);
    if (
      ids.length > 30 ||
      ids.some((x) => !/^[1-9][0-9]{1,4}$/.test(x)) ||
      new Set(ids).size !== ids.length
    )
      throw Error(
        "Inserisci da 1 a 30 interni SIP distinti da 2 a 5 cifre per reparto.",
      );
    if (
      !["linear", "ringall"].includes(g.modalita) ||
      !Number.isInteger(g.squillo) ||
      g.squillo < 5 ||
      g.squillo > 60 ||
      !Number.isInteger(g.attesa) ||
      g.attesa < g.squillo ||
      g.attesa > 300
    )
      throw Error(
        "Squillo da 5 a 60 secondi. Attesa almeno pari allo squillo e al massimo 300 secondi.",
      );
    if (
      g.modalita === "linear" &&
      g.attesa < ids.length * g.squillo + 2 * (ids.length - 1)
    )
      throw Error(
        "Aumenta l’attesa per dare a ogni interno il tempo di rispondere, con due secondi tra i tentativi.",
      );
    ids.forEach((id) => targets.add(id));
    menu.push("Per " + name + " premi " + key + ".");
    if (gruppi.length > 1)
      entry.push(
        ' same => n,GotoIf($["${EIC_KEY}" = "' +
          key +
          '"]?eic-reparti,' +
          key +
          ",1)",
      );
    queues.push(
      "[eic-" + key + "]",
      "strategy=" + g.modalita,
      "musicclass=default",
      "ringinuse=no",
      "timeout=" + g.squillo,
      "timeoutpriority=app",
      "retry=2",
      "maxlen=10",
      "joinempty=yes",
      "leavewhenempty=no",
      ...ids.map((id) => "member => PJSIP/" + id),
      "",
    );
    routes.push(
      "exten => " + key + ",1,Queue(eic-" + key + ",t,,," + g.attesa + ")",
      " same => n,Hangup()",
    );
  });
  if (gruppi.length === 1) entry.push(" same => n,Goto(eic-reparti,1,1)");
  entry.push(
    " same => n,Hangup()",
    "",
    "[eic-reparti]",
    ...routes,
    "",
    "[eic-interni]",
  );
  for (const id of targets)
    entry.push(
      "exten => " + id + ",1,Dial(PJSIP/" + id + ",20,t)",
      " same => n,Hangup()",
    );
  return {
    "eic-extensions.conf": entry.join("\n") + "\n",
    "eic-queues.conf": queues.join("\n") + "\n",
    "ISTRUZIONI.txt": [
      "Bozza per il tecnico Asterisk 20 · usare prima su un impianto di prova isolato.",
      "Controllare disponibilità e identità degli endpoint PJSIP numerici. Non sono i codici vocali Fish e non si sincronizzano con la rubrica.",
      "Verificare che i nomi eic-* siano liberi. Salvare la configurazione originale. Includere eic-extensions.conf nel dialplan e eic-queues.conf in queues.conf.",
      "Verificare la classe musicale default, i diritti sui brani e i codici dei trasferimenti lato operatore in features.conf. Limitare il contesto di trasferimento a eic-interni.",
      gruppi.length > 1
        ? "Registrare custom/eic-menu nella lingua della linea. Testo suggerito: " +
          menu.join(" ")
        : "Ingresso diretto in coda, senza tastierino.",
      "Collegare solo il numero pilota a s@eic-ingresso. Verificare tasti, squilli, musica, trasferimento e fine attesa. Tasto errato, coda piena o attesa esaurita terminano la chiamata. Nessun inoltro esterno automatico.",
      "Ripristino: scollegare il pilota e ripristinare i file precedenti. Nessuna modifica remota viene eseguita da questa esportazione.",
    ].join("\n"),
  };
}
