# 公開した投稿の反応を取得する

公開を確認した投稿の反応を、PCから各媒体の公式APIで取得します。Node.js 24を使います。投稿の本文、下書き、画像は不要です。

## 投稿一覧を書き出す

1. ボードで「レポート」→「SNS分析」を開きます。すでに集計がある場合は「取得方法・公開記録の書き出し」を開きます。
2. 「公開記録を書き出す」で `posts.json` を保存します。画面の絞り込みにかかわらず、公開を確認した全媒体の投稿が入ります。
3. [認証](#auth)の手順で、取得したい媒体のIDとトークンを `.env` に設定します。未設定の媒体には接続しません。

## 反応を取得する

配布ZIPをGit管理外の自分専用フォルダに展開した場合は、`insights.mjs` と同じ場所に `.env` と `posts.json` を置き、そこで次のコマンドを実行します。出力名は毎回新しいものにしてください。

```sh
node --env-file=.env insights.mjs posts.json --out metrics.json
```

Gitで取得した場合は、リポジトリの外に `.env` と `posts.json` を保存します。保存先で、コマンドの `insights.mjs` を実際のパス（例 `C:/tools/sns-blaster/insights.mjs`）に置き換えて実行します。

## 結果を確認してボードに取り込む

| 終了コード | 確認すること |
| --- | --- |
| 0 | 処理が完了しました。画面に表示された取得件数を確認します。 |
| 2 | 一部またはすべての投稿で反応を取得できませんでした。取得できた分は保存されます。結果のJSONで `issues` を確認します。 |
| 1 | 入力形式やファイルの読み書きに問題があります。エラーの内容とファイル名を確認します。 |

**終了コード2では、取得0件でも結果のJSONが作られます。** `issues` の番号は `posts.json` の先頭から数えた投稿の順番です。たとえば `#2` は2件目です。対象のアカウントや投稿URL、認証設定を確認してから、必要に応じて別の出力名で再実行します。

取得できた投稿があれば、「SNS分析」→「CSV・JSONを取り込む」で `metrics.json` を選び、「内容を確認」を押します。新規・更新の件数と確認事項を見てから保存してください。

<a id="auth"></a>

## 認証

取得する媒体の ID と公式 OAuth アクセストークンを端末の `.env` に設定します。ID は数値でも文字列として扱います。パスワードの入力、トークンの発行・更新、API 利用の契約手続きは行いません。認証ファイルは人に渡さず、配布用フォルダーには含めないでください。

| 媒体・公式資料 | 環境変数 | 必要なアクセスの例 | 取得する累計値 |
| --- | --- | --- | --- |
| [Facebook ページ](https://developers.facebook.com/docs/graph-api/reference/page-post/insights/) | FB_PAGE_ID・FB_PAGE_TOKEN | 公開ページ用トークン、pages_read_engagement・read_insights | メディア表示・いいね |
| [Instagram](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights) | IG_USER_ID・IG_TOKEN | Instagram Login のプロアカウント、instagram_business_basic・instagram_business_manage_insights | 閲覧・リーチ・いいね・コメント・保存・シェア |
| [Threads](https://www.postman.com/meta/threads/request/skp7bpq/get-post-insights) | THREADS_USER_ID・THREADS_TOKEN | threads_basic・threads_manage_insights | 閲覧・いいね・返信・再投稿・引用・シェア |
| [LinkedIn 個人](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics?view=li-lms-2026-06) | LINKEDIN_MEMBER_ID・LINKEDIN_TOKEN | openid・profile・r_member_postAnalytics | インプレッション・リーチ・リアクション・再投稿・コメント・保存・リンククリック |
| [X](https://docs.x.com/x-api/fundamentals/metrics) | X_USER_ID・X_TOKEN | 公開アカウントのユーザー認証、tweet.read・users.read | インプレッション・いいね・返信・再投稿・引用・ブックマーク |
| [YouTube](https://developers.google.com/youtube/data/v3/docs/videos/list) | YT_CHANNEL_ID・YT_TOKEN | youtube.readonly、本人チャンネルの公開動画 | 再生・いいね・コメント |
| [TikTok](https://developers.tiktok.com/docs/en/tiktok-api-v2-video-query) | TIKTOK_OPEN_ID・TIKTOK_TOKEN | user.info.basic・video.list | 再生・いいね・コメント・シェア |

X の取得には X API の設定が必要です。Premium や Buffer の認証情報は使いません。利用料金・上限を事前に確認してください。note、Substack などはこのコマンドの対象外です。

## アカウントと投稿の照合

1回に各媒体1アカウントを扱います。別アカウントの反応も取得する場合は、環境ファイルと出力名を分けて実行します。

本人のIDを公式APIと照合し、次に公開記録のアカウント名を確認します。Facebookはページ名、LinkedInはプロフィールの名前、TikTokは表示名、YouTubeはチャンネル名かハンドル、その他はユーザー名です。先頭の @ は省略できます。

ボードで独自の名前を使う場合は、同じ環境ファイルに `IG_REPORT_ACCOUNT=自社公式` のように設定します。他の媒体には FB_PAGE_REPORT_ACCOUNT、THREADS_REPORT_ACCOUNT、LINKEDIN_REPORT_ACCOUNT、X_REPORT_ACCOUNT、YT_REPORT_ACCOUNT、TIKTOK_REPORT_ACCOUNT が使えます。別名を使う場合もIDを確認します。

### 投稿URLと投稿ID

短縮・転送リンクは展開しません。どの媒体でも投稿の作成・編集は行いません。

- **Facebook・Instagram・Threads**　本人の投稿一覧の先頭50件までを公開URLと照合します。古い投稿などで公式の投稿IDが分かる場合は、`posts.json` の該当する投稿に `providerId` を文字列で指定します。IDを指定すると、投稿の所有者とURLの一致を確認します。Facebookは「ページID_投稿ID」の形式です。Facebookページの通常投稿、Instagramの写真・リール、Threadsの投稿などが対象です。
- **X・YouTube**　Xはステータス、YouTubeは動画・ショートのURLを使います。
- **TikTok**　`/@ユーザー名/video/動画ID` のURLを使います。動画照会にはPOSTを使い、リクエスト本文には動画IDだけを指定します。

### LinkedIn 個人投稿

[OpenID Connect](https://learn.microsoft.com/ja-jp/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) の `/v2/userinfo` が返す本人の `sub` を `LINKEDIN_MEMBER_ID` に指定します。LinkedIn の投稿分析権限が付与された同じアプリの会員トークンが必要です。API 版は既定の 202606 から `LINKEDIN_VERSION` で変更できます。本人照合の後、1 投稿につき 7 指標を個別に読みます。

対象は公開確認済みの本人の投稿に限ります。例えば、URL が `https://www.linkedin.com/feed/update/urn:li:share:123/` のときは `providerId` も `urn:li:share:123` と完全に一致する必要があります。`urn:li:ugcPost:123` も同様です。URL 中のコロンは %3A でも構いません。activity の番号は流用できません。企業ページ、通常の /posts/ リンク、短縮リンクは対象外です。

## 日付と集計

日本時間の公開日から取得日までの累計値です。前回と今回の累計は加算せず、同じ投稿の最新値を使ってください。1回の取得で同じ投稿は1件にまとめます。公開日が違う投稿は集計の開始日も異なるため、保存率の中央値を計算するときは別の組になります。

表示・再生の定義は媒体によって異なります。返信はコメント、ブックマークは保存として記録します。権限・投稿形式・データ反映の遅れなどで取得できない項目は空欄です。Google検索からの流入は別途GSCで確認します。

最小の入力例

```json
{"format":"workposts-posts-1","posts":[{"id":"local-1","channel":"x","account":"@example","url":"https://x.com/example/status/123456789","publishedAt":"2026-12-01T09:00:00+09:00"}]}
```

出力は `workposts-metrics-1` 形式で、各行の `source` は `native`、`type` は `post` です。結果には公開 URL とアカウント名が含まれます。問い合わせ時には URL やアカウント名などを伏せてください。テストは `node --test test/insights.test.mjs` で実施でき、模擬応答だけを使います。
