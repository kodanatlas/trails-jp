---
description: trails.jp をVercelにデプロイする
---

# デプロイ手順

## 本番デプロイは push（自動）

`main` への push で Vercel Git Integration が本番へ自動デプロイする。手動デプロイ（CLI からの本番反映）はしない。

1. push の前に `verify` スキルの確認を通す
2. `git push origin main`
3. `verify` スキルの「push の後」で本番を確かめる

force push・履歴の書き換えは本人の承認が要る。

## push 以外の再デプロイ（自動）

日次 cron の sync-events（19:07 JST）が Deploy Hook（`VERCEL_DEPLOY_HOOK`）を呼ぶ。水曜は毎週、ほかの日は JOY ランキングの更新を検知したとき（`src/lib/rankings/deploy-trigger.ts`）。ビルド時に JOY ランキングを最新取得する。

## DBマイグレーション適用

既存の表の変更・データ削除は本人の承認が要る。

```bash
cd ~/projects/trails_jp
~/bin/kc run --env-file=<(echo 'SUPABASE_ACCESS_TOKEN=kc:agent-supabase-trails') -- npx supabase db push
```

トークンは login キーチェーン（`agent-supabase-trails`）のスコープ付き PAT（trails-jp・Database read-write のみ。2026-11-02〜）。`db push` がこの権限で 403 になる場合は、マイグレーション SQL を `~/bin/sbq < migration.sql` で流す（未検証）。

マイグレーションファイルは `supabase/migrations/` に配置。

## 確認

- 本番URL: https://trailsjp.vercel.app
- Vercel Dashboard でビルドログを確認
- Supabase Dashboard > Security Advisor でDB脆弱性チェック
