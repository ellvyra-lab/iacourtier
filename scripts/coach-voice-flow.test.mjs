import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loader,database} from './helpers/connected-test-harness.mjs';
let replies=[],calls=0;
const load=loader({'@/lib/openai':{getOpenAIErrorPayload:()=>null,generateWithOpenAI:async()=>{calls++;const reply=replies.shift();if(!reply)throw Error('Unexpected model call');return JSON.stringify(reply)}},'@/app/api/clients/[id]/route':{},'@/app/api/properties/[id]/route':{}});
const {processCoachMessage}=load('@/lib/server/process-coach-message');
const {emptyCoachContext}=load('@/lib/coach/conversation');
function fixture(){calls=0;replies=[];const conversation=randomUUID(),first=randomUUID(),second=randomUUID();const db=database({clients:[{id:first,user_id:'owner',first_name:'Jean',last_name:'Fictif'},{id:second,user_id:'owner',first_name:'Marie',last_name:'Fictive'}],coach_conversations:[{id:conversation,user_id:'owner',context:{...emptyCoachContext(),current_client_id:first,ai_provider:'openai'}}]});return {db,first,second,message:text=>processCoachMessage(db,'owner',{conversationId:conversation,messageId:randomUUID(),text})};}
test('relationship follow-up asks only for the missing person, saves the real relation through existing code and uses one classification total',async()=>{
 const f=fixture();replies.push({tool:'link_clients',values:{relationshipType:'spouse'}});const q=await f.message('Relie sa conjointe à ce client.');assert.match(q.text,/Jean Fictif/);assert.equal(calls,1);assert.equal(f.db.tables.coach_conversations[0].pending.kind,'relationship_person');
 const r=await f.message('Marie Fictive');assert.equal(r.changed,true);assert.equal(calls,1);assert.equal(f.db.tables.client_relationships.length,1);assert.equal(f.db.tables.clients.length,2);assert.equal(f.db.tables.coach_conversations[0].pending,null);
});
test('a pending relationship can be canceled without repeating names or performing a write',async()=>{
 const f=fixture();replies.push({tool:'link_clients',values:{relationshipType:'spouse'}});await f.message('Relie ma conjointe à ce client.');const r=await f.message('Annule');assert.equal(calls,1);assert.equal(r.changed,undefined);assert.equal(f.db.tables.client_relationships?.length||0,0);
});
test('a general coaching answer is returned from the first model turn, without a second generation or CRM mutation',async()=>{
 const f=fixture();replies.push({tool:'answer',explanation:'Commence par trois suivis ciblés. Réserve ensuite un bloc de prospection et mesure les rendez-vous obtenus.'});const r=await f.message('Comment organiser ma prospection ?');assert.match(r.text,/trois suivis/);assert.equal(calls,1);assert.equal(r.changed,undefined);assert.equal(f.db.tables.coach_action_audit,undefined);
});
test('the conversational fast path cannot claim an email was sent',async()=>{
 const f=fixture();replies.push({tool:'answer',explanation:"J’ai envoyé le courriel."});const r=await f.message('Bonjour');assert.notEqual(r.changed,true);assert.doesNotMatch(r.text,/^J’ai envoyé/);assert.match(r.text,/ne peut pas confirmer/);
});
test('a follow-up question on another subject is not consumed as a contact name',async()=>{
 const f=fixture();replies.push({tool:'link_clients',values:{relationshipType:'spouse'}},{tool:'answer',explanation:'Prépare les informations du dossier avant le rendez-vous.'});await f.message('Relie sa conjointe.');const r=await f.message('Comment préparer mon rendez-vous ?');assert.match(r.text,/Prépare/);assert.equal(calls,2);assert.equal(f.db.tables.client_relationships?.length||0,0);
});
test('generic linking does not invent a spouse relation and cannot link another broker’s contact',async()=>{
 const f=fixture();replies.push({tool:'link_clients',values:{person2:'Marie Fictive'}});const r=await f.message('Relie Marie Fictive à ce client.');assert.equal(r.changed,true);assert.equal(f.db.tables.client_relationships[0].relationship_type,'other');
 const g=fixture();g.db.tables.clients[1].user_id='other';replies.push({tool:'link_clients',values:{person2:'Marie Fictive'}});const denied=await g.message('Relie Marie Fictive à ce client.');assert.notEqual(denied.changed,true);assert.equal(g.db.tables.client_relationships?.length||0,0);
});
