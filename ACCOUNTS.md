# 投稿先のアカウントを確かめる

この処理は自分のPCで、設定済みの認証情報が指すアカウントを読み取ります。投稿、予約、認証情報の発行や更新は行いません。利用する媒体だけ設定してください。標準配布版はFacebookページ、Instagramプロアカウント、Threadsの3媒体に対応します。ほかは手動で投稿できます。

## 1　自分で管理するアカウントを準備

[Meta for Developers](https://developers.facebook.com/apps/) で対象アプリを確認し、各サービスの認証手順で自分のアカウントにアクセスできるトークンを取得します。アプリの種類や利用者の役割に応じて審査や追加権限が必要になる場合があります。アプリ登録をしない場合は手動で利用してください。

| 媒体 | 自分のPCで設定する環境変数 | 確認内容 |
|---|---|---|
| Facebook | FB_PAGE_ID と FB_PAGE_TOKEN | ページ用トークンの指すIDとページ名、公開状態 |
| Instagram | IG_USER_ID と IG_TOKEN | Instagram Loginの本人の user_id、ユーザー名、ビジネスまたはクリエイターの区分 |
| Threads | THREADS_USER_ID と THREADS_TOKEN | 本人のThreadsユーザーIDとユーザー名 |

必要な値は `.env` に1行ずつ `変数名=値` の形で保存します。IDを数字のままコピーしてください。IDの欄にトークンを入れないでください。設定ファイルとトークンは自分のPCで管理します。チャット、ブラウザ上の入力欄、リポジトリ、配布ZIPに入れないでください。

## 2　確認結果を作成

Node.js 24で、展開したフォルダから以下を実行します。

```sh
node --env-file=.env accounts.mjs --out accounts.json
```

OSに環境変数を設定した場合は `--env-file=.env` を外します。確認のたびに新しい出力ファイル名を指定してください。既存ファイルの上書きはしません。

| 結果 | 意味 |
|---|---|
| verified | 設定先のIDが確認時点のAPI応答と一致しました。表示名とIDを本人が照合してください |
| missing | 必要なID、トークン、または追加の連携機能がありません |
| error | IDの相違、権限不足、有効期限切れ、接続エラー、非公開のページなどで確認できませんでした |

成功した媒体のIDと表示名、各媒体の確認状態、確認時刻をJSONに保存します。エラーがある場合も、ほかの媒体の結果を保存して終了コード2を返します。設定やファイルの問題で保存できなかった場合は終了コード1です。JSONにはトークンや生のAPI応答を保存しません。ただし、アカウントの対応関係を含むため、このJSONは本人専用です。

## 3　公開前の確認

ボードには生成した確認結果のJSONだけを読み込みます。結果の読み込みによって新たな投稿権限が付与されることはありません。アカウントを切り替えたときやトークンを更新したときは再確認してください。送信の手順は [CLI.md](CLI.md) にあります。

ID照合は、現在の書き込み権限や投稿の公開範囲を保証しません。Facebookには年齢や地域などの制限もあります。Threadsの本人情報には公開範囲を直接確認できる項目がないため、投稿前にアプリで公開プロフィールであることを確認してください。転載の前にも実際の投稿URL、本文、画像と公開範囲を確認してください。

## 公式資料

- [Metaの本人確認用エンドポイント](https://developers.facebook.com/docs/graph-api/overview/)と[Facebookページのフィールド](https://developers.facebook.com/docs/graph-api/reference/page/)
- [Instagram Loginで自分のIDを確認する](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started/)
- [Threadsのプロフィール取得と権限](https://developers.facebook.com/documentation/threads/threads-profiles)
