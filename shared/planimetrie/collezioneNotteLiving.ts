import type { ModelloArredo } from "./modelliArredo.ts";

function scheda(id: string, nome: string, descrizione: string, larghezza: number, profondita: number, altezza: number): ModelloArredo {
  return { id, nome, descrizione, misure: { larghezza, profondita, altezza }, render: descrizione };
}

// Le misure dei letti si riferiscono alla struttura esterna e alla sommità del materasso.
const matrimoniali = [
  scheda("tatami_listoni", "Letto tatami a listoni", "Pedana bassa e bordo largo in legno con testata a tre traversi.", 194, 222, 35),
  scheda("testata_ventaglio", "Letto con testata a ventaglio", "Cinque petali imbottiti di altezze graduate con bordo arrotondato.", 188, 218, 54),
  scheda("letto_ali", "Letto a orecchioni", "Testata in lino con due ali laterali che abbracciano i guanciali.", 186, 220, 56),
  scheda("rovere_fusi", "Letto a fusi in rovere", "Testiera a fusi distanziati fra due traversi e intelaiatura su quattro gambe.", 174, 210, 49),
  scheda("testiera_doppia", "Letto con testiera a due cuscini", "Due cuscini di testata indipendenti su un sottile pannello in legno.", 182, 219, 52),
];
const singoli = [
  scheda("letto_nido", "Letto singolo con estraibile", "Secondo telaio estraibile sotto il materasso con maniglie sul fianco.", 99, 207, 58),
  scheda("letto_slitta", "Letto a slitta", "Testata e pediera in legno bordate da due traversi torniti.", 105, 218, 51),
  scheda("daybed_sponda", "Daybed con sponda lunga", "Fianco lungo in tessuto, testata corta e due cuscini sul lato.", 104, 207, 45),
  scheda("letto_metallo", "Letto a barre in metallo", "Testiera tubolare, pediera aperta e quattro montanti in grafite.", 96, 205, 48),
  scheda("letto_nicchie", "Letto con testata a nicchie", "Testiera profonda con mensola, due vani a giorno e piano superiore.", 114, 228, 46),
];
const divani = [
  scheda("divano_club", "Divanetto club", "Due sedute compatte e braccioli pieni su piedini in legno.", 156, 88, 79),
  scheda("divano_scandinavo", "Divano scandinavo a telaio", "Tre cuscini in lino su telaio a vista con braccioli in rovere.", 215, 84, 78),
  scheda("divano_rullo", "Divano con braccioli a rullo", "Braccioli a sezione ovale, due sedute e schienale imbottito.", 214, 99, 84),
  scheda("divano_binario", "Divano su slitte", "Due pattini in grafite e una lunga seduta a panca.", 230, 97, 75),
  scheda("divano_gradoni", "Divano a moduli sfalsati", "Tre moduli imbottiti a profondità crescente con schienali indipendenti.", 266, 110, 81),
  scheda("divano_terminale", "Divano con terminale in legno", "Due sedute con un tavolino solidale al terminale destro.", 246, 96, 80),
  scheda("divano_cannelli", "Divano a cannelloni", "Schienale a canali verticali e tre cuscini su zoccolo continuo.", 234, 98, 83),
  scheda("divano_meridiana", "Méridienne con bracciolo sinistro", "Seduta lunga, un solo bracciolo e schienale asimmetrico a mezza lunghezza.", 185, 84, 78),
  scheda("divano_quattro", "Divano componibile a quattro posti", "Quattro sedute e schienali divisi su piattaforma bassa e braccioli sottili.", 308, 104, 77),
  scheda("divano_alcova", "Divano ad alcova", "Schiena alta e due fianchi avvolgenti rivestiti in tessuto.", 202, 96, 115),
];

export const COLLEZIONE_NOTTE_LIVING: Readonly<Record<string, readonly ModelloArredo[]>> = {
  letto_matrimoniale: matrimoniali, letto_singolo: singoli, letto: [...matrimoniali, ...singoli], divano: divani,
  pouf: [
    scheda("pouf_disco", "Pouf a due dischi", "Due elementi imbottiti sovrapposti con un anello in ottone.", 64, 64, 40),
    scheda("pouf_panca", "Panca imbottita a due posti", "Seduta divisa in due con telaio in legno e quattro gambe.", 112, 46, 45),
  ],
  comodino: [
    scheda("comodino_c", "Comodino a C", "Due vassoi in rovere uniti da un montante laterale con un inserto in lino sul piano.", 42, 38, 54),
    scheda("comodino_tamburo", "Comodino a tamburo", "Tamburo ovale scanalato in legno con piano in travertino.", 48, 41, 52),
  ],
  libreria: [
    scheda("libreria_gradoni", "Libreria a gradoni", "Tre campate crescenti con ripiani a giorno e libri.", 154, 35, 148),
    scheda("libreria_pilastri", "Libreria a montanti metallici", "Montanti sottili, quattro ripiani sospesi e ferma libri.", 116, 36, 170),
  ],
  tappeto: [
    scheda("tappeto_corridore", "Passatoia a fasce", "Tessitura lunga con fasce trasversali alle due estremità.", 82, 246, 1),
    scheda("tappeto_anelli", "Tappeto tondo ad anelli", "Campitura circolare con tre bande concentriche in lana.", 174, 174, 2),
  ],
  tavolino: [
    scheda("tavolino_nido", "Tavolini a nido", "Due dischi a quote diverse su basamenti separati.", 103, 64, 43),
    scheda("tavolino_ponte", "Tavolino a ponte", "Lastra in travertino a U rovesciata con un ripiano in rovere.", 110, 57, 38),
  ],
};

const indice = new Map(Object.entries(COLLEZIONE_NOTTE_LIVING).flatMap(([tipo, modelli]) =>
  modelli.map(m => [tipo + "/" + m.id, m] as const)));
export function varianteNotteLiving(tipo: string, id?: string) {
  return id ? indice.get((tipo.startsWith("letto_") ? "letto" : tipo) + "/" + id) : undefined;
}

export type FinituraInterni = "rovere_chiaro" | "legno" | "lino_avorio" | "tessuto" | "lenzuola" | "copriletto" | "tessuto_divano" | "tessuto_cuscino" | "grafite" | "ottone" | "piano_travertino" | "libro_ruggine" | "libro_verde";
export interface ParteInterni {
  forma: "blocco" | "imbottito" | "ovale";
  materiale: FinituraInterni;
  x: number; z: number; y: number; l: number; p: number; h: number;
  pianta: boolean;
}

/** Sistema locale normalizzato, fronte verso +z. La geometria e la proiezione in pianta usano le stesse parti. */
export function partiNotteLiving(tipo: string, id: string, larghezza: number, profondita: number, altezza: number): ParteInterni[] {
  const parti: ParteInterni[] = [];
  const aggiungi = (forma: ParteInterni["forma"], materiale: FinituraInterni, x: number, z: number, y: number,
    l: number, p: number, h: number, pianta = true) => parti.push({
      forma, materiale, x: x * larghezza, z: z * profondita,
      y: y * altezza, l: l * larghezza, p: p * profondita, h: h * altezza, pianta
    });
  const pezzo = (m: FinituraInterni, x: number, z: number, y: number, l: number, p: number, h: number, vis = true) =>
    aggiungi("blocco", m, x, z, y, l, p, h, vis);
  const soffice = (m: FinituraInterni, x: number, z: number, y: number, l: number, p: number, h: number) =>
    aggiungi("imbottito", m, x, z, y, l, p, h);
  const ovale = (m: FinituraInterni, x: number, z: number, y: number, l: number, p: number, h: number, vis = true) =>
    aggiungi("ovale", m, x, z, y, l, p, h, vis);
  const gambe = (m: FinituraInterni, x: number, z: number, h: number) => {
    for (const lato of [-x, x]) for (const fine of [-z, z]) ovale(m, lato, fine, 0, .04, .07, h, false);
  };

  if (tipo.startsWith("letto")) {
    const testiera = Math.max(100, altezza) / altezza; // quote in cm, misurate dal pavimento.
    const rovere = "rovere_chiaro";
    const tatami = id === "tatami_listoni", nicchie = id === "letto_nicchie", nido = id === "letto_nido";
    const pianale = tatami ? .5 : .61, inizio = nicchie ? -.34 : -.427;
    const largMaterasso = tatami ? .83 : id === "daybed_sponda" ? .87 : .925;
    const fine = id === "letto_slitta" || id === "letto_metallo" ? .445 : .465;
    gambe(id === "letto_metallo" ? "grafite" : rovere, .417, .397, .27);
    pezzo(nido ? "lino_avorio" : rovere, 0, 0, tatami || nido ? .055 : .22, 1, 1, pianale - (tatami || nido ? .055 : .22));
    soffice("lenzuola", 0, (inizio + fine) / 2, pianale, largMaterasso, fine - inizio, 1 - pianale);
    // Piumino e risvolto sono separati dal materasso. Le diverse larghezze consentono di adattare il singolo.
    soffice("copriletto", 0, .145, .967, largMaterasso * 1.014, (fine - .145) * 2, .086);
    soffice("lino_avorio", 0, -.124, 1.017, largMaterasso * .99, .077, .045);
    const nCuscini = larghezza < 130 ? 1 : 2;
    for (let i = 0; i < nCuscini; i++) soffice("lenzuola", ((i + .5) / nCuscini - .5) * largMaterasso,
      inizio + .11, .985, largMaterasso / nCuscini * .82, .166, .19);
    switch (id) {
      case "tatami_listoni":
      case "rovere_fusi":
      case "letto_metallo": {
        const metallo = id === "letto_metallo", m = metallo ? "grafite" : rovere;
        for (const x of [-.465, .465]) pezzo(m, x, -.47, .08, .052, .054, testiera - .08);
        if (tatami) {
          for (let k = 0; k < 3; k++) pezzo(m, 0, -.466, testiera * (.44 + k * .20), .94, .041, testiera * .15);
        } else {
          pezzo(m, 0, -.47, testiera * .94, .97, .041, testiera * .06);
          for (let k = 0; k < 9; k++) ovale(m, (k - 4) * .098, -.47, .55, .024, .027, testiera * .94 - .55);
          if (metallo) {
            for (const x of [-.465, .465]) ovale(m, x, .477, .08, .048, .04, 1.17);
            pezzo(m, 0, .477, 1.16, .93, .033, .075);
          }
        }
        break;
      }
      case "testata_ventaglio":
        for (let k = 0; k < 5; k++) soffice("tessuto", (k - 2) * .19, -.449, .27, .206, .10, (testiera - .27) * (1 - Math.abs(k - 2) * .115));
        break;
      case "letto_ali":
        soffice("lino_avorio", 0, -.465, .26, .985, .07, testiera - .26);
        for (const x of [-.472, .472]) soffice("tessuto", x, -.375, .23, .055, .23, testiera * .88 - .23);
        break;
      case "testiera_doppia":
        pezzo(rovere, 0, -.483, .24, 1, .034, testiera * .9 - .24);
        for (const x of [-.242, .242]) soffice("lino_avorio", x, -.437, .46, .472, .102, testiera - .46);
        break;
      case "letto_nido":
        pezzo(rovere, 0, -.47, .12, 1, .06, testiera - .12);
        pezzo(rovere, .491, .005, .06, .018, .9, .46);
        for (const z of [-.19, .19]) pezzo("grafite", .494, z, .375, .011, .12, .05);
        break;
      case "letto_slitta":
        for (const [z, quota] of [[-.461, testiera], [.46, 1.32]]) {
          pezzo("legno", 0, z, .15, 1, .065, quota - .21);
          soffice(rovere, 0, z, quota - .075, 1, .075, .075);
        }
        break;
      case "daybed_sponda":
        soffice("tessuto", 0, -.47, .21, 1, .06, testiera - .21);
        soffice("tessuto", -.468, 0, .21, .064, 1, testiera * .82 - .21);
        for (const z of [-.11, .14]) soffice("tessuto_cuscino", -.339, z, .98, .18, .22, .45);
        break;
      case "letto_nicchie":
        pezzo(rovere, 0, -.488, .2, 1, .024, testiera - .2);
        pezzo(rovere, 0, -.421, testiera * .63, 1, .155, .06);
        for (const x of [-.483, 0, .483]) pezzo(rovere, x, -.421, testiera * .63, .033, .155, testiera * .37);
        pezzo(rovere, 0, -.421, testiera - .05, 1, .158, .05);
        break;
    }
    return parti;
  }

  if (tipo === "divano") {
    const club = id === "divano_club", rulli = id === "divano_rullo", terminale = id === "divano_terminale";
    const meridiana = id === "divano_meridiana", alcova = id === "divano_alcova", gradoni = id === "divano_gradoni";
    const scandi = id === "divano_scandinavo", slitte = id === "divano_binario", canali = id === "divano_cannelli";
    const quattro = id === "divano_quattro";
    const stoffa = scandi || meridiana ? "lino_avorio" : club || gradoni || alcova ? "tessuto_divano" : "tessuto";
    const seduta = alcova ? .405 : .50, cuscino = .145, telaio = seduta - cuscino;
    const braccio = rulli ? .128 : club ? .12 : quattro || scandi ? .049 : .079;
    const sx = -.5 + braccio, dx = terminale ? .27 : meridiana ? .49 : .5 - braccio;
    const n = quattro ? 4 : canali || scandi || gradoni ? 3 : slitte || meridiana ? 1 : 2;
    const passo = (dx - sx) / n;
    if (slitte) {
      for (const x of [-.401, .401]) {
        pezzo("grafite", x, 0, 0, .022, .92, .042, false);
        for (const z of [-.41, .41]) pezzo("grafite", x, z, .039, .022, .037, .15, false);
      }
    } else gambe(scandi || club ? "rovere_chiaro" : "grafite", .426, .39, .2);
    if (!gradoni) pezzo(scandi || terminale ? "rovere_chiaro" : stoffa, 0, 0, .16, 1, 1, telaio - .16);
    // Il telaio collega gli schienali al basamento nella fascia dietro ai cuscini.
    const fineSchiena = meridiana ? .15 : dx;
    pezzo(scandi ? "rovere_chiaro" : stoffa, (sx + fineSchiena) / 2, -.417, telaio - .015,
      fineSchiena - sx, .116, seduta + .105 - telaio, false);
    for (let k = 0; k < n; k++) {
      const x = sx + (k + .5) * passo, arretra = gradoni ? (n - 1 - k) * .081 : 0;
      if (gradoni) pezzo(stoffa, x, -arretra / 2, .15, passo, 1 - arretra, telaio - .15);
      soffice(stoffa, x, .093 - arretra / 2, telaio, passo * .98, .795 - arretra, cuscino);
      if (!(canali || meridiana || alcova)) soffice(stoffa, x, -.374, seduta - .07, passo * .98, .239, 1 - seduta + .07);
    }
    if (meridiana) soffice(stoffa, -.17, -.364, seduta - .03, .64, .25, 1 - seduta + .03);
    if (alcova) soffice(stoffa, 0, -.425, seduta - .11, .997, .149, 1 - seduta + .11);
    if (canali) for (let i = 0; i < 15; i++) soffice(stoffa, sx + (dx - sx) * (i + .5) / 15, -.404, seduta - .09, (dx - sx) / 15 * .997, .189, 1 - seduta + .09);
    for (const lato of [-1, 1]) {
      if (lato === 1 && (meridiana || terminale)) continue;
      const x = lato * (.5 - braccio / 2), top = alcova ? .907 : scandi ? .725 : rulli ? .786 : .732;
      if (scandi) {
        for (const z of [-.39, .37]) pezzo("rovere_chiaro", x, z, .23, braccio * .68, .041, top - .23);
        pezzo("rovere_chiaro", x, 0, top - .042, braccio, 1, .042);
      } else if (rulli) {
        pezzo(stoffa, x, 0, .23, braccio * .68, .918, top * .59 - .23);
        soffice(stoffa, x, 0, top * .55, braccio, .995, top * .45);
      } else soffice(stoffa, x, gradoni && lato < 0 ? -.081 : 0, .22, braccio, gradoni && lato < 0 ? .838 : 1, top - .22);
    }
    if (terminale) pezzo("rovere_chiaro", .387, .055, telaio, .219, .84, .035);
    if (club || slitte || terminale || meridiana) {
      const largCuscino = Math.min(.32, 30 / larghezza);
      soffice(club ? "lino_avorio" : "tessuto_cuscino", sx + largCuscino / 2 + .015, -.184,
        seduta - .018, largCuscino, .148, .26);
    }
    return parti;
  }

  switch (id) {
    case "pouf_disco":
      ovale("tessuto_divano", 0, 0, 0, .91, .91, .48); ovale("ottone", 0, 0, .48, .93, .93, .044); ovale("tessuto_cuscino", 0, 0, .524, 1, 1, .476);
      break;
    case "pouf_panca":
      gambe("rovere_chiaro", .407, .36, .36); pezzo("rovere_chiaro", 0, 0, .34, .966, .93, .12);
      for (const x of [-.248, .248]) soffice("tessuto", x, 0, .46, .50, 1, .54);
      break;
    case "comodino_c":
      pezzo("rovere_chiaro", 0, 0, 0, 1, 1, .086); pezzo("rovere_chiaro", -.452, 0, .08, .096, .95, .84);
      pezzo("rovere_chiaro", 0, 0, .916, 1, 1, .078);
      pezzo("lino_avorio", .05, 0, .994, .65, .74, .006);
      break;
    case "comodino_tamburo":
      ovale("legno", 0, 0, 0, .90, .88, .92);
      for (let i = 0; i < 28; i++) { const a = 2 * Math.PI * i / 28; ovale("rovere_chiaro", .448 * Math.cos(a), .438 * Math.sin(a), .03, .042, .043, .87, false); }
      ovale("piano_travertino", 0, 0, .92, 1, 1, .08); break;
    case "libreria_gradoni":
    case "libreria_pilastri": {
      const scalare = id === "libreria_gradoni", m = scalare ? "rovere_chiaro" : "grafite";
      const n = scalare ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const x = (k + .5) / n - .5, ripiani = scalare ? k + 2 : 4, passo = .325;
        for (const sx of [-1, 1]) {
          const xx = x + sx * (.5 / n - .012);
          if (scalare) pezzo(m, xx, 0, 0, .024, .98, passo * (ripiani - 1) + .02);
          else for (const z of [-.452, .452]) pezzo(m, xx, z, 0, .021, .06, 1);
        }
        for (let i = 0; i < ripiani; i++) {
          const y = i * passo;
          pezzo("rovere_chiaro", x, 0, y, 1 / n, .99, .025);
          if (i === ripiani - 1) continue;
          for (let b = 0; b < 3; b++) pezzo(b % 2 ? "libro_verde" : "libro_ruggine", x + (-.23 + b * .14) / n, .07, y + .025, .125 / n, .60, .105 + (b % 2) * .035, false);
        }
      }
      break;
    }
    case "tappeto_anelli":
      for (let i = 0; i < 4; i++) ovale(i % 2 ? "tessuto_cuscino" : "lino_avorio", 0, 0, i * .027, 1 - i * .17, 1 - i * .17, .919);
      break;
    case "tappeto_corridore":
      pezzo("lino_avorio", 0, 0, 0, 1, 1, .93);
      for (const z of [-.42, -.36, .36, .42]) pezzo("tessuto_divano", 0, z, .927, .995, .026, .073);
      break;
    case "tavolino_nido":
      for (const [x, z, l, p, h] of [[-.181, -.084, .636, .82, 1], [.281, .148, .438, .70, .68]]) {
        ovale("rovere_chiaro", x, z, 0, l * .39, p * .39, h * .92);
        ovale(h === 1 ? "piano_travertino" : "legno", x, z, h * .92, l, p, h * .08);
      }
      break;
    case "tavolino_ponte":
      for (const x of [-.463, .463]) pezzo("piano_travertino", x, 0, 0, .074, 1, .92);
      pezzo("rovere_chiaro", 0, 0, .33, .854, .97, .061);
      pezzo("piano_travertino", 0, 0, .915, 1, 1, .085); break;
  }
  return parti;
}
