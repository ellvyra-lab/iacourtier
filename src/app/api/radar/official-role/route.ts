import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadRoleCatalog, scanMunicipalityRole, type RoleCatalog, type RoleFilters } from "@/lib/prospecting/official-role";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Shared cache contains only the public government index, never CRM records.
// A city scan fetches the current published document when explicitly requested.
let catalogCache: { value: RoleCatalog; expiresAt: number } | null = null;
let pending: Promise<RoleCatalog> | null = null;
async function catalog() {
  if (catalogCache && catalogCache.expiresAt > Date.now()) return catalogCache.value;
  if (!pending) pending = loadRoleCatalog().then(value => {
    catalogCache = { value, expiresAt: Date.now() + (value.warnings.length ? 300_000 : 3_600_000) };
    return value;
  }).finally(() => { pending = null; });
  return pending;
}
function numberParam(params: URLSearchParams, key: string, min: number, max: number) {
  const s=params.get(key); if (!s?.trim()) return undefined;
  const n=Number(s); if(!Number.isFinite(n)||n<min||n>max)throw new Error("Critère numérique invalide.");
  return n;
}
export async function GET(request: Request) {
  const db=await createSupabaseServerClient();
  const { data:{ user } }=await db.auth.getUser();
  if(!user)return Response.json({error:"Connecte-toi pour consulter les données officielles."},{status:401});
  const params=new URL(request.url).searchParams, code=params.get("code");
  const type=params.get("type") || "all";
  let filters:RoleFilters;
  try {
    if(!["all","one","multi","no_building"].includes(type)||code&&!/^\d{5}$/.test(code))throw new Error("Municipalité ou type invalide.");
    filters={type:type as RoleFilters["type"],minValue:numberParam(params,"minValue",0,1e9),maxYear:numberParam(params,"maxYear",1700,2100),minLand:numberParam(params,"minLand",0,1e8)};
  } catch(error) {return Response.json({error:(error as Error).message},{status:400});}
  try {
    const index=await catalog();
    if (!code) return Response.json({ municipalities:index.municipalities.map(m=>({code:m.code,city:m.city,sourceKind:m.sources[0].kind,publishedAt:m.sources[0].publishedAt})),checkedAt:index.checkedAt,warnings:index.warnings });
    const entry=index.municipalities.find(m=>m.code===code);
    if(!entry)return Response.json({error:"Municipalité introuvable dans les index officiels."},{status:404});
    const result=await scanMunicipalityRole(entry,filters);
    return Response.json({...result,warnings:[...index.warnings,...result.warnings]});
  } catch(error) {
    return Response.json({error:error instanceof Error?error.message:"Source officielle indisponible."},{status:502});
  }
}
