import test from 'node:test';
import assert from 'node:assert/strict';
import { loader, database } from './helpers/connected-test-harness.mjs';
const load=loader({'@/app/api/clients/[id]/route':{},'@/app/api/properties/[id]/route':{},'@/lib/openai':{getOpenAIErrorPayload:()=>null,generateWithOpenAI:async()=>{throw Error('No AI call allowed')}}});
const {applyCoachPageContext}=load('@/lib/server/coach-page-context');
const {resolveCoachClient,requireCase,CoachChoice,coachHandlers}=load('@/lib/server/coach-tools');
const {emptyCoachContext}=load('@/lib/coach/conversation');
const {mergeSavedFields}=load('@/lib/crm-form-state');
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
function fixture(){const db=database({clients:[{id:a,user_id:'owner',first_name:'Jean-François',last_name:'Fictif'},{id:b,user_id:'owner',first_name:'Martin',last_name:'Fictif'}],properties:[{id:'p',user_id:'owner',address:'175 des Hirondelles'}],client_cases:[{id:'case',user_id:'owner',primary_client_id:b,property_id:'p',case_type:'seller',status:'active',title:'Vente — 175 des Hirondelles'}]});return {db,userId:'owner',conversationId:'conversation',messageId:'message',text:'Consulte le dossier',context:emptyCoachContext()};}
test('a named target survives the still-open page and general section navigation',async()=>{
 const s=fixture();await applyCoachPageContext(s.db,s.userId,s.context,`/tableau-de-bord/clients/${a}`);assert.equal(s.context.current_client_id,a);
 await resolveCoachClient(s,'Martin');assert.equal(s.context.current_client_id,b);
 await applyCoachPageContext(s.db,s.userId,s.context,`/tableau-de-bord/clients/${a}`);assert.equal(s.context.current_client_id,b);
 await applyCoachPageContext(s.db,s.userId,s.context,'/tableau-de-bord/pipeline');assert.equal(s.context.current_client_id,b);
 const c=await requireCase(s,{tool:'get_pipeline'});assert.equal(c.id,'case');assert.equal(s.context.current_property_id,'p');
});
test('an explicit new record page changes focus; a revoked page clears stale references',async()=>{
 const s=fixture();await applyCoachPageContext(s.db,s.userId,s.context,`/tableau-de-bord/clients/${a}`);
 await applyCoachPageContext(s.db,s.userId,s.context,`/tableau-de-bord/clients/${b}`);assert.equal(s.context.current_client_id,b);
 s.db.tables.clients[1].user_id='foreign';await applyCoachPageContext(s.db,s.userId,s.context,`/tableau-de-bord/clients/${b}`);assert.equal(s.context.current_client_id,null);
});
test('a dossier can be selected by its owned address from any section, without searching a client with that address',async()=>{
 const s=fixture();s.context.page_path='/tableau-de-bord/calendrier';const c=await requireCase(s,{tool:'update_pipeline_stage',query:'175 des Hirondelles'});
 assert.equal(c.id,'case');assert.equal(s.context.current_client_id,b);
});
test('ambiguous addresses require a choice and foreign dossiers never become candidates',async()=>{
 const s=fixture();s.db.tables.client_cases.push({id:'foreign',user_id:'other',property_id:'p',title:'Vente — 175 des Hirondelles',status:'active'});
 assert.equal((await requireCase(s,{tool:'get_case',query:'175 des Hirondelles'})).id,'case');
 s.db.tables.client_cases.push({...s.db.tables.client_cases[0],id:'second'});
 await assert.rejects(requireCase(s,{tool:'get_case',query:'175 des Hirondelles'}),e=>e instanceof CoachChoice&&e.options.length===2);
});
test('server refresh updates unchanged fields while preserving unsaved form edits',()=>{
 const previous={name:'Jean',phone:'old',city:'A'},draft={...previous,name:'Jean-Paul'},incoming={name:'Jean',phone:'new',city:'B'};
 assert.deepEqual(mergeSavedFields(draft,previous,incoming),{name:'Jean-Paul',phone:'new',city:'B'});
 assert.equal(mergeSavedFields({...previous,phone:'manual'},previous,incoming).phone,'manual');
});
test('pipeline command from another client page writes the central named dossier and remains selected next turn',async()=>{
 const s=fixture();s.context.page_path=`/tableau-de-bord/clients/${a}`;s.context.current_client_id=a;
 Object.assign(s.db.tables.client_cases[0],{current_stage:'new_seller_lead',pipeline_stage:'new_seller_lead',pipeline_mode:'manual'});
 s.db.tables.client_cases.push({id:'unrelated',user_id:'owner',primary_client_id:a,case_type:'seller',current_stage:'new_seller_lead',pipeline_stage:'new_seller_lead',status:'active'});
 const r=await coachHandlers.update_pipeline_stage(s,{tool:'update_pipeline_stage',query:'Martin',pipelineStage:'contact_established'});
 assert.equal(r.changed,true);assert.equal(s.db.tables.client_cases[0].current_stage,'contact_established');assert.equal(s.db.tables.client_cases[1].current_stage,'new_seller_lead');
 await applyCoachPageContext(s.db,s.userId,s.context,`/tableau-de-bord/clients/${a}`);
 assert.equal(s.context.current_client_id,b);assert.equal((await requireCase(s,{tool:'get_case'})).current_stage,'contact_established');
 assert.equal(s.db.tables.coach_action_audit[0].status,'completed');
});
