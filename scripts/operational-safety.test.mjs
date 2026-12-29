import assert from "node:assert/strict";
import test from "node:test";
import { database, loader } from "./helpers/connected-test-harness.mjs";

const localDay = loader()("@/lib/connections/dates").localDay;
const envKeys = ["NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","CRON_SECRET","EMAIL_DELIVERY_MODE","EMAIL_API_KEY","EMAIL_FROM","BIRTHDAY_TEST_EMAIL","OPENAI_API_KEY","TWILIO_ACCOUNT_SID","TWILIO_AUTH_TOKEN","TWILIO_PHONE_NUMBER"];
function withEnvironment(values, fn) {
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  for (const key of envKeys) delete process.env[key];
  Object.assign(process.env, values);
  return Promise.resolve().then(fn).finally(() => {
    for (const key of envKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
}
const common = { NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "synthetic", CRON_SECRET: "synthetic-cron" };
const contactId = "11111111-1111-4111-8111-111111111111";
const birthDate = "1980-" + localDay().slice(5);
const contact = { user_id: "owner", contact_id: contactId, contact_name: "Camille Test", first_name: "Camille", email: "camille@example.test", birth_date: birthDate, consent: true, excluded: false };
function setup(seed, authenticated = true) {
  const db = database(seed);
  db.auth = { getUser: async () => ({ data: { user: authenticated ? { id: "owner" } : null } }) };
  const load = loader({
    "@/lib/supabase/server": { createSupabaseServerClient: async () => db },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => db },
    "@/lib/server/connections/accounts": { configurationReady: () => false, listAccounts: async () => [] },
    "@/lib/server/connections/centris": { centrisProvider: () => ({ getConnectionStatus: async () => ({ label: "Non connecté" }) }) },
  });
  return { db, load };
}
function cron() { return new Request("https://example.test/api/automations/birthdays", { headers: { authorization: "Bearer synthetic-cron" } }); }

test("simulation anniversaire : aucune livraison ni entrée historique qui bloquerait le vrai envoi", () => withEnvironment({ ...common, EMAIL_DELIVERY_MODE: "dry-run" }, async () => {
  const { db, load } = setup({ birthday_contacts: [contact], birthday_email_history: [] });
  const { GET } = load("@/app/api/automations/birthdays/route");
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("un envoi réel est interdit dans ce test"); };
  try {
    const response = await GET(cron());
    assert.equal(response.status, 200);
    const { report } = await response.json();
    assert.equal(report.sent, 0);
    assert.equal(report.simulated, 1);
    assert.equal(report.results[0].status, "simulé");
    assert.equal(db.tables.birthday_email_history.length, 0);
  } finally { globalThis.fetch = original; }
}));

test("mode réel : contact supprimé, modifié ou exclu du CRM ne peut plus recevoir d’automatisation", () => withEnvironment({ ...common, EMAIL_DELIVERY_MODE: "live", EMAIL_API_KEY: "synthetic", EMAIL_FROM: "test@example.test" }, async () => {
  for (const clients of [[], [{ id: contactId, user_id: "other", email: contact.email, birth_date: birthDate }], [{ id: contactId, user_id: "owner", email: "changed@example.test", birth_date: birthDate }], [{ id: contactId, user_id: "owner", email: contact.email, birth_date: birthDate, do_not_contact: true }]]) {
    const { db, load } = setup({ birthday_contacts: [contact], birthday_email_history: [], clients });
    const { GET } = load("@/app/api/automations/birthdays/route");
    const original = globalThis.fetch;
    let sent = 0;
    globalThis.fetch = async () => { sent++; throw new Error("un envoi réel est interdit dans ce test"); };
    try {
      const response = await GET(cron());
      const { report } = await response.json();
      assert.equal(report.staleContacts, 1);
      assert.equal(report.sent, 0);
      assert.equal(sent, 0);
      assert.equal(db.tables.birthday_email_history.length, 0);
    } finally { globalThis.fetch = original; }
  }
}));

test("état des connexions : distingue configuration et livraison, ne retourne aucune clé", () => withEnvironment({ ...common, OPENAI_API_KEY: "synthetic-openai", EMAIL_DELIVERY_MODE: "dry-run" }, async () => {
  const { load } = setup({});
  const response = await load("@/app/api/connections/route").GET();
  const data = await response.json();
  assert.deepEqual(data.operations, { aiConfigured: true, birthdayDeliveryConfigured: false, birthdayTestConfigured: false, scheduledJobsConfigured: true, twilioConfigured: false });
  assert.doesNotMatch(JSON.stringify(data), /synthetic/);
  const signedOut = setup({}, false);
  assert.equal((await signedOut.load("@/app/api/connections/route").GET()).status, 401);
}));
