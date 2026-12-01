// REST contract shared by platform and isolated company channels.
export const OWA_PATHS = {
  createSession: () => `/api/sessions`,
  startSession: (id: string) => `/api/sessions/${encodeURIComponent(id)}/start`,
  // Lette dal bundle della dashboard del gateway (non stanno nell'openapi):
  // `stop` spegne il motore lasciando la sessione agganciata al numero (niente
  // nuovo QR), `forceKill` lo ammazza, `logout` scollega il telefono.
  stopSession: (id: string) => `/api/sessions/${encodeURIComponent(id)}/stop`,
  forceKillSession: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/force-kill`,
  logoutSession: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/logout`,
  getQr: (id: string) => `/api/sessions/${encodeURIComponent(id)}/qr`,
  pairingCode: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/pairing-code`,
  status: (id: string) => `/api/sessions/${encodeURIComponent(id)}`,
  deleteSession: (id: string) => `/api/sessions/${encodeURIComponent(id)}`,
  createWebhook: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/webhooks`,
  sendText: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/messages/send-text`,
  sendImage: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/messages/send-image`,
  sendDocument: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/messages/send-document`,
  typing: (id: string) =>
    `/api/sessions/${encodeURIComponent(id)}/chats/typing`,
  // Valida un numero prima dell'invio: ritorna { number, exists, whatsappId }.
  // Serve per i numeri "freddi" (chatId numero@c.us non canonico → falliscono).
  checkNumber: (id: string, number: string) =>
    `/api/sessions/${encodeURIComponent(id)}/contacts/check/${
      encodeURIComponent(number)
    }`,
};
