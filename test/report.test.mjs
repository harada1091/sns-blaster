import test from 'node:test';
import assert from 'node:assert/strict';
import {wpMergeReports,wpCtr,wpReportsCsv} from '../src/report.mjs';

const period={start:'2026-11-01',end:'2026-11-30'};
const gsc={source:'gsc',channel:'x',account:'@one',property:'sc-creator-profile:x.com/one',...period,type:'web',
  metrics:{clicks:1,impressions:3,position:2.45},queries:[{key:'自社公式',clicks:1,impressions:1}],
  pages:[{key:'https://x.com/one/status/1',clicks:0,impressions:2}]};
const native={source:'native',channel:'x',account:'@one',url:'https://x.com/one/status/1',...period,type:'post',
  metrics:{likes:0,reposts:2}};
const pack=(...reports)=>({format:'workposts-metrics-1',reports});

test('Google totals are independent from partial details, identity uses property and type',()=>{
  const input=pack(gsc);
  const initial=wpMergeReports([],input);
  assert.deepEqual(initial,[gsc]);
  const next=wpMergeReports(initial,pack({...gsc,account:'new',metrics:{clicks:2,impressions:4}},
    {...gsc,type:'discover',metrics:{clicks:1,impressions:4},queries:undefined},
    {...gsc,start:'2026-11-02'}, {...gsc,property:'sc-creator-profile:x.com/two'}));
  assert.equal(next.length,4);
  assert.equal(next[0].account,'new');
  assert.equal(next[0].metrics.clicks,2);
  assert.deepEqual(initial,[gsc]);
  assert.notEqual(initial[0].queries,input.reports[0].queries);
});

test('Native snapshots and manual property aliases respect account and period',()=>{
  const csv={...gsc,property:'csv:manual'};
  const rows=wpMergeReports([native,csv],pack({...native,metrics:{likes:3}},{...native,account:'@two'},
    {...native,end:'2026-12-01'},{...native,url:'https://x.com/one/status/2'},{...csv,account:'@two'}));
  assert.equal(rows.length,6);
  assert.deepEqual(rows[0].metrics,{likes:3});
  assert.deepEqual(wpMergeReports(rows,pack(...rows)),rows);
});

test('Daily search values are validated, sorted, scoped and independent of the totals',()=>{
  const a={date:'2026-11-30',clicks:1,impressions:2,position:2.3};
  const b={date:'2026-11-01',clicks:0,impressions:0};
  const daily=[{...a,privateInfo:'drop me'},b];
  const rows=wpMergeReports([],pack({...gsc,daily},{...gsc,type:'discover',daily},{...native,daily}));
  assert.deepEqual(rows[0].daily,[b,a]);
  assert.deepEqual(rows[0].metrics,gsc.metrics);
  assert.equal(rows[1].daily[1].position,undefined);
  assert.equal(rows[2].daily,undefined);
  assert.notEqual(rows[0].daily[0],b);
  assert.deepEqual(wpMergeReports([],pack({...gsc,daily:[]})),[gsc]);
  for(const invalid of [
    null,{},[null],[a,a],[{...a,date:'2026-11-31'}],[{...a,date:'2026-10-31'}],[{...a,date:'2026-12-01'}],
    [{...a,clicks:null}],[{...a,impressions:-1}],[{...a,clicks:0.1}],[{...a,position:0.5}],[{...a,clicks:'1'}]
  ])assert.throws(()=>wpMergeReports(rows,pack({...gsc,daily:invalid})));
});

test('CTR uses total clicks divided by impressions, unavailable is distinct from zero',()=>{
  assert.equal(wpCtr(gsc.metrics),33.33);
  assert.equal(wpCtr({clicks:2,impressions:3}),66.67);
  assert.equal(wpCtr({clicks:0,impressions:4}),0);
  for(const v of [null,{clicks:0,impressions:0},{impressions:2},{clicks:null,impressions:2}])
    assert.equal(wpCtr(v),null);
  const metrics={saves:'',likes:0,reach:null,watchMinutes:4.75,unrelated:1};
  assert.deepEqual(wpMergeReports([],pack({...native,metrics}))[0].metrics,{likes:0,watchMinutes:4.75});
});

test('Strict report schema, dates, platform host and metric ranges, all or nothing',()=>{
  const initial=[native];
  for(const bad of [
    {...gsc,source:'other'},{...gsc,channel:'facebook'},{...gsc,property:'sc-domain:example.org'},
    {...gsc,type:'other'},{...gsc,metrics:{clicks:0}},{...gsc,metrics:{clicks:0,impressions:0,position:0}},
    {...gsc,pages:[{...gsc.pages[0],key:'javascript:alert(1)'}]},
    {...native,start:'2026-02-29'},{...native,end:'2026-01-01'},
    {...native,channel:'__proto__'},{...native,url:'https://x.com.example.org/status/1'},
    {...native,url:'https://evil.com@x.com/status/1'},{...native,url:'http://x.com/one/status/1'},
    ...[{}, {likes:'4'}, {likes:-1}, {likes:1.5}, {views:Infinity}, {views:NaN}, {views:2**54}].map(metrics=>({...native,metrics}))
  ])assert.throws(()=>wpMergeReports(initial,pack(gsc,bad)));
  assert.deepEqual(initial,[native]);
  assert.throws(()=>wpMergeReports([],{}));
  assert.throws(()=>wpMergeReports([],{format:'other',reports:[]}));
});

test('Only report data retained and credentials in material or URLs rejected',()=>{
  const input=pack({...gsc,access_token:'secret',metrics:{...gsc.metrics,token:'secret'}});
  input.issues=['sensitive'];
  assert.deepEqual(wpMergeReports([],input),[gsc]);
  for(const bad of [
    {...native,url:native.url+'?access_token=abc'},{...native,url:native.url+'?token%3Dabc'},
    {...native,account:'Bearer abc'}, {...native,account:'user\nname'},
    {...gsc,queries:[{...gsc.queries[0],key:'password=abc'}]}
  ])assert.throws(()=>wpMergeReports([],pack(bad)),e=>!e.message.includes('abc'));
});

test('UTF-8 export neutralizes formulas, doubles quotes and preserves blanks and zeros',()=>{
  const csv=wpReportsCsv([gsc,{...native,account:'＝a,"b"'}]);
  assert.equal(csv.charCodeAt(0),0xfeff);
  const [header,google,row,last]=csv.split('\r\n');
  assert.match(header,/CTR/);
  assert.match(google,/"'@one"/);
  assert.match(google,/,33\.33,2\.45$/);
  assert.ok(row.includes(`"'＝a,""b"""`));
  assert.match(row,/,,,,0,/);
  assert.equal(last,'');
  for(const s of ['+1','-2','=2','@name','＋1'])assert.ok(wpReportsCsv([{...native,account:s}]).includes("'"+s));
});
