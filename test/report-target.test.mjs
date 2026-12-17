import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const js=readFileSync(new URL('../SNS-Blaster.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0];
function part(a,b){
 const i=js.indexOf(a),j=js.indexOf(b,i+a.length);
 assert.ok(i>=0&&j>i,a);
 return js.slice(i,j)
}

// Render the actual dashboard and exercise its bindings without a network or a browser.
const board=new Function('rows','items',[
 `const platforms={x:'X',instagram:'Instagram'},destinations=Object.keys(platforms);
 const esc=String,mark=()=>'',anIcon=mark,document={},attempt=f=>f,feedIsPublic=p=>p.verified;
 const rpLoad=()=>({rows}),rpPublicPosts=()=>items,rpCard=()=>'',anBindChart=()=>{};
 let target;
 const rpManual=current=>{target=current};
 const rankButton={getAttribute:()=>'0'},controls={};
 const sort={getAttribute:()=>'exposure'},comparison={getAttribute:()=>'0'};
 const buttons={'[data-choose-rank]':[rankButton],'[data-save-order]':[sort],'[data-save-row]':[comparison]};
 const $=id=>controls[id]??={replaceChildren(){},querySelector(){},querySelectorAll:q=>buttons[q]||[]};`,
 part('const wpRNative =','function wpRCheck('),
 part('const rp={','function rpLoad('),
 part('function anKey(','const anStates='),
 part('const anDate=', 'function anBindChart('),
 part('function anSwitch(','function anOverview('),
 part('function anSummary(','const rpFormKeys='),
 part('function rpName(','const rpJst='),
 `rp.tab='native';rp.metric='impressions';drawReports();
 return {
  metric:value=>$('anMetric').onchange({target:{value}}),
  chooseRank:()=>rankButton.onclick(),
  chooseOption:value=>$('anFocusChoice').onchange({target:{value:String(value)}}),
  compareFirst:()=>comparison.onclick(),
  orderByExposure:()=>sort.onclick(),
  entry(){ $('rpEntry').onclick();return target },
  html:()=>$('reportView').innerHTML
 }`
].join('\n'));

const x={source:'native',type:'post',periodKind:'period',origin:'csv',coverage:'reported',start:'2026-01-01',end:'2026-01-02',channel:'x',
 account:'@demo',url:'https://x.com/demo/status/123',metrics:{impressions:10,likes:2}};
const ig={...x,channel:'instagram',account:'@other',url:'https://www.instagram.com/p/demo/',metrics:{views:0,likes:4}};
const posts=[{...x,verified:true,text:'Xの投稿'},{...ig,verified:true,text:'Instagramの投稿'}];

test('指標を切り替えても詳細・投稿選択欄・反応の入力先は同じ投稿を維持する',()=>{
 const ui=board([x,ig],posts);
 assert.equal(ui.entry(),posts[0]);
 ui.metric('views');
 assert.equal(ui.entry(),posts[0]);
 assert.match(ui.html(),/href="https:\/\/x\.com\/demo\/status\/123"/);
 assert.match(ui.html(),/data-metric="views" aria-pressed="true"[^>]*><span[^>]*>閲覧数<\/span><strong>—<\/strong>/);
 assert.match(ui.html(),/「閲覧数」の記録はありません/);
 assert.match(ui.html(),/id="anFocusChoice"[^>]*>[^<]*<option[^>]*>[^<]*Instagram[^<]*<\/option><option value="1" selected>X　@demo/);
 assert.equal((ui.html().match(/data-choose-rank=/g)||[]).length,0); // Instagram is not a peer of this X post.
 ui.metric('impressions');
 assert.equal(ui.entry(),posts[0]);
 ui.metric('views');
 ui.chooseOption(0);
 assert.equal(ui.entry(),posts[1]);
 assert.match(ui.html(),/閲覧数<\/span><strong>0<\/strong>/);
 assert.doesNotMatch(ui.html(),/「閲覧数」の記録はありません/);
 ui.metric('impressions');
 assert.equal(ui.entry(),posts[1]);
});

test('直近のみ欠測した場合も過去のグラフを残し、入力先は切り替えない',()=>{
 const past={...x,end:x.start,metrics:{views:7}};
 const ui=board([x,past,ig],posts);
 ui.metric('views');
 assert.match(ui.html(),/2026-01-01　7/);
 assert.match(ui.html(),/「閲覧数」の記録はありません/);
 assert.equal(ui.entry(),posts[0]);
});

test('表示回数と保存率の首位が違う場合、並べ替えでは選択を維持し、行選択で投稿を切り替える',()=>{
 const data=[[10000,40,150],[4000,96,35],[2500,30,22],[1000,0,0],[90000,null,1],[0,0,1]];
 const rows=data.map(([impressions,saves,likes],i)=>({...x,url:x.url+i,metrics:{impressions,saves,likes}}));
 const items=rows.map((r,i)=>({...r,verified:true,text:'投稿例'+i}));
 const ui=board(rows,items);
 const block=()=>ui.html().split('anBox anCompare')[1].split('</section>')[0];
 assert.match(block(),/中央値 3,250/);
 assert.match(block(),/中央値 0.8%/);
 assert.match(block(),/ブックマーク数がいいね数を上回った投稿 <b>2 \/ 4件/);
 assert.match(block(),/data-save-row="0" aria-pressed="false" title="投稿例1"/);
 assert.match(block(),/>2.4%<\/b>/);
 assert.match(block(),/>0%<\/b>/);
 assert.doesNotMatch(block(),/投稿例[45]/);
 ui.compareFirst();
 assert.equal(ui.entry(),items[1]);
 ui.orderByExposure();
 assert.equal(ui.entry(),items[1]);
 assert.match(block(),/data-save-row="0" aria-pressed="false" title="投稿例0"/);
 ui.compareFirst();
 assert.equal(ui.entry(),items[0]);
});

test('分母と未取得を明示し、閲覧数がある投稿の微小な保存率をゼロに丸めない',()=>{
 const pair={...ig,url:ig.url+'two/',metrics:{views:100000,saves:1}};
 const ui=board([ig,pair],posts);
 assert.match(ui.html(),/閲覧数と保存率/);
 assert.match(ui.html(),/0.01%未満/);
 assert.match(ui.html(),/閲覧数が0のため対象外/);
 assert.match(board([x,{...x,url:x.url+'1',metrics:{impressions:100,saves:0}}],posts).html(),/ブックマーク数が未取得のため対象外/);
 assert.doesNotMatch(ui.html(),/中央値|上回った投稿|data-save-order=/);
 assert.doesNotMatch(board([x,ig],posts).html(),/anBox anCompare/);
});

test('ブラウザ比較は同日数でずれた集計・異なる条件を混ぜず、同じ投稿の別期間を失わない',()=>{
 const first={...x,metrics:{impressions:100,saves:5}};const matched={...first,url:x.url+'1',metrics:{impressions:100,saves:1}};const moved={...matched,start:'2025-12-30',end:'2025-12-31',metrics:{impressions:250,saves:100}};const lifetime={...matched,periodKind:'lifetime',origin:'api',url:x.url+'3',metrics:{impressions:200,saves:100}};
 const ui=board([first,matched,moved,lifetime],posts);const block=ui.html().split('anBox anCompare')[1].split('</section>')[0];assert.match(block,/中央値 3%/);assert.doesNotMatch(block,/40%|50%/);
});

test('条件が同じ投稿が1件なら実測ゼロを表示し、中央値や比較順位は出さない',()=>{
 const solo={...x,metrics:{impressions:100,saves:0,likes:0}};
 const later={...solo,url:x.url+'8',start:'2026-01-02',end:'2026-01-03',metrics:{impressions:100,saves:50}};
 const ui=board([solo,later],posts);ui.chooseOption(1);
 const block=ui.html().split('anBox anCompare')[1].split('</section>')[0];
 assert.match(block,/同じ条件で比較できる投稿が2件未満です/);
 assert.match(block,/>0%<\/b>/);
 assert.match(block,/ブックマーク数 0/);
 assert.doesNotMatch(block,/中央値|data-save-order|50%/);
});
