import { test } from 'node:test';
import assert from 'node:assert/strict';
import {xMeasure,postPlans,checkReview} from '../src/plans.mjs';
test('無料とPremiumを別々に選べる',()=>{
 assert.deepEqual(postPlans({}),{xPlan:'free',notePlan:'standard'});
 assert.equal(postPlans({xPlan:'premium'}).notePlan,'standard');
 assert.throws(()=>postPlans({xPlan:'pro'}));
});
test('X の加重目安と長文',()=>{
 assert.equal(xMeasure('あ'.repeat(140)).long,false);
 assert.equal(xMeasure('あ'.repeat(141)).over,true);
 assert.equal(xMeasure('あ'.repeat(141),'premium').over,false);
 assert.equal(xMeasure('a'.repeat(25001),'premium').over,true);
 assert.equal(xMeasure('😀👩‍👦日本語ABC https://example.org/test?x=1').weight,37);
});
test('結果を反映できるのは同一の未予約原稿だけ',()=>{
 const p={id:'id',channel:'x',state:'draft',text:'元'};
 const data={format:'workposts-reviewed-1',model:'gemini-4-neon-xhigh',posts:[{id:'id',channel:'x',original:'元',text:'案',comment:'本人の言葉'}]};
 assert.equal(checkReview(data,[p])[0].post,p);
 for (const o of [{state:'ready'},{text:'編集後'},{channel:'substack'},{id:'dup'}])assert.throws(()=>checkReview(data,[{...p,...o}]));
 assert.throws(()=>checkReview({...data,model:'other'},[p]));
 assert.throws(()=>checkReview({...data,posts:[...data.posts,...data.posts]},[p]));
});

import {publishedTimeline} from '../src/plans.mjs';
test('自分の公開記録のみを新着順、同じ原稿は媒体別リンクを保持',()=>{
 const row={group:'1',text:'一言',channel:'x',url:'https://x.com/a/status/1',publishedAt:'2025-01-01T09:00Z',state:'published',verified:true};
 const all=[row,{...row,channel:'threads',publishedAt:'2025-01-03T10:00Z'},{...row,group:'2',publishedAt:'2025-01-02T09:00Z'},
   {...row,verified:false},{...row,state:'ready'},{...row,state:'draft'},{...row,publishedAt:'2125-01-03T10:00Z'}];
 assert.deepEqual(publishedTimeline(all).map(rows=>rows.map(r=>r.channel)),[['threads','x'],['x']]);
 assert.equal(publishedTimeline(all,'threads').flat().length,1);
 assert.equal(publishedTimeline(all,'note').length,0);
});
