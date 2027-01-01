/**
 * Sul telefono «100vh» è lo schermo SENZA le barre del browser: con le barre aperte una
 * finestra alta 90vh finisce sotto di loro, e di lato i suoi pulsanti non si raggiungono.
 * Qui ogni altezza in vh riceve, subito dopo, la stessa misura sullo spazio che si vede
 * davvero; un browser che non la conosce tiene quella di prima. Da computer sono uguali.
 *
 * - height / max-height → dvh: seguono le barre che compaiono e spariscono;
 * - min-height → svh: la pagina non si allunga sotto il dito mentre si scorre.
 *
 * Una regola sola invece di centinaia di classi: vale anche per le pagine che verranno.
 */
const MISURA = /(\d*\.?\d+)vh\b/g;
const UNITA = { height: "dvh", "max-height": "dvh", "min-height": "svh" };

export default function altezzeDelTelefono() {
  return {
    postcssPlugin: "altezze-del-telefono",
    OnceExit(radice) {
      radice.walkDecls(/^(min-|max-)?height$/, (d) => {
        MISURA.lastIndex = 0;
        if (!MISURA.test(d.value) || /\d[sdl]vh\b/.test(d.value)) return;
        // Chi ha già scritto il proprio ripiego («100vh; 100dvh») resta com'è.
        const dopo = d.next();
        if (dopo?.type === "decl" && dopo.prop === d.prop) return;
        d.cloneAfter({ value: d.value.replace(MISURA, `$1${UNITA[d.prop]}`) });
      });
    },
  };
}
altezzeDelTelefono.postcss = true;
