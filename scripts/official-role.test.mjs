import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {loader} from './helpers/connected-test-harness.mjs';

const {parseRoleIndex,combineRoleIndexes,fetchOfficialRoleUrl,summarizeRoleStream,scanMunicipalityRole}=loader()('@/lib/prospecting/official-role');
const head='<RL><RLM01A>52007</RLM01A><RLM02A>2027</RLM02A>';
const row=(civic,rooms,floors,value,year='1985')=>'<RLUEx><RL0101Ax>'+civic+'</RL0101Ax><RL0101Ex>RU</RL0101Ex><RL0101Fx>M</RL0101Fx><RL0101Gx>TEST</RL0101Gx><RL0311A>'+rooms+'</RL0311A><RL0306A>'+floors+'</RL0306A><RL0307A>'+year+'</RL0307A><RL0302A>750</RL0302A><RL0404A>'+value+'</RL0404A><RL0201Bx>PRIVÉ</RL0201Bx><RL0201Gx>1980-01-01</RL0201Gx></RLUEx>';
const fixture=head+row('1',1,3,150000)+row('2',3,1,450000)+row('3','','',250000,'')+'</RL>';
const stream=s=>new Response(s).body;
test('indexes use actual code, source and period and reject mismatch',()=>{
 const q=parseRoleIndex('code géographique,nom du territoire,lien,date de modification\n52007,Lavaltrie,https://mamh.gouv.qc.ca/role/RM52007.xml,2026-12-14 08:00:00\n52008,Bogus,https://mamh.gouv.qc.ca/role/RM52007.xml,2026-12-14\n52009,Bogus,https://example.com/role/RM52009.xml,2026-12-14','quarterly');
 const a=parseRoleIndex('code géographique,nom du territoire,lien\n1023,Îles,https://donneesouvertes.affmunqc.net/role/RL01023_2026.xml\n61025,Joliette,https://donneesouvertes.affmunqc.net/role/RL61025_2026.xml','annual',2026);
 assert.equal(q.length,1);assert.equal(q[0].publishedAt,'2026-12-14');assert.equal(a[0].code,'01023');assert.equal(combineRoleIndexes(q,a).length,3);
});
test('XML separates dwellings, storeys and excludes private fields',async()=>{
 const r=await summarizeRoleStream(stream(fixture),'52007',{type:'all'});
 assert.equal(r.scanned,3);assert.equal(r.matched,3);assert.equal(r.averageValue,283333);assert.equal(r.multiDwelling,1);assert.equal(r.oneDwelling,1);assert.equal(r.partial,false);
 assert.equal(r.records[0].dwellings,3);assert.equal(r.records[0].storeys,1);assert.equal(r.records[1].dwellings,null);
 assert.doesNotMatch(JSON.stringify(r),/PRIVÉ|1980-01-01/);
 const f=await summarizeRoleStream(stream(fixture),'52007',{type:'one',maxYear:2000,minLand:700});
 assert.equal(f.matched,1);assert.equal(f.records[0].storeys,3);
});
test('truncated, wrong region and untrusted redirect rejected',async()=>{
 await assert.rejects(summarizeRoleStream(stream(fixture),'61025',{type:'all'}),/code municipal/);
 await assert.rejects(summarizeRoleStream(stream(fixture.slice(0,-5)),'52007',{type:'all'}),/incomplet/);
 const partial=await summarizeRoleStream(stream(fixture),'52007',{type:'all'},{maxBytes:head.length+row('1',1,3,150000).length+10});
 assert.equal(partial.partial,true);assert.equal(partial.scanned,1);
 await assert.rejects(fetchOfficialRoleUrl('https://example.org/role/RM52007.xml',1000),/autorisé/);
 await assert.rejects(fetchOfficialRoleUrl('https://mamh.gouv.qc.ca/role/RM52007.xml',1000,async()=>new Response(null,{status:302,headers:{location:'https://mamh.gouv.qc.ca/role/RM61025.xml'}})),/Redirection/);
});
test('annual fallback is honest after quarterly error',async()=>{
 const entry={city:'Lavaltrie',code:'52007',sources:[
 {city:'Lavaltrie',code:'52007',url:'https://mamh.gouv.qc.ca/role/RM52007.xml',kind:'quarterly',publishedAt:null,year:null},
 {city:'Lavaltrie',code:'52007',url:'https://donneesouvertes.affmunqc.net/role/RL52007_2026.xml',kind:'annual',publishedAt:null,year:2026}]};
 const result=await scanMunicipalityRole(entry,{type:'all'},async url=>String(url).includes('mamh.gouv')?new Response(null,{status:503}):new Response(fixture));
 assert.equal(result.source.kind,'annual');assert.equal(result.warnings.length,1);
});
test('legacy parser never treats registration date as acquisition or missing data as features',()=>{
 const {parseRoleEvaluationXml}=loader()('@/lib/prospecting/providers/role-evaluation-provider');
 const [p]=parseRoleEvaluationXml(fixture,{city:'Lavaltrie'});
 assert.equal(p.rawData.housing_count,1);assert.equal(p.rawData.storeys,'3');assert.equal(p.rawData.owner_years,null);assert.equal(p.rawData.acquisition_date,'');assert.equal(p.rawData.has_pool,null);assert.equal(p.rawData.has_garage,null);
 assert.doesNotMatch(p.reason,/Absence|vente récente/);
});
// Opt-in local integration check against the downloaded official files (not committed).
test('actual government catalog and Lavaltrie XML', {skip:!process.env.ROLE_REAL_SAMPLE},async()=>{
 const q=parseRoleIndex(readFileSync('/tmp/role-index.csv','utf8'),'quarterly');
 const a=parseRoleIndex(readFileSync('/tmp/role-annual-index.csv','utf8'),'annual',2026);
 const list=combineRoleIndexes(q,a);
 for(const code of ['52007','61025','60013'])assert.ok(list.some(m=>m.code===code));
 const result=await summarizeRoleStream(Readable.toWeb(createReadStream(process.env.ROLE_REAL_SAMPLE)),'52007',{type:'all'});
 assert.equal(result.scanned,6468);assert.equal(result.fiscalYear,2027);assert.equal(result.partial,false);
 console.log('Données officielles vérifiées :',JSON.stringify({municipalities:list.length,scanned:result.scanned,year:result.fiscalYear,values:result.valuesCount,oneDwelling:result.oneDwelling,multiDwelling:result.multiDwelling,averageValue:result.averageValue}));
});
