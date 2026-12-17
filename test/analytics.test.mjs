import test from 'node:test';
import assert from 'node:assert/strict';
import {anHistory,anKey,anLatest,anMax,anPostSeries,anRank,anValue} from '../src/analytics.mjs';
import {wpMergeReports} from '../src/report.mjs';

const native={source:'native',type:'post',periodKind:'period',origin:'csv',coverage:'reported',channel:'x',account:'@one',url:'https://x.com/one/status/123',
  start:'2026-12-01',end:'2026-12-10',metrics:{impressions:110,likes:3}};
const search={source:'gsc',type:'web',channel:'x',account:'@one',property:'sc-creator-profile:x.com/one',
  start:'2026-12-01',end:'2026-12-04',metrics:{impressions:100,clicks:10,position:3.4}};
const merge=(...reports)=>wpMergeReports([],{format:'workposts-metrics-1',reports});
const day=n=>new Date(Date.UTC(2024,0,1+n)).toISOString().slice(0,10);

test('投稿の両端を含めて日別に集計し、範囲外や未来の記録は除く',()=>{
  const dates=['2024-02-27','2024-02-28','2024-02-29','2024-02-29','2024-03-01','2024-03-02'];
  const {step,points}=anPostSeries(dates,'2024-03-01',3);
  assert.equal(step,1);
  assert.deepEqual(points.map(p=>[p.label,p.value]),[['2024-02-28',1],['2024-02-29',2],['2024-03-01',1]]);
  assert.deepEqual(anPostSeries(dates,'2024-03-01',1).points,[{from:'2024-03-01',label:'2024-03-01',value:1}]);
  const blank=anPostSeries([],'2025-01-01',0).points;
  assert.equal(blank.length,7);
  assert.equal(blank[0].label,'2024-12-26');
  assert.ok(blank.every(p=>p.value===0));
});

test('週単位や長期の集約でも最終日を超えず合計件数が変わらない',()=>{
  for(const [days,expectedStep] of [[45,1],[46,7],[210,7],[211,7],[800,25]]){
    const dates=Array.from({length:days},(_,i)=>day(i));
    const {points,step}=anPostSeries(dates,dates.at(-1),0);
    assert.equal(step,expectedStep);
    assert.equal(points[0].from,dates[0]);
    assert.equal(points.at(-1).label,dates.at(-1));
    assert.equal(points.reduce((sum,p)=>sum+p.value,0),days);
    assert.ok(points.every((p,i)=>p.from===dates[i*step]&&p.label===dates[i*step+p.value-1]));
  }
});

test('重なる期間は最新の実測値を採用し、終了日が同じ場合は長い期間を優先する',()=>{
  const recent={...native,end:'2026-12-12',metrics:{impressions:130}};
  const shorter={...recent,start:'2026-12-08',metrics:{impressions:40,likes:1}};
  const rows=merge(shorter,native,recent,{...native,metrics:{impressions:120,likes:5}});
  assert.equal(rows.length,3);
  assert.deepEqual(anLatest(rows),[recent]);
  assert.deepEqual(anLatest([...rows].reverse()),[recent]);
  assert.deepEqual(anRank(rows,'likes'),[]);
  const history=anHistory(rows,recent,'impressions');
  assert.equal(history.daily,false);
  assert.deepEqual(history.points.map(p=>p.value),[120,40,130]);
  assert.equal(anHistory(rows,recent,'likes').points.at(-1).value,null);
});

test('媒体、アカウント、投稿URL、取得元、プロパティ、検索タイプの違う記録を分ける',()=>{
  const rows=merge(native,{...native,account:'@two'},{...native,url:native.url+'4'},search,
    {...search,type:'discover'},{...search,property:'sc-creator-profile:x.com/another'});
  assert.notEqual(anKey(native),anKey({...native,channel:'instagram'}));
  assert.notEqual(anKey(native),anKey({...native,source:'manual'}));
  assert.equal(anLatest(rows).length,rows.length);
  for(const row of rows){
    assert.equal(anHistory(rows,row,'impressions').points.length,1);
  }
});

test('実測0は比較に含め未取得は除く。掲載順位は数値が小さい順',()=>{
  const rows=merge(native,{...native,account:'@two',metrics:{likes:0}},
    {...native,account:'@three',metrics:{reactions:12}});
  assert.deepEqual(anRank(rows,'likes').map(r=>r.metrics.likes),[3,0]);
  assert.deepEqual(anRank(rows,'reactions').map(r=>r.metrics.reactions),[12]);
  assert.deepEqual(anRank(rows,'views'),[]);
  const gsc=merge(search,{...search,property:'csv:second',metrics:{...search.metrics,position:1.25}});
  assert.deepEqual(anRank(gsc,'position').map(r=>r.metrics.position),[1.25,3.4]);
  assert.equal(anMax([0,null,0]),1);
  assert.equal(anMax([]),1);
  for(const v of [0.025,0.29,7,75,15233])assert.ok(anMax([null,v])>=v);
});

test('Google検索は欠測日を空白に保ち、クリック率は合計と日別でそれぞれ計算する',()=>{
  const [row]=merge({...search,daily:[
    {date:'2026-12-04',clicks:0,impressions:6},
    {date:'2026-12-01',clicks:1,impressions:3,position:4},
    {date:'2026-12-03',clicks:0,impressions:0}
  ]});
  assert.equal(anValue(row.metrics,'ctr'),10);
  assert.equal(anValue({impressions:5},'ctr'),null);
  assert.equal(anValue({clicks:0,impressions:0},'ctr'),null);
  const chart=anHistory([row],row,'ctr');
  assert.equal(chart.daily,true);
  assert.equal(chart.capped,false);
  assert.deepEqual(chart.points.map(p=>p.value),[33.33,null,null,0]);
  assert.deepEqual(anHistory([row],row,'clicks').points.map(p=>p.value),[1,null,0,0]);
  assert.deepEqual(anHistory([row],row,'position').points.map(p=>p.value),[4,null,null,null]);
});

test('長期間の表示だけを制限し、元の履歴と日別データは維持する',()=>{
  const rows=Array.from({length:100},(_,i)=>({...native,start:day(0),end:day(i),metrics:{likes:i}}));
  const snapshots=anHistory(rows,rows.at(-1),'likes');
  assert.equal(snapshots.capped,true);
  assert.equal(snapshots.points.length,60);
  assert.equal(snapshots.points[0].value,40);
  assert.equal(snapshots.points.at(-1).value,99);
  assert.equal(rows.length,100);
  const [row]=merge({...search,start:day(0),end:day(99),daily:rows.map((r,i)=>({date:r.end,clicks:i,impressions:100}))});
  const daily=anHistory([row],row,'clicks');
  assert.equal(daily.capped,true);
  assert.equal(daily.points.length,90);
  assert.equal(daily.points[0].value,10);
  assert.equal(daily.points.at(-1).value,99);
  assert.equal(row.daily.length,100);
});

test('同一の検索プロパティは表示名の変更後も同じ履歴に残し、CSVの名義は分ける',()=>{
 const later={...search,account:'@renamed',end:'2026-12-11'};
 assert.equal(anLatest([search,later]).length,1);
 assert.equal(anHistory([search,later],later,'clicks').points.length,2);
 assert.equal(anLatest([search,later].map(r=>({...r,property:'csv:x'}))).length,2);
});

import {anSaveComparison} from '../src/analytics.mjs';
const savedPost=(id,metrics,extra={})=>({...native,url:'https://x.com/one/status/'+id,metrics,...extra});

test('保存率は投稿ごとに計算し、表示回数と保存率の中央値を別々に求める',()=>{
  const rows=merge(
    savedPost(1,{impressions:100,saves:2,likes:1}),
    savedPost(2,{impressions:3000,saves:3,likes:3},{start:native.start,end:native.end}),
    savedPost(3,{impressions:400,saves:0,likes:0}),
    savedPost(4,{impressions:200,saves:6,reactions:1})
  );
  const before=structuredClone(rows);
  const result=anSaveComparison(rows,rows[0]);
  assert.equal(result.windowDays,10);
  assert.equal(result.basis,'impressions');
  assert.equal(result.currentRate,2);
  assert.equal(result.medianExposure,300);
  assert.equal(result.medianRate,1.05);
  assert.equal(result.validLikes,3);
  assert.equal(result.moreSaved,1);
  assert.deepEqual(result.group.map(p=>p.likes),[1,3,0,null]);
  assert.deepEqual(result.group.map(p=>p.rate),[2,0.1,0,3]);
  assert.deepEqual(rows,before);
});

test('表示回数のゼロは閲覧数で代用しない。未取得と実測の保存ゼロを区別する',()=>{
  const rows=merge(
    savedPost(1,{impressions:0,views:100,saves:3}),
    savedPost(2,{views:3,saves:1,likes:0}),
    savedPost(3,{impressions:10,views:50,saves:0}),
    savedPost(4,{impressions:100}),
    savedPost(5,{saves:2,reach:30})
  );
  const result=anSaveComparison(rows,rows[0]);
  assert.equal(result.basis,'impressions');
  assert.equal(result.currentRate,null);
  assert.deepEqual(result.group,[{row:rows[2],exposure:10,saves:0,rate:0,likes:null}]);
  assert.equal(result.medianRate,null);
  assert.equal(result.medianExposure,null);
  assert.equal(anSaveComparison(rows,rows[2]).currentRate,0);
  const views=anSaveComparison(rows,rows[1]);
  assert.equal(views.basis,'views');
  assert.equal(views.currentRate,100/3);
  assert.equal(views.medianRate,null);
  assert.equal(views.medianExposure,null);
  assert.equal(views.moreSaved,1);
  assert.equal(views.group.length,1);
  assert.equal(anSaveComparison(rows,rows[4]).basis,null);
  assert.deepEqual(anSaveComparison(rows,rows[4]).group,[]);
});

test('選択した記録自体を使い、期間外の新しい記録に置き換えない',()=>{
  const old=savedPost(1,{impressions:100,saves:80});
  const focus=savedPost(1,{impressions:200},{start:'2026-12-02',end:'2026-12-11'});
  const other=savedPost(2,{impressions:90,saves:3});
  const shorter={...other,start:'2026-12-06',metrics:{impressions:70,saves:70}};
  const result=anSaveComparison(merge(focus,old,shorter,other),old);
  assert.equal(result.currentRate,80);
  assert.equal(result.medianExposure,95);
  assert.deepEqual(result.group.map(p=>p.row),[old,other]);
  assert.equal(anSaveComparison(merge(focus,old,shorter,other),focus).currentRate,null);
});

test('媒体、名義、集計日数、指標が一致する投稿だけを比較する。名義不明の投稿は単独で集計',()=>{
  const metrics={impressions:100,saves:8};
  const same=savedPost(1,metrics);
  const blank=savedPost(2,metrics,{account:''});
  const rows=merge(same,blank,savedPost(3,metrics,{account:''}),
    savedPost(4,metrics,{account:'@another'}),
    savedPost(5,metrics,{start:'2026-12-02'}),
    savedPost(6,metrics,{channel:'instagram',url:'https://www.instagram.com/p/example/'}),
    {...search,start:native.start,end:native.end}
  );
  assert.deepEqual(anSaveComparison(rows,same).group.map(p=>p.row),[same]);
  assert.deepEqual(anSaveComparison(rows,{...blank}).group.map(p=>p.row),[blank]);
  assert.deepEqual(anSaveComparison(rows,search),{basis:null,currentRate:null,group:[],
    medianExposure:null,medianRate:null,validLikes:0,moreSaved:0,windowDays:null});
});

test('日付が同日の集計は1日間。無効な保存値や表示回数をゼロとして扱わない',()=>{
  const sample=metrics=>savedPost(1,metrics,{start:native.end});
  for(const bad of [null,undefined,-1,0.5,NaN,Infinity,'1']){
    for(const row of [sample({impressions:bad,saves:1}),sample({impressions:50,saves:bad})]){
      const result=anSaveComparison([row],row);
      assert.equal(result.windowDays,1);
      assert.equal(result.currentRate,null);
      assert.equal(result.medianRate,null);
      assert.equal(result.medianExposure,null);
      assert.deepEqual(result.group,[]);
    }
  }
});

test('原票で確かめた同一期間のみ。累計／対象期間／部分観測／旧データを分離する',()=>{
 const base=savedPost(1,{impressions:200,saves:2});const mate=savedPost(2,{impressions:100,saves:5});const samples=[base,mate,{...base,start:'2026-12-02',end:'2026-12-11',metrics:{impressions:10,saves:9}},{...mate,periodKind:'lifetime',origin:'api'},{...mate,coverage:'partial'},{...mate,origin:'manual'},{...mate,periodKind:undefined,origin:undefined,coverage:undefined}];
 const rows=merge(...samples.map(o=>Object.fromEntries(Object.entries(o).filter(([k,v])=>v!==undefined))));assert.equal(rows.length,7);const g=anSaveComparison(rows,base);assert.equal(g.currentRate,1);assert.equal(g.medianRate,3);assert.equal(g.group.length,2);assert.equal(anSaveComparison(rows,rows.at(-1)).group.length,1);assert.equal(anSaveComparison(rows,{...base,start:'2026-02-31'}).group.length,0);
});
