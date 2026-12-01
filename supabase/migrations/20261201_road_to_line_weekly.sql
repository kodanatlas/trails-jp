-- 全日本 E クラス出場権の目安: Road to の線（総合 70 位・女子 50 位）を週ごとに残す
-- 設計: docs/plans/2026-12-01_e-class-qualification.md
create table if not exists public.road_to_line_weekly (
  week date not null,                 -- その週の月曜日（JST）
  season integer not null,            -- 例: 2027（Road to 2027）
  line_key text not null check (line_key in ('ME', 'WE')),
  line_rank integer not null,         -- 70 / 50
  line_points numeric,                -- 線の点（JOY 換算の順位で line_rank 位の選手の合計）
  entries integer not null,           -- 期間内に点のある選手の数
  joy_generated_at timestamptz,       -- JOY から取り込んだ時刻
  updated_at timestamptz not null default now(),
  primary key (week, season, line_key)
);

alter table public.road_to_line_weekly enable row level security;

drop policy if exists "road_to_line_weekly public read" on public.road_to_line_weekly;
create policy "road_to_line_weekly public read" on public.road_to_line_weekly
  for select using (true);
