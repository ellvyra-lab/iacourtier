export type SpokenReplyState = "idle" | "speaking" | "unavailable" | "error";
export function spokenReplyText(text: string) {
  const plain = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/[*#_`]/g, "").replace(/\s+/g, " ").trim();
  return plain.length > 1100 ? `${plain.slice(0, 1050)}. La suite est affichée dans la conversation.` : plain;
}
export function createSpokenReplyController(options: {
  engine?: Pick<SpeechSynthesis, "getVoices" | "speak" | "cancel">;
  create: (text: string) => SpeechSynthesisUtterance;
  state: (state: SpokenReplyState, message: string) => void;
}) {
  let disposed = false, generation = 0;
  let current: SpeechSynthesisUtterance | null = null;
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    generation++;
    clearTimeout(startTimer);
    if (current) { current.onstart = null; current.onend = null; current.onerror = null; current = null; }
    try { options.engine?.cancel(); } catch { /* No speech callbacks survive stop. */ }
    if (!disposed) options.state("idle", "");
  }
  function speak(text: string) {
    if (disposed) return;
    stop();
    const plain = spokenReplyText(text);
    if (!plain) return;
    let voices: SpeechSynthesisVoice[];
    try { voices = options.engine?.getVoices() || []; }
    catch { options.state("unavailable", "Les voix de cet appareil ne sont pas accessibles. La réponse écrite reste disponible."); return; }
    const french = voices.filter(voice => /^fr(?:-|_|$)/i.test(voice.lang));
    const voice = french.find(v => /^fr[-_]CA$/i.test(v.lang) && v.localService)
      || french.find(v => /^fr[-_]CA$/i.test(v.lang)) || french.find(v => v.localService) || french[0];
    if (!options.engine || !voice) { options.state("unavailable", "Aucune voix française disponible pour le moment. Active une voix française dans les réglages vocaux de ton appareil, puis réessaie. La réponse écrite reste disponible."); return; }
    try {
      const utterance = options.create(plain), token = generation;
      current = utterance; utterance.voice = voice; utterance.lang = voice.lang; utterance.rate = 1.05;
      utterance.onstart = () => { if (!disposed && token === generation) { clearTimeout(startTimer); options.state("speaking", "Lecture de la réponse…"); } };
      utterance.onend = () => { if (!disposed && token === generation) { clearTimeout(startTimer); current = null; options.state("idle", ""); } };
      utterance.onerror = () => { if (!disposed && token === generation) { clearTimeout(startTimer); current = null; options.state("error", "La lecture vocale a été interrompue. Appuie sur Réécouter pour réessayer."); } };
      startTimer = setTimeout(() => { if (!disposed && token === generation) { stop(); options.state("error", "Le navigateur n’a pas démarré la voix. Appuie sur Réécouter ou Tester la voix."); } }, 4000);
      options.engine.speak(utterance);
    } catch { clearTimeout(startTimer); current = null; options.state("error", "La lecture vocale n’est pas disponible dans ce navigateur. La réponse écrite reste disponible."); }
  }
  return { speak, stop, dispose() { disposed = true; stop(); } };
}
