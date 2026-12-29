import { generateClientCommunication, type CommunicationTone } from "@/lib/client-communication/engine";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readAllCrmPages } from "@/lib/server/crm-pagination";
import { localDay } from "@/lib/connections/dates";

export const runtime = "nodejs";

type BirthdayContact = {
  user_id: string;
  contact_id: string;
  contact_name: string;
  first_name: string;
  email: string | null;
  birth_date: string;
  consent: boolean;
  excluded: boolean;
};

type Tone = Extract<CommunicationTone, "chaleureux" | "professionnel" | "amical">;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validTones: Tone[] = ["chaleureux", "professionnel", "amical"];

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "Bonjour";
}

function isConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function dashboardUser() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
}

function birthdayMessage(contact: BirthdayContact, tone: Tone) {
  const output = generateClientCommunication({
    clientType: "les_deux",
    journeyStage: "anniversaire client",
    channel: "courriel",
    objective: "Souhaiter un bon anniversaire de façon humaine, relationnelle et non promotionnelle.",
    warmth: "tiède",
    context: { clientName: contact.contact_name, firstName: contact.first_name },
    tone,
    length: "courte",
  });
  return {
    subject: `Bonne fête ${contact.first_name} 🎉`,
    message: output.mainMessage,
  };
}

async function sendEmail(to: string, subject: string, message: string) {
  const mode = process.env.EMAIL_DELIVERY_MODE || "dry-run";
  if (mode !== "live") return { ok: true, providerId: "dry-run", simulated: true };

  const apiKey = process.env.EMAIL_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error("EMAIL_API_KEY et EMAIL_FROM sont requis en mode live.");

  const response = await fetch(process.env.EMAIL_API_URL || "https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text: message }),
  });
  const payload = await response.json().catch(() => ({})) as { id?: string; message?: string };
  if (!response.ok) throw new Error(payload.message || `Le fournisseur de courriel a répondu ${response.status}.`);
  return { ok: true, providerId: payload.id || "accepted", simulated: false };
}

async function recordHistory(input: {
  contact: BirthdayContact;
  destination: string;
  subject: string;
  message: string;
  status: "envoyé" | "échoué";
  error?: string;
  testMode: boolean;
}) {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("birthday_email_history").insert({
    user_id: input.contact.user_id,
    contact_id: input.contact.contact_id,
    contact_name: input.contact.contact_name,
    sent_at: new Date().toISOString(),
    type: "anniversaire",
    channel: "courriel",
    subject: input.subject,
    status: input.status,
    message: input.message,
    error: input.error || null,
    year: Number(localDay().slice(0, 4)),
    test_mode: input.testMode,
    destination: input.destination,
  });
  if (error) throw new Error("Le journal des anniversaires est indisponible.");
}

async function processContact(contact: BirthdayContact, destination: string, tone: Tone, testMode: boolean) {
  const { subject, message } = birthdayMessage(contact, tone);
  try {
    const delivery = await sendEmail(destination, subject, message);
    // A dry-run must never reserve the yearly send or show up as delivered.
    if (delivery.simulated) return { contactId: contact.contact_id, contactName: contact.contact_name, destination, subject, message, status: "simulé", ...delivery };
    try {
      await recordHistory({ contact, destination, subject, message, status: "envoyé", testMode });
    } catch {
      return { contactId: contact.contact_id, contactName: contact.contact_name, destination, subject, message, status: "à vérifier", error: "Le fournisseur a accepté l’envoi mais le journal n’a pas été confirmé. Ne relance pas avant vérification.", ...delivery };
    }
    return { contactId: contact.contact_id, contactName: contact.contact_name, destination, subject, message, status: "envoyé", ...delivery };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Erreur d’envoi inconnue.";
    await recordHistory({ contact, destination, subject, message, status: "échoué", error: reason, testMode });
    return { contactId: contact.contact_id, contactName: contact.contact_name, destination, subject, message, status: "échoué", error: reason };
  }
}

async function dailyRun() {
  if (!isConfigured()) throw new Error("Supabase n’est pas configuré.");
  const admin = createSupabaseAdminClient();
  const now = new Date();
  const day = localDay(now);
  const monthDay = day.slice(5);
  const year = Number(day.slice(0, 4));
  const { data, error } = await readAllCrmPages((from, to) => admin.from("birthday_contacts").select("*").order("user_id").order("contact_id").range(from, to));
  if (error) throw error;

  const contacts = (data || []) as BirthdayContact[];
  const birthdays = contacts.filter((contact) => contact.birth_date.slice(5, 10) === monthDay);
  const report = { birthdaysToday: birthdays.length, sent: 0, simulated: 0, uncertain: 0, failed: 0, blocked: 0, staleContacts: 0, missingEmails: 0, missingConsents: 0, results: [] as unknown[] };

  for (const contact of birthdays) {
    if (!contact.email || !EMAIL_PATTERN.test(contact.email)) {
      report.missingEmails += 1;
      report.blocked += 1;
      continue;
    }
    if (!contact.consent || contact.excluded) {
      report.missingConsents += 1;
      report.blocked += 1;
      continue;
    }
    // The old local list is not the source of truth for live communications.
    // Re-check the current CRM contact, owner, consent ledger and exclusions.
    if (process.env.EMAIL_DELIVERY_MODE === "live") {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contact.contact_id)) {
        report.staleContacts += 1; report.blocked += 1; continue;
      }
      const { data: current, error: currentError } = await admin.from("clients")
        .select("id,email,birth_date,do_not_contact")
        .eq("user_id", contact.user_id).eq("id", contact.contact_id).maybeSingle();
      if (currentError) throw currentError;
      if (!current || current.do_not_contact || current.email?.trim().toLowerCase() !== contact.email.trim().toLowerCase() || current.birth_date !== contact.birth_date) {
        report.staleContacts += 1; report.blocked += 1; continue;
      }
    }
    const { data: existing, error: historyError } = await admin
      .from("birthday_email_history")
      .select("id")
      .eq("user_id", contact.user_id)
      .eq("contact_id", contact.contact_id)
      .eq("year", year)
      .eq("test_mode", false)
      .eq("status", "envoyé")
      .maybeSingle();
    if (historyError) throw historyError;
    if (existing) continue;

    const result = await processContact(contact, contact.email, "chaleureux", false);
    report.results.push(result);
    if (result.status === "envoyé") report.sent += 1;
    else if (result.status === "simulé") report.simulated += 1;
    else if (result.status === "à vérifier") report.uncertain += 1;
    else report.failed += 1;
  }
  return report;
}

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return Response.json({ error: "Accès cron non autorisé." }, { status: 401 });
  }
  try {
    return Response.json({ ok: true, ranAt: new Date().toISOString(), report: await dailyRun() });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Erreur cron." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await dashboardUser();
  if (!user) return Response.json({ error: "Authentification requise." }, { status: 401 });
  if (!isConfigured()) return Response.json({ error: "Supabase n’est pas configuré." }, { status: 503 });

  const body = await request.json() as {
    action?: "sync" | "test" | "status";
    contacts?: Array<{ id: string; name: string; email?: string; birthDate?: string; consent: boolean; excluded: boolean }>;
    contact?: { id: string; name: string; email?: string; birthDate?: string; consent: boolean; excluded: boolean };
    testEmail?: string;
    tone?: Tone;
  };
  const admin = createSupabaseAdminClient();

  if (body.action === "sync") {
    const contacts = (body.contacts || []).filter((contact) => contact.birthDate).map((contact) => ({
      user_id: user.id,
      contact_id: contact.id,
      contact_name: contact.name,
      first_name: firstName(contact.name),
      email: contact.email || null,
      birth_date: contact.birthDate,
      consent: contact.consent,
      excluded: contact.excluded,
      updated_at: new Date().toISOString(),
    }));
    if (contacts.length) {
      const { error } = await admin.from("birthday_contacts").upsert(contacts, { onConflict: "user_id,contact_id" });
      if (error) return Response.json({ error: error.message }, { status: 500 });
    }
    const activeIds = new Set(contacts.map((contact) => contact.contact_id));
    const { data: existing } = await admin.from("birthday_contacts").select("contact_id").eq("user_id", user.id);
    const staleIds = (existing || []).map((contact) => String(contact.contact_id)).filter((id) => !activeIds.has(id));
    if (staleIds.length) {
      await Promise.all(staleIds.map((contactId) =>
        admin.from("birthday_contacts").delete().eq("user_id", user.id).eq("contact_id", contactId)
      ));
    }
    return Response.json({ ok: true, synced: contacts.length, removed: staleIds.length });
  }

  if (body.action === "test") {
    const allowedEmail = process.env.BIRTHDAY_TEST_EMAIL?.trim().toLowerCase();
    const requestedEmail = body.testEmail?.trim().toLowerCase();
    if (!allowedEmail || !requestedEmail || requestedEmail !== allowedEmail) {
      return Response.json({ error: "L’adresse doit correspondre exactement à BIRTHDAY_TEST_EMAIL." }, { status: 400 });
    }
    if (!body.contact) return Response.json({ error: "Choisissez un contact." }, { status: 400 });
    const tone = body.tone && validTones.includes(body.tone) ? body.tone : "chaleureux";
    const contact: BirthdayContact = {
      user_id: user.id,
      contact_id: body.contact.id,
      contact_name: body.contact.name,
      first_name: firstName(body.contact.name),
      email: body.contact.email || null,
      birth_date: new Date().toISOString().slice(0, 10),
      consent: body.contact.consent,
      excluded: body.contact.excluded,
    };
    const result = await processContact(contact, allowedEmail, tone, true);
    return Response.json({ ok: result.status === "envoyé" || result.status === "simulé", testMode: true, realContactUpdated: false, result }, { status: result.status === "envoyé" || result.status === "simulé" ? 200 : 502 });
  }

  const now = new Date();
  const todayDate = localDay(now);
  const today = todayDate.slice(5);
  const year = Number(todayDate.slice(0, 4));
  const [contactsResult, historyResult] = await Promise.all([
    readAllCrmPages((from, to) => admin.from("birthday_contacts").select("*").eq("user_id", user.id).order("contact_id").range(from, to)),
    readAllCrmPages((from, to) => admin.from("birthday_email_history").select("*").eq("user_id", user.id).eq("year", year).order("sent_at", { ascending: false }).order("id").range(from, to)),
  ]);
  if (contactsResult.error || historyResult.error) return Response.json({ error: "Impossible de lire le journal des anniversaires. Vérifie la configuration Supabase." }, { status: 503 });
  const contacts = contactsResult.data, history = historyResult.data;
  const typedContacts = (contacts || []) as BirthdayContact[];
  const todayContacts = typedContacts.filter((contact) => contact.birth_date.slice(5, 10) === today);
  const sent = (history || []).filter((item) => !item.test_mode && item.status === "envoyé" && localDay(new Date(item.sent_at)) === todayDate).length;
  const next = typedContacts
    .map((contact) => ({ ...contact, nextDate: nextBirthday(contact.birth_date) }))
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate))[0];
  return Response.json({
    birthdaysToday: todayContacts.length,
    sent,
    blocked: todayContacts.filter((contact) => !contact.consent || contact.excluded || !contact.email || !EMAIL_PATTERN.test(contact.email)).length,
    missingEmails: todayContacts.filter((contact) => !contact.email || !EMAIL_PATTERN.test(contact.email)).length,
    missingConsents: todayContacts.filter((contact) => !contact.consent || contact.excluded).length,
    nextBirthday: next ? { name: next.contact_name, date: next.nextDate } : null,
    latest: (history || []).slice(0, 10),
  });
}

function nextBirthday(birthDate: string) {
  const today = localDay();
  const monthDay = birthDate.slice(5, 10);
  const year = Number(today.slice(0, 4));
  // February 29 is held for a real leap day; no silent shift to another date.
  for (let candidateYear = year; candidateYear < year + 8; candidateYear++) {
    const candidate = `${candidateYear}-${monthDay}`;
    if (candidate >= today && new Date(`${candidate}T12:00:00Z`).toISOString().slice(0, 10) === candidate) return candidate;
  }
  return "";
}
