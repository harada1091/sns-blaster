# SNSへのGoogle検索流入を調べる

Instagram、TikTok、X、YouTubeのうち、Google Search Console（GSC）で確認済みのプロフィールごとに集計します。Google検索でのクリック数、表示回数、平均掲載順位と、上位のページ・検索語を取得します。SNSアプリ内の再生回数や「いいね」は別の指標です。

## 初回の設定

1. [Search Console](https://search.google.com/search-console/welcome) で、対象のアカウントやチャンネルを「プラットフォーム」プロパティとして1件ずつ登録し、所有権を確認します。利用できるデータは確認日以降です。項目が表示されない場合は [Googleの案内](https://support.google.com/webmasters/answer/17148418?hl=ja) で提供状況を確認してください。
2. [Google Cloud](https://console.cloud.google.com/) の自分のプロジェクトで Search Console API を有効にします。Google Auth Platform で同意画面を設定し、必要に応じて自分をテストユーザーに追加します。[デスクトップアプリのOAuthクライアント](https://developers.google.com/identity/protocols/oauth2/native-app) を作成し、設定JSONを自分のPCにダウンロードします。
3. Node.js 24を用意します。ZIPを展開した場所で、本人専用の `.env` に次の1行を追加します。右辺は設定JSONの実際のパスに置き換えます。JSON本体は配布フォルダの外に置いてください。

```ini
GSC_CLIENT_JSON="C:/private/google-desktop.json"
```

すでに読み取り専用のアクセストークンを持っている場合は `GSC_ACCESS_TOKEN` を環境変数に設定しても実行できます。この変数を優先します。有効期限が切れたら更新するか、この変数を外して再度ログインしてください。

## レポートを取得する

```sh
node --env-file=.env gsc.mjs --out gsc.json
```

ターミナルにGoogleの認証リンクが表示されたら、3分以内に同じPCのブラウザで開き、対象のGoogleアカウントで承認します。求める権限は `webmasters.readonly` のみです。認証の受け口はこのPCのループバックアドレスだけで待ち受けます。認証情報はレポートに保存せず、実行終了時に破棄します。

出力した `gsc.json` をボードのレポート画面から読み込みます。2回目からは出力ファイル名を変えてください。通常は米国太平洋時間の3日前を最終日とする28日間を集計します。

```sh
node --env-file=.env gsc.mjs --start 2026-11-01 --end 2026-11-30 --all --ai --out gsc-nov.json
```

- `--all` はウェブ検索に加え Discover と Google ニュースも個別に取得します。後者2つには平均掲載順位と検索語を付けません。
- `--ai` でウェブ・マルチモーダル検索・Discover の生成AI内訳と、マルチモーダル検索全体も取得します。生成AIの数値は全体の内数で、平均順位と検索語はありません。
- `--property` で、以前取得したレポートの `property` 欄にある `sc-creator-profile:` で始まる値を引用符で囲んで指定すると、1件だけを取得します。通常のWebサイトは取得対象外です。
- 合計はAPIの集計値です。ページ・検索語はそれぞれ上位25件までで、非表示データなどにより合計と一致しない場合があります。取得結果が空の媒体に推定値は入れません。集計が一部取れなければ `issues` に記録し、全件空ならファイルを作成しません。
- 設定JSON、認証リンク、トークン、検索語を含むレポートを配布物に入れないでください。

[プラットフォーム対応の発表](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms) · [プロパティの形式](https://developers.google.com/webmaster-tools/v1/sites) · [検索集計の仕様](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)
