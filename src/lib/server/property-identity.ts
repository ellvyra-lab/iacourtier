import "server-only";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

const fields = { address: "address", city: "city", postalCode: "postal_code", propertyType: "property_type", lotNumber: "lot_number" } as const;

// Existing listing facts are projections of the same property, not a second
// address book. Never change a client's personal address or signed documents.
export async function synchronizePropertyIdentity(
  db: Awaited<ReturnType<typeof createSupabaseServerClient>>, userId: string,
  propertyId: string, previousAddress: string | null, values: Record<string, unknown>,
) {
  const { data: listings, error } = await db.from("seller_listings").select("id").eq("property_id", propertyId).eq("user_id", userId);
  if (error) throw new Error("La propriété est enregistrée, mais ses fiches liées n’ont pas pu être synchronisées. Réessaie l’enregistrement.");
  for (const listing of listings || []) {
    for (const [key, column] of Object.entries(fields)) {
      if (!(column in values)) continue;
      const { error: factError } = await db.from("seller_listing_facts").update({ value: values[column] || "", status: values[column] ? "confirmed" : "missing", source_label: "Correction du courtier — propriété liée", updated_at: new Date().toISOString() }).eq("listing_id", listing.id).eq("user_id", userId).eq("fact_key", key);
      if (factError) throw new Error("La propriété est enregistrée, mais une fiche liée n’a pas été synchronisée. Réessaie l’enregistrement.");
    }
  }
  if (typeof values.address === "string" && previousAddress) {
    const { data: cases, error: readError } = await db.from("client_cases").select("id,title").eq("property_id", propertyId).eq("user_id", userId);
    if (readError) throw new Error("L’adresse est enregistrée, mais les titres liés n’ont pas pu être vérifiés.");
    const comparable = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.\s,]/g, "");
    for (const item of cases || []) {
      if (typeof item.title !== "string" || !item.title.startsWith("Vente — ") || comparable(item.title.slice(8)) !== comparable(previousAddress)) continue;
      const { data: saved, error: titleError } = await db.from("client_cases").update({ title: `Vente — ${values.address}`, updated_at: new Date().toISOString() }).eq("id", item.id).eq("property_id", propertyId).eq("user_id", userId).eq("title", item.title).select("id").maybeSingle();
      if (titleError || !saved) throw new Error("L’adresse est enregistrée, mais le titre du dossier n’a pas été synchronisé. Recharge la fiche avant de réessayer.");
    }
  }
}
