import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {anMax} from '../src/analytics.mjs';
const root=new URL('../',import.meta.url);
const file=readdirSync(root).find(f=>f.endsWith('SNS-Blaster.html'));
const js=readFileSync(new URL(file,root),'utf8').split('<script>')[1].split('</script>')[0];
function part(a,b){
 const i=js.indexOf(a),j=js.indexOf(b,i+a.length);
 assert.ok(i>=0&&j>i,a);
 return js.slice(i,j)
}
const {anChart,anTickLayout,anLinkedPost,anSavedMetrics}=new Function('anMax',[
 "const rpNum=String,esc=String,feedIsPublic=p=>p.verified===true&&p.state==='published';",
 part('const anDate=', 'function anSwitch('),
 'return {anChart,anTickLayout,anLinkedPost,anSavedMetrics}'
].join('\n'))(anMax);

test('目盛りは等間隔で最新日を含み、表示幅に合わせて間隔を変える',()=>{
 for(const n of [1,2,3,7,12,14,30,31,60,90]){
  for(const width of [173,212,356,500,800]){
   for(const range of [true,false]){
    const {step,ticks}=anTickLayout(n,width,range);
    assert.equal(ticks.at(-1),n-1);
    assert.ok(ticks.every((i,k)=>i>=0&&(k===0||i===ticks[k-1]+step)));
    if(ticks.length>1)assert.ok(width*step/n>=(range?66:54));
   }
  }
 }
 assert.deepEqual(anTickLayout(7,560).ticks,[0,1,2,3,4,5,6]);
 assert.ok(anTickLayout(30,230).step>anTickLayout(30,640).step)
});
test('描画用日付を間引いても実測0と欠測を分け、空白日に線を引かない',()=>{
 const points=[1,0,null,7,2,null].map((value,i)=>({label:'2026-12-0'+(i+1),value}));
 const html=anChart(points,'いいね','likes');
 assert.equal((html.match(/<polyline/g)||[]).length,2);
 assert.equal((html.match(/data-point=/g)||[]).length,6);
 assert.match(html,/2026-12-02　0/);
 assert.match(html,/2026-12-03　未取得/);
 assert.match(html,/aria-valuetext="2026-12-06 未取得"/)
});
const post={channel:'x',url:'https://x.com/demo/status/100',account:'@demo',verified:true,state:'published'};
const row={...post,source:'native',type:'post',metrics:{likes:0,impressions:12},start:'2026-10-01',end:'2026-10-04'};
test('公開済み投稿の自動選択にURL・媒体・アカウントを必須とし、紛らわしいデータは選択しない',()=>{
 assert.equal(anLinkedPost([post],row),post);
 assert.equal(anLinkedPost([post,{...post}],row),undefined);
 for(const field of [{account:''},{account:'@other'},{url:post.url+'1'},{channel:'note'},{verified:false},{state:'draft'}])
  assert.equal(anLinkedPost([{...post,...field}],row),undefined);
 assert.equal(anLinkedPost([post],{...row,source:'gsc'}),undefined)
});
test('保存した数値は同じアカウント・期間・投稿だけに復元し、0を保持',()=>{
 assert.deepEqual(anSavedMetrics([row],post,row),{likes:0,impressions:12});
 for(const field of [{start:'2026-09-30'},{end:'2026-10-05'},{url:post.url+'1'},{account:'@two'},{channel:'threads'}])
  assert.equal(anSavedMetrics([row],post,{...row,...field}),undefined)
});
