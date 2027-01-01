let audioCtx: AudioContext | null = null;

/** Il suono si sceglie per dispositivo: in ufficio dà fastidio, sul telefono magari serve. */
const CHIAVE_SUONO = "eic-avvisi-suono";

export function suonoAvvisiAcceso(): boolean {
  try { return localStorage.getItem(CHIAVE_SUONO) !== "no"; } catch { return true; }
}

export function impostaSuonoAvvisi(acceso: boolean) {
  try {
    if (acceso) localStorage.removeItem(CHIAVE_SUONO);
    else localStorage.setItem(CHIAVE_SUONO, "no");
  } catch { /* memoria del browser chiusa: resta acceso */ }
}

export function playNotificationSound() {
  if (!suonoAvvisiAcceso()) return;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    oscillator.frequency.value = 800;
    oscillator.type = "sine";
    gainNode.gain.value = 0.3;
    oscillator.start();
    gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
    oscillator.stop(audioCtx.currentTime + 0.3);
  } catch {
    // Silently fail if audio is not supported
  }
}
