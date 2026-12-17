import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Exercise the event handlers in the shipped HTML. The mock only supplies the
// controls and replaces card artwork and the detail view, not selection logic.
const js=readFileSync(new URL('../SNS-Blaster.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0];
function part(start,end){
 const i=js.indexOf(start),j=js.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i,start);
 return js.slice(i,j);
}
const init=new Function('items','$',[
 `let active='all';
 const chosen=new Set(),hosted=false,settings={accounts:{}};
 const document={querySelectorAll:()=>[]},Option=class {},attempt=f=>f;
 const noop=()=>{},loadFeedFiles=noop,drawDesk=noop,exportQueue=noop,reviewPanel=noop;
 const marks={},rpByPost=()=>new Map(),feedCard=g=>g[0].id;
 const window={matchMedia:()=>({matches:false})};`,
 part('const platforms={','const marks='),
 part('const tabs=','const esc='),
 part('function validURL(','const wpProof='),
 part('function effective(','function accountCheck('),
 part('function wpIsPublic(','function wpManualOnly('),
 part('function publishedTimeline(','const homeTabs='),
 part('const when=','function feedPage('),
 part('function setFilter(','function feedStatus('),
 part('function feedRelease(','function feedThumb('),
 part('function paintSelection()', " $('rows').querySelectorAll('[data-id]")+'}',
 part('function drawTimeline(','function readImage('),
 `initFeed();render();return {state:feedState,chosen,visible,get active(){return active}};`
].join('\n'));

function board(items){
 const controls={};
 const $=name=>controls[name]??={
  value:'',scrollTop:0,style:{setProperty(){}},replaceChildren(){},add(){},
  setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]},
  querySelector:k=>k==='[aria-pressed=true]'?null:$(name+k),querySelectorAll:()=>[]
 };
 const buttons=(values,attr,id)=>{
  const keys=Object.fromEntries(values.map(v=>[v,Object.assign($(id+v),{dataset:{[attr]:v}})]));
  $(id).querySelectorAll=()=>Object.values(keys);
  return keys;
 };
 const media=buttons(['','x','threads'],'stream','streamNav');
 const states=buttons(['all','draft','ready','published','hold'],'tab','filters');
 $('range').value='0';
 const app=init(items,$);
 const change=(id,value)=>{$(id).value=value;$(id).onchange()};
 return {state:app.state,chosen:app.chosen,$,media,states,get active(){return app.active},
  account:value=>change('feedAccount',value),period:value=>change('feedPeriod',value),
  select:id=>$('rows').onclick({target:{closest:q=>q==='[data-id]'?{dataset:{id}}:null}}),
  ids:()=>app.visible().map(p=>p.id)};
}

const today=Date.now();
const post=(id,channel='x',account='team',state='draft',days=0)=>({
 id,channel,account,state,createdAt:new Date(today-days*86400000).toISOString()
});

test('媒体とアカウントで絞っても状態タブの件数は全状態を、媒体の件数は期間内の全アカウントを数える',()=>{
 const b=board([post('d'),post('r','x','team','scheduled'),post('p','x','personal'),
  post('h','threads','team','failed'),post('old','x','team','draft',30)]);
 b.period('7');b.media.x.onclick();b.account('x\nteam');b.states.ready.onclick();
 assert.deepEqual(b.ids(),['r']);
 assert.equal(b.$('countTL').textContent,'1件');
 assert.deepEqual(Object.values(b.media).map(el=>el.querySelector('.feedNumber').textContent),[4,3,1]);
 assert.deepEqual(Object.values(b.states).map(el=>el.querySelector('i').textContent),[2,1,1,0,0]);
 b.states.draft.onclick();
 assert.deepEqual(b.ids(),['d']);
 assert.equal(b.$('feedPeriod').value,'7');
 assert.equal(b.$('feedAccount').value,'x\nteam');
 assert.equal(b.media.x['aria-pressed'],'true');
 assert.equal(b.states.draft['aria-pressed'],'true');
 assert.equal(b.states.ready['aria-pressed'],'false');
});

test('同じ状態タブは再描画せず、別タブから戻ると選択ID・スクロール・表示上限を復元する',()=>{
 const b=board([...Array.from({length:25},(_,i)=>post('d'+i,'x','team','draft',i)),post('r','x','team','ready')]);
 b.states.draft.onclick();b.$('nextTL').onclick();b.select('d22');b.chosen.add('d22');
 const data=b.state.data;
 b.$('list').scrollTop=780;b.states.draft.onclick();
 assert.equal(b.state.data,data);
 assert.equal(b.chosen.has('d22'),true);
 b.states.ready.onclick();
 assert.equal(b.state.selected,'r');
 assert.equal(b.$('list').scrollTop,0);
 assert.equal(b.state.limit,20);
 assert.equal(b.chosen.size,0);
 b.$('list').scrollTop=42;b.states.draft.onclick();
 assert.equal(b.state.selected,'d22');
 assert.equal(b.$('list').scrollTop,780);
 assert.equal(b.state.limit,40);
 assert.equal(b.chosen.size,0);
 b.states.ready.onclick();
 assert.equal(b.$('list').scrollTop,42);
});

test('媒体変更時は状態を保ち、同じ名前の別媒体や別アカウント・期間に選択やスクロールを渡さない',()=>{
 const b=board([post('a'),post('b'),post('c','x','personal'),post('d','threads')]);
 b.media.x.onclick();b.account('x\nteam');b.states.draft.onclick();b.select('b');
 b.$('list').scrollTop=900;b.states.all.onclick();
 b.account('x\npersonal');b.states.draft.onclick();
 assert.equal(b.state.selected,'c');
 assert.equal(b.$('list').scrollTop,0);
 b.states.all.onclick();b.account('x\nteam');b.period('7');b.states.draft.onclick();
 assert.equal(b.$('list').scrollTop,0);
 assert.equal(b.state.selected,'a');
 b.chosen.add('a');b.media.threads.onclick();
 assert.equal(b.active,'draft');
 assert.equal(b.state.account,'');
 assert.equal(b.state.selected,'d');
 assert.deepEqual(b.ids(),['d']);
 assert.equal(b.chosen.size,0);
 b.$('list').scrollTop=57;b.media.threads.onclick();
 assert.equal(b.$('list').scrollTop,57);
 b.states.all.onclick();b.media.x.onclick();b.period('0');b.account('x\nteam');b.states.draft.onclick();
 assert.equal(b.state.selected,'b');
 assert.equal(b.$('list').scrollTop,900);
});

test('別タブ中に状態が変わった投稿の選択は復元しない。空の状態からも媒体を維持して戻れる',()=>{
 const rows=[post('a'),post('b'),post('c','threads')];
 const b=board(rows);
 b.media.x.onclick();b.states.draft.onclick();b.select('b');b.states.all.onclick();
 rows[1].state='ready';b.states.draft.onclick();
 assert.equal(b.state.selected,'a');
 b.states.hold.onclick();
 assert.equal(b.state.selected,'');
 assert.deepEqual(b.ids(),[]);
 b.$('start').onclick();
 assert.equal(b.active,'all');
 assert.equal(b.$('channel').value,'x');
 assert.deepEqual(b.ids(),['a','b']);
});

test('公開済みの同文をまとめても、再訪時にグループ内の別媒体の投稿と取り違えない',()=>{
 const shared={text:'公開した原稿',group:'group',verified:true,publishedAt:new Date(today-86400000).toISOString()};
 const b=board([
  {...post('x','x','team','published'),...shared,url:'https://x.com/team/status/123'},
  {...post('t','threads','team','published'),...shared,url:'https://www.threads.net/@team/post/abc'}
 ]);
 b.states.published.onclick();
 assert.equal(b.state.data.length,1);
 assert.equal(b.$('countTL').textContent,'2件');
 b.select('t');b.states.all.onclick();b.states.published.onclick();
 assert.equal(b.state.selected,'t');
 b.media.x.onclick();
 assert.equal(b.active,'published');
 assert.equal(b.state.selected,'x');
 assert.equal(b.$('countTL').textContent,'1件');
});
