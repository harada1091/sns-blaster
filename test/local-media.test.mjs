import test from 'node:test';
import assert from 'node:assert/strict';
import {wpMediaMetadata,wpMediaPicker} from '../src/local-media.mjs';

const meta = {key:crypto.randomUUID(),name:'こんにちは.png',size:43,type:'image/png',alt:'画像説明'};
test('媒体ごとの選択可能な種類、件数、重複、キーを検査',()=>{
 const pdf={...meta,key:crypto.randomUUID(),name:'資料.pdf',type:'application/pdf'};
 assert.deepEqual(wpMediaMetadata([pdf],'application/pdf',1),[pdf]);
 assert.deepEqual(wpMediaMetadata([{...meta,noise:'untrusted'}]),[meta]);
 for(const invalid of [{key:'file'},{key:42},{type:'text/html'},{type:'image/svg+xml'},{name:'../image.png'},{size:-1},{size:0},{alt:5}])
    assert.throws(()=>wpMediaMetadata([{...meta,...invalid}]));
 assert.throws(()=>wpMediaMetadata([meta,meta]));
 assert.throws(()=>wpMediaMetadata([pdf],'image/*'));
 assert.throws(()=>wpMediaMetadata([pdf,meta],undefined,1));
 assert.throws(()=>wpMediaMetadata([meta],'video/*'));
});
class Element {
  constructor(tag){this.tag=tag;this.nodes=[];this.classList={add:()=>{}}}
  addEventListener(name,fn){this['on'+name]=fn}
  setAttribute(k,v){this[k]=v}
  append(...nodes){for(const child of nodes){child.parentNode=this;this.nodes.push(child)}}
  prepend(node){this.nodes.unshift(node)}
  replaceChildren(...nodes){this.nodes=[];this.append(...nodes)}
  remove(){if(this.parentNode)this.parentNode.nodes=this.parentNode.nodes.filter(n=>n!==this);this.parentNode=null}
  flat(){return [this,...this.nodes.flatMap(n=>n.flat())]}
  querySelector(tag){return this.flat().find(n=>n.tag===tag)}
}
test('ローカル添付、編集、並び替え、再読込、元ファイルなし、破棄',async t=>{
 const memory=new Map();
 globalThis.document={createElement:n=>new Element(n)};
 globalThis.indexedDB={open(){
   const req={result:{transaction(){
     const tx={objectStore:()=>({
       get(key){return {result:memory.get(key)}},
       add(file,key){memory.set(key,file);return {result:key}}
     })};
     queueMicrotask(()=>tx.oncomplete());return tx;
   },close(){}}};queueMicrotask(()=>req.onsuccess());return req;
 }};
 t.after(()=>{delete globalThis.document;delete globalThis.indexedDB});
 const root=new Element('div'),p=wpMediaPicker(root,{accept:'image/*',max:2});
 await p.files();
 const inp=root.querySelector('input');
 const testFiles=['first.png','second.png'].map(n=>new File(['test'],n,{type:'image/png'}));
 inp.files=testFiles;
 const pending=inp.onchange();assert.throws(()=>p.value(),/保存中/);await pending;
 assert.deepEqual(await p.files(),testFiles);
 const alt=root.flat().find(n=>n.className==='wpMAlt');alt.value='画像';alt.oninput();
 const down=root.flat().find(n=>n.title==='first.pngを後へ');down.onclick();
 const values=p.value();
 assert.equal(values[1].alt,'画像');
 assert.deepEqual(values.map(m=>m.name),['second.png','first.png']);
 root.flat().find(n=>n.title==='second.pngを外す').onclick();
 assert.equal(p.value().length,1);p.destroy();assert.equal(root.nodes.length,0);
 const q=wpMediaPicker(root,{items:values,readonly:true});
 assert.equal((await q.files())[0].name,'second.png');assert.equal(root.querySelector('input'),undefined);q.destroy();
 memory.clear();const r=wpMediaPicker(root,{items:values});
 await assert.rejects(r.files(),/元ファイル/);r.destroy();
});
