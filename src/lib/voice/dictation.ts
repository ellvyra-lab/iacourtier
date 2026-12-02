// Dictation is an input method only; it must never execute a CRM action.
export type DictationState = "idle" | "starting" | "listening" | "transcribing" | "error";

// Repair digit-by-digit civic numbers only when the sentence identifies an
// address. Never strip punctuation globally (prices, dates and units need it).
export function normalizeDictatedAddress(text: string) {
  return text.replace(/((?:\badresse\s*(?::|est|au)?\s*|\bau\s+))((?:\d+[.\s]+){2,}\d+)(?=\s*(?:,\s*|\s+)(?:rue|avenue|boulevard|chemin|rang|route|place|allée|impasse)\b)/giu,
    (match, prefix: string, digits: string) => {
      const civic = digits.replace(/[.\s]/g, "");
      return civic.length <= 6 ? prefix + civic : match;
    });
}
export type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: { length: number; item(index: number): { item(index: number): { transcript: string } } } }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort?(): void;
};
export function dictationError(code?: string) {
  if (code === "not-allowed" || code === "service-not-allowed") return "Microphone refusé. Autorise-le dans les paramètres du site, puis réessaie. Tu peux aussi écrire ta demande.";
  if (code === "audio-capture") return "Aucun microphone accessible. Vérifie le micro et les autres applications qui l’utilisent.";
  if (code === "network") return "La transcription vocale a perdu sa connexion. Vérifie le texte conservé avant de réessayer.";
  if (code === "no-speech") return "Aucune parole détectée. Rapproche-toi du micro et réessaie.";
  return "La dictée a été interrompue. Vérifie le texte conservé ou écris ta demande.";
}
export function createDictationController(options: {
  create: () => Recognition | null; state: (state: DictationState, message: string) => void;
  live: (text: string) => void; complete: (text: string) => void;
  silenceMs?: number;
}) {
  let current: Recognition | null = null;
  let disposed = false;
  let awaitingEnd = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  function detach(recognition: Recognition) {
    recognition.onstart = null; recognition.onresult = null; recognition.onerror = null; recognition.onend = null;
    clearTimeout(timer); clearTimeout(silenceTimer); current = null; awaitingEnd = false;
  }
  function stop() {
    if (!current || disposed || awaitingEnd) return;
    awaitingEnd = true;
    clearTimeout(silenceTimer);
    clearTimeout(timer);
    const stopping = current;
    timer = setTimeout(() => {
      if (current !== stopping || disposed) return;
      detach(stopping);
      try { stopping.abort?.(); } catch { /* Browser already disconnected. */ }
      options.state("error", dictationError("network"));
    }, 5_000);
    options.state("transcribing", "Fin de la dictée…");
    try { current.stop(); } catch { const old = current; if (old) detach(old); options.state("error", dictationError()); }
  }
  function start() {
    if (disposed || current) return;
    let recognition: Recognition | null;
    try { recognition = options.create(); } catch { options.state("error", dictationError()); return; }
    if (!recognition) { options.state("error", "La dictée n’est pas disponible dans ce navigateur. Utilise un navigateur compatible ou écris ta demande."); return; }
    current = recognition;
    let transcript = "";
    recognition.lang = "fr-CA"; recognition.interimResults = true; recognition.continuous = true;
    options.state("starting", "Autorisation du microphone…");
    recognition.onstart = () => { if (current === recognition && !disposed) options.state("listening", "Je t’écoute. Appuie sur Terminer pour relire ta demande."); };
    recognition.onresult = event => {
      if (current !== recognition || disposed) return;
      transcript = normalizeDictatedAddress(Array.from({ length: event.results.length }, (_, index) => event.results.item(index).item(0).transcript).join(" ").trim());
      options.live(transcript);
      if (!awaitingEnd && transcript && options.silenceMs && options.silenceMs >= 1500) {
        clearTimeout(silenceTimer);
        silenceTimer = setTimeout(stop, options.silenceMs);
      }
    };
    recognition.onerror = event => {
      if (current !== recognition || disposed) return;
      detach(recognition);
      try { recognition.abort?.(); } catch { /* Already stopped. */ }
      options.state("error", dictationError(event.error));
    };
    recognition.onend = () => {
      if (current !== recognition || disposed) return;
      detach(recognition);
      options.state("idle", transcript ? "Texte compris : vérifie-le et corrige-le avant d’envoyer." : "Aucune parole détectée. Tu peux recommencer.");
      if (transcript) options.complete(transcript);
    };
    timer = setTimeout(stop, 60_000);
    try { recognition.start(); } catch { detach(recognition); options.state("error", dictationError()); }
  }
  function dispose() {
    disposed = true; const old = current; clearTimeout(timer);
    if (!old) return;
    detach(old);
    try { if (old.abort) old.abort(); else old.stop(); } catch { /* No callbacks survive unmount. */ }
  }
  return { start, stop, dispose };
}
