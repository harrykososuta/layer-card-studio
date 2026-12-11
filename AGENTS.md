# Layer-Card Studio — Antigravity ワークスペースガイド

このプロジェクトは、**Antigravity で 5層ジオラマカード（画像＋図鑑データ）を生成し、ローカルPCの3Dカードビューアで閲覧・コレクションする** ためのワークスペースです。

## 基本アーキテクチャ
- **ローカルサーバー**: `server.js`（Node.js標準モジュールのみ・ポート `3456` / `start.bat` でワンクリック起動）
- **フロントエンド**: `public/index.html`, `public/styles.css`, `public/app.js`
- **ローカルDB**: `db/cards/<card-id>/`
  - `card.json`（図鑑メタデータ、生息分布座標、各レイヤーの透過設定・位置・倍率・ビュー設定）
  - `bg.png`, `mid.png`, `log.png`, `hero.png`, `fg.png`（5層の元画像。アプリ側で非破壊にクロマキー透過＆立体積層）
- **リアルタイム反映**: `server.js` が `db/cards/` を監視しており、Antigravityがカードを作成・更新すると開いているブラウザへSSEで即座に反映されます。

## カード生成リクエストを受けたら
ユーザーから「〇〇のカードを作って」「〇〇を5層生成してDBに追加して」などの依頼を受けたら、必ずプロジェクトスキル `.agents/skills/create-layer-card/SKILL.md` を読み、その手順に従って5層画像生成（`image-generator`）および `db/cards/<card-id>/` への登録を行ってください。
