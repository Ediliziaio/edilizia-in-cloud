// Web Share Target. Solo questa navigazione POST, mai API o login.
// File solo in RAM, monouso. Se il sistema termina il worker si usa la galleria.
(() => {
  const destinazione = new URL("/campo/ricevi", self.location.origin).href;
  const pagina = new URL("/campo/condividi", self.location.origin).href;
  const attese = new Map();
  const limite = 18 * 1024 * 1024;
  const valido = /^(image\/(jpeg|png|webp|heic|heif|bmp)|application\/pdf)$/i;
  async function ricevi(request) {
    try {
      if (Number(request.headers.get("content-length")) > limite + 65536)
        throw Error();
      const files = (await request.formData()).getAll("documenti");
      if (
        !files.length ||
        files.length > 12 ||
        files.some(
          (f) => !(f instanceof File) || !f.size || !valido.test(f.type),
        ) ||
        files.reduce((n, f) => n + f.size, 0) > limite
      )
        throw Error();
      const id = crypto.randomUUID();
      if (attese.size >= 3) attese.delete(attese.keys().next().value);
      attese.set(id, { files, fine: Date.now() + 120000 });
      setTimeout(() => attese.delete(id), 120000);
      return Response.redirect(pagina + "#" + id, 303);
    } catch {
      return Response.redirect(pagina + "#errore", 303);
    }
  }
  self.addEventListener("fetch", (event) => {
    const r = event.request;
    if (r.method === "POST" && r.mode === "navigate" && r.url === destinazione)
      event.respondWith(ricevi(r));
  });
  self.addEventListener("message", (event) => {
    if (
      event.origin !== self.location.origin ||
      event.data?.tipo !== "campo-documenti" ||
      !event.ports[0]
    )
      return;
    const id = event.data.id;
    const voce = attese.get(id);
    attese.delete(id);
    event.ports[0].postMessage(
      voce && voce.fine > Date.now() ? voce.files : [],
    );
  });
})();
