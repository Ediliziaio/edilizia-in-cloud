import { recuperoVista } from "./recuperoVista";
import { istruzioneComando } from "./istruzioniComandi";
import type { Percorso } from "./percorsiModuli";
export type PassoVisivo = readonly [string, string, HTMLElement?];

export function areaAssistita(path: string) {
  let pagina: string;
  try { pagina = decodeURIComponent(path).toLowerCase(); } catch { return false; }
  return /^\/(?:azienda|admin|agenzia|campo|tecnico|cliente|dipendente|partner|produttore|commercialista)(?:\/|$)/.test(pagina)
    && !/(?:guid[ae]|video|tutorial|academy|password|callback|oauth|2fa|invito|accept-invite|\/login)/.test(pagina);
}

const gruppi = {
  titolo: "h1,h2,[role=heading]",
  ricerca: '[role=searchbox],input[type=search],[role=search],input[placeholder*="cerca" i],input[aria-label*="cerca" i]',
  schede: "[role=tablist]",
  vista: '[role=group]:has(button[aria-pressed])',
  espandi: 'details > summary,button[aria-expanded]:not([aria-haspopup],[role=combobox],[role=tab])',
  filtro: 'select,[role=combobox],button[aria-label^=Filtra i],button[aria-label^=Ordina i]',
  errore: "[aria-invalid=true]",
  campo: "input[type=text],input:not([type]),input[type=email],input[type=tel],input[type=url]",
  data: "input[type=date],input[type=datetime-local],input[type=month]",
  quantita: "input[type=number]",
  note: "textarea",
  interruttore: '[role=switch],input[type=checkbox]',
  risultati: "table thead,[role=columnheader],[role=grid],table,[role=list] > [role=listitem],article, [role=region]",
  azioni: "[role=toolbar]",
  comando: "button:not([type=submit]),a[href]",
} as const;
type Controllo = keyof typeof gruppi;

const rientri = new Map([
  ["Tutti i clienti", "Apri l’elenco e scegli un cliente a cui hai accesso."],
  ["Tutti i report", "Torna allo storico e cerca il report per periodo."],
  ["Torna ai documenti", "Rientra nell’elenco e verifica il numero del documento e l’azienda selezionata."],
  ["Torna a Contratti e condizioni", "Controlla se il modello si trova tra quelli archiviati."],
  ["Torna agli operai", "Riapri l’elenco e seleziona la persona per nome."],
  ["Torna alla pianta", "Riapri la pianta e controlla la versione disponibile."],
  ["Torna alla lista", "Riapri l’elenco e controlla se la scheda è ancora presente."],
  ["Torna alla Home", "Torna alla pagina iniziale e verifica le assegnazioni di oggi."],
  ["Riprova", "Controlla la connessione e premi Riprova per aggiornare i dati."],
  ["Riprova a recuperare i dati", "Ricarica i dati della commessa prima di compilare il documento a mano."],
]);

export function utilizzabile(el: HTMLElement) {
  // Chromium può restituire dimensioni anche per i figli di un details chiuso.
  for (let d = el.parentElement?.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])")) {
    if (!d.querySelector(":scope > summary")?.contains(el)) return false;
  }
  if (el.matches(".sr-only") || !el.isConnected || el.closest('[hidden],[inert],[aria-hidden=true],:disabled,[aria-disabled=true],[data-silvio-ui],dialog,[role=dialog],[role=alertdialog],[data-private],[data-sensitive],[contenteditable=true],video,iframe')) return false;
  if (el.matches('input[type=password],input[type=hidden],input[type=file],[autocomplete*=password],[autocomplete=one-time-code],[autocomplete^=cc-]')) return false;
  if (el.closest("form")?.querySelector('input[type=password],[autocomplete=one-time-code],[autocomplete^=cc-]')) return false;
  const r = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && style.visibility === "visible" && style.opacity !== "0";
}

// Nessun testo del DOM, valore, URL, screenshot o selettore fornito dal modello.
export function controlliPagina(p?: Percorso, ordine: readonly Controllo[] = [], riferimenti: readonly (readonly [string,string])[] = [], suggerimento?: string, pagina?: string): PassoVisivo[] {
  const criterio = p?.criterio ?? "i dati di interesse";
  const verifica = p?.verifica ?? "Controlla i risultati prima di continuare.";
  const istruzioni: Record<Controllo,string> = {
    titolo: p?.obiettivo ?? "Qui trovi il titolo della sezione.",
    ricerca: "Cerca nell’elenco per restringere i risultati. Riferimento utile — " + criterio + ".",
    vista: "Scegli una delle opzioni evidenziate. Il pulsante selezionato indica la scelta attiva.",
    espandi: "Usa la freccia o il pulsante per aprire o richiudere i dettagli.",
    schede: "Cambia scheda per passare a un’altra vista. " + verifica,
    filtro: "Apri questo elenco e scegli tra le opzioni disponibili. Controlla " + criterio + ".",
    errore: "Correggi il campo segnalato. " + verifica,
    campo: "Verifica il dato richiesto prima di inserirlo. " + verifica,
    data: "Scegli la data di riferimento. " + verifica,
    quantita: "Verifica il numero e la sua unità di misura. " + verifica,
    note: "Rileggi il testo e rimuovi i dati riservati. " + verifica,
    interruttore: "Controlla se l’opzione è attiva. " + verifica,
    risultati: verifica,
    azioni: "Qui trovi le azioni disponibili. " + verifica,
    comando: "Controlla il nome del comando prima di usarlo. " + verifica,
  };
  const radice = Array.from(document.querySelectorAll<HTMLElement>("main,[role=main],#main-content"))
    .find(utilizzabile) ?? document.getElementById("root");
  if (!radice || document.querySelector("dialog[open],[role=dialog][aria-modal=true]")) return [];
  const presi = new Set<HTMLElement>();
  function disponibile(el: HTMLElement) {
    if (el.closest("aside,nav,footer,[role=navigation]") || !utilizzabile(el)) return false;
    if (el.closest('[data-variant=destructive],button.bg-destructive,button.text-destructive')) return false;
    if (el.matches('input[type=submit],button[type=submit],button[type=reset],input[type=reset]')) return false;
    if (el instanceof HTMLButtonElement && el.form && el.type === "submit") return false;
    if (el.matches("button,a") && el.closest("[role=tablist],[role=toolbar]")) return false;
    if (el.querySelector('[data-private],[data-sensitive],input[type=password],[autocomplete=one-time-code],[autocomplete^=cc-]')) return false;
    return !Array.from(presi).some(p => p === el || p.contains(el) || el.contains(p));
  }
  const passi: PassoVisivo[] = [];
  for (const [selettore,frase] of riferimenti) {
    const el = Array.from(radice.querySelectorAll<HTMLElement>(selettore)).find(disponibile);
    if (el && !presi.has(el)) {
      presi.add(el);
      passi.push(["pagina", frase, el]);
    }
  }
  const tipi = new Set([...ordine, ...Object.keys(gruppi) as Controllo[]]);
  for (const tipo of tipi) {
    if (passi.length >= 10) break;
    const selettore = gruppi[tipo];
    if (tipo === "comando" && passi.some(([, , target]) => target && !target.matches(gruppi.titolo))) continue;
    let elementi = radice.querySelectorAll<HTMLElement>(selettore);
    if (tipo === "titolo" && !Array.from(elementi).some(disponibile)) {
      elementi = radice.querySelectorAll<HTMLElement>("h3,[data-slot=card-title]");
    }
    // Un comando anonimo non deve nascondere le istruzioni dei campi noti.
    let generico = false;
    for (const el of elementi) {
      if (!disponibile(el)) continue;
      const specifica = istruzioneComando(el);
      if (!specifica && generico) continue;
      if (!specifica) generico = true;
      presi.add(el);
      const passo: PassoVisivo = ["pagina", specifica ?? istruzioni[tipo], el];
      if (tipo === "titolo") passi.unshift(passo);
      else passi.push(passo);
      if (passi.length >= 8 || (!specifica && tipo !== "campo" && tipo !== "data")) break;
    }
  }
  if (passi.length === 1 && passi[0][2]?.matches("button,a")) {
    const target = passi[0][2]!;
    const istruzione = rientri.get(target.textContent?.trim() ?? "");
    if (istruzione) {
      passi[0] = ["pagina", istruzione, target];
      const avviso = Array.from(radice.querySelectorAll<HTMLElement>('[role=alert],p')).find(el =>
        disponibile(el) && !el.closest("form,button,a,table") && !el.querySelector("a,button,input,textarea") &&
        /^(non (riesco|è disponibile)|impossibile|errore|quest[oa] .+ non |fattura non trovata|subappaltatore non trovato|intervento non trovato|i dati .+ non sono disponibili|stato della pausa non disponibile)/i.test(el.textContent?.trim() ?? "")
      );
      if (avviso) passi.unshift(["pagina", "Leggi l’avviso prima di continuare. Verifica che la scheda sia disponibile per il tuo profilo.", avviso]);
    }
  }
  // Le viste informative possono avere un solo comando. Cerca un secondo
  // riferimento distinto, senza copiare nel tour contenuti o valori della pagina.
  if (p && suggerimento && passi.length === 1) {
    const primo = passi[0][2]!;
    const specifici: Record<string,string> = {
      "Disegno": "Apri Disegno per scegliere l’evento che avvia l’automazione.",
      "Variabili di sistema": "Controlla quali variabili sono già disponibili prima di creare un nuovo campo.",
      "Lingua Italiano": "Apri Lingua per cambiare la lingua di lavoro.",
      "CSV per Excel": "Controlla il periodo delle scadenze prima di esportarle in Excel.",
    };
    const nome = (el: HTMLElement) => el.textContent?.trim() ?? "";
    const comandi = Array.from(radice.querySelectorAll<HTMLElement>("button[type=button],button:not([type])"));
    const comando = comandi.find(el => disponibile(el) && Object.hasOwn(specifici,nome(el)));
    const info = ["[role=status],[role=alert]", "h2,h3", "p,li"].map(selettore =>
      Array.from(radice.querySelectorAll<HTMLElement>(selettore)).find(el =>
        disponibile(el) && !el.closest("form,button,a,table,li[role=option]") &&
        !el.querySelector("input,textarea,button,select,a") && !el.matches("[aria-busy=true],.animate-pulse") &&
        !/^(?:Caricamento|Carico|Attendi)/i.test(nome(el)) && nome(el).length >= 10
      )).find(Boolean);
    const indicato = Array.from(radice.querySelectorAll<HTMLElement>("[data-guida-info]")).find(disponibile);
    const altro = indicato ?? comando ?? info;
    if (altro) {
      const testo = !indicato && comando ? specifici[nome(comando)] : suggerimento;
      if (primo.matches("button,a") && !comando && !indicato) {
        passi.unshift(["pagina", testo, altro]);
      } else {
        passi.push(["pagina", testo, altro]);
      }
    }
  }
  const aiuto = pagina && passi.length ? recuperoVista(pagina, radice) : undefined;
  if (aiuto) {
    const avviso = aiuto.elemento;
    const indice = avviso ? passi.findIndex(([, , el]) => el?.contains(avviso) || (el && avviso.contains(el))) : -1;
    if (avviso && (indice >= 0 || disponibile(avviso)) && utilizzabile(avviso)) {
      if (indice >= 0) passi.splice(indice, 1);
      passi.unshift(["pagina", aiuto.testo, avviso]);
    } else {
      passi[0] = ["pagina", aiuto.testo, passi[0][2]];
    }
  }
  return passi;
}
