import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wpReportCsv} from '../src/report-csv.mjs';

const native = {source:'native',channel:'x',account:'@test',start:'2026-01-01',end:'2026-01-31'};
const gsc = {...native,source:'gsc',property:'csv:Team A',type:'web'};
const post = 'https://x.com/test/status/777';

test('Chart.csvは日付順を問わず実期間・表示回数による加重平均を採用する',()=>{
  const csv = '\uFEFF"Date","Clicks",Impressions,CTR,Position\r\n2026-02-02,2,"1,000",0.2%,3.5\r\n2026-02-01,3,500,0.6%,2\r\n';
  assert.deepEqual(wpReportCsv(csv,gsc),{format:'workposts-metrics-1',reports:[
    {...gsc,start:'2026-02-01',end:'2026-02-02',metrics:{clicks:5,impressions:1500,position:3},
      daily:[{date:'2026-02-01',clicks:3,impressions:500,position:2},{date:'2026-02-02',clicks:2,impressions:1000,position:3.5}]}
  ]});
});
test('Chart.csvの日別実測値はJSON保存後も残り、欠測日や未取得の順位は補完しない',async()=>{
  const {wpMergeReports}=await import('../src/report.mjs');
  const csv='日付,クリック数,表示回数,掲載順位\n2026-01-05,3,5,\n2026-01-01,0,0,0\n2026-01-03,0,8,3.1';
  const file=wpReportCsv(csv,gsc);
  const rows=wpMergeReports([],JSON.parse(JSON.stringify(file)));
  assert.deepEqual(rows[0].metrics,{clicks:3,impressions:13});
  assert.deepEqual(rows[0].daily,[
    {date:'2026-01-01',clicks:0,impressions:0},
    {date:'2026-01-03',clicks:0,impressions:8,position:3.1},
    {date:'2026-01-05',clicks:3,impressions:5}
  ]);
  assert.deepEqual(wpMergeReports(rows,file),rows);
});
test('日本語グラフとDiscover・ニュース。順位の分母がない場合や日別の欠測は空欄のまま',()=>{
  const jp='日付、クリック数、表示回数、CTR、掲載順位\n2026-01-01、0、0、—、—';
  assert.deepEqual(wpReportCsv(jp,gsc).reports[0].metrics,{clicks:0,impressions:0});
  assert.deepEqual(wpReportCsv(jp+'\n2026-01-02、1、2、50%、2\n2026-01-03、1、4、25%、',gsc).reports[0].metrics,{clicks:2,impressions:6});
  for(const type of ['discover','googleNews']){
    const [r]=wpReportCsv('日付,クリック数,表示回数,CTR\n2026-01-01,12,100,12%',{...gsc,type}).reports;
    assert.equal(r.type,type);
    assert.deepEqual(r.metrics,{clicks:12,impressions:100});
  }
});
test('クエリ・ページ一覧で全件の集計値を代用しない',()=>{
  for (const key of ['Top queries','Pages','上位のクエリ','ページ'])
    assert.throws(()=>wpReportCsv(key+',Clicks,Impressions\ntest,12,120',gsc),/Chart/);
  for (const row of ['2026-02-29,1,2','2026-02-01,1,2\n2026-02-01,2,3','2026-02-01,,2'])
    assert.throws(()=>wpReportCsv('Date,Clicks,Impressions\n'+row,gsc));
});
test('媒体CSVは0と欠測を区別し、URLや桁区切りのカンマにも対応',()=>{
  const url=post+'?a=b,c';
  const csv='投稿URL,開始日,終了日,閲覧数,リーチ,表示回数,いいね,コメント,シェア,保存数,クリック数,リポスト,引用,総再生時間（分）,登録者数,フォロワー数\n"'+url+'",2026-01-25,2026-01-30,"2，345",,456,0,2,3,4,5,6,7,8.75,9,10';
  assert.deepEqual(wpReportCsv(csv,native).reports,[{
    ...native,periodKind:'period',origin:'csv',coverage:'reported',start:'2026-01-25',end:'2026-01-30',url,type:'post',
    metrics:{views:2345,impressions:456,likes:0,comments:2,shares:3,saves:4,clicks:5,reposts:6,quotes:7,watchMinutes:8.75,subscribers:9,followers:10}
  }]);
  const english=wpReportCsv('Post URL,watchMinutes,likes\r\n'+post+',3.25,０',native);
  assert.deepEqual(english.reports[0],{...native,periodKind:'period',origin:'csv',coverage:'reported',type:'post',url:post,metrics:{watchMinutes:3.25,likes:0}});
});
test('Xのブックマークは保存数に変換し、表示回数と閲覧数は区別する',()=>{
  const html=readFileSync(new URL('../SNS-Blaster.html',import.meta.url),'utf8');
  assert.ok(html.includes(wpReportCsv.toString()),'ブラウザ版にも同じCSV読み込み処理を埋め込む');
  for(const header of ['ブックマーク','ブックマーク数','Bookmarks','bookmark_count']){
    const csv='Post URL,Impressions,Views,'+header+'\n'+post+',100,82,3\n'+post+'1,21,,0\n'+post+'2,,13,';
    assert.deepEqual(wpReportCsv(csv,native).reports.map(r=>r.metrics),[
      {impressions:100,views:82,saves:3},{impressions:21,saves:0},{views:13}
    ]);
  }
});
test('同じ指標の別名での二重入力を拒否し、Google検索に保存数を混ぜない',()=>{
  for(const pair of ['保存数,ブックマーク','Bookmarks,bookmark_count','表示数,impressions','閲覧数,Views']){
    assert.throws(()=>wpReportCsv('URL,'+pair+'\n'+post+',1,2',native),/重複した列名/);
  }
  assert.throws(()=>wpReportCsv('Date,Clicks,Impressions,Bookmarks\n2026-01-01,1,2,3',gsc),/対応していない列名/);
});
test('異常な行・列・数値・期間・重複はファイル全体を拒否',()=>{
  for (const bad of ['','-2','NaN','1.5','"1,2"','"10','1,2','"2"x','1"3','=1+2','2e3','9007199254740992'])
    assert.throws(()=>wpReportCsv('url,views\n'+post+','+bad,native));
  for (const csv of ['url,views\njavascript:alert(1),2','url,views\nhttps://user@example.org/post,2',
    'likes,views\n2,2','URL,views,閲覧数\n'+post+',1,2','url,views\n'+post+',1\n'+post+',2',
    'url,clickz\n'+post+',2','url,views\n'+post+',2\n"'+post+'\nhi",2'])
    assert.throws(()=>wpReportCsv(csv,native));
  assert.throws(()=>wpReportCsv('url,likes\n'+post+',2',{...native,end:'2025-12-31'}));
});

test('同梱のX比較例は表示回数と保存率で首位が入れ替わり、保存率の中央値は2%になる',async()=>{
  const {anSaveComparison}=await import('../src/analytics.mjs');
  const {wpMergeReports}=await import('../src/report.mjs');
  const csv=readFileSync(new URL('../examples/save-rates.csv',import.meta.url),'utf8');
  const rows=wpMergeReports([],wpReportCsv(csv,{source:'native',channel:'x',account:'@example'}));
  assert.equal(rows.length,2);
  for(const row of rows){
    const {basis,group,medianRate}=anSaveComparison(rows,row);
    assert.equal(basis,'impressions');
    assert.equal(medianRate,2);
    assert.deepEqual(group.toSorted((a,b)=>b.exposure-a.exposure).map(e=>[e.exposure,e.rate]),[[1000,1],[500,3]]);
  }
});
