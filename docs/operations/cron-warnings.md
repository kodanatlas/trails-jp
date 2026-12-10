# Cron の warning の拾い方（2026-12-10〜）

本人指示（12/10「対応できるアクションがない通知は止めたい」）により、cron の warning は本人宛メールにせず、trails セッションが自分で拾って対応する。

## メールの仕分け（`src/lib/cron-notifier.ts`）

| 種類 | メール | 対応する人 |
|---|---|---|
| error（ジョブの失敗・`logCron` の status=error） | 送る | 本人（＋trails） |
| warning `watchdog_silent`（cron が丸ごと動いていない）・`stale_entry_index`（sync-entries が実行ごと飛ばされている）・`watchdog_check_failed`（見張りが DB を読めない） | 送る | 本人（Vercel の停止・上限など。この 3 つは cron_log に残らない） |
| warning その他（`unmatched_lc_candidates`・`high_empty_dates`・`high_scrape_shortfall`・`index_regression_blocked`・`events_read_failed`・O-Ringen の `quality_blocked`） | 送らない | trails セッション |

メールで送る warning を増やすときは `EMAIL_WARNING_SIGNATURES` に足す。

## 拾い方

- 毎朝の triage か作業の始めに `/admin/cron-status` を見る。中身は各ジョブの `cron_log.result` にある。
- 突合漏れ（sync-lapcenter）: `sbq "select result->'match_gaps' from cron_log where job_name='sync-lapcenter' order by created_at desc limit 1"` で `tier: likely` を見て、同じ大会なら `MANUAL_LC_OVERRIDES`、LC に結果が出ない大会なら `MANUAL_LC_NO_MATCH`（`src/lib/scraper/lapcenter.ts`）に足す。根拠（両方の大会名）をコメントに書く。
- そのほかの warning は result の件数（sync-events の `top_empty_dates`、sync-entries の `targets` と `scraped`）を見て、続くようなら原因を調べる。`index_regression_blocked`・`events_read_failed`・`quality_blocked` は同時に status=error の行が出て、error のメールも届く。
