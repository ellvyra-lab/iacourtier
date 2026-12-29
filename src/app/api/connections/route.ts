import { createSupabaseServerClient } from "@/lib/supabase/server";
import { configurationReady, listAccounts } from "@/lib/server/connections/accounts";
import { centrisProvider } from "@/lib/server/connections/centris";
export const dynamic = "force-dynamic";

// Configuration presence is not proof of successful delivery or API access.
function operationalConfiguration() {
  const present = (...keys: string[]) => keys.every(key => Boolean(process.env[key]?.trim()));
  return {
    aiConfigured: present("OPENAI_API_KEY"),
    birthdayDeliveryConfigured: process.env.EMAIL_DELIVERY_MODE === "live" && present("EMAIL_API_KEY", "EMAIL_FROM"),
    birthdayTestConfigured: present("BIRTHDAY_TEST_EMAIL"),
    scheduledJobsConfigured: present("CRON_SECRET"),
    twilioConfigured: present("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER"),
  };
}
export async function GET() {
  const db = await createSupabaseServerClient(); const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Session expirée." }, { status: 401 });
  const configured = { google: configurationReady("google"), microsoft: configurationReady("microsoft") };
  const centris = await centrisProvider(user.id).getConnectionStatus();
  try { return Response.json({ accounts: await listAccounts(user.id), configured, centris, operations: operationalConfiguration() }); }
  catch (error) { return Response.json({ accounts: [], configured: {google:false,microsoft:false}, centris, error: error instanceof Error ? error.message : "Connexions indisponibles." }, { status: 503 }); }
}
