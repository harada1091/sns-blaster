import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {activeHomes, homes, openHome} from '../browser/tabs.mjs';

function fake() {
  const events=[], stored={}, records=new Map();
  let id=0;
  const api={
    windows: {getCurrent: async()=>({id:42})},
    storage: {session: {
      get:async key=>({[key]:structuredClone(stored[key])}),
      set:async value=>{events.push('save');Object.assign(stored,structuredClone(value))}
    }},
    tabs:{
      get:async tabId=>{if(!records.has(tabId)) throw new Error('Closed');return records.get(tabId)},
      create:async data=>{events.push('new');const tab={...data,id:++id};records.set(tab.id,tab);return tab},
      update:async (tabId,data)=>{assert.deepEqual(data,{active:true});events.push('focus '+tabId)}
    }
  };
  return {api,events,stored,records};
}
test('only storage permission and no host, content injection or background worker',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../browser/manifest.json',import.meta.url)));
  assert.deepEqual(manifest.permissions,['storage']);
  for(const k of ['host_permissions','content_scripts','background','externally_connectable'])assert.ok(!(k in manifest));
  assert.ok(manifest.content_security_policy.extension_pages.includes("default-src 'none'"));
});
test('listing opens nothing; first click opens one fixed HTTPS destination and saves before focus',async()=>{
  const {api,events,records}=fake();
  assert.deepEqual((await activeHomes(api)).tracked,{});
  assert.deepEqual(events,[]);
  assert.equal(Object.keys(homes).length,12);
  for (const [key,[,url]] of Object.entries(homes)) {
    assert.equal(new URL(url).protocol,'https:');
    await openHome(api,key);
    assert.deepEqual(events.slice(-3),['new','save','focus '+records.size]);
    assert.equal(records.get(records.size).url,url);
  }
  assert.equal(records.size,12);
});
test('subsequent click only activates; explicitly requesting a fresh home preserves previous tab',async()=>{
  const {api,events,records}=fake();
  await openHome(api,'x');
  records.get(1).url='https://example.com/local-draft';
  await openHome(api,'x');
  assert.deepEqual(events,['new','save','focus 1','focus 1']);
  await openHome(api,'x',true);
  assert.equal(records.get(1).url,'https://example.com/local-draft');
  assert.equal(records.get(2).url,homes.x[1]);
  await openHome(api,'x');
  assert.equal(events.at(-1),'focus 2');
});
test('closed or moved tabs do not get activated',async()=>{
  const {api,events,records}=fake();
  await openHome(api,'note');
  records.get(1).windowId=43;
  await openHome(api,'note');
  assert.equal(events.at(-1),'focus 2');
  records.delete(2);
  await openHome(api,'note');
  assert.equal(events.at(-1),'focus 3');
});
test('external destinations and inherited object keys cannot be opened',async()=>{
  const {api,events}=fake();
  for (const key of ['https://example.com','__proto__','constructor'])await assert.rejects(openHome(api,key));
  assert.deepEqual(events,[]);
});

test('work tabs follow the nine feeds and local typographic identifiers use no external images',()=>{
  assert.deepEqual(Object.keys(homes).slice(7),['youtube','tiktok','github','discord','line']);
  assert.equal(homes.youtube[1],'https://www.youtube.com/');
  assert.equal(homes.tiktok[1],'https://www.tiktok.com/');
  assert.equal(homes.github[1],'https://github.com/');
  assert.equal(homes.discord[1],'https://discord.com/channels/@me');
  assert.equal(homes.line[1],'https://manager.line.biz/');
  for(const k of Object.keys(homes)){
    const file=readFileSync(new URL('../browser/icons/'+k+'.svg',import.meta.url));
    assert.match(file.toString(),/<text\b[^>]+>[A-Z]{1,2}<\/text>/);
    assert.doesNotMatch(file.toString(),/<(?:path|image)\b|href=/);
  }
});
