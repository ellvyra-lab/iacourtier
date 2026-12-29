import assert from "node:assert/strict";
import test from "node:test";
import { database, loader } from "./helpers/connected-test-harness.mjs";

const { readAllCrmPages } = loader()("@/lib/server/crm-pagination");

test("une limite Supabase inférieure à la taille demandée ne tronque pas le CRM", async () => {
  const contacts = Array.from({ length: 2188 }, (_, number) => ({ id: number }));
  const result = await readAllCrmPages(async (from, to) => ({
    data: contacts.slice(from, Math.min(to + 1, from + 300)), error: null,
  }));
  assert.deepEqual(result.data, contacts);
});

test("un échec sur une page tardive ne renvoie jamais un résultat partiel", async () => {
  const error = { message: "database unavailable" };
  const result = await readAllCrmPages(async (from) => from === 0
    ? { data: [{ id: 1 }], error: null } : { data: null, error });
  assert.deepEqual(result, { data: null, error });
});

function setup() {
  const clients = Array.from({ length: 2188 }, (_, index) => ({
    id: String(index).padStart(5, "0"), user_id: "owner", first_name: "Contact",
    last_name: "Test" + index, email: "contact" + index + "@example.test",
    roles: [], tags: [], updated_at: "2026-01-01",
  }));
  const db = database({ clients: [...clients, { ...clients[2187], id: "foreign", user_id: "other" }],
    client_cases: [], client_case_clients: [], client_relationships: [], client_imports: [],
  });
  db.auth = { getUser: async () => ({ data: { user: { id: "owner" } } }) };
  // Emulate the row cap even if the route forgets pagination.
  const from = db.from.bind(db);
  db.from = table => {
    const query = from(table);
    if (table === "clients") query.limit(1000);
    return query;
  };
  return { db, load: loader({ "@/lib/supabase/server": { createSupabaseServerClient: async () => db } }) };
}

test("la recherche CRM retrouve le dernier des 2 188 contacts et exclut l'autre courtier", async () => {
  const { load } = setup();
  const { GET } = load("@/app/api/clients/route");
  const all = await GET(new Request("https://example.test/api/clients"));
  assert.equal(all.status, 200);
  const payload = await all.json();
  assert.equal(payload.clients.length, 2188);
  assert.ok(!payload.clients.some(c => c.id === "foreign"));
  const search = await GET(new Request("https://example.test/api/clients?q=contact2187%40example.test"));
  assert.deepEqual((await search.json()).clients.map(c => c.id), ["02187"]);
});

test("réimport CSV : analyse et confirmation détectent le contact situé après la limite de 1 000", async () => {
  const { load, db } = setup();
  const analyze = load("@/app/api/client-import/analyze/route").POST;
  const confirm = load("@/app/api/client-import/confirm/route").POST;
  const csv = new File(["Prénom,Nom,Email\nContact,Test2187,contact2187@example.test\n"], "contacts.csv", { type: "text/csv" });
  const analysisForm = new FormData();
  analysisForm.set("file", csv);
  const preview = await analyze(new Request("https://example.test/api/client-import/analyze", { method: "POST", body: analysisForm }));
  assert.equal(preview.status, 200);
  const payload = await preview.json();
  assert.equal(payload.preview.summary.newClients, 0);
  assert.equal(payload.preview.summary.existingClients, 1);
  const form = new FormData();
  form.set("file", csv);
  form.set("fingerprint", payload.file.fingerprint);
  form.set("decisions", JSON.stringify({ certainAction: "merge", ambiguousAction: "review" }));
  const response = await confirm(new Request("https://example.test/api/client-import/confirm", { method: "POST", body: form }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.report.created, 0);
  assert.equal(result.report.mergedDuplicates, 1);
  assert.equal(db.tables.clients.length, 2189);
});
