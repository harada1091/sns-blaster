import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const app=readFileSync(new URL(readdirSync(root).find(s=>s.endsWith('SNS-Blaster.html')),root),'utf8');
const script=app.split('<script>')[1].split('</script>')[0];
function part(a,b){const i=script.indexOf(a),j=script.indexOf(b,i);assert.ok(i>0&&j>i);return script.slice(i,j)}
function clips(){
 const nodes={},stored=new Map(),form=id=>nodes[id]??={value:'',textContent:''};
 const exec=new Function('localStorage','settings','$','localJSON','uid','now','say','attempt','storage',[
   part('const workRouteChannels =','function validateWorkSettings('),
   part('const str=s=>','function validURL('),part('function insist(','function validate(arr)'),
   part('function clipInit()','function clipPattern('),
   'clipInit()'
 ].join('\n'));
 const settings={themes:[{id:'sample',name:'開発',exclude:['個別の語']}],blocked:['公開前']};
 exec({getItem:k=>stored.get(k)},settings,form,(k,v)=>{stored.set(k,JSON.stringify(v));return true},()=>crypto.randomUUID(),()=>new Date().toISOString(),()=>{},fn=>fn,'user');
 form('pickTheme').value='sample';
 return {form,stored,keep:()=>form('clipKeep').onclick()};
}
test('明示的な保存だけで作業記録と発言を分けて残す。出典は本文に混ぜず重複しない',()=>{
 const {form,stored,keep}=clips();assert.equal(stored.size,0);
 form('fact').value='一覧にした';form('quote').value='ここ不便だね';form('clipSource').value='開発メモ';
 keep();keep();assert.equal(stored.size,1);
 const rows=JSON.parse(stored.get('user-clips-v1'));assert.equal(rows.length,1);
 assert.equal(rows[0].source,'開発メモ');assert.equal(rows[0].fact,'一覧にした');assert.equal(rows[0].quote,'ここ不便だね');assert.equal(rows[0].themeId,'sample');
 assert.equal(rows[0].account,undefined);assert.equal(rows[0].imageUrl,undefined);
});
test('連絡先、除外語、非公開URLを含む素材の保存を止める',()=>{
 for(const text of ['公開前','個別の語','test@example.com','https://localhost/private']){
  const {form,keep,stored}=clips();form('fact').value='一覧にした';form('clipSource').value=text;
  assert.throws(keep);assert.equal(stored.size,0);
 }
});
