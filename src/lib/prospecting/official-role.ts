/**
 * Québec open assessment rolls. Only property attributes published in the
 * official open files are returned. No cross-reference to owner identities.
 * Field definitions: MAMH, Guide sur les données du rôle en format ouvert,
 * page 6 (RL0311A = dwellings; RL0306A = storeys; RL0201Gx is registration).
 */
export const ROLE_DATASET = "https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec";
export const ROLE_INDEX = "https://mamh.gouv.qc.ca/role/indexRole.csv";
const ANNUAL_FALLBACK = "https://donneesouvertes.affmunqc.net/role/indexRole2026.csv";
const CATALOG = "https://www.donneesquebec.ca/recherche/api/3/action/package_show?id=061c8cb7-ca4e-45be-a990-61fce7e7d2dc";
const INDEX_LIMIT = 4 * 1024 * 1024;
const ROLE_LIMIT = 64 * 1024 * 1024;
const MAX_RESULTS = 50;
const ID_PATTERN = /^\d{5}$/;
type Fetcher = typeof fetch;

export type RoleSource = {
  code: string; city: string; url: string; kind: "quarterly" | "annual";
  publishedAt: string | null; year: number | null;
};
export type MunicipalityRole = {
  code: string; city: string; sources: RoleSource[];
};
export type RoleCatalog = { municipalities: MunicipalityRole[]; checkedAt: string; warnings: string[] };
export type RoleFilters = { type: "all" | "one" | "multi" | "no_building"; minValue?: number; maxYear?: number; minLand?: number };
export type PublicProperty = {
  address: string; street: string; usageCode: string; dwellings: number | null;
  storeys: number | null; builtYear: number | null; yearEstimated: boolean | null;
  landArea: number | null; landValue: number | null; buildingValue: number | null;
  totalValue: number | null; previousValue: number | null; marketReferenceDate: string | null;
};
export type RoleSummary = {
  scanned: number; matched: number; valuesCount: number; averageValue: number | null;
  oneDwelling: number; multiDwelling: number; datedConstruction: number;
  partial: boolean; fiscalYear: number | null; records: PublicProperty[];
  streets: Array<{ street: string; count: number; averageValue: number | null }>;
};
export type RoleScanResult = RoleSummary & {
  city: string; code: string; source: RoleSource; checkedAt: string; warnings: string[];
};

function allowedUrl(value: string): URL {
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) throw new Error("Adresse de source officielle invalide.");
  const host = u.hostname.replace(/^www\./, "");
  if (host === "donneesquebec.ca" && u.pathname === "/recherche/api/3/action/package_show" && u.search === new URL(CATALOG).search) return u;
  if (u.search) throw new Error("Paramètres de source non autorisés.");
  if (host === "mamh.gouv.qc.ca" && /^\/role\/(?:indexRole\.csv|RM\d{5}\.xml)$/i.test(u.pathname)) return u;
  if (host === "donneesouvertes.affmunqc.net" && /^\/role\/(?:indexRole20\d{2}\.csv|RL\d{5}_20\d{2}\.xml)$/i.test(u.pathname)) return u;
  throw new Error("Lien absent du catalogue gouvernemental autorisé.");
}
export async function fetchOfficialRoleUrl(value: string, timeout: number, fetcher: Fetcher = fetch): Promise<Response> {
  let url = allowedUrl(value);
  const originalPath = url.pathname, originalHost = url.hostname.replace(/^www\./, "");
  const signal = AbortSignal.timeout(timeout);
  for (let i = 0; i < 4; i++) {
    const response = await fetcher(url, { cache: "no-store", redirect: "manual", signal, headers: { Accept: "application/xml,text/csv,application/json,application/octet-stream" } });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (response.body) await response.body.cancel();
      if (!location) throw new Error("Redirection gouvernementale incomplète.");
      url = allowedUrl(new URL(location, url).href);
      if (url.pathname !== originalPath || url.hostname.replace(/^www\./, "") !== originalHost) throw new Error("Redirection hors de la source officielle prévue.");
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`La source officielle répond HTTP ${response.status}.`); }
    return response;
  }
  throw new Error("Trop de redirections de la source officielle.");
}
async function boundedText(response: Response, limit = INDEX_LIMIT) {
  if (!response.body) throw new Error("Source officielle vide.");
  if (Number(response.headers.get("content-length") || 0) > limit) { await response.body.cancel(); throw new Error("Index officiel trop volumineux."); }
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new Error("Index officiel trop volumineux.");
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}

function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ",") { row.push(field.trim()); field = ""; }
    else if (!quoted && c === "\n") {
      row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (quoted) throw new Error("Index CSV gouvernemental invalide.");
  if (field || row.length) { row.push(field.trim()); rows.push(row); }
  return rows;
}
export function normalizeRoleCity(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function stamp(value?: string | null) {
  return value && /^20\d{2}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2})?/.test(value) ? value.slice(0, 10) : null;
}
export function parseRoleIndex(text: string, kind: RoleSource["kind"], year: number | null = null, publishedAt: string | null = null): RoleSource[] {
  const [headers, ...rows] = csvRows(text.replace(/^\uFEFF/, ""));
  const normalized = headers?.map(normalizeRoleCity) || [];
  const c = normalized.indexOf("codegeographique"), n = normalized.indexOf("nomduterritoire"), u = normalized.indexOf("lien"), d = normalized.indexOf("datedemodification");
  if ([c, n, u].includes(-1)) throw new Error("Colonnes de l’index officiel non reconnues.");
  const sources: RoleSource[] = [];
  for (const row of rows) {
    const rawCode = row[c] || "", code = rawCode.padStart(5, "0");
    if (!/^\d{1,5}$/.test(rawCode) || !row[n] || !row[u]) continue;
    try {
      const url = allowedUrl(row[u]);
      const expected = kind === "quarterly" ? `/role/RM${code}.xml` : `/role/RL${code}_${year}.xml`;
      const host = kind === "quarterly" ? "mamh.gouv.qc.ca" : "donneesouvertes.affmunqc.net";
      if (url.pathname.toLowerCase() !== expected.toLowerCase() || url.hostname.replace(/^www\./, "") !== host) continue;
      sources.push({ code, city: row[n], url: url.href, kind, year, publishedAt: kind === "quarterly" ? stamp(row[d]) : publishedAt });
    } catch { /* Reject non-government links, mismatched municipalities and non-XML files. */ }
  }
  if (!sources.length) throw new Error("Aucun lien XML municipal valide dans l’index.");
  return sources;
}

export function combineRoleIndexes(quarterly: RoleSource[], annual: RoleSource[]): MunicipalityRole[] {
  const map = new Map<string, MunicipalityRole>();
  for (const source of [...quarterly, ...annual]) {
    const existing = map.get(source.code) || { code: source.code, city: source.city, sources: [] };
    if (!existing.sources.some(s => s.kind === source.kind)) existing.sources.push(source);
    map.set(source.code, existing);
  }
  return [...map.values()].map(entry => ({
    ...entry,
    sources: entry.sources.sort((a, b) => {
      // When the current annual publication is more recent than a stale
      // quarterly file, use the newer publication; otherwise prefer quarterly.
      if (a.publishedAt && b.publishedAt && a.publishedAt !== b.publishedAt) return b.publishedAt.localeCompare(a.publishedAt);
      return a.kind === b.kind ? 0 : a.kind === "quarterly" ? -1 : 1;
    }),
  })).sort((a, b) => a.city.localeCompare(b.city, "fr-CA"));
}

export async function loadRoleCatalog(fetcher: Fetcher = fetch): Promise<RoleCatalog> {
  const warnings: string[] = [];
  const monthly = (async () => parseRoleIndex(await boundedText(await fetchOfficialRoleUrl(ROLE_INDEX, 9000, fetcher)), "quarterly"))()
    .catch(() => { warnings.push("Index trimestriel temporairement indisponible."); return []; });
  const annual = (async () => {
    let annualUrl = ANNUAL_FALLBACK, year = 2026, publishedAt: string | null = null;
    try {
      const json = JSON.parse(await boundedText(await fetchOfficialRoleUrl(CATALOG, 9000, fetcher)));
      const resource = (Array.isArray(json?.result?.resources) ? json.result.resources : [])
        .map((r: { url?: string; last_modified?: string }) => {
          try {
            const u = allowedUrl(r.url || ""), match = u.pathname.match(/^\/role\/indexRole(20\d{2})\.csv$/i);
            return match && u.hostname === "donneesouvertes.affmunqc.net" ? { url: u.href, year: Number(match[1]), date: stamp(r.last_modified) } : null;
          } catch { return null; }
        })
        .filter(Boolean).sort((a: { year: number }, b: { year: number }) => b.year - a.year)[0];
      if (resource) { annualUrl = resource.url; year = resource.year; publishedAt = resource.date; }
      else warnings.push("Dernier index annuel non confirmé; recours à l’index officiel 2026.");
    } catch { warnings.push("Catalogue annuel temporairement indisponible; recours à l’index officiel 2026."); }
    return parseRoleIndex(await boundedText(await fetchOfficialRoleUrl(annualUrl, 9000, fetcher)), "annual", year, publishedAt);
  })().catch(() => { warnings.push("Index annuel temporairement indisponible."); return []; });
  const [q, a] = await Promise.all([monthly, annual]);
  const municipalities = combineRoleIndexes(q, a);
  if (!municipalities.length) throw new Error("Les deux index officiels sont indisponibles. Aucun chiffre inventé.");
  return { municipalities, checkedAt: new Date().toISOString(), warnings };
}

function xmlTag(block: string, name: string) {
  const value = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)<\\/${name}>`))?.[1]?.trim() || "";
  return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, entity => {
    const named: Record<string,string> = {"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"};
    if (entity in named) return named[entity];
    const n = entity.startsWith("&#x") ? parseInt(entity.slice(3,-1),16) : Number(entity.slice(2,-1));
    return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });
}
function num(value: string) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const number = Number(value); return Number.isFinite(number) ? number : null;
}
const streetTypes: Record<string,string> = { RU:"rue", AV:"avenue", BO:"boulevard", CH:"chemin", RA:"rang", TE:"terrasse", PL:"place", MO:"montée", AL:"allée", CR:"croissant", IM:"impasse", RT:"route" };
function publicProperty(block: string): PublicProperty {
  const t = (name: string) => xmlTag(block,name);
  const n = (name: string) => num(t(name));
  const type = t("RL0101Ex"), streetName = t("RL0101Gx");
  const linkCode = t("RL0101Fx");
  // The open role encodes articles as a separate field. Preserve that code
  // rather than guessing the official street spelling.
  const street = streetName ? [streetTypes[type] || type, streetName, t("RL0101Hx"), linkCode ? "(lien " + linkCode + ")" : ""].filter(Boolean).join(" ") : "";
  const first = [t("RL0101Ax"),t("RL0101Bx")].filter(Boolean).join("");
  const last = [t("RL0101Cx"),t("RL0101Dx")].filter(Boolean).join("");
  const civic = [first,last && first !== last ? last : ""].filter(Boolean).join("–");
  const unit = [t("RL0101Ix"),t("RL0101Jx")].filter(Boolean).join("");
  const address = [civic,street,unit ? `unité ${unit}` : ""].filter(Boolean).join(" ");
  const estimate = t("RL0307B");
  return {
    address, street, usageCode: t("RL0105A"), dwellings:n("RL0311A"), storeys:n("RL0306A"),
    builtYear:n("RL0307A"), yearEstimated: estimate === "E" ? true : estimate === "R" ? false : null,
    landArea:n("RL0302A"), landValue:n("RL0402A"), buildingValue:n("RL0403A"),
    totalValue:n("RL0404A"), previousValue:n("RL0405A"), marketReferenceDate:stamp(t("RL0401A")),
  };
}
function matches(p:PublicProperty,f:RoleFilters) {
  if (f.type === "one" && p.dwellings !== 1) return false;
  if (f.type === "multi" && (p.dwellings === null || p.dwellings < 2)) return false;
  if (f.type === "no_building" && p.buildingValue !== 0) return false;
  if (f.minValue != null && (p.totalValue === null || p.totalValue < f.minValue)) return false;
  if (f.maxYear != null && (p.builtYear === null || p.builtYear < 1700 || p.builtYear > f.maxYear)) return false;
  if (f.minLand != null && (p.landArea === null || p.landArea < f.minLand)) return false;
  return true;
}

export async function summarizeRoleStream(stream: ReadableStream<Uint8Array>, expectedCode: string, filters: RoleFilters, opts: { maxBytes?: number; deadline?: number } = {}): Promise<RoleSummary> {
  const reader = stream.getReader(), decoder = new TextDecoder("utf-8", { fatal:true });
  const maxBytes = opts.maxBytes ?? ROLE_LIMIT;
  const deadline = opts.deadline ?? Date.now()+40000;
  let bytes = 0, buffer = "", scanned=0, matched=0, valuesCount=0, sum=0, oneDwelling=0, multiDwelling=0, datedConstruction=0;
  let partial=false, fiscalYear:number|null=null, headerChecked=false, tail="";
  const records:PublicProperty[] = [], streetStats = new Map<string,{street:string,count:number,sum:number,values:number}>();
  function processBlock(block:string) {
    scanned++;
    const property = publicProperty(block);
    if (!matches(property,filters)) return;
    matched++;
    if (property.dwellings === 1) oneDwelling++;
    if (property.dwellings != null && property.dwellings >= 2) multiDwelling++;
    if (property.builtYear != null && property.builtYear >= 1700) datedConstruction++;
    if (property.totalValue != null) { valuesCount++; sum += property.totalValue; }
    if (property.street) {
      const key=normalizeRoleCity(property.street), entry=streetStats.get(key) || {street:property.street,count:0,sum:0,values:0};
      entry.count++; if (property.totalValue!==null) {entry.sum+=property.totalValue;entry.values++;}
      streetStats.set(key,entry);
    }
    if (property.address && property.street && (records.length < MAX_RESULTS || (property.totalValue??-1) >= (records[records.length-1].totalValue??-1))) {
      records.push(property);
      records.sort((a,b)=>(b.totalValue??-1)-(a.totalValue??-1) || a.address.localeCompare(b.address,"fr-CA"));
      if (records.length>MAX_RESULTS) records.pop();
    }
  }
  function parseBuffer() {
    if (!headerChecked) {
      const first = buffer.indexOf("<RLUEx");
      if (first<0) { if (buffer.length>65536) throw new Error("Format de rôle XML non reconnu."); return; }
      const header = buffer.slice(0,first);
      if (!/<RL(?:\s[^>]*)?>/.test(header) || xmlTag(header,"RLM01A").padStart(5,"0")!==expectedCode || !ID_PATTERN.test(expectedCode)) throw new Error("Le rôle ne correspond pas au code municipal sélectionné.");
      const y=num(xmlTag(header,"RLM02A"));
      if (y===null || !Number.isInteger(y) || y<2000 || y>2100) throw new Error("Année du rôle absente ou invalide.");
      fiscalYear=y; headerChecked=true; buffer=buffer.slice(first);
    }
    let end:number;
    while ((end=buffer.indexOf("</RLUEx>"))>=0) {
      const start=buffer.indexOf("<RLUEx"), length=end+"</RLUEx>".length;
      if(start<0 || start>end) throw new Error("Unité XML du rôle invalide.");
      processBlock(buffer.slice(start,length)); buffer=buffer.slice(length);
    }
    if (buffer.length>2*1024*1024) throw new Error("Unité XML anormalement volumineuse.");
  }
  try {
    for (;;) {
      if (Date.now()>=deadline) {partial=true; break;}
      const {done,value}=await reader.read();
      if (done) {buffer+=decoder.decode();parseBuffer();tail=buffer;break;}
      const remaining=maxBytes-bytes;
      if (value.byteLength>remaining) {
        if (remaining>0) {buffer+=decoder.decode(value.subarray(0,remaining),{stream:true});parseBuffer();}
        partial=true;break;
      }
      bytes+=value.byteLength;buffer+=decoder.decode(value,{stream:true});parseBuffer();
    }
  } finally { await reader.cancel().catch(()=>{}); }
  if (!headerChecked || !scanned) throw new Error("Aucune unité d’évaluation valide reçue.");
  if (!partial && !/<\/RL>\s*$/.test(tail)) throw new Error("Fichier XML incomplet : aucun total municipal ne peut être confirmé.");
  return { scanned,matched,valuesCount,averageValue:valuesCount?Math.round(sum/valuesCount):null,oneDwelling,multiDwelling,datedConstruction,partial,fiscalYear,records,
    streets:[...streetStats.values()].filter(s=>s.count>=5).sort((a,b)=>b.count-a.count).slice(0,20).map(s=>({street:s.street,count:s.count,averageValue:s.values?Math.round(s.sum/s.values):null})) };
}

export async function scanMunicipalityRole(entry: MunicipalityRole, filters: RoleFilters, fetcher: Fetcher = fetch): Promise<RoleScanResult> {
  const warnings: string[] = [], deadline=Date.now()+33000;
  for (const source of entry.sources) {
    if (Date.now()>=deadline) break;
    try {
      const response=await fetchOfficialRoleUrl(source.url, Math.max(1000,deadline-Date.now()), fetcher);
      if(!response.body)throw new Error("Fichier officiel vide.");
      const summary=await summarizeRoleStream(response.body,entry.code,filters,{deadline});
      if(summary.partial)warnings.push("Rôle volumineux : résultats partiels, aucun total de la ville n’est extrapolé.");
      return {...summary,city:entry.city,code:entry.code,source,checkedAt:new Date().toISOString(),warnings};
    } catch {
      warnings.push(source.kind==="quarterly"?"Le fichier trimestriel n’a pas pu être lu.":"Le fichier annuel n’a pas pu être lu.");
    }
  }
  throw new Error(`Le rôle officiel de ${entry.city} est inaccessible ou incomplet. ${warnings.join(" ")} Réessaie plus tard; aucun faux résultat n’est fourni.`);
}
