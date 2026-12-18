# Gemini 4 Neonで投稿前に読み直す

SNS Blasterの投稿案を自分のPCで選び、GoogleのAntigravity CLI（agy）に添削を依頼します。入力した文章はGoogleのサービスで処理されます。利用枠を消費することがあります。SNSの認証や投稿、予約は行いません。

## Windowsで使う

1. [Node.js 24](https://nodejs.org/)の最新の24系と[Antigravity CLI](https://antigravity.google/docs/cli/)を入れたPCで実行します。agyは現在のバージョンをお使いください。Windows版は標準のインストール場所かPATHを確認します。
2. PowerShellで `agy models` を実行し、利用するアカウントに `gemini-4-neon-xhigh` があることを確認します。ログインが必要なときはPCで `agy login` を完了してください。
3. SNS Blasterからチェック用に書き出したファイルをZIPの展開先に置きます。以下では review.json とします。顧客名、私的なやりとり、個人情報、秘密情報、未公開のURLが入っていないことを確認してください。
4. 展開先でPowerShellを開き、次のコマンドを実行します。

```powershell
node neon.mjs review.json --out checked.json
```

5. 保存された checked.json をボードに読み込みます。原文、修正案、指摘を比べ、採用する案だけを選んでください。

## 確認の範囲

- 1回に1〜30件。Xとnoteのプラン、媒体名、原稿の本文を渡します。投稿ごとのIDは手元の連番に置き換えます。画像、投稿先の認証情報、履歴は渡しません。本文中の情報はそのまま送られます。簡単な検出処理だけで機密情報をすべて見分けることはできません。
- 口調、媒体に合う長さ、事実と予定の区別、発表前の内容を点検します。画像や出典の裏付け、課金状態、予約の成立、実際の文字数制限は利用者が確認してください。
- [非対話モード](https://antigravity.google/docs/cli/headless/)でモデルを指定し、原稿を標準入力に送ります。一時フォルダで実行し、[ツール権限](https://antigravity.google/docs/cli-permissions/)をセッション単位で制限します。agy自体の履歴やデータ管理はGoogleの設定に従います。
- 認証切れ、モデル利用不可、形式や投稿順の不一致で処理を止めます。別モデルへの切り替えや自動再実行はしません。出力先と同じパスにファイルやフォルダがある場合は、処理を開始しません。長文や大量の原稿で失敗した場合は少数に分けてください。
- review.json と checked.json は個人の原稿です。配布物には入れず、他の人に見せない場所で保管してください。
