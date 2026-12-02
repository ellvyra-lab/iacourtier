// Bounded acceptance of the existing Coach with a real model and fictional,
// in-memory CRM only. No production/beta database, email or calendar access.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {randomUUID} from 'node:crypto';
import {loader,database} from './helpers/connected-test-harness.mjs';
if(!process.argv.includes('--live')){console.log('Dry run: at most 2 OpenAI HTTP attempts, USD 0.02 reserved maximum. Fictional CRM; existing gpt-4o-mini only. Requires fresh explicit authorization.');process.exit(0)}
if(process.env.RUN_COACH_VOICE_LIVE!=='1')throw Error('Explicit paid-test authorization required. No request sent.');
const envPath=process.argv.find(a=>a.startsWith('--env='))?.slice(6)||'.env.local';
const env=parseEnv(readFileSync(envPath,'utf8'));
if(env.OPENAI_MODEL!=='gpt-4o-mini'||!env.OPENAI_API_KEY||/beta/i.test(env.APP_ENV||''))throw Error('Existing non-beta gpt-4o-mini configuration required. No model or key changed.');
process.env.OPENAI_API_KEY=env.OPENAI_API_KEY;process.env.OPENAI_MODEL=env.OPENAI_MODEL;
const ledgerPath='../voice-coaching-live-20261202.json';
const ledger=existsSync(ledgerPath)?JSON.parse(readFileSync(ledgerPath,'utf8')):{used:0,reservedUsd:0,attempts:[],results:[]};
if(!Number.isInteger(ledger.used)||ledger.used<0||!Number.isFinite(ledger.reservedUsd)||ledger.reservedUsd<0)throw Error('Invalid budget ledger.');
const save=()=>writeFileSync(ledgerPath,JSON.stringify(ledger,null,2));
const originalFetch=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
 if(url.href!=='https://api.openai.com/v1/chat/completions'||typeof init?.body!=='string')throw Error('Only the existing OpenAI text endpoint is authorized.');
 const body=JSON.parse(init.body),bytes=Buffer.byteLength(init.body,'utf8');
 if(body.model!=='gpt-4o-mini'||bytes>40000||!Number.isInteger(body.max_tokens)||body.max_tokens<1||body.max_tokens>1400||body.tools||body.functions||body.stream||(body.n!==undefined&&body.n!==1))throw Error('Request outside the bounded test envelope.');
 // Official text rates checked 2026-12-02: USD 0.15/M input, 0.60/M output.
 // UTF-8 bytes + framing upper-bound input tokens; reserve full output limit.
 const reserve=((bytes+512)*0.15+body.max_tokens*0.60)/1000000;
 if(ledger.used>=2||ledger.reservedUsd+reserve>0.02)throw Error('Authorized test budget exhausted. No extra request.');
 const record={index:++ledger.used,inputByteUpperBound:bytes+512,maxOutputTokens:body.max_tokens,reservedUsd:reserve,at:new Date().toISOString()};
 ledger.reservedUsd+=reserve;ledger.attempts.push(record);save();const start=performance.now();
 const response=await originalFetch(input,{...init,redirect:'error'});
 const result=await response.clone().json().catch(()=>null);record.durationMs=Math.round(performance.now()-start);record.status=response.status;record.model=result?.model;record.usage=result?.usage;save();return response;
};
const owner='voice-fictional-owner',conversation=randomUUID(),first=randomUUID(),second=randomUUID();
const db=database({profiles:[{id:owner,professional_profile:{fullName:'Courtier Fictif',agencyName:'Agence Fictive'}}],clients:[{id:first,user_id:owner,first_name:'Jean',last_name:'Fictif'},{id:second,user_id:owner,first_name:'Marie',last_name:'Fictive'}],coach_conversations:[{id:conversation,user_id:owner,context:{current_client_id:first,ai_provider:'openai'}}]});
const load=loader({'@/app/api/clients/[id]/route':{},'@/app/api/properties/[id]/route':{},'@/lib/server/connections/coach-connected':{connectedCoachHandlers:{},handleConnectedAction:async()=>{throw Error('External actions excluded')}},'@/lib/server/connections/coach-connections':{coachConnectionHandlers:{},connectionIntent:()=>undefined}});
const {processCoachMessage}=load('@/lib/server/process-coach-message');
async function run(id,text,check){
 const before=ledger.used,start=performance.now();
 try{const reply=await processCoachMessage(db,owner,{conversationId:conversation,messageId:randomUUID(),text});const result={id,calls:ledger.used-before,durationMs:Math.round(performance.now()-start),passed:check(reply),text:reply.text};ledger.results.push(result);console.log(JSON.stringify(result));}
 catch{const result={id,calls:ledger.used-before,passed:false,error:'Bounded test failed; inspect provider status in the non-secret ledger.'};ledger.results.push(result);console.log(JSON.stringify(result));}
 save();
}
await run('coaching','Question générale : comment organiser une heure de prospection immobilière sans inventer de faits sur mon CRM ?',r=>Boolean(r.text)&&!r.changed&&!/indisponible|erreur|impossible|échou|failed/i.test(r.text));
if(ledger.used<2){
 await run('relationship','Relie sa conjointe à ce client.',r=>/Jean|contact|nom/i.test(r.text));
 if(db.tables.coach_conversations[0].pending?.kind==='relationship_person')await run('relationship-followup','Marie Fictive',r=>Boolean(r.changed)&&db.tables.client_relationships?.length===1);
}
console.log(JSON.stringify({callsUsed:ledger.used,reservedUsd:ledger.reservedUsd,maximumCalls:2,maximumReservedUsd:0.02,environment:'fictional_local_CRM_real_existing_model',noProductionWrites:true}));
