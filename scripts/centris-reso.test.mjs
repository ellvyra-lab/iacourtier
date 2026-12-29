import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/connected-test-harness.mjs';

test('authorized RESO adapter requires matching account and real verification, preserves read-only scope',async()=>{
 const env={CENTRIS_RESO_AUTHORIZED:'true',CENTRIS_RESO_USER_ID:'authorized-broker',CENTRIS_RESO_BASE_URL:'https://authorized.example/odata/',CENTRIS_RESO_ACCESS_TOKEN:'test-token'};
 const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 try {
 const {centrisProvider}=loader()('@/lib/server/connections/centris');
 let calls=0;
 const fetcher=async(url,options)=>{calls++;assert.equal(url.origin,'https://authorized.example');assert.equal(url.pathname,'/odata/Property');assert.equal(options.headers.Authorization,'Bearer test-token');assert.equal(options.redirect,'error');if(url.searchParams.has('$filter'))assert.equal(url.searchParams.get('$filter'),"City eq 'L''Assomption'");return Response.json({value:[{ListingKey:'A',ListingId:'123',City:"L'Assomption",PrivateRemarks:'private'}]});};
 assert.equal((await centrisProvider('other',fetcher).getConnectionStatus()).status,'not_configured');
 assert.equal(calls,0);
 const p=centrisProvider('authorized-broker',fetcher);
 assert.equal((await p.getConnectionStatus()).status,'officially_connected');
 const list=await p.searchListings({city:"L'Assomption"});assert.equal(list[0].ListingId,'123');assert.equal(list[0].PrivateRemarks,undefined);
 await assert.rejects(p.searchListings({}),/Précise/);
 await assert.rejects(p.getReferenceTables(),/non activées/);
 assert.equal((await centrisProvider('authorized-broker',async()=>new Response(null,{status:401})).getConnectionStatus()).status,'error');
 assert.equal((await centrisProvider('authorized-broker',async()=>Response.json({fake:true})).getConnectionStatus()).status,'error');
 } finally {for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
