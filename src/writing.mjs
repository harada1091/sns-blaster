// Pure structural editing shared by the composer, local routing and server.
// Instructions and provenance never become text. No network, history or account state.
const bwRules = {
  x:[
    ['確認リスト','確認項目が二つ以上ある','何を確かめるかを一行で示し、項目を箇条書きに。判断に必要な条件も残す。'],
    ['一枚で伝える','見せられる画面や図がある','画像のどこを見ると違いが分かるかを先に。見本と実測を分け、写り込みも確認する。'],
    ['判断が変わった瞬間','きっかけと、その後の行動がある','迷ったときの一言を軸に、実際に変えたことを最後に置く。失敗や逆転を作らない。'],
    ['答えを聞きたい問い','読者に聞きたい具体的な質問がある','何を決めたいかを示し、本人の問いを一つだけ最後に置く。決まっていることは聞かない。'],
    ['変更点を読み解く','発表内容や前回からの変更を確認した','変わった点、影響する人、手元で確かめた範囲を分ける。訂正は先頭に置く。'],
    ['結論と試し方','答えと試せる手順がある','最初に結論、次に手元で試せる操作。注意点は本文に残し、返信は補足に使う。'],
    ['使い方と案内先','公開済みの案内先が本文にある','誰が何を試せるかを先に。確認済みの案内先は最後に一つだけ置く。']
  ],
  note:[
    ['条件と結果が伝わる題','対象や期間を示せる実測値がある','対象と結果が分かる題にする。本文に測り方、対象外の条件、未確認の範囲を残す。'],
    ['やってみた経緯','迷いとその後の行動がある','判断が変わった場面を入口に、試したことと今の状態を順に書く。結末を盛らない。'],
    ['初めての人の手順書','目的と二つ以上の手順がある','達成できることを題に。入力例、手順、つまずきやすい点、人が確認する箇所を順に示す。'],
    ['違和感から考える','予想と実際の違いがある','本人が引っかかった一言を入口に、そう感じた場面と確かめたことを書く。'],
    ['読者の場面から始める','困った場面と対処がある','冒頭の三行で読者の場面、自分も迷った点、この記事で試せることを伝える。'],
    ['目的別の読み順','異なる目的で読める公開記事が複数ある','何をしたい人向けかを先に書く。目的別に公開記事を分け、最初の一本が分かるようにする。'],
    ['無料で読める範囲','有料記事の紹介文を用意した','無料部分だけでも役立つ例を一つ置く。購入後に分かることと境界を明示し、有料本文は転用しない。'],
    ['短文の続き','以前の投稿から新しく分かったことがある','元の問いを短く振り返り、短文で省いた手順や例外、新たに分かったことに紙幅を使う。']
  ]
};

export function writingPatterns(channel){
  if(!Object.hasOwn(bwRules,channel))return [];
  const prefix=channel==='x'?'X-JP-':'N-JP-';
  return bwRules[channel].map(([name,when,guide],i)=>({id:prefix+(i+1),name,when,guide}));
}

export function writingGuide(){
  return {
    principles:[
      '発信テーマと投稿先ごとの口調を優先。共通稿はそのまま。媒体別の稿には、公開できる材料がそろった型を一つだけ使う。合わなければ本人の一言を残す。',
      '迷い、判断が変わった一言、つまずき、直した箇所、確認結果を探す。その場面で困る人を一人に絞り、本文だけで試せることを一つ示す。近況に教訓を足さない。',
      '冒頭の問いに最後の行で答えられるかを見直す。実物と一言のどちらから始めてもよい。呼びかけは多くても一つ。',
      '同じ名義の過去投稿があれば、新しい結果、答え、訂正がある時だけ続編にする。訂正は冒頭に置く。短文から記事に広げるときは具体例か例外を増やす。',
      'noteは読者一人と目的を一つ決める。解説は具体的な悩みから。ツール配布は無料部分に使い方と判断材料を載せ、確認済みの配布先だけを案内。過程の公開は試行、結果、例外を残す。随筆は一場面を自分の視点で描く。',
      '本人の発言とAIの補足を区別。第三者の口癖、文章、数字を借りない。予定と実績、見本と実測、機械が処理した部分と人が確認した部分を分ける。',
      '顧客情報、内部メモ、別名義の話、有料・非公開の内容を混ぜない。型の名前や説明を投稿に入れない。Xは投稿先の長さに合わせ、noteは一行目を題、次の段落を本文にする。'
    ],
    x:writingPatterns('x'),note:writingPatterns('note')
  };
}

const bwString=v=>typeof v==='string'?v:'';
const bwSame=s=>s.replace(/\s+/gu,'');
const bwList=/^(?:[・●◆▪︎✓✔☑→]|[-*+]\s|[①-⑳]|[０-９0-9]{1,3}[）).．、](?![０-９0-9]))/u;
const bwLink=/https?:\/\/[^\s]+/gu;
const bwQuestion=/[?？][」』）”]*$/u;
const bwChange=/(?:変更|改善|切り替|やめ|直し|試し|試す|始め|作っ|作る|作り|変え|実装|気づ|分かっ|わかっ|してみ|決め|選ん|にした|ことにし|なった|だった|かわっ|できた|やった|振り返)/u;
const bwTrouble=/(?:めんど|面倒|困っ|迷っ|つま[づず]|詰ま|手間|毎回|探し|できない|しんど|やりにく|難し|忘れ|悩|失敗|どうや|わから|分から)/u;
const bwCorrection=/^(?:【?訂正|【?修正のお知らせ|正しくは|先ほどの訂正)/u;
const bwStep=/(?:まず|次に|続いて|最後に|一つ目|二つ目|手順|タップ|クリック|押す|開く|入力する|選択する|保存する|確認する)/u;
const bwContrary=/(?:違和感|まさか|なのに|のはず|思ったら|思ってた|逆に|おかし|引っかか|実際は|って変|なはず|じゃない[？?]|むしろ)/u;
const bwGoal=/確認|チェック|用意|必要|見る点|手順|一覧|やること|気をつけ|ポイント|注意点|準備/u;
const bwExactNumber=/[0-9０-９]+(?:[.,．][0-9０-９]+)?(?:%|％|人|社|日|分|秒|時間|件|回|本|種|枚|円|台|倍)/u;
const bwMeasured=/測定|計測|集計|結果|実測|検証|試した|かかった|できた|減った|増えた|短縮|終わった|確認した|になった/u;
const bwPrior=/前回|先日|前の投稿|以前の|ポストした|つぶやいた|ツイート|続報|続き|[XＸ]で/u;
const bwUpdate=/追記|追加|新た|その後|実際に|試し|手順|経緯|例外|結果|直し|判明|変え|訂正|わかった|分かった/u;
const bwNews=/公式|発表|リリース|アップデート|仕様変更|提供開始|廃止|ニュース|新機能|告知/u;

// Split prose only at complete Japanese sentences; keep paired quotes, URLs and lists intact.
function bwUnits(text){
  const result=[];
  const pairs={'「':'」','『':'』','（':'）','(' :')','【':'】','“':'”'};
  const stack=[];
  for(const raw of text.split(/\r?\n/u)){
    const line=raw.trim();
    if(!line)continue;
    if(bwList.test(line)||/https?:\/\/|^```/u.test(line)){result.push(line);continue}
    let start=0;
    for(let i=0;i<line.length;i++){
      const char=line[i];
      if(Object.hasOwn(pairs,char))stack.push(pairs[char]);
      else if(stack.length&&char===stack.at(-1))stack.pop();
      if(!stack.length&&/[。！？]/u.test(char)&&!/[。！？wｗ笑…]/u.test(line[i+1]||'')){
        const part=line.slice(start,i+1).trim();
        if(part)result.push(part);
        start=i+1;
      }
    }
    const tail=line.slice(start).trim();
    if(tail)result.push(tail);
  }
  return result;
}

function bwMatch(note,a,quote,title,image){
  const words=[title,...a,quote].filter(Boolean).join('\n');
  const scoped=words.replace(bwLink,'');
  const links=(words.match(bwLink)||[]).length;
  const actions=a.filter(s=>bwList.test(s)||bwStep.test(s)).length;
  const checklist=a.filter(s=>bwList.test(s)).length>=2||bwGoal.test(a[0]||'')&&a.length>=3;
  const q=bwQuestion.test(quote||a.at(-1)||'');
  const realQuestion=q&&/(?:どれ|どう|何|なに|どっち|どちら|みんな|皆さん|教えて|してる|しますか|ですか|ならば)/u.test(quote||a.at(-1));
  const news=bwNews.test(scoped)||bwCorrection.test(scoped);
  const event=bwChange.test(scoped)||(!!quote&&!!a.length);
  const launch=links===1&&/(?:配布|公開|こちら|試せ|使える|ダウンロード|読める|案内|申し込|受付|公開中|使い方)/u.test(scoped);
  const follow=bwPrior.test(scoped)&&bwUpdate.test(scoped);
  const number=a.find(s=>bwExactNumber.test(s)&&bwMeasured.test(s)&&!/(?:予想|予定|見込|目標|仮定|架空|サンプル|見本|かも|未確認)/u.test(s));
  const ready=note?[
    !!number,event,actions>=2||checklist,bwContrary.test(scoped),bwTrouble.test(scoped)&&event,links>=2,false,follow
  ]:[
    checklist,!!image||/(?:この図|この画像|添付の|スクショ|図解|画面のここ)/u.test(scoped),event,q,news,actions>=1&&a.length>=2,launch
  ];
  const reader=/(?:自分も|私も|俺も|方へ|人へ|ときは|こんな時|たことない|たことがある)/u.test(scoped);
  const order=note?[8,6,1,3,4,reader?5:0,2,5]:[5,7,2,1,realQuestion?4:0,6,3];
  // Only the explicit choice can suggest an open question not plainly aimed at readers.
  const auto=order.find(i=>i&&ready[i-1])||0;
  return {ready,auto,number};
}

function bwParagraphs(lines,list=false){
  let out='',prior=false;
  for(let i=0;i<lines.length;i++){
    const raw=lines[i];
    const marked=bwList.test(raw);
    const item=marked||(list&&i>0&&raw.length<=72&&!/(?:ただし|注意|例外|補足|一方|なお、)|https?:\/\//u.test(raw));
    if(out)out+=prior&&item?'\n':'\n\n';
    out+=(item&&!marked?'・':'')+raw;
    prior=item;
  }
  return out;
}

export function writingDraft(channel,material={},requested='auto'){
  const input=material||{},fact=bwString(input.fact).trim(),said=bwString(input.quote).trim();
  const original=typeof input.original==='string'?input.original:[fact,said].filter(Boolean).join('\n');
  const note=channel==='note',patterns=writingPatterns(channel);
  const off=(reason,guide='本人の言葉をそのまま使えます。')=>({id:'off',name:'原文のまま',guide,reason,text:original,applied:false});
  if(requested==='off'||!patterns.length)return off('構成を変えずに使います。');
  const manual=requested!=='auto',choice=patterns.find(p=>p.id===requested);
  if(manual&&!choice)return off('この媒体で使える型を選んでください。');
  const raw=bwSame(original),factKey=bwSame(fact),saidKey=bwSame(said);
  const parts=!!(factKey||saidKey)&&(!raw||raw===factKey||raw===saidKey||raw===factKey+saidKey||raw===saidKey+factKey);
  let body=parts?fact:original,title='',quote=parts?said:'';
  if(!parts&&note&&body.includes('\n')){
    title=body.split('\n',1)[0].trim();
    body=body.slice(body.indexOf('\n')+1);
  }
  if(quote&&factKey.includes(saidKey))quote='';
  if(quote&&saidKey.includes(factKey))body='';
  const lines=bwUnits(body);
  const fits=bwMatch(note,lines,quote,title,input.imageUrl);
  const pattern=choice||patterns[fits.auto-1];
  const keep=reason=>pattern?{id:pattern.id,name:pattern.name,guide:pattern.guide,reason,text:original,applied:false}:off(reason,
    note?'題にできる一文と、具体的に試したことを一つ書いてください。':'きっかけになった本人の一言と、実際に変えたことを一つずつ書いてください。');
  const index=pattern?patterns.indexOf(pattern)+1:0;
  if(!pattern)return keep('型を選ぶ材料が足りないため、原文を残しました。');
  if(note&&index===7)return keep('無料で読める範囲を先に確認してください。有料部分の切り分けは手動です。');
  if(note&&/ここから(?:先は)?有料|有料(?:エリア|ライン)|この続きをみる/u.test(body))return keep('有料部分の境界を保つため、原文を残しました。');
  if(!fits.ready[index-1])return keep('この型が向くのは「'+pattern.when+'」ときです。原文を残しました。');
  if(lines.length+Number(!!quote)<(title?1:2))return keep(note?'題と本文に分けられるように、経緯か具体例を足してください。':'具体的な場面か、そこから変えたことを一つ足してください。');
  if(/(?:^```|^~~~)/mu.test(body))return keep('コードや引用のまとまりを保つため、原文を残しました。');
  let order=lines.slice();
  const correction=order.findIndex(s=>bwCorrection.test(s));
  if(correction>0)order.unshift(order.splice(correction,1)[0]);
  const lead=correction>=0;
  if(!note){
    if(quote){
      const at=index===3?(order.length>1||lead?1:0):index===6&&!lead?0:order.length;
      order.splice(at,0,quote);
    }
    if(index===7&&!lead&&order.some(s=>/^https?:\/\/\S+$/u.test(s))){
      order=[...order.filter(s=>!/^https?:\/\/\S+$/u.test(s)),...order.filter(s=>/^https?:\/\/\S+$/u.test(s))];
    }
    if(!lead&&(index===2||index===6)){
      const focus=index===2?/^(?:この図|この画像|添付の|スクショ|画面のここ)/u:/^(?:結論|答え|要するに|つまり|ポイントは)/u;
      const n=order.findIndex(s=>focus.test(s));
      if(n>0)order.unshift(order.splice(n,1)[0]);
    }
  }else{
    if(!title){
      let head=0;
      if(!lead&&index===1&&order.includes(fits.number))head=order.indexOf(fits.number);
      if(!lead&&[2,4].includes(index)&&quote&&quote.length<=78&&!quote.includes('\n')){title=quote;quote=''}
      else title=order.splice(head,1)[0]||'';
      if(!title||title.length>90||bwList.test(title)||/https?:\/\//u.test(title))return keep('一行目に短い題を入れてください。');
    }
    if(quote)order.splice(index===5||index===4?0:Math.min(1,order.length),0,quote);
  }
  const text=(title?title+'\n\n':'')+bwParagraphs(order,note?index===3:index===1);
  if(!text.trim()||text.trim()===original.trim())return keep('すでにこの構成です。原文を残しました。');
  return {id:pattern.id,name:pattern.name,guide:pattern.guide,reason:pattern.when+'ため、この構成を選びました。',text,applied:true};
}
