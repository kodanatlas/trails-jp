---
name: verify
description: trails.jp の push の前後に、公開してよいか・本番に出たかを確かめる
---

# 公開前後の確認

`main` への push はそのまま本番公開。順に実行し、どれかが失敗したら push しない。

## してはいけないこと

- 本番 DB への書き込み。`SUPABASE_SECRET_KEY` を渡してビルドしない（`npm run build` のスクリプトはスナップショット表に upsert する）
- cron の手動実行（`/api/cron/*` を呼ばない）
- 手動デプロイ（CLI からの本番反映、Deploy Hook の呼び出し）
- force push・履歴の書き換え

## push の前

```bash
cd ~/projects/trails_jp
npm test                                        # 失敗 0 が条件
npx tsc --noEmit                                # 出力なしが条件
env -u SUPABASE_SECRET_KEY npx next build       # 最後まで通ること
git status -s                                   # 意図しないファイルが無いこと
```

`npm run lint` は既存の指摘が残っている（2026-12-24 時点 152 件・うちエラー 55 件）ので合否に使わない。変えたファイルだけ `npx eslint <file>` で見る。

`scripts/build-*.ts` を変えたときは `env -u SUPABASE_SECRET_KEY SKIP_FETCH=1 npm run build`（JOY を再取得しない）。追跡中の `public/data` が書き換わるので `git status` で確かめる。

### 画面

画面を変えるときは、先に `docs/DESIGN.md` を読み、スマホ幅（390px）も確認する。

```bash
npx next start -p 3123 &
sleep 5
for p in / /events /rankings /results /analysis; do curl -s -o /dev/null -w "%{http_code} $p\n" http://localhost:3123$p; done   # すべて 200
lsof -ti :3123 | xargs kill
```

画面を変えたときは、200 だけで済ませず、サーバーを止める前にブラウザ（claude-in-chrome）で変えた画面を開いて表示とスマホ幅を目で確かめる。

## push の後

```bash
git diff --stat origin/main..HEAD               # push の前に実行し、出るものを確かめる
gh run list --workflow test.yml --limit 1       # CI が success
vercel ls trails_jp                             # 一番上が Ready・Production（ビルドは 8〜15 分）
for p in / /events /rankings /results /analysis; do curl -s -o /dev/null -w "%{http_code} $p\n" https://trailsjp.vercel.app$p; done
```

最後に、変えた画面を本番で開いて確かめ、本番に出たことを報告する。
