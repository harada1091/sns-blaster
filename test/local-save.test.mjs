import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../SNS-Blaster.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
function part(start,end){
 const i=script.indexOf(start),j=script.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i,start);
 return script.slice(i,j)
}

// Use the shipped click handler and persistence logic, with a failing browser store.
const editor=new Function('creating',[
 `const p={id:'one',channel:'x',text:'元の本文',state:'draft'};
 let items=creating?[]:[p], cache=creating?null:JSON.stringify(items), saved=cache, fail='quota';
 const fields={modal:{open:true,close(){this.open=false}},text:{value:'変更後の本文'}};
 const $=k=>fields[k]??={}, notice=[], storage='posts', unreadable=false, chosen=new Set();
 const localStorage={getItem(){if(fail==='read')throw Error();return saved},
   setItem(k,s){if(fail==='quota')throw Error();saved=s}};
 const say=m=>notice.push(m), warn=m=>notice.push(m), feedState={page:'desk'}, render=()=>{},feedReset=()=>{};
 const writing=true,c='x',first=false,media=null,cover=null,head=()=>'',body=()=>$('text').value;
 const wpComposeText=(c,h,b)=>b,readImage=()=>({}),selected=()=>'',options=()=>({}),checkDraftPoll=()=>{},validate=()=>{};
 let active='all';`,
 part('function insist(','function validate(arr)'),
 part('function persist(','function say('),
 part('function closeD(','const payload='),
 part(' function capture(){',' function copyInput('),
 `return {fields,notice,save:$('save').onclick,mode:m=>{fail=m},stale:()=>{saved='[]'},
   rows:()=>structuredClone(items),disk:()=>saved,original:cache}`
].join('\n'));

for(const creating of [true,false]){
 test((creating?'新規':'既存')+'下書きの保存失敗は入力と直前の保存状態を保持し、再試行は一度だけ保存する',async()=>{
  const app=editor(creating);
  for(const mode of ['quota','read']){
   app.mode(mode);
   await app.save();
   assert.deepEqual(app.rows(),JSON.parse(app.original??'[]'));
   assert.equal(app.disk(),app.original);
   assert.equal(app.fields.modal.open,true);
   assert.equal(app.fields.text.value,'変更後の本文');
   assert.match(app.fields.err.textContent,/保存できません/);
   assert.ok(!app.notice.some(m=>m.includes('保存しました')));
  }
  app.mode('ok');
  await app.save();
  assert.equal(app.fields.modal.open,false);
  assert.equal(app.rows().length,1);
  assert.equal(app.rows()[0].text,'変更後の本文');
  assert.deepEqual(JSON.parse(app.disk()),app.rows());
  assert.equal(app.notice.at(-1),'下書きを保存しました');
 });
}
test('別タブの更新を上書きせず、編集中の本文を残す',async()=>{
 const app=editor(false);
 app.mode('ok');app.stale();
 await app.save();
 assert.equal(app.disk(),'[]');
 assert.deepEqual(app.rows(),JSON.parse(app.original));
 assert.equal(app.fields.text.value,'変更後の本文');
 assert.equal(app.fields.modal.open,true);
 assert.match(app.fields.err.textContent,/別の画面/);
});

const manual=new Function('window','navigator',[
 `const hosted=false,platforms={x:'X'},esc=String,marks={x:''},feedThumb=()=>'',reviewOrigin=()=>'',effective=()=>'';
 const events=[], say=m=>events.push(m),edit=()=>events.push('editor'),err={},$=()=>err;`,
 part('function deskMode(','function deskRow('),
 part('const homeLinks=','function pastPost('),
 'return {manualPost,deskCard,events,err}'
].join('\n'));
test('端末版はコピーと公式画面への移動を明示し、添付だけならコピーしない',async()=>{
 const urls=[],texts=[],p={channel:'x',text:'本文'};
 const app=manual({open:()=>({location:{replace:url=>urls.push(url)},focus(){}})},
  {clipboard:{writeText:async text=>texts.push(text)}});
 assert.match(app.deskCard({p},0),/本文をコピーしてXを開く/);
 await app.manualPost(p);
 assert.match(app.events.at(-1),/公式画面/);
 p.text='';
 assert.doesNotMatch(app.deskCard({p},0),/本文をコピー/);
 await app.manualPost(p);
 assert.deepEqual(texts,['本文']);
 assert.deepEqual(urls,['https://x.com/home']);
});
test('別タブの表示失敗とコピー拒否を区別する',async()=>{
 const p={channel:'x',text:'本文'};
 const blocked=manual({open:()=>null},{clipboard:{writeText:async()=>{}}});
 await blocked.manualPost(p);
 assert.match(blocked.events.at(-1),/コピーしました。別タブは開けません/);
 const denied=manual({open:()=>({location:{replace(){}}})},{clipboard:{writeText:async()=>{throw Error()}}});
 await denied.manualPost(p);
 assert.equal(denied.events.at(-1),'editor');
 assert.match(denied.err.textContent,/コピーできません/);
});
