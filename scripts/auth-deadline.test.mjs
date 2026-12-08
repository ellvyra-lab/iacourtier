import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/connected-test-harness.mjs';
const load=loader();
const {withAuthDeadline}=load('@/lib/supabase/auth-deadline');
const {NextRequest}=load('next/server');

test('Auth deadline returns verified results and cancels outstanding transport',async()=>{
 const previous=globalThis.fetch;let signal;
 globalThis.fetch=async(_,init)=>{signal=init.signal;return new Response('{}')};
 try{assert.equal(await withAuthDeadline(async fetcher=>{await fetcher('https://auth.example.invalid');return 'verified'},30),'verified');assert.equal(signal.aborted,true)}
 finally{globalThis.fetch=previous}
});
test('Auth deadline aborts a stalled verifier and never starts subsequent retries',async()=>{
 const previous=globalThis.fetch;let calls=0,signal,fetcher;
 globalThis.fetch=async(_,init)=>{calls++;signal=init.signal;return new Promise(()=>{})};
 try{
  await assert.rejects(withAuthDeadline(f=>{fetcher=f;return f('https://auth.example.invalid')},10),/deadline/);
  assert.equal(signal.aborted,true);await assert.rejects(fetcher('https://auth.example.invalid'),/deadline/);assert.equal(calls,1);
 }finally{globalThis.fetch=previous}
});
test('Middleware fails closed on timeout, preserves cookies and ignores late SDK cookie writes',async()=>{
 const priorUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,priorKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://auth.example.invalid';process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='fictional-public-key';
 let cookies;
 const {middleware}=loader({'@supabase/ssr':{createServerClient(_url,_key,options){cookies=options.cookies;return {auth:{getUser:()=>new Promise(()=>{})}}}},'@/lib/supabase/auth-deadline':{withAuthDeadline:operation=>withAuthDeadline(operation,10)}})('@/middleware');
 try{
  for(const path of ['/tableau-de-bord/clients','/admin']){
   const request=new NextRequest(`https://crm.example.invalid${path}`,{headers:{cookie:'session=preserved'}});
   const response=await middleware(request);const target=new URL(response.headers.get('location'));
   assert.equal(target.pathname,'/connexion');assert.equal(target.searchParams.get('error'),'auth_unavailable');assert.equal(target.searchParams.get('next'),path);
   assert.equal(request.cookies.get('session').value,'preserved');assert.equal(response.headers.get('set-cookie'),null);
   cookies.setAll([{name:'session',value:'late-overwrite'}]);assert.equal(request.cookies.get('session').value,'preserved');
  }
  const publicResponse=await middleware(new NextRequest('https://crm.example.invalid/connexion'));
  assert.equal(publicResponse.status,200);assert.equal(publicResponse.headers.get('location'),null);
 }finally{restoreEnv(priorUrl,priorKey)}
});
test('Middleware preserves successful verification, refresh cookies and signed-out denial',async()=>{
 const priorUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,priorKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://auth.example.invalid';process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='fictional-public-key';
 let signedIn=true;
 const {middleware}=loader({'@supabase/ssr':{createServerClient(_url,_key,options){return {auth:{getUser:async()=>{if(signedIn)options.cookies.setAll([{name:'session',value:'refreshed',options:{httpOnly:true}}]);return {data:{user:signedIn?{id:'fictional-owner'}:null},error:signedIn?null:{name:'AuthSessionMissingError'}}}}}}}})('@/middleware');
 try{
  const authenticated=await middleware(new NextRequest('https://crm.example.invalid/connexion?next=%2Ftableau-de-bord%2Fclients'));
  assert.equal(new URL(authenticated.headers.get('location')).pathname,'/tableau-de-bord/clients');assert.match(authenticated.headers.get('set-cookie'),/session=refreshed/);
  signedIn=false;const denied=await middleware(new NextRequest('https://crm.example.invalid/tableau-de-bord/clients'));
  assert.equal(new URL(denied.headers.get('location')).pathname,'/connexion');assert.equal(new URL(denied.headers.get('location')).searchParams.get('error'),null);
 }finally{restoreEnv(priorUrl,priorKey)}
});
function restoreEnv(url,key){for(const [name,value] of [['NEXT_PUBLIC_SUPABASE_URL',url],['NEXT_PUBLIC_SUPABASE_ANON_KEY',key]]){if(value===undefined)delete process.env[name];else process.env[name]=value}}
