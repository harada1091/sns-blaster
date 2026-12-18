# 公開した投稿の反応を取得する

SNS Blaster から公開確認済みの投稿一覧を JSON で書き出し、Node.js 24 で公式 API の値を取得します。候補文・下書き・画像は不要です。結果の JSON をレポートに読み込みます。

```sh
node --env-file=.env insights.mjs posts.json --out metrics.json
```

出力ファイルは毎回新しい名前にします。終了コード 0 は処理完了、2 は一部または全部の投稿に確認事項あり、1 は入出力エラーです。終了コード 2 でも、取得できた分は保存されます。出力の `issues` にある番号は入力の配列の先頭から 1、2、3…です。未設定の媒体には接続しません。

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

1 回に各媒体 1 アカウントを扱います。別アカウント分は環境ファイルと出力名を分けて実行できます。本人 ID を公式 API と照合し、次に公開記録のアカウント欄を比較します。Facebook はページ名、LinkedIn はプロフィールの名前、TikTok は表示名、YouTube はチャンネル名かハンドル、その他はユーザー名です。先頭の @ は省略できます。画面で独自の名前を使う場合は、同じ環境ファイルに `IG_REPORT_ACCOUNT=自社公式` のように設定します。他の媒体には FB_PAGE_REPORT_ACCOUNT、THREADS_REPORT_ACCOUNT、LINKEDIN_REPORT_ACCOUNT、X_REPORT_ACCOUNT、YT_REPORT_ACCOUNT、TIKTOK_REPORT_ACCOUNT が使えます。別名を使う場合も ID の確認を行います。

Meta の 3 媒体は本人の投稿一覧の先頭 50 件までを公開 URL と照合します。それより前の投稿には、分かる場合に限り入力の投稿に `providerId` として公式の投稿 ID を文字列で指定します。所有者と URL の一致を確認します。Facebook は「ページID_投稿ID」の形式です。Instagram の写真・リール、Threads の投稿、Facebook ページの通常投稿などが対象です。短縮・転送リンクは展開しません。X はステータス、YouTube は動画・ショート、TikTok は /@ユーザー名/video/動画ID の URL を使用します。TikTok の動画照会は仕様上 POST で、送る本文は動画 ID のみです。どの媒体も投稿の作成・編集は行いません。

### LinkedIn 個人投稿

[OpenID Connect](https://learn.microsoft.com/ja-jp/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) の `/v2/userinfo` が返す本人の `sub` を `LINKEDIN_MEMBER_ID` に指定します。LinkedIn の投稿分析権限が付与された同じアプリの会員トークンが必要です。API 版は既定の 202606 から `LINKEDIN_VERSION` で変更できます。本人照合の後、1 投稿につき 7 指標を個別に読みます。

対象は公開確認済みの本人の投稿に限ります。例えば、URL が `https://www.linkedin.com/feed/update/urn:li:share:123/` のときは `providerId` も `urn:li:share:123` と完全に一致する必要があります。`urn:li:ugcPost:123` も同様です。URL 中のコロンは %3A でも構いません。activity の番号は流用できません。企業ページ、通常の /posts/ リンク、短縮リンクは対象外です。

## 日付と集計

日本時間の公開日から取得日までの累計スナップショットです。前回と今回の累計は加算せず、同一投稿の最新値を使ってください。1 回の取得内で同じ投稿は 1 件にまとめます。媒体ごとに表示・再生の定義が違います。返信はコメント、ブックマークは保存として収録します。権限・投稿形式・データ反映の遅れなどで取得できない項目は空欄です。Google 検索からの流入は別途 GSC で確認します。

最小の入力例

```json
{"format":"workposts-posts-1","posts":[{"id":"local-1","channel":"x","account":"@example","url":"https://x.com/example/status/123456789","publishedAt":"2026-12-01T09:00:00+09:00"}]}
```

出力は `workposts-metrics-1` 形式で、各行の `source` は `native`、`type` は `post` です。結果には公開 URL とアカウント名が含まれます。問い合わせ時には URL やアカウント名などを伏せてください。テストは `node --test test/insights.test.mjs` で実施でき、模擬応答だけを使います。
