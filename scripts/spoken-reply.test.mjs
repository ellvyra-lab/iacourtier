import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/connected-test-harness.mjs';
const {createSpokenReplyController,spokenReplyText}=loader()('@/lib/voice/spoken-reply');
function fixture(voices=[{lang:'fr-CA',localService:true}]){const states=[],utterances=[];const c=createSpokenReplyController({engine:{getVoices:()=>voices,speak:u=>utterances.push(u),cancel(){}},create:text=>({text}),state:(...s)=>states.push(s)});return {c,states,utterances};}
test('spoken replies use the device French Canadian voice and finish cleanly',()=>{
 const f=fixture();f.c.speak('Bonjour.');const u=f.utterances[0];assert.equal(u.text,'Bonjour.');assert.equal(u.lang,'fr-CA');u.onstart();assert.equal(f.states.at(-1)[0],'speaking');u.onend();assert.equal(f.states.at(-1)[0],'idle');f.c.dispose();
});
test('stopping speech detaches late callbacks and disposal prevents further speech',()=>{
 const f=fixture();f.c.speak('Réponse privée fictive.');const late=f.utterances[0].onstart;f.c.stop();late();assert.equal(f.states.at(-1)[0],'idle');f.c.dispose();f.c.speak('Interdit après fermeture');assert.equal(f.utterances.length,1);
});
test('no French voice reports an honest unavailable state without substituting an English voice',()=>{
 const f=fixture([{lang:'en-US',localService:true}]);f.c.speak('Bonjour');assert.equal(f.utterances.length,0);assert.equal(f.states.at(-1)[0],'unavailable');f.c.dispose();
});
test('blocked browser playback times out with a replay instruction',ctx=>{
 ctx.mock.timers.enable({apis:['setTimeout']});const f=fixture();f.c.speak('Bonjour');ctx.mock.timers.tick(4001);assert.equal(f.states.at(-1)[0],'error');assert.match(f.states.at(-1)[1],/Réécouter/);f.c.dispose();
});
test('markdown and long replies remain readable with no spoken URLs',()=>{
 assert.equal(spokenReplyText('Voici [la fiche](https://example.invalid/id). **Bonjour**.'),'Voici la fiche. Bonjour.');assert.match(spokenReplyText('x'.repeat(1400)),/suite est affichée/);
});
test('dictation with pause detection ends once and never sends or writes by itself',ctx=>{
 ctx.mock.timers.enable({apis:['setTimeout']});const {createDictationController}=loader()('@/lib/voice/dictation');let stops=0;const complete=[];
 const r={start(){},stop(){stops++},abort(){}};const c=createDictationController({create:()=>r,state(){},live(){},complete:t=>complete.push(t),silenceMs:2000});c.start();r.onstart();r.onresult({results:{length:1,item:()=>({item:()=>({transcript:'Montre mes tâches'})})}});ctx.mock.timers.tick(1999);assert.equal(stops,0);ctx.mock.timers.tick(1);assert.equal(stops,1);assert.equal(complete.length,0);const end=r.onend;end();end();assert.deepEqual(complete,['Montre mes tâches']);c.dispose();
});
test('late final transcription after a pause never stops twice or submits twice',ctx=>{
 ctx.mock.timers.enable({apis:['setTimeout']});const {createDictationController}=loader()('@/lib/voice/dictation');let stops=0;const complete=[];
 const r={start(){},stop(){stops++},abort(){}};const c=createDictationController({create:()=>r,state(){},live(){},complete:t=>complete.push(t),silenceMs:2000});
 const result=text=>r.onresult({results:{length:1,item:()=>({item:()=>({transcript:text})})}});
 c.start();r.onstart();result('Jean');ctx.mock.timers.tick(2000);result('Jean Fictif');ctx.mock.timers.tick(2000);assert.equal(stops,1);r.onend();assert.deepEqual(complete,['Jean Fictif']);c.dispose();
});
