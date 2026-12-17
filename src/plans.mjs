// Character counts are estimates. X's own composer is authoritative.
export function postPlans(settings) {
  const xPlan=settings.xPlan??'free',notePlan=settings.notePlan??'standard';
  if (!['free','premium'].includes(xPlan)||!['standard','premium'].includes(notePlan))
    throw new Error('利用プランを確認してください。');
  return {xPlan,notePlan};
}
export function xMeasure(raw, plan='free') {
  const normalized=raw.normalize('NFC');
  let weight=0;
  const plain=normalized.replace(/https?:\/\/[^\s<>"'。、！？「」『』（）]+/giu,()=>{weight+=23;return ''});
  const clusters=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ja',{granularity:'grapheme'}).segment(plain):null;
  const add=part=>{
    if(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(part)){weight+=2;return}
    for (const ch of part) {
      const cp=ch.codePointAt(0);
      weight+=(cp<=4351||(cp>=8192&&cp<=8205)||(cp>=8208&&cp<=8223)||(cp>=8242&&cp<=8247))?1:2;
    }
  };
  if (clusters) for(const s of clusters)add(s.segment);else for (const ch of plain)add(ch);
  const count=Array.from(normalized).length;
  const long=weight>280, premium=plan==='premium';
  return {weight,count,long,premium,over:premium?count>25000:long};
}
export function checkReview(data,list) {
  if(data?.format!=='workposts-reviewed-1'||data.model!=='gemini-4-neon-xhigh'||
      !Array.isArray(data.posts)||!data.posts.length||data.posts.length>30||new Set(data.posts.map(d=>d?.id)).size!==data.posts.length)
    throw new Error('Neonのチェック結果を確認してください。');
  return data.posts.map(r=>{
    const p=list.find(q=>q.id===r.id);
    if(!p||p.channel!==r.channel||p.channel==='substack'||p.state!=='draft'||p.text!==r.original||
      ![r.text,r.comment].every(x=>typeof x==='string'&&x.trim()&&x.length<=100000))
      throw new Error('原稿の変更または不一致があります。現在の下書きで再チェックしてください。');
    return {post:p,text:r.text,comment:r.comment};
  });
}

export function publishedTimeline(items,channel='',clock=Date.now()){
  const rows=items.filter(p=>p.state==='published'&&p.verified===true&&p.url&&
    Date.parse(p.publishedAt)<=clock&&(!channel||channel===p.channel))
    .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
  const byBody=new Map();
  for (const p of rows) {
    const key=JSON.stringify([p.group,p.text,p.imageUrl||'',p.alt||'',!!p.firstCard,p.attachments||[],p.cover||[],p.compose?.extra||p.mirrorExtra||'']);
    if(!byBody.has(key))byBody.set(key,[]);
    byBody.get(key).push(p);
  }
  return [...byBody.values()];
}
