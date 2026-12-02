import test from 'node:test';
import assert from 'node:assert/strict';
import { database, loader } from './helpers/connected-test-harness.mjs';
let db, failWrite=false;
const load=loader({
 '@/app/api/clients/[id]/route':{PATCH:async(request,{params})=>{
   const {id}=await params,body=await request.json();
   const row=db.tables.clients.find(c=>c.user_id==='A'&&c.id===id);
   if(failWrite||!row)return Response.json({error:'Écriture refusée'},{status:403});
   Object.assign(row,body.values);return Response.json({client:row});
 }},
 '@/app/api/properties/[id]/route':{},
 '@/lib/openai':{generateWithOpenAI:async()=>{throw Error('No paid call permitted')},getOpenAIErrorPayload:()=>null},
});
const {resolveCoachClient,coachHandlers,CoachChoice}=load('@/lib/server/coach-tools');
const {emptyCoachContext}=load('@/lib/coach/conversation');
const {groundClientQuery}=load('@/lib/coach/client-reference');
const {applyCoachPageContext}=load('@/lib/server/coach-page-context');
function fixture(){
 failWrite=false;
 db=database({clients:[{id:'a',user_id:'A',first_name:'Jean-François',last_name:'Trudeau'},{id:'b',user_id:'A',first_name:'Martin',last_name:'Test'},{id:'foreign',user_id:'B',first_name:'Jean-François',last_name:'Trudeau'}]});
 return {db,userId:'A',conversationId:'conversation-a',messageId:crypto.randomUUID(),text:'Corrige ce client',context:{...emptyCoachContext(),current_client_id:'a',page_path:'/tableau-de-bord/clients/a',ai_provider:'meta'}};
}
for(const query of [undefined,'ce client','cette fiche','le client ouvert','lui','Madame Jean François Trudeau'])test(`open client: ${query||'no name'} resolves the owned current record`,async()=>{
 const s=fixture();assert.equal((await resolveCoachClient(s,query)).id,'a');assert.equal(s.context.ai_provider,'meta');
});
test('hyphenated name grounding accepts accent and punctuation variants without inventing a name',()=>{
 assert.equal(groundClientQuery('Jean-François Trudeau','Corrige Jean François Trudeau'),'Jean-François Trudeau');
 assert.equal(groundClientQuery('Martin Test','Corrige ce client'),'');
 assert.equal(groundClientQuery('Jean-François Trudeau',"Pour Jean-François Trudeau corrige l’adresse c’est 3 9 9 2 et la conjointe"),'Jean-François Trudeau');
});
test('a dictated civic number alone cannot erase the street or trigger a CRM write',async()=>{
 const s=fixture();db.tables.clients[0].mailing_address='120 rue Fictive';
 await assert.rejects(coachHandlers.update_client(s,{tool:'update_client',query:'Jean François Trudeau',values:{mailingAddress:'3 9 9 2'}}),/J’ai retrouvé.*Précise la rue/);
 assert.equal(db.tables.clients[0].mailing_address,'120 rue Fictive');assert.equal(db.tables.coach_action_audit,undefined);
 db.tables.client_cases=[{id:'case',user_id:'A',primary_client_id:'a',property_id:'p',status:'active'}];db.tables.properties=[{id:'p',user_id:'A',address:'120 rue Fictive'}];s.context.current_case_id='case';
 await assert.rejects(coachHandlers.update_property(s,{tool:'update_property',values:{address:'3992'}}),/il me manque la rue/);
 assert.equal(db.tables.properties[0].address,'120 rue Fictive');assert.equal(db.tables.coach_action_audit,undefined);
});
test('failed explicit search preserves page/provider but clears selection to prevent editing the wrong client',async()=>{
 const s=fixture();assert.equal(await resolveCoachClient(s,'Personne Introuvable'),null);assert.equal(s.context.current_client_id,null);assert.equal(s.context.page_path,'/tableau-de-bord/clients/a');assert.equal(s.context.ai_provider,'meta');
 await assert.rejects(coachHandlers.update_client(s,{tool:'update_client',query:'Personne Introuvable',values:{phone:'514-555-0100'}}),/ne trouve pas/);
 assert.equal(db.tables.clients[0].phone,undefined);
});
test('another explicit name switches to that owned record; a foreign current id cannot resolve',async()=>{
 const s=fixture();assert.equal((await resolveCoachClient(s,'Martin')).id,'b');assert.equal(s.context.ai_provider,'meta');
 s.context.current_client_id='foreign';assert.equal(await resolveCoachClient(s,'ce client'),null);
});
test('duplicate names require a choice in a list; a matching open record disambiguates its own name',async()=>{
 const s=fixture();db.tables.clients.push({id:'duplicate',user_id:'A',first_name:'Jean-François',last_name:'Trudeau'});
 assert.equal((await resolveCoachClient(s,'Jean François Trudeau')).id,'a');
 s.context.page_path='/tableau-de-bord/clients';
 await assert.rejects(resolveCoachClient(s,'Jean François Trudeau'),e=>e instanceof CoachChoice&&e.options.length===2);
});
test('contextual update uses existing handler and audit, affects only owner, fails honestly on write denial',async()=>{
 const s=fixture();const r=await coachHandlers.update_client(s,{tool:'update_client',query:'ce client',values:{phone:'514-555-0100'}});
 assert.equal(r.changed,true);assert.equal(db.tables.clients[0].phone,'514-555-0100');assert.equal(db.tables.clients[2].phone,undefined);
 assert.equal(db.tables.coach_action_audit[0].status,'completed');
 failWrite=true;await assert.rejects(coachHandlers.update_client(s,{tool:'update_client',values:{phone:'514-555-0199'}}),/Écriture refusée/);
 assert.equal(db.tables.clients[0].phone,'514-555-0100');
});
test('owned case page supplies its actual primary client name; a foreign client link supplies none',async()=>{
 const s=fixture(),caseId='00000000-0000-4000-8000-000000000001';db.tables.client_cases=[{id:caseId,user_id:'A',primary_client_id:'a',property_id:'p'}];
 await applyCoachPageContext(db,'A',s.context,`/tableau-de-bord/dossiers/${caseId}`);
 assert.equal(s.context.current_client_id,'a');assert.equal(s.context.current_client_name,'Jean-François Trudeau');
 db.tables.client_cases[0].primary_client_id='foreign';s.context.page_path='';
 await applyCoachPageContext(db,'A',s.context,`/tableau-de-bord/dossiers/${caseId}`);assert.equal(s.context.current_client_id,null);
});
