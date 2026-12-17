// Only metadata is stored with the draft. File bytes stay in this browser.
const wpMTypes = /^(?:image\/(?:jpeg|jpg|png|gif|webp|avif|heic|heif|bmp|tiff)|video\/(?:mp4|webm|quicktime|x-m4v|mpeg|x-msvideo|x-matroska|3gpp)|application\/pdf)$/;
const wpMBad = '添付の種類、名前、件数を確認してください。';
export function wpMediaMetadata(items, accept='image/*,video/*,application/pdf', max=100) {
  if (!Array.isArray(items) || !Number.isInteger(max) || max<0 || items.length>max ||
      new Set(items.map(m=>m?.key)).size!==items.length) throw new Error(wpMBad);
  const allowed=accept.toLowerCase().split(',').map(s=>s.trim());
  return items.map(m=>{
    const {key,name,type,size,alt=''}=m||{};
    if (typeof key!=='string'||!/^\w{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(key)||!/^[a-f\d-]+$/i.test(key)||
        typeof name!=='string'||!name.trim()||name.length>500||/[\/\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name)||
        typeof alt!=='string'||alt.length>2000||!Number.isSafeInteger(size)||size<1||
        typeof type!=='string'||!wpMTypes.test(type)||!allowed.some(t=>t===type||t===type.split('/')[0]+'/*'))
      throw new Error(wpMBad);
    return {key,name,type,size,alt};
  });
}
function wpMStore(rows, files) {
  if (!rows.length) return Promise.resolve([]);
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('workposts-local-media',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('media');
    let blocked=false;
    req.onblocked=req.onerror=()=>{blocked=true;reject(new Error('端末の保存先を開けません。'))};
    req.onsuccess=()=>{
      const db=req.result;
      if(blocked){db.close();return}
      let tx;
      try{
        tx=db.transaction('media',files?'readwrite':'readonly');
        const store=tx.objectStore('media');
        const requests=rows.map((m,i)=>files?store.add(files[i],m.key):store.get(m.key));
        tx.oncomplete=()=>resolve(requests.map(r=>r.result));
        tx.onabort=()=>reject(tx.error||new Error(wpMBad));
      }catch(e){tx?.abort();reject(e)}
      finally{db.close()}
    };
  });
}
export function wpMediaPicker(root,{items=[],accept='image/*,video/*',max=10,label='写真・動画',readonly=false,onchange=()=>{}}={}){
  const rows=wpMediaMetadata(items,accept,max), cached=new Map();
  let busy=false,dead=false;
  const el=(tag,cls,text)=>{
    const e=document.createElement(tag);e.className='wpM'+cls;
    if(text!=null)e.textContent=text;
    return e;
  };
  const button=(text,hint,fn)=>{
    const b=el('button','Button',text);b.type='button';b.title=hint;
    b.setAttribute('aria-label',hint);b.addEventListener('click',fn);return b;
  };
  const view=el('div','Box'),list=el('div','List'),note=el('div','Notice');
  const input=el('input','Input'),add=button('＋ '+label+'を追加',label+'を追加',()=>input.click());
  add.classList.add('wpMAdd');
  input.type='file';input.multiple=max>1;input.accept=accept;input.tabIndex=-1;
  note.setAttribute('role','status');
  view.append(list);if(!readonly)view.append(input,add);view.append(note);root.replaceChildren(view);
  const value=()=>{
    if(busy)throw new Error('添付を保存中です。少し待ってからお試しください。');
    return wpMediaMetadata(rows,accept,max);
  };
  const change=()=>onchange(value());
  function drop(key){const obj=cached.get(key);if(obj)URL.revokeObjectURL(obj.url);cached.delete(key)}
  function destroy(){
    if(dead)return;
    dead=true;for(const key of cached.keys())drop(key);view.remove();
  }
  function cache(m,file){
    if(file instanceof File&&file.type===m.type&&file.size===m.size&&file.name===m.name){
      cached.set(m.key,{file,url:URL.createObjectURL(file)});
    }
  }
  const attached=()=>!dead&&view.parentNode===root;
  function draw(){
    if(!attached())return destroy();
    list.replaceChildren();
    add.hidden=rows.length>=max;add.disabled=busy;
    rows.forEach((m,i)=>{
      const entry=el('div','Row'),info=el('div','Info'),actions=el('div','Tools');
      const obj=cached.get(m.key),isImage=m.type.startsWith('image/');
      const preview=el('div','Preview');
      if(!obj){
        preview.textContent='未読込';
        info.append(el('small','Missing','このブラウザに元ファイルがありません。'));
      }else{
        if(m.type==='application/pdf')preview.textContent='PDF';
        else{
          const media=el(isImage?'img':'video','Asset');
          if(isImage)media.alt=m.alt;
          else {media.controls=true;media.preload='metadata';media.playsInline=true}
          media.addEventListener('error',()=>{preview.textContent='プレビュー不可'},{once:true});
          media.src=obj.url;preview.append(media);
        }
        const a=el('a','Save','端末に保存');a.href=obj.url;a.download=m.name;actions.append(a);
      }
      info.prepend(el('div','Name',m.name));
      if(!readonly){
        const move=offset=>{
          if(busy)return;
          const j=i+offset;[rows[i],rows[j]]=[rows[j],rows[i]];draw();change();
        };
        if(rows.length>1) for(const [d,s] of [[-1,'↑'],[1,'↓']]){
          const b=button(s,m.name+(d===-1?'を前へ':'を後へ'),()=>move(d));
          b.disabled=busy||!rows[i+d];actions.append(b);
        }
        const rm=button('外す',m.name+'を外す',()=>{
          if(busy)return;
          rows.splice(i,1);drop(m.key);draw();change()
        });
        rm.disabled=busy;actions.append(rm);
      }
      info.append(actions);entry.append(preview,info);
      if(isImage&&!readonly){
        const a=el('input','Alt');a.placeholder='代替テキスト';a.setAttribute('aria-label',m.name+'の代替テキスト');
        a.value=m.alt;a.maxLength=2000;a.disabled=busy;
        a.oninput=()=>{m.alt=a.value;const img=preview.querySelector('img');if(img)img.alt=m.alt;change()};
        entry.append(a);
      }else if(m.alt)entry.append(el('small','Alt',m.alt));
      list.append(entry);
    });
  }
  input.onchange=async()=>{
    const files=Array.from(input.files);input.value='';
    if(!files.length||busy||readonly||!attached())return;
    if(files.length+rows.length>max){note.textContent=label+'は'+max+'件までです。';return}
    busy=true;draw();note.textContent='端末に保存中…';
    let updated=false;
    try{
      const metas=wpMediaMetadata(files.map(({name,type,size})=>({key:crypto.randomUUID(),name,type,size})),accept,max);
      await wpMStore(metas,files);
      if(!attached())return destroy();
      metas.forEach((m,i)=>cache(m,files[i]));
      rows.push(...metas);updated=true;note.textContent='';
    }catch(e){
      note.textContent=e.message===wpMBad?wpMBad:'ファイルを保存できませんでした。空き容量とブラウザの設定を確認してください。';
    }finally{busy=false;draw()}
    if(updated)change();
  };
  add.disabled=busy=rows.length>0;
  if(busy)note.textContent='添付を読み込み中…';
  const ready=wpMStore(rows).then(files=>{
    if(!attached())return destroy();
    rows.forEach((m,i)=>cache(m,files[i]));note.textContent='';
  }).catch(()=>{note.textContent='端末の添付を読み込めませんでした。'}).finally(()=>{busy=false;draw()});
  return {value,destroy,async files(){
    await ready;
    return value().map(m=>{
      const file=cached.get(m.key)?.file;
      if(!file)throw new Error('添付の元ファイルが見つかりません。選び直してください。');
      return file;
    })
  }};
}
