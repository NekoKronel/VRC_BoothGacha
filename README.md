# Booth VRChat ガチャ

Booth の VRChat 向け製品をジャンル別にランダム表示する静的サイトです。

- ジャンル選択: すべて / アバター / 髪型 / 服 / アクセサリー / ギミック / ワールド / テクスチャ
- 「無料のみ」スイッチで、選んだ項目の無料商品だけに絞り込み
- 項目を選んだだけでは商品は出ず、「🎲 引く」で 1 件ずつランダムに表示、「戻る」で前の商品へ（一巡するまで同じ商品は出ません）
- 🎰 10連ガチャ（1 枚ずつめくって表示、スキップ可）
- 「ドパガキ向け演出」スイッチ（OFF なら演出もレアリティ表示もなし）:
  - 単発・10連の前に召喚演出（光球の色が R→SR→SSR→UR と昇格、激アツ表示）
  - SSR 以上は画面揺れ・フラッシュ・紙吹雪・ファンファーレ、10連ではカットイン
  - SR 以上 1 枠確定
- レアリティは **価格だけで機械的に決める演出用の表示** で、商品の品質・人気・評価とは関係ありません（演出 ON 時に画面上にも注記を表示）:
  無料=FREE / 〜¥999=R / ¥1,000〜¥2,999=SR / ¥3,000〜¥5,999=SSR / ¥6,000〜=UR
- キーボード `←` `→` / `Space`、`Enter` で Booth を開く、`T` で 10連、スマホはスワイプ対応

> ※ 商品は Booth のカテゴリ・タグ・キーワード検索の結果から自動で集めているため、
> 選んだ項目と違う種類の商品が表示されることがあります。
> また、Booth の VRChat タグ付き商品をすべて取得しているわけではなく、各項目の上位ページのみが対象のため、
> ガチャに出てこない商品もあります（画面上にも注記を表示）。
- 次に出る画像を先読みするのでサクサク進めます

## 仕組み

Booth には公開 API がなく、ブラウザから直接取得すると CORS で弾かれるため、
**GitHub Actions が 1 日 1 回 Booth の公開一覧ページ（`VRChat` タグ付き）を取得**して
`data/items.json` を作り、サイトはその JSON からランダムに表示します。
各ジャンルを「人気順」「新着順」「無料のみ（`max_price=0`）」で 5 ページずつ取得します。

| ファイル | 役割 |
|---|---|
| `index.html` / `style.css` / `app.js` | フロントエンド（ビルド不要） |
| `scripts/genres.mjs` | ジャンル定義（Booth のカテゴリ or 検索キーワード） |
| `scripts/fetch-booth.mjs` | Booth 一覧を取得して `data/items.json` を生成 |
| `.github/workflows/update.yml` | 毎日データ更新 → GitHub Pages にデプロイ |

## セットアップ（GitHub Pages）

1. このリポジトリを GitHub に push
2. Settings → Pages → Source を **GitHub Actions** にする
3. Actions タブ → "Update Booth data & deploy" → **Run workflow** で初回データ取得

以降は毎日 03:17 (JST) に自動更新されます。

## ローカルで動かす

```bash
node scripts/fetch-booth.mjs   # Node.js 20+ / データ取得（数分かかります）
python3 -m http.server 8000    # http://localhost:8000
```

## ジャンルを追加・変更する

`scripts/genres.mjs` に 1 行追加するだけです。

```js
{ id: "shader", label: "シェーダー", emoji: "✨", source: { type: "search", value: "シェーダー" } },
```

## 注意

- 取得は 1 リクエストごとに 1.5 秒空け、1 日 1 回のみにしています。
- Booth の HTML 構造が変わると取得が 0 件になり、Actions が失敗します（前回データは保持）。その場合は `parseList()` を修正してください。
- 本サイトは Booth / pixiv の非公式サイトです。
