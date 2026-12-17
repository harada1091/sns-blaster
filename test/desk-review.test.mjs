import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import {randomUUID} from 'node:crypto';
const dir=new URL('../',import.meta.url);
const file=readdirSync(dir).find(n=>n.endsWith('SNS-Blaster.html'));
const html=readFileSync(new URL(file,dir),'utf8');
const js=html.split('<script>')[1].split('</script>')[0];
function part(a,b){
 const start=js.indexOf(a),end=js.indexOf(b,start+a.length);
 assert.ok(start>=0&&end>start,a);
 return js.slice(start,end)
}
const create=new Function('uid',[
 "const now=()=>new Date().toISOString(),settings={accounts:{}},storage='owner',hosted=true,unreadable=false,localStorage=new Map(),box={},$=id=>box,document={createElement:()=>({})},attempt=f=>f;box.append=btn=>{box.restore=btn.onclick};localStorage.getItem=k=>localStorage.get(k)??null;localStorage.setItem=(k,v)=>localStorage.set(k,v);",
 "function render(){}function say(){}let items=[];const reviewSave=p=>{items=p};const effective=p=>p.account||'';const goPlain=()=>true,wpIsPublic=()=>true,wpKind=()=>'';",
 part('const platforms={','const storage='),
 part('function insist(','function validate(arr)'),
 part('function reviewLocal(','function reviewMark('),
 part('function deskQuarantine(','let deskBusy='),
 part('function goSame(','async function refreshFeed('),
 part('function mirrorFor(','function recordCount('),
 'return {make,goReconcile,goApply,deskQuarantine,box,get all(){return items}}'
].join('\n'));
const entry=()=>({id:randomUUID(),channel:'x',account:'@demo',state:'approved',createdAt:new Date().toISOString(),text:'一つずつ。',alt:'',imageUrl:null,updatedAt:new Date().toISOString()});
test('Approved is not published; updates hydrate once, preserve measured zeros, and only mirror after proof',()=>{
 const b=create(randomUUID),e=entry();
 b.goReconcile([e]);assert.equal(b.all.length,1);assert.equal(b.all[0].verified,false);
 b.goReconcile([{...e,state:'claimed'}]);assert.equal(b.all.length,1);assert.equal(b.all[0].state,'approved');
 const p={...e,state:'published',url:'https://x.com/demo/status/4321',publishedAt:e.createdAt,views:0,reactions:null};
 b.goReconcile([p]);b.goReconcile([p]);assert.equal(b.all.length,2);assert.equal(b.all[0].views,0);
 assert.equal(b.all[0].verified,true);assert.equal(b.all[1].channel,'substack');assert.equal(b.all[1].sources[0],b.all[0].id);
 b.goReconcile([{...p,views:10,reactions:2,updatedAt:'2026-12-17T12:00:00Z'}]);
 assert.equal(b.all[0].views,10);assert.equal(b.all[0].reactions,2);assert.equal(b.all.length,2)
});
test('Cancellation returns a local draft, retry uses a new id, and a failed send remains separate',()=>{
 const b=create(randomUUID),e=entry();b.goReconcile([e]);b.goReconcile([]);
 assert.equal(b.all[0].state,'draft');assert.notEqual(b.all[0].nextGo,e.id);
 b.goReconcile([{...e,id:randomUUID(),state:'failed'}]);
 assert.deepEqual(b.all.map(p=>p.state),['draft','failed']);
});
test('Only the known long-form fixture is isolated and restoring it is durable',()=>{
 const b=create(randomUUID);
 const text='【チェック用】😃 <script>alert(1)</script> & https://example.com/aaaaaaaaaaaaa\n全角スペース';
 const demo={...b.make(randomUUID(),'x',text),state:'ready'};
 const regular=b.make(randomUUID(),'x','【チェック用】普通の下書き');
 b.all.push(demo,regular,{...demo,id:randomUUID(),expectedAccountId:'abc'});
 b.deskQuarantine();assert.equal(b.all.length,2);assert.ok(b.all.includes(regular));
 b.box.restore();b.deskQuarantine();assert.equal(b.all.length,3)
});
test('Single front door for review, no blocking native confirmations',()=>{
 assert.ok(html.includes('id="desk"'));assert.ok(js.includes("feedPage('desk')"));assert.doesNotMatch(js,/\bconfirm\(/);assert.ok(js.includes('box.showModal()'));
});
