# 推理カフェ 霧と珈琲（Gemini API連携 推理ゲームWebアプリ）

スマホ縦画面でサクッと遊べる、Gemini API（`gemini-3.5-flash-lite`）× Netlify Functions 構成の推理ゲームWebアプリです。

## 収録モード

1. **逆アキネーター（単語当てモード）**
   - AIが秘密の単語を1つ決め、5回以内の「はい／いいえ／微妙」質問で当てるモードです。
   - ジャンル選択：「すべて」「日用品」「食べ物」「乗り物・場所」
2. **ウミガメのスープ（水平思考パズル）**
   - AIが不思議な「問題文」と「真相」を生成し、「はい／いいえ／関係ありません」の質問から真相を解き明かすモードです。
   - 「真相を解答する」ボタンで自分の推理を採点してもらえます。

## ストレス軽減・セキュリティ設計

- **段階的ヒント仕様**
  - 質問1〜2回目：純粋な推理を楽しめるよう、回答（「はい／いいえ／微妙（関係ありません）」）のみをシンプルに表示。
  - 質問3回目：**必ず「💡 一言アドバイス」を自動表示**（ウミガメのスープは6回目以降も3回ごとに少し踏み込んだアドバイスを表示）。
  - いつでも押せる「💡 ヒント」ボタンと、入力欄上部の「ワンタップ例文チップ（2〜3個）」を併用可能。
- **正解・真相の保護**
  - 問題データ・正解・真相・会話履歴はサーバー側（`netlify/functions/game.js`）で **AES-256-GCM 暗号化トークン** にしてやり取りするため、ブラウザのソースや通信内容から正解が丸見えになりません。

## フォルダ構成

```text
.
├── netlify.toml               # Netlify 公開ディレクトリ・Functions・APIリダイレクト設定
├── package.json               # Nodeバージョン・ローカル開発スクリプト
├── .env.example               # 環境変数サンプル
├── .gitignore
├── netlify/
│   └── functions/
│       └── game.js            # Gemini API連携・セッション暗号化サーバーレス関数
└── public/
    ├── index.html             # スマホ縦画面最適化HTML
    ├── style.css              # 推理カフェ風ダークトーンCSS
    └── app.js                 # ゲーム状態・チャットUIロジック
```

## GitHub連携 → Netlify 自動デプロイ手順

1. このリポジトリを GitHub にプッシュします。
2. [Netlify](https://www.netlify.com/) にログインし、**Add new site → Import an existing project** から GitHub リポジトリを選択します。
3. ビルド設定は `netlify.toml` から自動認識されます（Build command は空、Publish directory は `public`、Functions directory は `netlify/functions`）。
4. Netlify のサイト設定で **Site configuration → Environment variables** を開き、以下を追加します：
   - Key: `GEMINI_API_KEY`
   - Value: Google AI Studio で取得した Gemini API キー
   - （任意）`SESSION_SECRET`: 任意のランダム文字列
5. **Deploy site** を実行すれば完了です。以降、GitHub へのプッシュで自動デプロイされます。

## ローカル開発

```bash
# .env を作成して GEMINI_API_KEY を設定
cp .env.example .env

# Netlify CLI でフロントエンド＋Functionsを同時起動
npm run dev
```

起動後、ブラウザで `http://localhost:8888` を開いてプレイできます。
