import "server-only";
import { unconfiguredCentris, type CentrisConnection, type CentrisProvider } from "@/lib/centris/provider";

const fields = ["ListingKey","ListingId","City","UnparsedAddress","PropertyType","PropertySubType","StandardStatus","ListPrice","BedroomsTotal","BathroomsTotalInteger","LivingArea","YearBuilt","ModificationTimestamp"] as const;
const unavailable = { ...unconfiguredCentris, capabilities: [] };
class UnconfiguredCentrisProvider implements CentrisProvider {
  async getConnectionStatus(): Promise<CentrisConnection> { return unavailable; }
  async searchListings(): Promise<never> { throw new Error(unavailable.message); }
  async getListing(): Promise<never> { throw new Error(unavailable.message); }
  async getReferenceTables(): Promise<never> { throw new Error(unavailable.message); }
}
class InvalidCentrisProvider extends UnconfiguredCentrisProvider {
  async getConnectionStatus(): Promise<CentrisConnection> {
    return {status:"pending_authorization",label:"Autorisation à finaliser",message:"La configuration officielle est incomplète ou invalide. Demande les paramètres autorisés à Centris.",capabilities:[]};
  }
}

// Read-only RESO Web API adapter. These are administrator-supplied parameters
// from an authorized agreement, NOT a claim that Centris exposes this endpoint.
// Beta is explicitly bound to one authenticated user, no shared broker account.
class ResoCentrisProvider implements CentrisProvider {
  constructor(private base: URL, private token: string, private fetcher: typeof fetch) {}
  private async properties(params: Record<string,string>) {
    const url = new URL("Property",this.base);
    for(const [key,value] of Object.entries(params))url.searchParams.set(key,value);
    const response = await this.fetcher(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+this.token,Accept:"application/json"}});
    if(!response.ok){await response.body?.cancel();throw new Error("Le service autorisé refuse l’accès ou est indisponible.");}
    if(!response.body)throw new Error("Réponse Centris vide.");
    const reader=response.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
    let length=0, text="";
    try {
      for(;;){const {done,value}=await reader.read();if(done){text+=decoder.decode();break;}length+=value.byteLength;if(length>2_000_000)throw new Error("Réponse Centris trop volumineuse.");text+=decoder.decode(value,{stream:true});}
    } finally {await reader.cancel().catch(()=>{});}
    const parsed=JSON.parse(text);
    if(!Array.isArray(parsed?.value)||parsed.value.some((item:unknown)=>!item||typeof item!=="object"||Array.isArray(item)))throw new Error("Format RESO non reconnu.");
    return parsed.value.slice(0,Number(params.$top || 25)).map((item:Record<string,unknown>)=>{
      const selected: Record<string,unknown> = {};
      for (const key of fields) {
        const value=item[key];
        if(typeof value==="string")selected[key]=value.slice(0,1000);
        else if((typeof value==="number"&&Number.isFinite(value))||value===null)selected[key]=value;
      }
      return selected;
    }) as Record<string,unknown>[];
  }
  async getConnectionStatus():Promise<CentrisConnection>{
    try {
      await this.properties({$top:"1",$select:"ListingKey"});
      return {status:"officially_connected",label:"Accès officiel vérifié",message:"Le flux autorisé répond. La lecture des inscriptions est disponible; aucune saisie ou transmission automatique n’est activée.",capabilities:["searchListings","getListing"]};
    } catch {return {status:"error",label:"Accès non vérifié",message:"Le flux officiel ne répond pas correctement. Vérifie l’autorisation, le jeton et les paramètres fournis par Centris.",capabilities:[]};}
  }
  async searchListings(query:Record<string,string>){
    const clauses:string[]=[];
    const safe=(s:string)=>"'"+s.trim().slice(0,120).replace(/'/g,"''")+"'";
    if(query.city?.trim())clauses.push("City eq "+safe(query.city));
    if(query.listingId?.trim())clauses.push("ListingId eq "+safe(query.listingId));
    if(query.listingKey?.trim())clauses.push("ListingKey eq "+safe(query.listingKey));
    if(!clauses.length)throw new Error("Précise une ville ou un numéro d’inscription.");
    const requested=Number(query.limit || 25);
    const limit=Number.isInteger(requested)?Math.min(25,Math.max(1,requested)):25;
    return this.properties({$top:String(limit),$select:fields.join(","),$filter:clauses.join(" and ")});
  }
  async getListing(id:string){const [listing]=await this.searchListings({listingKey:id,limit:"1"});if(!listing)throw new Error("Inscription introuvable.");return listing;}
  async getReferenceTables():Promise<never>{throw new Error("Tables de référence non activées dans cette intégration officielle.");}
}

export function centrisProvider(userId: string, fetcher: typeof fetch = fetch): CentrisProvider {
  if (!userId) throw new Error("Authentification requise.");
  if(process.env.CENTRIS_RESO_AUTHORIZED!=="true" || process.env.CENTRIS_RESO_USER_ID!==userId)return new UnconfiguredCentrisProvider();
  const token=process.env.CENTRIS_RESO_ACCESS_TOKEN?.trim();
  try {
    const base=new URL(process.env.CENTRIS_RESO_BASE_URL || "");
    if(!token || base.protocol!=="https:" || base.username || base.password || base.search || base.hash || base.port)throw new Error("Configuration invalide.");
    // Require explicit base, never accept a query URL or credentials from a user.
    if(!base.pathname.endsWith("/"))base.pathname+="/";
    return new ResoCentrisProvider(base,token,fetcher);
  } catch {return new InvalidCentrisProvider();}
}
