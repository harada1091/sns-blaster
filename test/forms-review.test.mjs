import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';

const root=new URL('../',import.meta.url);
const file=readdirSync(root).find(n=>n.endsWith('SNS-Blaster.html'));
const html=readFileSync(new URL(file,root),'utf8'),js=html.split('<script>')[1].split('</script>')[0];
function part(a,b){
 const i=js.indexOf(a),j=js.indexOf(b,i+a.length);
 assert.ok(i>=0&&j>i,a);
 return js.slice(i,j);
}
const app=new Function('randomUUID',[
 "const now=()=>new Date().toISOString(),uid=randomUUID,settings={accounts:{}},feedState={},items=[],fields={views:{}},$=id=>fields[id];let active='all';",
 "function show(title,content){for(const m of content.matchAll(/<[^>]+\\bid=\"([^\"]+)\"[^>]*>/g)){fields[m[1]]??={value:'',validity:{valid:true}}}}",
 "const effective=()=>'',attempt=f=>f,wpSummary=()=>'',done=()=>{};",
 part('const platforms={','const storage='),
 part('function insist(','function validate(arr)'),
 part('const workRouteChannels =','function validateWorkSettings('),
 part('function checkThemeFields(','function editTheme('),
 part('const wpWhere=','const wpMBad ='),
 part('function mirrorFor(','function schedule('),
 'return {fields,make,items,record,publicLink,recordURLHint,recordCount,checkDraftPoll,checkThemeFields}'
].join('\n'));
function mockRecord(){
 const api=app(randomUUID),p=api.make(randomUUID(),'x','投稿例');
 p.state='ready';
 api.items.push(p);
 api.record(p);
 api.fields.link.value='https://x.com/example/status/1';
 api.fields.posted.value='2026-01-01T00:00';
 api.fields.proof.checked=true;
 return {...api,p};
}
test('公開の記録でナビと入力欄のIDが重ならず、予約から公開済みへ進む',()=>{
 assert.equal((html.match(/id="views"/g)||[]).length,1);
 for(const [a,b,x,y] of [['10','2',10,2],['0','',0,null],['','',null,null],['','0',null,0]]){
  const {fields,p,items}=mockRecord();
  fields.recordViews.value=a;fields.recordReactions.value=b;
  fields.confirm.onclick();
  assert.deepEqual([p.state,p.verified,p.views,p.reactions],['published',true,x,y]);
  assert.equal(items.length,2);
  assert.equal(items[1].channel,'substack');
  assert.deepEqual(items[1].sources,[p.id]);
 }
});
test('入力途中の無効値や負数、小数、確認漏れは予約を変えない',()=>{
 for(const v of ['-1','0.5','9007199254740992','NaN','']){
  const {fields,p,items}=mockRecord();
  fields.recordViews.value=v;
  if(!v)fields.recordViews.validity.valid=false;
  assert.throws(()=>fields.confirm.onclick(),/表示数/);
  assert.equal(p.state,'ready');assert.equal(items.length,1);
 }
 const {fields,p}=mockRecord();
 fields.proof.checked=false;
 assert.throws(()=>fields.confirm.onclick());
 assert.equal(p.state,'ready');
});
test('媒体とドメインが違う場合は受け付けるドメインを表示',()=>{
 const {fields,publicLink,recordURLHint}=mockRecord();
 for(const channel of ['x','note','threads','youtube']){
  const h=recordURLHint(channel);
  assert.match(h,/https:\/\//);
  assert.equal(publicLink(channel,'https://example.com/test'),false);
 }
 fields.link.value='https://note.com/example/n/1234';
 assert.throws(()=>fields.confirm.onclick(),/x\.com/);
 assert.equal(publicLink('x','https://x.com/'),false);
 assert.equal(publicLink('x','https://x.com.example.com/user/status/1'),false);
 assert.equal(publicLink('x','https://mobile.twitter.com/user/status/1'),true);
 assert.match(recordURLHint('note'),/note\.com/);
});
test('XとLinkedInの投票は下書きを書き換える前に検証する',()=>{
 const {checkDraftPoll}=app(randomUUID);
 assert.ok(js.indexOf('checkDraftPoll(next);')>0);
 assert.ok(js.indexOf('checkDraftPoll(next);')<js.indexOf('validate(arr);Object.assign(p,next)'));
 for(const [channel,kind] of [['x','投票'],['linkedin','アンケート']]){
  const p={channel,text:'問い',compose:{kind}};
  assert.throws(()=>checkDraftPoll(p),/選択肢/);
  Object.assign(p.compose,{poll1:'A',poll2:'B'});
  assert.throws(()=>checkDraftPoll(p),channel==='x'?/期間/:/質問/);
  Object.assign(p.compose,channel==='x'?{minutes:'10'}:{question:'問い',duration:'1日'});
  assert.doesNotThrow(()=>checkDraftPoll(p));
 }
 assert.doesNotThrow(()=>checkDraftPoll({channel:'instagram',text:'画像は後から'}));
});
test('発信テーマのエラーは入力欄を特定できる',()=>{
 const {checkThemeFields}=app(randomUUID);
 const t={name:'仕事',keywords:[],exclude:[],channels:['x']};
 assert.doesNotThrow(()=>checkThemeFields(t));
 for(const [patch,field] of [[{name:' '},/テーマ名/],[{name:'\u200B'},/テーマ名/],[{name:'test@example.net'},/テーマ名/],[{channels:[]},/投稿先/],[{keywords:['a'.repeat(251)]},/キーワード/],[{exclude:['\u200B']},/避ける言葉/]]){
  assert.throws(()=>checkThemeFields({...t,...patch}),field);
 }
});

test('予約を書き出す前に全媒体の対象と宛先を表示し、照合IDが違う原稿を除外する',()=>{
 const preview=new Function('items','connections',[
  "let dialog;const settings={accounts:{facebook:'例<ページ>',threads:'@example'}},show=(_,h)=>dialog=h;",
  "const $=()=>({}),attempt=f=>f,visible=()=>items.slice(0,1);",
  part('const platforms={','const storage='),
  part('function accountFor(','// One-time'),
  part('function effective(','function postHint('),
  part('const wpWhere=','function checkDraftPoll('),
  part('function exportQueue()','async function importData('),
  'exportQueue();return dialog'
 ].join('\n'));
 const first={channel:'facebook',account:'例<ページ>',state:'ready',expectedAccountId:'11',text:'1件目'};
 const second={channel:'threads',account:'@example',state:'ready',expectedAccountId:'22',text:'2件目'};
 const dialog=preview([first,second,{...first,expectedAccountId:'33'},{...second,state:'draft',text:'下書きのみ'}],{
  facebook:{state:'verified',accountId:'11',label:first.account},
  threads:{state:'verified',accountId:'22',label:second.account}
 });
 assert.match(dialog,/全媒体の予約/);
 assert.match(dialog,/例&lt;ページ&gt;/);
 assert.match(dialog,/@example/);
 assert.doesNotMatch(dialog,/例<ページ>|下書きのみ/);
 assert.deepEqual([...dialog.matchAll(/name="out" value="(\d+)" (checked|disabled)/g)].map(m=>m.slice(1)),
  [['0','checked'],['1','checked'],['2','disabled']]);
});
