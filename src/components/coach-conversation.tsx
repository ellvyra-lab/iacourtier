"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Mic, Send, X, Loader2, Plus, ArrowUpRight, Volume2, VolumeX } from "lucide-react";
import { useDashboardAuth } from "@/components/auth/DashboardAuthProvider";
import { VoiceDictationButton } from "@/components/voice-dictation-button";
import type { CoachActionRequest, CoachCard, CoachMessage, CoachReply } from "@/lib/coach/conversation";
import { createSpokenReplyController, type SpokenReplyState } from "@/lib/voice/spoken-reply";

type ConversationState = { provider: "openai" | "meta"; metaAvailable: boolean; selectProvider: (value: "openai" | "meta") => Promise<void>; messages: CoachMessage[]; busy: boolean; error: string; send: (text: string, choiceId?: string, taskId?: string, action?: CoachActionRequest, referenceId?: string) => Promise<void>; connectionAction: (id:string,action:"start"|"confirm"|"cancel")=>Promise<void>; reset: () => Promise<void>; open: boolean; setOpen: (value: boolean) => void; voice: number; consumeVoice: () => void; launch: (voice?: boolean, clientId?: string) => void; spokenReplies: boolean; setSpokenReplies: (value: boolean) => void; autoSend: boolean; setAutoSend: (value: boolean) => void; speechState: SpokenReplyState; speechMessage: string; readReply: (text: string) => void; stopSpeech: () => void };
const ConversationContext = createContext<ConversationState | null>(null);
function useConversation() { const context = useContext(ConversationContext); if (!context) throw new Error("CoachConversationProvider requis"); return context; }
export function CoachConversationProvider({ children }: { children: ReactNode }) {
  const { user, status, authenticatedFetch } = useDashboardAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [launchContext, setLaunchContext] = useState<{ path: string; clientId: string } | null>(null);
  const [provider, setProvider] = useState<"openai" | "meta">("openai");
  const [metaAvailable, setMetaAvailable] = useState(false);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState(0);
  const idRef = useRef<string | null>(null);
  const sending = useRef(false);
  const userRef = useRef(user?.id); userRef.current = user?.id;
  const storageKey = user ? `iacourtier.coach.${user.id}` : null;
  const [spokenReplies, updateSpokenReplies] = useState(false);
  const [autoSend, updateAutoSend] = useState(false);
  const [speechState, setSpeechState] = useState<SpokenReplyState>("idle");
  const [speechMessage, setSpeechMessage] = useState("");
  const speech = useRef<ReturnType<typeof createSpokenReplyController> | null>(null);
  const spokenRepliesRef = useRef(false), autoSendRef = useRef(false);
  const canSpeak = useRef(false);
  canSpeak.current = open || pathname === "/tableau-de-bord" || pathname === "/tableau-de-bord/coach";
  function stopSpeech() { speech.current?.stop(); }
  function readReply(text: string) { speech.current?.speak(text); }
  function saveVoicePreferences() {
    if (storageKey) try { localStorage.setItem(`${storageKey}.voice`, JSON.stringify({ spokenReplies: spokenRepliesRef.current, autoSend: autoSendRef.current })); } catch { /* Voice still works for this session. */ }
  }
  function setSpokenReplies(value: boolean) { spokenRepliesRef.current = value; updateSpokenReplies(value); if (!value) stopSpeech(); saveVoicePreferences(); }
  function setAutoSend(value: boolean) { autoSendRef.current = value; updateAutoSend(value); saveVoicePreferences(); }
  useEffect(() => {
    let settings: { spokenReplies?: boolean; autoSend?: boolean } = {};
    if (storageKey) try { settings = JSON.parse(localStorage.getItem(`${storageKey}.voice`) || "{}"); } catch { /* Ignore invalid preferences. */ }
    spokenRepliesRef.current = settings?.spokenReplies === true; autoSendRef.current = settings?.autoSend === true;
    updateSpokenReplies(spokenRepliesRef.current); updateAutoSend(autoSendRef.current);
    const controller = createSpokenReplyController({ engine: window.speechSynthesis, create: text => new SpeechSynthesisUtterance(text), state: (state, message) => { setSpeechState(state); setSpeechMessage(message); } });
    speech.current = controller;
    window.speechSynthesis?.getVoices();
    return () => { controller.dispose(); speech.current = null; };
  }, [storageKey]);
  useEffect(() => { if (!open) speech.current?.stop(); }, [open]);

  useEffect(() => {
    idRef.current = null; setMessages([]); setError(""); setProvider("openai"); setMetaAvailable(false); setVoice(0); setOpen(false); speech.current?.stop();
    if (status !== "authenticated" || !storageKey) return;
    let active = true;
    const params=new URLSearchParams(window.location.search);
    const returnedId=params.get("conversation");
    const id = returnedId || sessionStorage.getItem(storageKey);
    if (id) {
      setBusy(true);
      void authenticatedFetch(`/api/coach/conversation?id=${encodeURIComponent(id)}`, { cache: "no-store" }).then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (active) {
          idRef.current=id;sessionStorage.setItem(storageKey,id);
          setProvider(body.provider === "meta" ? "meta" : "openai"); setMetaAvailable(body.metaAvailable === true);
          if(returnedId) {
            if(params.get("notice"))setError(params.get("notice") || "Résultat de connexion à vérifier.");
            params.delete("conversation");params.delete("connection");params.delete("notice");
            window.history.replaceState(null,"",`${window.location.pathname}${params.size ? `?${params}` : ""}`);
          }
          setMessages(previous => {
          const history = (body.messages || []) as CoachMessage[];
          return [...history, ...previous.filter(message => !history.some(stored => stored.id === message.id))];
          });
        }
      }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Historique indisponible."); }).finally(()=>{if(active)setBusy(false);});
    } else {
      void authenticatedFetch("/api/coach/conversation", { cache: "no-store" }).then(async response => {
        if (!response.ok) return;
        const body = await response.json();
        if (active) setMetaAvailable(body.metaAvailable === true);
      }).catch(() => { /* Sending still reports any authenticated server error. */ });
    }
    return () => { active = false; };
  }, [status, storageKey, authenticatedFetch]);

  async function refreshHistory() {
    const id=idRef.current,owner=userRef.current;
    if(!id)return;
    const response=await authenticatedFetch(`/api/coach/conversation?id=${encodeURIComponent(id)}`,{cache:"no-store"}),body=await response.json();
    if(!response.ok)throw new Error(body.error || "Historique indisponible.");
    if(owner===userRef.current && id===idRef.current)setMessages(body.messages || []);
  }
  async function connectionAction(id:string,action:"start"|"confirm"|"cancel") {
    if(sending.current || !idRef.current)return;
    sending.current=true;setBusy(true);setError("");
    const owner=userRef.current;
    try {
      const response=await authenticatedFetch("/api/coach/connections",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,action,conversationId:idRef.current})});
      const body=await response.json();
      if(owner!==userRef.current)return;
      await refreshHistory();
      if(!response.ok)throw new Error(body.error || "Connexion non confirmée.");
      if(body.url)window.location.assign(body.url);
    } catch(reason) {setError(reason instanceof Error ? reason.message : "Connexion interrompue. Aucun accès confirmé.");}
    finally {sending.current=false;setBusy(false);}
  }

  const createConversation = useCallback(async () => {
    const response = await authenticatedFetch("/api/coach/conversation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "new" }) });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    idRef.current = body.id;
    setProvider("openai"); setMetaAvailable(body.metaAvailable === true);
    if (storageKey) sessionStorage.setItem(storageKey, body.id);
    return body.id as string;
  }, [authenticatedFetch, storageKey]);
  async function selectProvider(value: "openai" | "meta") {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError("");
    const owner = userRef.current;
    try {
      const conversationId = idRef.current || await createConversation();
      const response = await authenticatedFetch("/api/coach/conversation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "select_provider", conversationId, provider: value }) });
      const body = await response.json();
      if (owner !== userRef.current) return;
      if (!response.ok) throw new Error(body.error || "Choix non enregistré.");
      setProvider(body.provider); setMetaAvailable(body.metaAvailable === true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Choix non enregistré."); }
    finally { sending.current = false; setBusy(false); }
  }
  async function reset() {
    if (sending.current) return;
    stopSpeech();
    sending.current = true; setBusy(true); setError("");
    try { await createConversation(); setMessages([]); setVoice(0); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Nouvelle conversation impossible."); }
    finally { sending.current = false; setBusy(false); }
  }
  async function send(text: string, choiceId?: string, taskId?: string, action?: CoachActionRequest, referenceId?: string) {
    if (sending.current || !text.trim()) return;
    stopSpeech();
    sending.current = true; setBusy(true); setError("");
    const owner = user?.id;
    const messageId = crypto.randomUUID();
    try {
      const conversationId = idRef.current || await createConversation();
      setMessages(previous => [...previous, { id: messageId, text, reply: null }]);
      const pagePath = launchContext?.path === pathname ? `/tableau-de-bord/clients/${launchContext.clientId}` : pathname;
      const response = await authenticatedFetch("/api/coach/conversation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pagePath, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, conversationId, messageId, text, choiceId, taskId, action, referenceId }) });
      const body = await response.json();
      if (owner !== userRef.current) return;
      if (!response.ok) throw new Error(body.error || "La demande n’a pas pu être terminée.");
      const result = body as CoachReply;
      setMessages(previous => previous.map(message => message.id === messageId ? { ...message, reply: result } : message));
      if (spokenRepliesRef.current && canSpeak.current) readReply(result.text);
      if (result.changed) { window.dispatchEvent(new Event("crm-updated")); router.refresh(); }
      if (result.navigate) { setOpen(true); router.push(result.navigate); }
    } catch (reason) {
      if (owner !== userRef.current) return;
      const message = reason instanceof Error ? reason.message : "Connexion interrompue. Vérifie le CRM avant de répéter l’action.";
      setError(message); if (spokenRepliesRef.current && canSpeak.current) readReply(message);
    }
    finally { sending.current = false; setBusy(false); }
  }
  function launch(withVoice = false, clientId?: string) { stopSpeech(); setLaunchContext(clientId ? { path: pathname, clientId } : null); setOpen(true); if (withVoice) { setSpokenReplies(true); setVoice(current => current + 1); } }
  const isCoachPage = pathname === "/tableau-de-bord" || pathname === "/tableau-de-bord/coach";
  return <ConversationContext.Provider value={{ provider, metaAvailable, selectProvider, messages, busy, error, send, connectionAction, reset, open, setOpen, voice, consumeVoice: () => setVoice(0), launch, spokenReplies, setSpokenReplies, autoSend, setAutoSend, speechState, speechMessage, readReply, stopSpeech }}>
    {children}
    {open && !isCoachPage ? <div className="fixed inset-0 z-[80] flex justify-end bg-slate-950/50" onClick={() => setOpen(false)}><section role="dialog" aria-modal="true" aria-label="IACourtier" className="h-[100dvh] w-full max-w-xl bg-white shadow-2xl dark:bg-slate-950" onClick={event => event.stopPropagation()}><CoachConversation panel /></section></div> : null}
  </ConversationContext.Provider>;
}

export function CoachLauncher({ floating = false, compact = false, clientId }: { floating?: boolean; compact?: boolean; clientId?: string }) {
  const { launch, open } = useConversation();
  const pathname = usePathname();
  if (floating && (open || pathname === "/tableau-de-bord" || pathname === "/tableau-de-bord/coach")) return null;
  return <button type="button" data-iacourtier-launcher onClick={() => launch(true, clientId)} aria-label="Parler à IACourtier" title="Parler à IACourtier ou écrire dans la même conversation" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900"><Mic className="h-5 w-5" />{!compact ? <span className="hidden sm:inline">Parler à IACourtier</span> : null}</button>;
}

export function CoachConversation({ panel = false }: { panel?: boolean }) {
  const { provider, metaAvailable, selectProvider, messages, busy, error, send, reset, setOpen, voice, consumeVoice, spokenReplies, setSpokenReplies, autoSend, setAutoSend, speechState, speechMessage, readReply, stopSpeech } = useConversation();
  const { user } = useDashboardAuth();
  const [text, setText] = useState("");
  const [availableHeight, setAvailableHeight] = useState<number>();
  const container = useRef<HTMLElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const dictationBase = useRef("");
  const name = typeof user?.user_metadata?.first_name === "string" ? user.user_metadata.first_name : "";
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [messages, busy]);
  useEffect(() => {
    const resize = () => {
      const view = window.visualViewport;
      const top = Math.max(0, (container.current?.getBoundingClientRect().top || 0) - (view?.offsetTop || 0));
      setAvailableHeight(Math.max(260, (view?.height || window.innerHeight) - top - (panel ? 0 : 16)));
    };
    resize(); window.addEventListener("resize", resize); window.visualViewport?.addEventListener("resize", resize);
    return () => { window.removeEventListener("resize", resize); window.visualViewport?.removeEventListener("resize", resize); };
  }, [panel]);
  async function submit(value = text, choiceId?: string, taskId?: string) { if (!value.trim() || busy) return; setText(""); consumeVoice(); await send(value, choiceId, taskId); }
  return <section ref={container} style={availableHeight ? { height: availableHeight } : undefined} className={`mx-auto flex w-full max-w-4xl flex-col ${panel ? "h-full" : "h-[calc(100dvh-10rem)]"}`} aria-label="Conversation avec IACourtier" onKeyDown={event => { if (panel && event.key === "Escape") setOpen(false); }}>
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-3 py-4 dark:border-slate-800"><div className="flex items-center gap-3"><span className="rounded-2xl bg-blue-50 p-3 text-blue-700"><Bot /></span><div><h1 className="text-xl font-semibold">IACourtier</h1><p className="text-xs text-slate-500">Ton assistant immobilier</p></div></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void reset()} className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm disabled:opacity-50" title="Nouvelle conversation, sans ancien contexte"><Plus className="inline h-4 w-4" /><span className="hidden sm:inline"> Nouvelle conversation</span></button>{panel ? <button type="button" onClick={() => setOpen(false)} className="min-h-11 min-w-11 rounded-xl border" aria-label="Fermer IACourtier"><X className="mx-auto h-5 w-5" /></button> : <Link className="hidden rounded-xl px-3 py-3 text-sm text-blue-700 sm:block" href="/tableau-de-bord/accueil">Vue d’ensemble</Link>}</div></header>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
      <label htmlFor={panel ? "coach-panel-provider" : "coach-provider"}>Fournisseur IA</label>
      <select id={panel ? "coach-panel-provider" : "coach-provider"} value={provider} disabled={busy} onChange={event => void selectProvider(event.target.value as "openai" | "meta")} className="min-h-11 rounded-lg border bg-transparent px-2">
        <option value="openai">OpenAI (par défaut)</option>
        <option value="meta" disabled={!metaAvailable}>Meta · Muse Spark{metaAvailable ? "" : " — non configuré"}</option>
      </select>
      <span className="text-xs text-slate-500">Choix enregistré pour cette conversation. Aucune bascule automatique.</span>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-6" role="log" aria-live="polite" aria-relevant="additions">
      {!messages.length ? <div className="mx-auto max-w-xl py-8"><p className="text-2xl font-semibold">Bonjour{name ? ` ${name}` : ""}.</p><p className="mt-2 text-xl text-slate-500">Qu’est-ce qu’on fait aujourd’hui ?</p><div className="mt-8 grid gap-3 sm:grid-cols-2">{["☀️ Mon topo", "À quoi dois-je répondre ?", "Montre-moi ma journée.", "Trouve un client."].map(suggestion => <button type="button" disabled={busy} key={suggestion} onClick={() => { if (suggestion === "Trouve un client." || suggestion === "Ajoute une tâche.") setText(suggestion === "Trouve un client." ? "Trouve " : "Rappelle-moi de "); else void submit(suggestion); }} className="min-h-14 rounded-2xl border border-slate-200 p-4 text-left text-sm hover:border-blue-400 dark:border-slate-800">{suggestion}</button>)}</div></div> : messages.map((message, index) => <div key={message.id} className="mb-6 space-y-4"><div className="ml-auto max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-blue-600 px-4 py-3 text-white">{message.text}</div>{message.reply ? <div className="max-w-full space-y-3"><p className="whitespace-pre-wrap break-words leading-relaxed">{message.reply.text}</p>{message.reply.cards.map(card => card.kind === "connection" ? <ConnectionCard key={card.id} card={card} /> : <div key={`${card.kind}-${card.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800"><div className="min-w-0"><Link href={card.href} download={card.download} prefetch={card.download ? false : undefined} onClick={event => { if (card.kind === "email" || card.kind === "event") { event.preventDefault(); void send(`Voir : ${card.title}`,undefined,undefined,undefined,card.id); } }} className="break-words font-semibold text-blue-700">{card.title}<ArrowUpRight className="ml-1 inline h-4 w-4" /></Link>{card.detail ? <p className="mt-1 text-sm text-slate-500">{card.detail}</p> : null}</div>{card.phone ? <a href={`tel:${card.phone.replace(/[^+\d]/g, "")}`} className="shrink-0 rounded-xl border px-3 py-3 text-sm">Appeler</a> : null}{card.kind === "task" ? <button disabled={busy} className="shrink-0 rounded-xl border px-3 py-3 text-sm" onClick={() => void submit(`Marque la tâche « ${card.title} » comme faite.`, undefined, card.id)}>Terminer</button> : null}</div>)}{message.reply.choices && index === messages.length - 1 ? <div className="grid gap-2">{message.reply.choices.map(choice => <button disabled={busy} type="button" key={choice.id} onClick={() => void submit(choice.label, choice.id)} className="min-h-12 rounded-xl border border-blue-300 px-4 py-3 text-left">{choice.label}</button>)}</div> : null}{message.reply.approval && !message.reply.draft ? <Approval approval={message.reply.approval} active={index === messages.length - 1} /> : null}{message.reply.profileUpdate ? <ProfileUpdate proposal={message.reply.profileUpdate} active={index === messages.length - 1} /> : null}{message.reply.draft ? <EmailDraft draft={message.reply.draft} approval={message.reply.approval} active={index === messages.length - 1} /> : null}</div> : null}</div>)}
      {busy ? <p className="flex items-center gap-2 text-sm text-slate-500" role="status"><Loader2 className="h-4 w-4 animate-spin" />IACourtier travaille…</p> : null}<div ref={bottom} />
    </div>
    <footer className="shrink-0 border-t border-slate-200 bg-white px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 dark:border-slate-800 dark:bg-slate-950">
      {error ? <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); void submit(); }}><label className="sr-only" htmlFor={panel ? "coach-panel-text" : "coach-text"}>Ton message</label><textarea id={panel ? "coach-panel-text" : "coach-text"} value={text} onChange={event => setText(event.target.value)} maxLength={12000} rows={2} placeholder="Écrire un message…" disabled={busy} className="min-h-14 min-w-0 flex-1 resize-none rounded-2xl border border-slate-300 bg-transparent p-3 text-base" onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} /><button type="submit" aria-label="Envoyer" disabled={busy || !text.trim()} className="flex min-h-14 min-w-14 items-center justify-center rounded-2xl bg-blue-600 text-white disabled:opacity-40"><Send className="h-5 w-5" /></button></form>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <button type="button" aria-pressed={spokenReplies} onClick={() => setSpokenReplies(!spokenReplies)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border px-3">{spokenReplies ? <Volume2 size={16} /> : <VolumeX size={16} />}Réponses vocales</button>
        <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={autoSend} onChange={event => setAutoSend(event.target.checked)} />Envoyer après une pause</label>
        {spokenReplies ? <button type="button" className="min-h-11 rounded-xl border px-3" onClick={() => readReply([...messages].reverse().find(message => message.reply)?.reply?.text || "Test vocal IACourtier. La voix de ton appareil est prête.")}>{messages.some(message => message.reply) ? "Réécouter" : "Tester la voix"}</button> : null}
        {speechState === "speaking" ? <button type="button" onClick={stopSpeech} className="min-h-11 rounded-xl border px-3">Arrêter la voix</button> : null}
      </div>
      {speechMessage ? <p role="status" className="mt-1 text-xs text-slate-500">{speechMessage}</p> : null}
      <div className="mt-2">{!busy ? <VoiceDictationButton key={`${voice}-${messages.length}`} autoStart={voice > 0} autoStopAfterPause={autoSend} onStateChange={state => { if (state === "starting") { stopSpeech(); dictationBase.current = text; } }} onTranscript={value => { const combined = [dictationBase.current, value].filter(Boolean).join(" "); consumeVoice(); if (autoSend) void submit(combined); else setText(combined); }} onLiveTranscript={value => setText([dictationBase.current, value].filter(Boolean).join(" "))} label="Microphone" /> : null}</div>
    </footer>
  </section>;
}
function ConnectionCard({card}:{card:CoachCard}) {
  const {busy,send,connectionAction}=useConversation();
  const c=card.connection;
  if(!c)return null;
  const labels={offered:"Autorisation à confirmer",pending:"En attente du fournisseur",verifying:"Vérification serveur en cours",verified:"Connexion vérifiée",failed:"Échec — connexion non confirmée",cancelled:"Demande annulée",disconnected:"Déconnecté",connected:"Autorisation enregistrée",reconnect:"Reconnexion nécessaire",unavailable:"Intégration non disponible"};
  const provider=c.provider === "google" ? "Google" : "Microsoft";
  const reconnect=()=>send(`Reconnecte le compte ${provider} ${c.email}.`);
  return <article aria-label={`Connexion ${card.title}`} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
    <h3 className="break-words font-semibold">{card.title}</h3>
    <p role="status" className="text-sm font-medium">{labels[c.status]}</p>
    <p className="whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{card.detail}</p>
    {c.verifiedAt ? <p className="text-xs text-slate-500">Vérification : {new Date(c.verifiedAt).toLocaleString("fr-CA")}</p> : null}
    <div className="flex flex-wrap gap-2">
      {c.provider === "centris" ? <Link href={card.href} className="min-h-11 rounded-xl border px-4 py-3 text-sm">Préparer un dossier dans le CRM</Link> : c.action === "inspect" ? <>
        <button type="button" disabled={busy} onClick={()=>void reconnect()} className="min-h-11 rounded-xl border px-4">Reconnecter via {provider}</button>
        {c.status !== "disconnected" ? <button type="button" disabled={busy} onClick={()=>void send(`Déconnecte le compte ${c.email}.`)} className="min-h-11 rounded-xl border px-4">Déconnecter ce compte</button> : null}
      </> : ["offered","failed"].includes(c.status) ? <>
        <button type="button" disabled={busy} onClick={()=>void connectionAction(card.id,c.action === "connect" ? "start" : "confirm")} className="min-h-11 rounded-xl bg-blue-600 px-4 text-white disabled:opacity-40">{c.action === "connect" ? `Autoriser via ${provider}` : "Confirmer la déconnexion et révocation"}</button>
        <button type="button" disabled={busy} onClick={()=>void connectionAction(card.id,"cancel")} className="min-h-11 rounded-xl border px-4">Annuler</button>
      </> : c.status === "pending" ? <button type="button" disabled={busy} onClick={()=>void connectionAction(card.id,"cancel")} className="min-h-11 rounded-xl border px-4">Annuler la demande</button> : ["disconnected","reconnect"].includes(c.status) && c.email ? <button type="button" disabled={busy} onClick={()=>void reconnect()} className="min-h-11 rounded-xl border px-4">Reconnecter via {provider}</button> : null}
      <Link href="/tableau-de-bord/reglages/connexions" className="min-h-11 rounded-xl px-4 py-3 text-sm text-blue-700">Réglages → Connexions</Link>
    </div>
  </article>;
}
function EmailDraft({ draft, approval, active }: { draft: NonNullable<CoachReply["draft"]>; approval?: CoachReply["approval"]; active: boolean }) {
  const { send, busy } = useConversation();
  const [recipient,setRecipient]=useState(draft.recipient);
  const [signature,setSignature]=useState(draft.signature || "");
  const [accountId,setAccountId]=useState(draft.accountId || "");
  const [subject, setSubject] = useState(draft.subject);
  const [message, setMessage] = useState(draft.message);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const dirty = subject !== draft.subject || message !== draft.message || recipient !== draft.recipient || signature !== (draft.signature || "") || accountId !== (draft.accountId || "");
  return <div className="space-y-3 rounded-2xl border border-slate-200 p-4"><label className="block text-sm">À<input aria-label="Destinataire du brouillon" readOnly={!editing || !active} value={recipient} maxLength={2000} onChange={event=>setRecipient(event.target.value)} className="mt-1 w-full rounded-lg border bg-transparent p-2 text-base" /></label><label className="block text-sm">Compte expéditeur<select aria-label="Compte expéditeur du brouillon" disabled={!editing || !active || busy} value={accountId} onChange={event=>setAccountId(event.target.value)} className="mt-1 w-full rounded-lg border bg-transparent p-2 text-base">{draft.accounts?.length ? draft.accounts.map(account=><option key={account.id} value={account.id}>{account.email}</option>) : <option value={accountId}>{draft.sender || "Compte connecté"}</option>}</select></label><label className="block text-sm">Objet<input aria-label="Objet du brouillon" readOnly={!editing || !active} value={subject} maxLength={200} onChange={event => setSubject(event.target.value)} className="mt-1 w-full rounded-lg border bg-transparent p-2 text-base" /></label><textarea aria-label="Message du brouillon" readOnly={!editing || !active} value={message} maxLength={12000} onChange={event => setMessage(event.target.value)} rows={8} className="w-full rounded-xl border bg-transparent p-3 text-base" /><label className="block text-sm">Signature<textarea aria-label="Signature du brouillon" readOnly={!editing || !active} value={signature} maxLength={4000} rows={4} onChange={event=>setSignature(event.target.value)} className="mt-1 w-full rounded-xl border bg-transparent p-3 text-base" /></label><div className="flex flex-wrap gap-2"><button type="button" disabled={!active || busy} onClick={() => setEditing(value => !value)} className="min-h-11 rounded-xl border px-4">{editing ? "Terminer" : "Modifier"}</button>{approval && active ? <><button type="button" disabled={busy || !subject.trim() || !message.trim()} className="min-h-11 rounded-xl bg-blue-600 px-4 text-white disabled:opacity-40" onClick={() => void send(dirty ? "Enregistrer le brouillon modifié." : "Envoyer le courriel présenté.",undefined,undefined,{ id:approval.id,mode:dirty ? "edit" : "confirm",...(dirty ? { subject,message,recipient,signature,accountId } : {}) })}>{dirty ? "Enregistrer l’aperçu" : "Envoyer"}</button><button type="button" disabled={busy} className="min-h-11 rounded-xl border px-4" onClick={() => void send("Annuler le brouillon.",undefined,undefined,{ id:approval.id,mode:"cancel" })}>Annuler</button></> : null}<button type="button" className="min-h-11 rounded-xl border px-4" onClick={() => { void navigator.clipboard.writeText(`À : ${recipient}\nObjet : ${subject}\n\n${message}\n\n${signature}`).then(() => setNotice("Copié.")).catch(() => setNotice("Copie indisponible. Sélectionne le texte manuellement.")); }}>Copier</button></div><p role="status" className="text-xs text-slate-500">{notice || (active ? "Aucun envoi avant confirmation. Les modifications doivent être enregistrées dans un nouvel aperçu." : "Aperçu précédent — utilise la dernière réponse d’IACourtier.")}</p></div>;
}


function ProfileUpdate({proposal,active}:{proposal:NonNullable<CoachReply["profileUpdate"]>;active:boolean}) {
  const {send,busy}=useConversation();
  return <div className="space-y-3 rounded-2xl border border-slate-200 p-4"><p className="font-semibold">Proposition pour ton profil professionnel</p><p className="whitespace-pre-wrap break-words">{proposal.value}</p>{active ? <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className="min-h-11 rounded-xl bg-blue-600 px-4 text-white" onClick={()=>void send("Enregistrer dans mon profil professionnel.",undefined,undefined,{id:proposal.id,mode:"profile_confirm"})}>Enregistrer dans mon profil</button><button type="button" disabled={busy} className="min-h-11 rounded-xl border px-4" onClick={()=>void send("Annuler la proposition de profil.",undefined,undefined,{id:proposal.id,mode:"profile_cancel"})}>Annuler</button></div> : null}</div>;
}

function Approval({ approval, active }: { approval: NonNullable<CoachReply["approval"]>; active: boolean }) {
  const { send,busy } = useConversation();
  return active ? <div className="flex flex-wrap gap-2"><button disabled={busy} className="min-h-12 rounded-xl bg-blue-600 px-4 text-white" onClick={() => void send(approval.label,undefined,undefined,{ id:approval.id,mode:"confirm" })}>{approval.label}</button><button disabled={busy} className="min-h-12 rounded-xl border px-4" onClick={() => void send("Annuler cet aperçu.",undefined,undefined,{ id:approval.id,mode:"cancel" })}>Annuler</button></div> : null;
}

export function CoachTaskActions({ id, title, completed }: { id: string; title: string; completed: boolean }) {
  const { send, busy, launch } = useConversation();
  return <button type="button" disabled={completed || busy} onClick={() => { launch(); void send(`Marque « ${title} » comme faite.`, undefined, id); }} className="min-h-12 rounded-xl bg-blue-600 px-5 font-semibold text-white disabled:opacity-50">{completed ? "Terminée" : "Marquer comme faite"}</button>;
}
