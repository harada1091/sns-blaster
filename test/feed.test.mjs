import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

// Run the helpers from the HTML that ships with this package, without starting the UI.
const root=new URL('../',import.meta.url);
const file=readdirSync(root).find(n=>n.endsWith('SNS-Blaster.html'));
const js=readFileSync(new URL(file,root),'utf8').split('<script>')[1].split('</script>')[0];
function part(start,end){
 const i=js.indexOf(start),j=js.indexOf(end,i+1);
 assert.ok(i>=0&&j>i,start);
 return js.slice(i,j);
}
const feed=new Function('items','feedState','settings','$','inRange',[
 part('const bucket=','const esc='),
 part('function validURL(','const wpProof='),
 part('const when=','function inRange('),
 part('function effective(','function accountCheck('),
 part('function wpIsPublic(','function wpManualOnly('),
 part('function publishedTimeline(','const homeLinks='),
 part('const feedAccountKey=','const visible='),
 'return {feedGroups,feedBucket,feedAccountKey,current}'
].join('\n'));
const {feedGroups,feedBucket}=feed();
const clock=Date.parse('2026-01-04T00:00Z');
const post={group:'g',text:'一言',state:'published',verified:true,channel:'x',
 url:'https://x.com/example/status/1',publishedAt:'2026-01-01T12:00Z'};

test('公開済みだけを同一原稿ごとにまとめ、最新の投稿順に並べる',()=>{
 const newer={...post,channel:'threads',url:'https://www.threads.net/@example/post/1',publishedAt:'2026-01-03T12:00Z'};
 const other={...post,attachments:['image'],publishedAt:'2026-01-02T12:00Z'};
 const rows=[post,newer,other];
 assert.deepEqual(feedGroups(rows,'published',clock),[[newer,post],[other]]);
 assert.deepEqual(feedGroups(rows,'all',clock),[[newer],[other],[post]]);
 assert.deepEqual(rows,[post,newer,other]);
});
test('未確認・非公開・有料・未来日・媒体が異なるURLは公開済みに含めない',()=>{
 const excluded=[{verified:false},{verified:'true'},{privateRecord:true},{compose:{visibility:'非公開'}},
  {channel:'note',url:'https://note.com/example/n/abc',compose:{priceType:'有料'}},
  {publishedAt:'2026-01-05T12:00Z'},{publishedAt:'?'},{url:'https://www.instagram.com/p/1/'},
  {url:'https://x.com.example.org/post'},{url:''}].map(change=>({...post,...change}));
 assert.deepEqual(feedGroups([post,...excluded],'published',clock),[[post]]);
 for(const row of excluded)assert.equal(feedBucket(row,clock),'hold');
});
test('要確認と予約、下書きは分け、作成日または予定日時の新しい順に表示する',()=>{
 const rows=['unknown','failed','scheduled','draft'].map((state,i)=>({state,createdAt:'2026-01-0'+(i+1)+'T00:00Z'}));
 rows[2].dueAt='2026-01-05T00:00Z';
 const [unknown,failed,scheduled,draft]=rows;
 assert.deepEqual(feedGroups(rows,'hold',clock),[[failed],[unknown]]);
 assert.deepEqual(feedGroups(rows,'ready',clock),[[scheduled]]);
 assert.deepEqual(feedGroups(rows,'draft',clock),[[draft]]);
 assert.deepEqual(feedGroups(rows,'all',clock),[[scheduled],[draft],[failed],[unknown]]);
});
test('同名の別媒体アカウントと同じ媒体の別アカウントを混ぜない',()=>{
 const first={...post,account:'チーム'};
 const other={...first,account:'個人'};
 const cross={...first,channel:'threads'};
 const draft={state:'draft',channel:'x'};
 const state={account:''},selector={value:''};
 const {current,feedAccountKey}=feed([first,other,cross,draft,post],state,{accounts:{x:'チーム'}},()=>selector,()=>true);
 state.account=feedAccountKey(first);
 assert.deepEqual(current(),[first,draft]);
 state.account=feedAccountKey(other);
 assert.deepEqual(current(),[other]);
 state.account='';
 selector.value='threads';
 assert.deepEqual(current(),[cross]);
});
