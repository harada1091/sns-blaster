// Pure validation and export for material supplied by the local collectors or CSV reader.
const wpRHosts = {
  facebook:['facebook.com','fb.watch'], instagram:['instagram.com'], linkedin:['linkedin.com'],
  threads:['threads.com','threads.net'], x:['x.com','twitter.com'], note:['note.com','note.mu'],
  youtube:['youtube.com','youtu.be'], tiktok:['tiktok.com'], substack:['substack.com']
};
const wpRNative = {
  views:'閲覧数',reach:'リーチ',impressions:'表示回数',likes:'いいね',comments:'コメント',
  shares:'シェア',saves:'保存数',clicks:'クリック数',reposts:'リポスト',quotes:'引用',
  watchMinutes:'総再生時間（分）',subscribers:'登録者数',followers:'フォロワー数',reactions:'リアクション'
};
function wpRCheck(ok,message='レポートの形式を確認してください。'){
  if(!ok)throw new Error(message);
}
function wpRObj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x)}
function wpRText(s,max,allowEmpty=false) {
  wpRCheck(typeof s==='string'&&s.length<=max&&(allowEmpty||s.trim()));
  let check=s.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/gu,'');
  for(let i=0;i<2&&check.includes('%');i++){
    try{check=decodeURIComponent(check)}catch{break}
  }
  wpRCheck(!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(check)&&
    !/(?:bearer\s+\S+|(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|authorization|secret|password|api[_-]?key|signature|パスワード|トークン)\s*[:=]\s*\S|-----BEGIN [\w ]*PRIVATE KEY|https?:\/\/[^/\s]+@|ya29\.[\w.-]{8,}|gh[pousr]_[\w-]{16,}|github_pat_|sk-[\w-]{14,}|eyJ[\w-]{7,}\.[\w-]+\.[\w-]+)/i.test(check),
    '認証情報や制御文字を含む項目は取り込めません。');
  return s.trim();
}
function wpRLink(value,channel) {
  const s=wpRText(value,4096);
  let u;
  try{u=new URL(s)}catch{throw new Error('投稿URLを確認してください。')}
  wpRCheck(/^https:\/\//i.test(s)&&!/[\s\\]/u.test(s)&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
    wpRHosts[channel].some(h=>u.hostname===h||u.hostname.endsWith('.'+h)),'投稿URLと媒体が一致しません。');
  return s;
}
function wpRDate(v){
  wpRCheck(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
    Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'集計日を確認してください。');
  return v;
}
function wpRMetrics(input,gsc) {
  wpRCheck(wpRObj(input));
  const m={};
  for(const k of gsc?['clicks','impressions','position']:Object.keys(wpRNative)){
    if(!Object.hasOwn(input,k)||input[k]===null||input[k]==='')continue;
    const v=input[k];
    wpRCheck((k==='watchMinutes'||k==='position'?Number.isFinite(v)&&v<=Number.MAX_SAFE_INTEGER:Number.isSafeInteger(v))&&
      (k==='position'?v>0:v>=0),'指標には有効な数値を指定してください。');
    m[k]=v;
  }
  wpRCheck(gsc?m.clicks!=null&&m.impressions!=null:Object.keys(m).length>0,'必要な集計値がありません。');
  return m;
}
// Missing dates are gaps. Period totals belong to the provider and stay independent.
export function wpRDaily(rows,{start,end,type}){
  wpRCheck(Array.isArray(rows)&&rows.length<=10000,'日別のデータは1万件以内で指定してください。');
  const dates=new Set();
  return rows.map(raw=>{
    wpRCheck(wpRObj(raw));
    const date=wpRDate(raw.date);
    wpRCheck(start<=date&&date<=end,'集計期間外の日付があります。');
    wpRCheck(!dates.has(date),'同じ日付が複数あります。');
    dates.add(date);
    const values=wpRMetrics(raw,true);
    if(type!=='web'||!values.impressions)delete values.position;
    if(values.position!=null)wpRCheck(values.position>=1,'掲載順位を確認してください。');
    return {date,...values};
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
function wpRNormalize(r){
  wpRCheck(wpRObj(r)&&typeof r.channel==='string'&&Object.hasOwn(wpRHosts,r.channel));
  const {source,channel,type}=r;
  const gsc=source==='gsc';
  wpRCheck(gsc?['instagram','tiktok','x','youtube'].includes(channel)&&['web','discover','googleNews','webAi','discoverAi','webMultimodal','webMultimodalAi'].includes(type)
    :source==='native'&&type==='post','媒体とレポートの種類を確認してください。');
  const row={source,channel,type,account:wpRText(r.account,1024,true),
    start:wpRDate(r.start),end:wpRDate(r.end),metrics:wpRMetrics(r.metrics,gsc)};
  if(!gsc){
    for(const [key,allowed] of Object.entries({periodKind:['period','lifetime','unknown'],origin:['api','csv','manual','unknown'],coverage:['reported','complete','partial','unknown']})){
      if(Object.hasOwn(r,key)){wpRCheck(allowed.includes(r[key]),'計測の条件を確認してください。');row[key]=r[key];}
    }
  }
  wpRCheck(row.start<=row.end,'終了日を開始日以降にしてください。');
  if(gsc){
    row.property=wpRText(r.property,1024);
    wpRCheck(/^(?:sc-creator-profile:[^\s?#\\]+|csv:.+)$/u.test(row.property),'SNSのプロパティを指定してください。');
    if(r.daily!==undefined){
      const daily=wpRDaily(r.daily,row);
      if(daily.length)row.daily=daily;
    }
    for(const field of ['queries','pages']){
      if(r[field]===undefined)continue;
      wpRCheck(Array.isArray(r[field])&&r[field].length<=1000);
      row[field]=r[field].map(item=>{
        wpRCheck(wpRObj(item));
        const key=field==='pages'?wpRLink(item.key,channel):wpRText(item.key,2048);
        return {key,...wpRMetrics(item,true)};
      });
    }
  }else row.url=wpRLink(r.url,channel);
  return row;
}
// A snapshot replaces the same scope and period, never a neighbouring period.
export function wpMergeReports(oldRows,incomingEnvelope){
  wpRCheck(Array.isArray(oldRows)&&incomingEnvelope?.format==='workposts-metrics-1'&&
    Array.isArray(incomingEnvelope.reports)&&oldRows.length<=10000&&incomingEnvelope.reports.length<=10000);
  const merged=new Map();
  for(const data of [oldRows,incomingEnvelope.reports])for(const raw of data){
    const r=wpRNormalize(raw);
    const scope=r.source==='gsc'&&!r.property.startsWith('csv:')?[r.property]:[r.account,r.property||r.url];
    merged.set(JSON.stringify([r.source,r.channel,r.type,r.start,r.end,r.periodKind??null,r.origin??null,r.coverage??null,...scope]),r);
  }
  wpRCheck(merged.size<=10000,'レポートの保存件数を超えています。');
  return [...merged.values()];
}
export function wpCtr(metrics){
  const {clicks,impressions}=metrics||{};
  return Number.isSafeInteger(clicks)&&clicks>=0&&Number.isSafeInteger(impressions)&&impressions>0
    ?Math.round(clicks*10000/impressions)/100:null;
}
export function wpReportsCsv(rows){
  const cell=v=>{
    if(v==null)return '';
    if(typeof v==='number')return String(v);
    let s=String(v);
    if(/^[\s\u200b-\u200d\ufeff]*[=+@-]/u.test(s.normalize('NFKC')))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  const lines=[['取得元','媒体','アカウント','種類','開始日','終了日','プロパティ','投稿URL',
    ...Object.values(wpRNative),'CTR（%）','掲載順位']];
  for(const raw of rows){
    const r=wpRNormalize(raw);
    lines.push([r.source,r.channel,r.account,r.type,r.start,r.end,r.property,r.url,
      ...Object.keys(wpRNative).map(k=>r.metrics[k]),wpCtr(r.metrics),r.metrics.position]);
  }
  return '\uFEFF'+lines.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
