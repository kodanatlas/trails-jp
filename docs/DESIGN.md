# trails.jp の画面の決まり（現状）

2026-12-25 時点の実装を調べた**実態の記録**で、理想ではない。画面を変える前に読む。
数え方: `src/app`・`src/components`・`src/lib` の `.tsx` 70 ファイル（`_` で始まる停止中の機能とテストを除く）の Tailwind クラスの出現回数。

## 参考にするガイド

数値の多い画面は [Carbon](https://carbondesignsystem.com/elements/spacing/overview/)、スマホの操作と文字は [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility) を主にする。混ぜ足さない。
- Apple HIG（iOS）: 本文の標準 17pt・最小の文字 11pt・ボタンの押せる範囲 44×44pt（コントロールの最小 28×28pt）
- Carbon: 余白は 2・4・8 の倍数の目盛り、表は行の高さを揃え、行が多いときはページ分け

## 色

定義は `src/app/globals.css`。暗色が既定、`data-theme="light"` で明色。新しい色を直書きせず、トークンを使う。

| 役割 | トークン | 暗 | 明 |
|---|---|---|---|
| 背景 / カード / 下地 | background / card / surface | #0b111b / #18222f / #131c2a | #f5f7fa / #fff / #edf1f6 |
| 文字 / 補助文字 | foreground / muted | #e6e8ec / #8a9bb0 | #1b2430 / #5c6b7c |
| 主（選択・強調） / 副 | primary / accent | #f97316 / #00e5ff | #f97316 / #0e7490 |
| 良・悪・最良・注意 | positive / negative / optimal / warning | トークンあり | 濃い色に差し替え |

ばらつき:
- `text-green-400`（37）・`text-red-400`（27）・`text-blue-400`（18）が `positive`/`negative` を使わず直書き（明色では globals.css で読み替えている）
- `.tsx` に 16 進の直書きがある（`#4ade80` 19 回ほか、主にグラフ）
- 補助文字を薄める指定が多い（`text-muted/40`〜`/80`）。カード上のコントラスト比は 暗色で 100%=5.65、70%=3.49、50%=2.45、40%=2.03（明色は 5.46 / 2.95 / 2.07 / 1.76）。通常の文字の目安 4.5 を満たすのは 100% だけ
- グラデーションはランキングの点数の棒 1 か所

## 文字

英数字は IBM Plex Sans、数値は IBM Plex Mono（`font-mono tabular-nums`）、和文は端末のゴシック。

| 指定 | 回数 | 指定 | 回数 |
|---|---|---|---|
| text-xs（12px） | 259 | text-[10px] | 135 |
| text-sm（14px） | 139 | text-[11px] | 56 |
| text-base（16px） | 9 | text-[9px] | 44 |
| text-lg / xl / 2xl | 24 / 11 / 24 | text-[8px] | 6 |

ばらつき: 本文の実質は 12px と 10px。11px 未満が約 185 か所ある。見出しは主に `text-xl font-bold`（下層ページ）と `text-lg`/`text-2xl` が混在。

## 余白

- 実際に多い値: gap 2（8px, 81）・1（57）・3（43）・1.5（29）／px 2・4・3／py 1.5（76）・0.5（56）・2（28）／縦の間隔 mt-2・mt-1・mb-3
- 半端な段（0.5・1.5・2.5＝2・6・10px）が多く、Carbon の目盛りから外れる値（6px・10px）が混じる
- ページの枠は `mx-auto max-w-5xl px-4 py-6`（max-w-5xl 20 回）。文章ページは max-w-2xl / 3xl

## 角丸

`rounded-lg`（129）がカードと入力、`rounded`（99）がタグや小さい部品、`rounded-full`（53）が丸印と棒。`rounded-md`/`xl`/`2xl`/`sm` も少数混じる。

## 画面幅の切り替え

- ほぼ `sm:`（640px, 77）の 1 段。`lg:` 9、`md:` 3
- 主な画面は 390px で横はみ出しなし（2026-12-25 実測）
- PC はメニューを横並び、スマホは右上のメニューボタン

## 操作部品の高さ

`h-8`（32px）が多い。実測の押せる高さは、スマホのメニューボタン 20px、ヘッダーの検索 28px、タブ 30px、イベントの JOY リンク 26px、文中の「→」リンク 14〜18px。

## 変えるときの確認

390px と 1280px で実際の画面を撮って比べる。散布図とグラフは遅れて描くので、撮る前にスクロールして十数秒待つ。
