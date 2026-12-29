import { createSupabaseServerClient } from "@/lib/supabase/server";
import { centrisProvider } from "@/lib/server/connections/centris";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request:Request) {
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)return Response.json({error:"Session expirée."},{status:401});
  const params=new URL(request.url).searchParams;
  const city=params.get("city")?.trim()||"",listingId=params.get("listingId")?.trim()||"";
  if((!city&&!listingId)||city.length>120||listingId.length>120)return Response.json({error:"Précise une ville ou un numéro Centris valide."},{status:400});
  const provider=centrisProvider(user.id);
  const status=await provider.getConnectionStatus();
  if(status.status!=="officially_connected")return Response.json({error:status.message},{status:403});
  try {return Response.json({listings:await provider.searchListings({city,listingId,limit:"25"})},{headers:{"Cache-Control":"private, no-store"}});}
  catch {return Response.json({error:"Recherche officielle indisponible. Aucun résultat inventé."},{status:502});}
}
