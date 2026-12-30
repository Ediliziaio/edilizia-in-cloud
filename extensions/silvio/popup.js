async function apri(azione) {
  const esito = document.getElementById("esito");
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    const host = "https://app.ediliziaincloud.com";
    if (new URL(tab.url).origin !== host) throw Error();
    const [esecuzione] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      args: [azione, host],
      func: (tipo, origine) => {
        if (location.origin !== origine) return false;
        const selettore = tipo === "passi" ? "button[data-silvio-avvio]" : "button[data-silvio-assistenza]";
        const bottoni = [...document.querySelectorAll(selettore)].filter(b =>
          !b.disabled && !b.closest('[inert],[aria-hidden=true]') && b.getClientRects().length);
        if (bottoni.length !== 1) return false;
        bottoni[0].focus();
        bottoni[0].click();
        return true;
      }
    });
    if (esecuzione.result === true) window.close();
    else esito.textContent = azione === "passi" ? "Il cursore non è disponibile in questa schermata." : "Apri una sola richiesta con operatore assegnato.";
  } catch {
    esito.textContent = "Apri una scheda di Edilizia in Cloud e riprova.";
  }
}
for (const id of ["passi","assistenza"]) document.getElementById(id).addEventListener("click", () => apri(id));
