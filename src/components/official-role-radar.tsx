"use client";

import { useEffect, useState } from "react";
import { Database, Loader2, Search } from "lucide-react";
import { useDashboardAuth } from "@/components/auth/DashboardAuthProvider";
import type { RoleScanResult } from "@/lib/prospecting/official-role";

type Municipality = { code: string; city: string; sourceKind: string; publishedAt: string | null };
const money = (value: number | null) => value == null ? "Non publié" : value.toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const count = (value: number) => value.toLocaleString("fr-CA");
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const field = "min-h-11 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-700";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50";

export function OfficialRoleRadar() {
  const { authenticatedFetch } = useDashboardAuth();
  const [cities,setCities] = useState<Municipality[]>([]);
  const [city,setCity] = useState("");
  const [query,setQuery] = useState("");
  const [type,setType] = useState("all");
  const [minValue,setMinValue] = useState("");
  const [maxYear,setMaxYear] = useState("");
  const [minLand,setMinLand] = useState("");
  const [indexLoading,setIndexLoading] = useState(true);
  const [indexError,setIndexError] = useState("");
  const [warnings,setWarnings] = useState<string[]>([]);
  const [reload,setReload] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [result,setResult] = useState<RoleScanResult | null>(null);
  useEffect(() => {
    let active=true;
    setIndexLoading(true); setIndexError("");
    void authenticatedFetch("/api/radar/official-role",{cache:"no-store"}).then(async response => {
      const data=await response.json();
      if(!response.ok)throw new Error(data.error || "Index indisponible.");
      if(active){setCities(data.municipalities || []);setWarnings(data.warnings || []);}
    }).catch(e=>{if(active)setIndexError(e instanceof Error?e.message:"Index indisponible.");}).finally(()=>{if(active)setIndexLoading(false);});
    return ()=>{active=false;};
  },[authenticatedFetch,reload]);
  const normalized=normalize(query);
  const filtered=cities.filter(c=>!normalized || normalize(c.city).includes(normalized) || c.code.includes(query.trim()) || normalized==="lachenaie" && normalize(c.city)==="terrebonne");
  const selected=cities.find(c=>c.code===city);
  async function scan() {
    if(!selected || busy)return;
    setBusy(true);setResult(null);setError("");
    try {
      const params=new URLSearchParams({code:selected.code,type});
      for(const [name,value] of Object.entries({minValue,maxYear,minLand}))if(value.trim())params.set(name,value);
      const response=await authenticatedFetch("/api/radar/official-role?"+params.toString(),{cache:"no-store"});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error || "Source indisponible.");
      setResult(data);
    } catch(e) {setError(e instanceof Error?e.message:"Recherche impossible.");}
    finally {setBusy(false);}
  }
  return <section className="space-y-5 rounded-xl border border-teal-200 bg-white p-4 shadow-sm dark:border-teal-900 dark:bg-slate-900 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300"><Database className="h-4 w-4"/> Données Québec · source officielle</p>
      <h2 className="mt-1 text-2xl font-semibold">Explorer les propriétés par ville</h2>
      <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-300">Le Radar télécharge directement le rôle foncier publié et analyse les véritables caractéristiques des immeubles. Aucun CSV à fournir. Les évaluations municipales ne sont ni des prix de vente ni une prédiction de mise en vente.</p></div>
      <a className="text-sm font-medium text-teal-700 underline dark:text-teal-300" href="https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec" target="_blank" rel="noreferrer">Catalogue gouvernemental</a>
    </div>
    {indexLoading?<p role="status" className="text-sm">Chargement des municipalités officielles…</p>:null}
    {indexError?<div role="alert" className="rounded-lg border border-red-200 p-3 text-sm"><p>{indexError}</p><button onClick={()=>setReload(n=>n+1)} className="mt-2 underline">Réessayer</button></div>:null}
    {warnings.map(w=><p key={w} className="text-sm text-amber-700 dark:text-amber-300">{w}</p>)}
    {!indexLoading && !indexError?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void scan();}}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Rechercher une municipalité<input className={field} placeholder="Lavaltrie, Joliette, Terrebonne…" value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setCity("");setResult(null);}}/></label>
        <label className="space-y-1 text-sm font-medium">Municipalité ({filtered.length})<select className={field} value={city} disabled={busy} required onChange={e=>{setCity(e.target.value);setResult(null);}}>
          <option value="">Choisir la ville</option>{filtered.map(c=><option key={c.code} value={c.code}>{c.city} ({c.code})</option>)}
        </select></label>
      </div>
      {normalized==="lachenaie"?<p className="text-sm text-slate-600 dark:text-slate-300">Lachenaie fait partie de Terrebonne : le rôle couvre la municipalité entière.</p>:null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-sm font-medium">Type de propriété<select className={field} value={type} onChange={e=>setType(e.target.value)} disabled={busy}><option value="all">Toutes les unités</option><option value="one">1 logement</option><option value="multi">2 logements ou plus</option><option value="no_building">Valeur du bâtiment nulle</option></select></label>
        <label className="space-y-1 text-sm font-medium">Évaluation minimale ($)<input type="number" className={field} min="0" max="1000000000" value={minValue} disabled={busy} onChange={e=>setMinValue(e.target.value)}/></label>
        <label className="space-y-1 text-sm font-medium">Construit au plus tard en<input type="number" className={field} min="1700" max="2100" value={maxYear} disabled={busy} onChange={e=>setMaxYear(e.target.value)}/></label>
        <label className="space-y-1 text-sm font-medium">Terrain minimum (m²)<input type="number" className={field} min="0" max="100000000" value={minLand} disabled={busy} onChange={e=>setMinLand(e.target.value)}/></label>
      </div>
      <button type="submit" disabled={busy||!city} className={button}>{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<Search className="h-4 w-4"/>}{busy?"Téléchargement et analyse du rôle…":"Analyser les données officielles"}</button>
    </form>:null}
    {error?<p role="alert" className="rounded-lg border border-red-200 p-3 text-sm text-red-700 dark:text-red-300">{error}</p>:null}
    {result?<div className="space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-lg font-semibold">{result.city} — rôle {result.fiscalYear}</h3><p className="text-sm text-slate-600 dark:text-slate-300">Source {result.source.kind==="quarterly"?"trimestrielle":"annuelle"} · publication : {result.source.publishedAt || "date non indiquée"} · consultée le {new Date(result.checkedAt).toLocaleString("fr-CA",{timeZone:"America/Toronto"})}</p></div><a className="text-sm text-teal-700 underline dark:text-teal-300" href={result.source.url} target="_blank" rel="noreferrer">Fichier XML officiel</a></div>
      {result.partial?<p role="alert" className="rounded-xl bg-amber-100 p-3 font-semibold text-amber-900">Analyse partielle : le fichier est volumineux. Ces chiffres ne représentent pas le total de la municipalité.</p>:<p className="text-sm font-medium text-teal-700 dark:text-teal-300">Fichier officiel complet analysé.</p>}
      {result.warnings.map(w=><p key={w} className="text-xs text-amber-700 dark:text-amber-300">{w}</p>)}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[["Unités lues",count(result.scanned)],["Correspondances",count(result.matched)],["Évaluation moyenne",money(result.averageValue)],["Multilogements filtrés",count(result.multiDwelling)]].map(([label,value])=><div key={label} className="rounded-lg border p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 break-words text-xl font-semibold">{value}</p></div>)}</div>
      <p className="text-xs text-slate-500">Moyenne fondée sur {count(result.valuesCount)} valeurs municipales publiées parmi les correspondances. {count(result.oneDwelling)} unités à un logement. Aucun renseignement sur les propriétaires ou leur intention de vendre.</p>
      {result.records.length?<div className="space-y-2"><h4 className="font-semibold">Caractéristiques publiées — jusqu’à 50 unités</h4><p className="text-xs text-slate-500">Tri par évaluation décroissante; adresses telles que codées dans le rôle. Ce ne sont pas des contacts commerciaux.</p>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{result.records.map((p,i)=><article key={p.address+"-"+i} className="min-w-0 space-y-1 rounded-lg border p-3 text-sm"><p className="break-words font-semibold">{p.address}</p><p>{money(p.totalValue)} · {p.dwellings==null?"Logements non publiés":p.dwellings+" logement(s)"}</p><p className="text-slate-500">Construction : {p.builtYear || "Non publiée"}{p.yearEstimated?" (estimée)":""} · Terrain : {p.landArea==null?"Non publié":count(p.landArea)+" m²"}</p><p className="text-slate-500">Étages : {p.storeys??"Non publié"} · Code d’utilisation : {p.usageCode || "Non publié"}</p></article>)}</div>
      </div>:<p className="text-sm">Aucune unité avec adresse publiée correspondant aux critères. Modifie les filtres.</p>}
      {result.streets.length?<details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold">Synthèse par voie (au moins 5 unités)</summary><div className="mt-3 space-y-2">{result.streets.map(s=><div key={s.street} className="flex flex-wrap justify-between gap-2 text-sm"><span>{s.street}</span><span>{count(s.count)} unités · {money(s.averageValue)}</span></div>)}</div></details>:null}
    </div>:null}
  </section>;
}
