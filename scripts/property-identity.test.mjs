import test from 'node:test';
import assert from 'node:assert/strict';
import { database, loader } from './helpers/connected-test-harness.mjs';
const { synchronizePropertyIdentity } = loader()('@/lib/server/property-identity');
test('property correction reaches related listings and automatic title, without crossing owner or personal address', async()=>{
 const db=database({seller_listings:[{id:'a',user_id:'A',property_id:'p'},{id:'b',user_id:'B',property_id:'p'}],seller_listing_facts:[{listing_id:'a',user_id:'A',fact_key:'address',value:'3.9 9.2 rue Test'},{listing_id:'b',user_id:'B',fact_key:'address',value:'B'}],client_cases:[{id:'case-a',user_id:'A',property_id:'p',title:'Vente — 3.9 9.2 rue Test'},{id:'custom',user_id:'A',property_id:'p',title:'Titre personnalisé'},{id:'case-b',user_id:'B',property_id:'p',title:'Vente — 3.9 9.2 rue Test'}],clients:[{user_id:'A',mailing_address:'Adresse personnelle'}]});
 await synchronizePropertyIdentity(db,'A','p','3.9 9.2 rue Test',{address:'3992 rue Test'});
 assert.equal(db.tables.seller_listing_facts[0].value,'3992 rue Test');
 assert.equal(db.tables.seller_listing_facts[1].value,'B');
 assert.equal(db.tables.client_cases[0].title,'Vente — 3992 rue Test');
 assert.equal(db.tables.client_cases[1].title,'Titre personnalisé');
 assert.equal(db.tables.client_cases[2].title,'Vente — 3.9 9.2 rue Test');
 assert.equal(db.tables.clients[0].mailing_address,'Adresse personnelle');
});
test('linked write failure cannot be reported as success',async()=>{
 const db={from(){return {select(){return this},eq(){return this},then(resolve){return Promise.resolve({error:{message:'denied'}}).then(resolve)}}}};
 await assert.rejects(synchronizePropertyIdentity(db,'A','p','old',{address:'new'}),/n’ont pas pu être synchronisées/);
});
test('an already-correct property repairs a stale generated civic title on save, preserving custom titles and number ranges',async()=>{
 const db=database({client_cases:[{id:'old',user_id:'A',property_id:'p',title:'Vente — 3.99.2 rue Test'},{id:'custom',user_id:'A',property_id:'p',title:'Vente — Succession familiale'},{id:'range',user_id:'A',property_id:'p',title:'Vente — 39-92 rue Test'}]});
 await synchronizePropertyIdentity(db,'A','p','3992 rue Test',{address:'3992 rue Test'});
 assert.equal(db.tables.client_cases[0].title,'Vente — 3992 rue Test');
 assert.equal(db.tables.client_cases[1].title,'Vente — Succession familiale');assert.equal(db.tables.client_cases[2].title,'Vente — 39-92 rue Test');
});
