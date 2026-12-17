// One editing model across the offline and hosted editions.
const wpWhere=['place','場所を追加','スポット名'],wpTag=['people','人物をタグ付け','@ユーザー名'],wpAltView=['comments','コメント',['既定','オン','オフ']];
const wpPollFields=[['poll1','選択肢 1','1つ目'],['poll2','選択肢 2','2つ目'],['poll3','選択肢 3','任意'],['poll4','選択肢 4','任意']];
const wpSpec={
 facebook:{body:'投稿文',placeholder:'今なにしてる？',top:[['visibility','公開範囲',['公開','友達','一部の友達を除く','特定の友達','自分のみ']]],more:[wpTag,wpWhere,['activity','気分・アクティビティ','今の気分や活動']]},
 linkedin:{body:'投稿文',placeholder:'どんなことをシェアしますか？',limit:3000,formats:['投稿','資料','アンケート'],top:[['visibility','公開範囲',['すべての人','つながりのみ','グループ']]],more:[['comments','コメントできる人',['全員','つながりのみ','オフ']],['group','投稿先のグループ','グループ名']],poll:[['question','質問','質問を入力'],...wpPollFields,['duration','回答期間',['1週間','1日','3日','2週間']]]},
 x:{body:'ポスト',placeholder:'いまどうしてる？',formats:['ポスト','投票'],more:[['reply','返信できる人',['全員','フォロー中のアカウント','@で指定したアカウント','認証済みアカウント']]],poll:[...wpPollFields,['minutes','投票期間（分）','5〜10080分']]},
 threads:{body:'スレッド',placeholder:'スレッドを開始…',limit:500,top:[['topic','トピック','トピックを1件追加']],more:[['reply','返信・引用できる人',['全員','フォロワー','フォロー中のプロフィール','メンションしたプロフィール']],['extra','長文を添付','本文とは別に10,000字まで','area']]},
 instagram:{body:'キャプション',placeholder:'キャプションを書く…',formats:['フィード','リール'],mediaFirst:true,more:[wpTag,wpWhere,['collab','共同投稿者','@ユーザー名'],['comments','コメント',['既定','オフ']],['also','フィードにもシェア',['既定','オン','オフ']]]},
 note:{body:'本文',title:'記事タイトル',placeholder:'本文を書く…',mediaFirst:true,more:[['tags','ハッシュタグ','#開発日報 #AI'],['magazine','マガジン','追加先のマガジン名'],['priceType','販売設定',['無料','有料']],['price','販売価格（円）','100円から'],['boundary','有料エリアの開始位置','有料部分の直前の見出し・文']]},
 youtube:{body:'説明',title:'タイトル',placeholder:'動画の内容を説明する',mediaFirst:true,limit:5000,formats:['動画','ショート'],top:[['audience','視聴者',['選択してください','子ども向け','子ども向けではない']],['visibility','公開設定',['選択してください','公開','限定公開','非公開']]],more:[['playlist','再生リスト','リスト名'],['tags','タグ','カンマで区切る'],['changed','改変または合成されたコンテンツ',['未選択','はい','いいえ']],['paid','有料プロモーション',['未選択','あり','なし']],wpAltView,['related','関連動画','YouTubeの動画URL']]},
 tiktok:{body:'キャプション',placeholder:'動画の説明、#ハッシュタグ、@メンション',mediaFirst:true,top:[['visibility','この投稿を視聴できる人',['選択してください','誰でも','フォロワー','友達','自分のみ']]],more:[['frame','カバーにする位置（秒）','動画の開始からの秒数'],wpWhere,wpAltView,['duet','デュエット',['既定','オン','オフ']],['remix','リミックス',['既定','オン','オフ']],['ai','AI生成コンテンツ',['未選択','はい','いいえ']],['paid','コンテンツ開示',['未選択','自分のブランド','ブランドコンテンツ','該当なし']]]},
 substack:{body:'ノート',more:[['reply','返信の範囲','公式画面で選ぶ範囲']]}
};
export function wpDefinition(c){if(!Object.hasOwn(wpSpec,c))throw new Error('投稿先を確認してください。');return wpSpec[c]}
export function wpParts(c,s){
 if(!wpDefinition(c).title)return {head:'',body:s};
 const pos=s.indexOf('\n');
 return pos===-1?{head:s,body:''}:{head:s.slice(0,pos).replace(/\r$/,''),body:s.slice(pos+1).replace(/^\r?\n/,'')};
}
export function wpComposeText(c,head,body){
 return wpDefinition(c).title?(head+(body?'\n\n'+body:'')):body
}
export function wpFields(c){const s=wpDefinition(c);return [...s.top||[],...s.more||[],...s.poll||[]]}
export function wpKind(p){return p.compose?.kind||wpDefinition(p.channel).formats?.[0]||''}
export function wpAttachmentRule(c,k) {
 if(['投票','アンケート'].includes(k)||c==='substack')return null;
 if(k==='資料')return {accept:'application/pdf',max:1,label:'資料（PDF）'};
 if(c==='note')return {accept:'image/*',max:1,label:'見出し画像'};
 if(['youtube','tiktok'].includes(c)||k==='リール')return {accept:'video/*',max:1,label:'動画'};
 return {accept:'image/*,video/*',max:({x:4,instagram:20,linkedin:20,threads:20})[c]||10,label:'写真・動画'};
}
export function wpOptionsOK(c,v){
 if(v===undefined)return true;
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 const fields=wpFields(c);
 return Object.entries(v).every(([key,value])=>{
  if(typeof value!=='string'||value.length>12000)return false;
  if(key==='kind')return (wpDefinition(c).formats||['']).includes(value);
  const f=fields.find(([k])=>key===k);
  return !!f&&(!Array.isArray(f[2])||f[2].includes(value));
 })
}
export function wpIsPublic(p){
 const v=p.compose||{};
 if(v.priceType==='有料'||p.privateRecord)return false;
 if(v.visibility&&!['すべての人','公開','誰でも'].includes(v.visibility))return false;
 if(['youtube','tiktok'].includes(p.channel)&&p.compose&&!v.visibility)return false;
 return true;
}
export function wpManualOnly(p){
 const v=p.compose||{},c=p.channel;
 if(!wpIsPublic(p)||p.mirrorExtra||p.needsAttachment||p.attachments?.length||p.cover?.length||['note','youtube','tiktok'].includes(c))return true;
 if(wpKind(p)!==(wpDefinition(c).formats?.[0]||''))return true;
 return wpFields(c).some(([key,,f])=>v[key] && v[key]!== (Array.isArray(f)?f[0]:''))
}
export function wpProblems(p,plan='standard'){
 const c=p.channel,v=p.compose||{},s=wpDefinition(c),k=wpKind(p),{head,body}=wpParts(c,p.text),messages=[];
 const len=t=>Array.from(t||'').length;
 if(s.title&&!head.trim())messages.push(s.title+'を入力してください。');
 if(c==='note'&&!body.trim())messages.push('本文を入力してください。');
 if(s.limit&&len(body)>s.limit)messages.push(s.body+'が'+s.limit.toLocaleString('ja-JP')+'字を超えています。');
 if(c==='note'){
  const tags=(v.tags||'').split(/[\s#＃、,]+/u).filter(Boolean);
  if(tags.length>10||tags.some(t=>len(t)>30))messages.push('ハッシュタグは10個まで、各30字以内です。');
  const max=plan==='premium'?100000:50000;
  if(v.priceType==='有料'&&!v.boundary?.trim())messages.push('有料エリアの開始位置を入力してください。');
  if(v.priceType==='有料'&&(!/^\d+$/.test(v.price)||Number(v.price)<100||Number(v.price)>max))messages.push('販売価格は100〜'+max.toLocaleString('ja-JP')+'円です。');
 }
 if(c==='youtube'){
  if(len(head)>100)messages.push('タイトルは100字以内です。');
  if(!v.audience||v.audience.startsWith('選択'))messages.push('子ども向けかどうかを選んでください。');
 }
 if((c==='youtube'||c==='tiktok')&&(!v.visibility||v.visibility.startsWith('選択')))messages.push('公開範囲を選んでください。');
 if(c==='threads'&&len(v.extra)>10000)messages.push('長文添付は10,000字以内です。');
 if(k==='資料'&&!p.attachments?.length)messages.push('PDFを追加してください。');
 if(['投票','アンケート'].includes(k)){
  if(p.attachments?.length||p.imageUrl)messages.push('投票の添付を外してください。');
  const opts=[v.poll1,v.poll2,v.poll3,v.poll4].filter(Boolean),max=c==='x'?25:30;
  if(!v.poll1||!v.poll2||opts.some(t=>!t.trim()||len(t)>max)||(!v.poll3&&v.poll4))messages.push('選択肢を上から2〜4個、各'+max+'字以内で入力してください。');
  if(c==='linkedin'&&(!v.question||len(v.question)>140))messages.push('質問を140字以内で入力してください。');
  if(c==='x'&&(!/^\d+$/.test(v.minutes)||+v.minutes<5||+v.minutes>10080))messages.push('投票期間は5〜10,080分です。');
 }
 if((['youtube','tiktok'].includes(c)||k==='リール')&&!p.attachments?.some(a=>a.type.startsWith('video/')))messages.push('動画を添付してください。');
 if(c==='instagram'&&k==='フィード'&&!p.firstCard&&!p.attachments?.length&&!p.imageUrl)messages.push('写真または動画を添付してください。');
 if(c==='tiktok'&&v.frame&&!/^\d+(\.\d+)?$/.test(v.frame))messages.push('カバーの位置は秒数で入力してください。');
 if(c==='linkedin'&&v.visibility==='グループ'&&!v.group)messages.push('投稿先のグループを入力してください。');
 return messages
}
