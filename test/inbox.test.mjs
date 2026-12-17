import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {capture} from '../capture.mjs';
const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const config=JSON.parse(file('examples/settings.json')).settings;
const example=capture(JSON.parse(file('examples/source.json')),config);
const js=file('SNS-Blaster.html').split('<script>')[1].split('</script>')[0];
function section(from,to){
 const i=js.indexOf(from),j=js.indexOf(to,i+1);
 assert(i>=0&&j>i,from);return js.slice(i,j)
}
// Run the shipped receiver with a fake read-only directory and isolated storage.
const setup=new Function('settings',[
 'const document={hidden:false},ui={},$=id=>ui[id]??={},render=()=>{},say=()=>{},feedState={page:"feed"};',
 'let active="ready",items=[],unreadable=false;const storage="test",memory=new Map(),localStorage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};',
 'const str=s=>typeof s==="string",uid=()=>crypto.randomUUID(),now=()=>new Date().toISOString(),source=["x","linkedin","facebook","threads","instagram","note","youtube","tiktok"];',
 'const validate=rows=>{if(rows.some(p=>p.state!=="draft"))throw Error()},persist=rows=>{validate(rows);items=rows};',
 section('const bwRules =','const profile ='),
 section('const make=','const storage='),
 section('function insist(','function validate(arr)'),
 section('function reviewMeta(','function reviewOrigin('),
 section('function draftFrom(','function renderProposal('),
 section('const localTray=','async function chooseTray('),
 'return {localTray,scanTray,trayStop,$,get rows(){return items},clear:()=>{items=[]},get active(){return active}}'
].join('\n'));
const entry=(doc,id='a')=>({name:'workposts-draft-'+id.repeat(64)+'.json',kind:'file',
 getFile:async()=>({size:1500,text:async()=>JSON.stringify(doc)})});
const directory=(...files)=>({values:()=>files.values()});
test('受信した原稿は確認待ちにのみ反映し、再接続しても見送った原稿を戻さない',async()=>{
 const b=setup(config);
 b.localTray.dir=directory(entry(example),entry(example,'b'));
 await b.scanTray();
 assert.deepEqual(b.rows.map(p=>p.channel),['facebook','linkedin','x','threads']);
 assert.ok(b.rows.every(p=>p.state==='draft'&&!p.verified&&!p.url));
 assert.equal(b.active,'ready');
 b.clear();b.trayStop();b.localTray.dir=directory(entry(example));
 await b.scanTray();assert.equal(b.rows.length,0)
});
test('書式違い、対象外ファイル、禁止語、非公開の連絡先は取り込まない',async()=>{
 const b=setup(config);let reads=0;
 const doc=text=>({format:example.format,drafts:[{channels:['x'],text}]});
 b.localTray.dir=directory({...entry(example),name:'settings.json',getFile(){reads++}},
  {...entry(example),kind:'directory',getFile(){reads++}},entry({format:'workposts-backup-1'},'c'),
  entry(doc('社外秘の仕事です。'),'d'),entry(doc('x@example.com'),'e'));
 await b.scanTray();assert.equal(b.rows.length,0);assert.equal(reads,0);
 assert.match(b.$('trayMessage').textContent,/保留/)
});
test('編集中は待機し、受信ファイル内の承認、結果、予約、添付の指定を無視する',async()=>{
 const b=setup(config);
 b.localTray.dir=directory(entry({format:example.format,drafts:[{...example.drafts[0],state:'published',verified:true,goRef:'123',attachments:['f'],dueAt:'2026-01-01',url:'https://example.com'}]}));
 b.$('modal').open=true;await b.scanTray();assert.equal(b.rows.length,0);
 b.$('modal').open=false;await b.scanTray();
 assert.equal(b.rows[0].state,'draft');assert.equal(b.rows[0].verified,false);
 assert.ok(!b.rows[0].url&&!b.rows[0].goRef&&!b.rows[0].attachments?.length&&!b.rows[0].dueAt)
});
test('読取中の停止を尊重する',async()=>{
 const b=setup(config),e=entry(example),pending=e.getFile;
 e.getFile=async()=>{b.trayStop();return pending()};
 b.localTray.dir=directory(e);
 await b.scanTray();assert.equal(b.rows.length,0)
});
