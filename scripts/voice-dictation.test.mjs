import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './helpers/connected-test-harness.mjs';
const { createDictationController } = loader()('@/lib/voice/dictation');
const { normalizeDictatedAddress } = loader()('@/lib/voice/dictation');
test('mobile civic number punctuation is repaired only in explicit address context',()=>{
 assert.equal(normalizeDictatedAddress('Adresse : 3.9 9.2 rue des Pins'), 'Adresse : 3992 rue des Pins');
 assert.equal(normalizeDictatedAddress('Adresse : 3.99.2 rue Sainte-Anne'), 'Adresse : 3992 rue Sainte-Anne');
 assert.equal(normalizeDictatedAddress('Va au 3 9 9 2 chemin du Lac'), 'Va au 3992 chemin du Lac');
 for(const value of ['Le prix est 3.99', 'Rendez-vous à 11.30', 'Appartement 3.9 9.2', 'Adresse : 12-14 rue des Pins']) assert.equal(normalizeDictatedAddress(value),value);
});
function fixture() {
  const states=[],live=[],complete=[],sessions=[];
  const controller=createDictationController({create:()=>{const r={start(){r.starts=(r.starts||0)+1},stop(){r.stops=(r.stops||0)+1},abort(){r.aborts=(r.aborts||0)+1}};sessions.push(r);return r},state:(...args)=>states.push(args),live:text=>live.push(text),complete:text=>complete.push(text)});
  return {controller,states,live,complete,sessions,result:(r,text)=>r.onresult({results:{length:1,item:()=>({item:()=>({transcript:text})})}})};
}
test('address transcription stays editable and live/final text agree without executing an action',()=>{
 const f=fixture();f.controller.start();const r=f.sessions[0];r.onstart();f.result(r,'Adresse : 3.9 9.2 rue des Pins');r.onend();
 assert.deepEqual(f.live,['Adresse : 3992 rue des Pins']);
 assert.deepEqual(f.complete,['Adresse : 3992 rue des Pins']);
});
test('062 voice: duplicate start ignored, fr-CA, editable transcript once, second dictation possible',()=>{
 const f=fixture();f.controller.start();f.controller.start();const r=f.sessions[0];assert.equal(f.sessions.length,1);assert.equal(r.lang,'fr-CA');r.onstart();f.result(r,'Ajoute une tâche demain');f.controller.stop();const finish=r.onend;finish();finish();assert.deepEqual(f.complete,['Ajoute une tâche demain']);assert.equal(f.states.at(-1)[0],'idle');f.controller.start();assert.equal(f.sessions.length,2);f.controller.dispose();
});
for(const error of ['not-allowed','network','no-speech','audio-capture'])test(`062 voice: ${error} preserves partial text without committing or executing`,()=>{
 const f=fixture();f.controller.start();const r=f.sessions[0];f.result(r,'Texte partiel');const lateEnd=r.onend;r.onerror({error});lateEnd();assert.equal(f.states.at(-1)[0],'error');assert.deepEqual(f.complete,[]);assert.deepEqual(f.live,['Texte partiel']);f.controller.start();assert.equal(f.sessions.length,2);f.controller.dispose();
});
test('062 voice: close/unmount detaches all callbacks and blocks late transcripts',()=>{
 const f=fixture();f.controller.start();const r=f.sessions[0],end=r.onend,result=r.onresult;f.controller.dispose();result({results:{length:0}});end();assert.deepEqual(f.complete,[]);assert.equal(r.onresult,null);f.controller.start();assert.equal(f.sessions.length,1);
});
test('062 voice: unsupported browser and start failure report errors without hanging',()=>{
 for(const create of [()=>null,()=>({start(){throw Error('denied')}})]){const states=[];const c=createDictationController({create,state:s=>states.push(s),live(){},complete(){throw Error('must not submit')}});c.start();assert.equal(states.at(-1),'error');c.dispose()}
});

test('062 voice: a missing end event times out and allows another attempt',context=>{
 context.mock.timers.enable({apis:['setTimeout']});const f=fixture();f.controller.start();f.sessions[0].onstart();f.controller.stop();context.mock.timers.tick(5001);assert.equal(f.states.at(-1)[0],'error');f.controller.start();assert.equal(f.sessions.length,2);f.controller.dispose();context.mock.timers.reset();
});
