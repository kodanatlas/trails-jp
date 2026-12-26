"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import Link from "@/components/AppLink";
import { MapPin, ChevronLeft, ChevronRight, ChevronDown, ExternalLink, Search, Bell, BarChart3, ListChecks, Users, Loader2, Route } from "lucide-react";
import type { JOEEvent } from "@/lib/scraper/events";
import type { EntryListResult } from "@/lib/scraper/entries";
import { FullText } from "@/components/FullText";
import { fetchEntryList } from "./fetch-entry-list";

/** ページから渡すイベントのスリム型。RSC ペイロード削減のため UI が参照するフィールドに限定する。 */
export type EventListItem = Pick<
  JOEEvent,
  | "joe_event_id"
  | "name"
  | "date"
  | "end_date"
  | "prefecture"
  | "entry_status"
  | "tags"
  | "joe_url"
  | "recently_updated"
  | "update_label"
  | "lapcenter_event_id"
  | "lapcenter_url"
>;

/**
 * 増分レンダリング: 一度にマウントするカード数。全件（2,000件超）を一括マウントすると
 * React コミット＋レイアウトでタブが数十秒フリーズするため、先頭 N 件＋スクロールで追加ロードする。
 * INITIAL_VISIBLE はデフォルトフィルタ（昨日以降・百数十件）が一度に収まる余裕値。
 */
const INITIAL_VISIBLE = 150;
const LOAD_MORE = 150;

/** エントリーリストを表示する対象かどうかの判定（受付中 or 直近 N 日以内の大会） */
const ENTRY_LIST_RECENT_DAYS = 30;

function canShowEntries(e: EventListItem): boolean {
  if (e.entry_status === "open") return true;
  if (!e.date) return false;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - ENTRY_LIST_RECENT_DAYS);
  return e.date >= cutoff.toISOString().slice(0, 10);
}

/** 行の右に並べる操作。スマホは 44px 角（アイコンの下に短い名前）、PC は横並び */
const ACTION_CLASS =
  "flex h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 text-[11px] leading-none transition-colors sm:h-8 sm:flex-row sm:gap-1 sm:px-3 sm:text-xs";

/** 日付順に並んだ一覧を、開始日ごとにまとめる */
function groupByDate(list: EventListItem[]): { date: string; events: EventListItem[] }[] {
  return list.reduce<{ date: string; events: EventListItem[] }[]>((groups, event) => {
    const last = groups[groups.length - 1];
    return last && last.date === event.date
      ? [...groups.slice(0, -1), { date: last.date, events: [...last.events, event] }]
      : [...groups, { date: event.date, events: [event] }];
  }, []);
}

type EntryState = EntryListResult | "loading" | "error" | undefined;

interface EventListProps {
  events: EventListItem[];
}

const ENTRY_STYLES = {
  open: { bg: "bg-positive/15", text: "text-positive", label: "受付中" },
  closed: { bg: "bg-tag", text: "text-muted", label: "締切済" },
  none: { bg: "", text: "", label: "" },
};

/** 日付範囲の選択肢 */
const DATE_RANGE_OPTIONS = [
  { value: "1w", label: "過去1週間以降" },
  { value: "yesterday", label: "昨日以降" },
  { value: "1m", label: "過去1か月以降" },
  { value: "2m", label: "過去2か月以降" },
  { value: "3m", label: "過去3か月以降" },
  { value: "1y", label: "過去1年以降" },
  { value: "all", label: "すべて" },
] as const;

function getDateRangeCutoff(range: string): string {
  if (range === "all") return "";
  const now = new Date();
  switch (range) {
    case "yesterday": now.setDate(now.getDate() - 1); break;
    case "1w": now.setDate(now.getDate() - 7); break;
    case "1m": now.setMonth(now.getMonth() - 1); break;
    case "2m": now.setMonth(now.getMonth() - 2); break;
    case "3m": now.setMonth(now.getMonth() - 3); break;
    case "1y": now.setFullYear(now.getFullYear() - 1); break;
  }
  return now.toISOString().slice(0, 10);
}

export function EventList({ events }: EventListProps) {
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [entryFilter, setEntryFilter] = useState("");
  const [dateRange, setDateRange] = useState("yesterday");
  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // エントリーリスト（所属別グループ）の開閉・キャッシュ
  const [openEntryEvents, setOpenEntryEvents] = useState<Set<number>>(new Set());
  const [entryCache, setEntryCache] = useState<Record<number, EntryState>>({});
  const [openTeams, setOpenTeams] = useState<Set<string>>(new Set());

  // 取得済み・取得中の eventId。state updater の外で判定し、重複取得と結果の上書き競合を防ぐ
  const loadedEntryIds = useRef<Set<number>>(new Set());
  const inflightEntryIds = useRef<Set<number>>(new Set());

  /** 未取得か前回失敗のときだけ取得する。失敗は記憶するが、開き直し・再読み込みで取り直せる。 */
  const loadEntries = useCallback((eventId: number) => {
    if (loadedEntryIds.current.has(eventId) || inflightEntryIds.current.has(eventId)) return;
    inflightEntryIds.current.add(eventId);
    setEntryCache((c) => ({ ...c, [eventId]: "loading" }));
    fetchEntryList(eventId)
      .then((data) => {
        loadedEntryIds.current.add(eventId);
        setEntryCache((c) => ({ ...c, [eventId]: data }));
      })
      .catch(() => setEntryCache((c) => ({ ...c, [eventId]: "error" })))
      .finally(() => inflightEntryIds.current.delete(eventId));
  }, []);

  const toggleEntry = useCallback(
    (eventId: number) => {
      const opening = !openEntryEvents.has(eventId);
      setOpenEntryEvents((prev) => {
        const next = new Set(prev);
        if (next.has(eventId)) next.delete(eventId);
        else next.add(eventId);
        return next;
      });
      if (opening) loadEntries(eventId);
    },
    [openEntryEvents, loadEntries]
  );

  const toggleTeam = useCallback((eventId: number, affiliation: string) => {
    const key = `${eventId}:${affiliation}`;
    setOpenTeams((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const allTags = useMemo(
    // 空のタグは「全てのタグ」（value=""）と同じ値になり、選択表示が空欄になるため除く
    () => [...new Set(events.flatMap((e) => e.tags).filter((t): t is string => typeof t === "string" && t.trim() !== ""))].sort(),
    [events]
  );

  const filtered = useMemo(() => {
    const cutoff = getDateRangeCutoff(dateRange);
    return events
      .filter((e) => {
        if (cutoff && e.date < cutoff) return false;
        if (query) {
          const q = query.toLowerCase();
          if (!e.name.toLowerCase().includes(q) && !e.prefecture.includes(q)) return false;
        }
        if (tagFilter && !e.tags.includes(tagFilter)) return false;
        if (entryFilter && e.entry_status !== entryFilter) return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.joe_event_id - b.joe_event_id);
  }, [events, query, tagFilter, entryFilter, dateRange]);

  // 増分レンダリング: フィルタ変更（= filtered の identity 変化）とビュー切替で表示数をリセット。
  // リセットしないと、全件までロード後にカレンダー→リストで全件を再マウントしてフリーズする
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE);
  }, [filtered, viewMode]);

  // 「さらに表示」ボタンが視界に近づいたら自動で追加ロード
  const loadMoreRef = useRef<HTMLButtonElement | null>(null);
  const hasMore = viewMode === "list" && filtered.length > visibleCount;
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!hasMore || !el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) setVisibleCount((c) => c + LOAD_MORE);
      },
      { rootMargin: "600px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, visibleCount]);

  const calendarDays = useMemo(() => {
    const { year, month } = currentMonth;
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let i = 1; i <= daysInMonth; i++) days.push(i);
    return days;
  }, [currentMonth]);

  const getEventsForDay = (day: number) => {
    const { year, month } = currentMonth;
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return filtered.filter((e) => e.date === dateStr);
  };

  const eventsInMonth = useMemo(() => {
    const { year, month } = currentMonth;
    const monthStr = `${year}-${String(month + 1).padStart(2, "0")}`;
    return filtered.filter((e) => e.date.startsWith(monthStr));
  }, [filtered, currentMonth]);

  const formatDate = (d: string) => {
    const dt = new Date(d);
    const m = dt.getMonth() + 1;
    const day = dt.getDate();
    const dow = ["日", "月", "火", "水", "木", "金", "土"][dt.getDay()];
    return `${m}/${day}(${dow})`;
  };

  /** 見出しの日付。今年でない年は年も出す */
  const formatGroupDate = (d: string) => {
    const year = new Date(d).getFullYear();
    return year === new Date().getFullYear() ? formatDate(d) : `${year}年 ${formatDate(d)}`;
  };

  return (
    <div>
      {/* Controls */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              placeholder="大会名・地域..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-3 text-sm outline-none focus:border-primary"
            />
          </div>
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary sm:w-auto"
          >
            <option value="">全てのタグ</option>
            {allTags.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            value={entryFilter}
            onChange={(e) => setEntryFilter(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary sm:w-auto"
          >
            <option value="">全ての状態</option>
            <option value="open">受付中</option>
            <option value="closed">締切済</option>
          </select>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary sm:w-auto"
          >
            {DATE_RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div className="grid w-full grid-cols-2 gap-px overflow-hidden rounded-lg border border-border sm:flex sm:w-fit">
          <button
            onClick={() => setViewMode("list")}
            className={`px-3 py-2 text-xs font-medium transition-colors sm:py-1.5 ${viewMode === "list" ? "bg-primary text-background" : "bg-card text-muted hover:text-foreground"}`}
          >
            リスト
          </button>
          <button
            onClick={() => setViewMode("calendar")}
            className={`px-3 py-2 text-xs font-medium transition-colors sm:py-1.5 ${viewMode === "calendar" ? "bg-primary text-background" : "bg-card text-muted hover:text-foreground"}`}
          >
            カレンダー
          </button>
        </div>
      </div>

      <p className="mb-3 text-xs text-muted">{filtered.length} 件のイベント</p>

      {viewMode === "list" ? (
        <div className="space-y-3">
          {groupByDate(filtered.slice(0, visibleCount)).map((group) => (
            <section key={group.date}>
              <h2 className="mb-1 text-xs font-bold text-foreground">{formatGroupDate(group.date)}</h2>
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {group.events.map((event) => {
                  const entry = ENTRY_STYLES[event.entry_status];
                  const hasEntries = canShowEntries(event);
                  const entriesOpen = openEntryEvents.has(event.joe_event_id);
                  const entryState = entryCache[event.joe_event_id];
                  const total = entryState && entryState !== "loading" && entryState !== "error" ? entryState.total : null;
                  return (
                    <div key={event.joe_event_id}>
                      <div className="flex items-center gap-2 px-3 py-2 transition-colors hover:bg-card-hover sm:px-4">
                        <div className="min-w-0 flex-1">
                          <h3 className="break-words text-sm font-semibold leading-snug">{event.name}</h3>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                            {event.recently_updated && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-warning/15 px-1.5 py-0.5 font-medium text-warning">
                                <Bell className="h-2.5 w-2.5" />
                                {event.update_label || "更新"}
                              </span>
                            )}
                            {entry.label && (
                              <span className={`rounded px-1.5 py-0.5 font-medium ${entry.bg} ${entry.text}`}>{entry.label}</span>
                            )}
                            {event.tags.map((tag) => (
                              <span key={tag} className="rounded bg-tag px-1.5 py-0.5">{tag}</span>
                            ))}
                            {event.end_date && <span>〜 {formatDate(event.end_date)}</span>}
                            {event.prefecture && (
                              <span className="flex items-center gap-0.5">
                                <MapPin className="h-3 w-3 flex-shrink-0" />
                                {event.prefecture}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex max-w-[9rem] flex-shrink-0 flex-wrap justify-end gap-1 sm:max-w-none">
                          {hasEntries && (
                            <button
                              type="button"
                              onClick={() => toggleEntry(event.joe_event_id)}
                              aria-expanded={entriesOpen}
                              aria-label={`${event.name} のエントリーリスト${total === null ? "" : ` ${total}人`}`}
                              className={`${ACTION_CLASS} border-border ${entriesOpen ? "bg-card-hover text-foreground" : "text-muted"} hover:text-foreground`}
                            >
                              <ListChecks className="h-3.5 w-3.5" />
                              <span className="sm:hidden">{total === null ? "エントリー" : `${total}人`}</span>
                              <span className="hidden sm:inline">
                                エントリーリスト{total !== null && ` ${total}人`}
                              </span>
                              <ChevronDown className={`hidden h-3.5 w-3.5 transition-transform sm:block ${entriesOpen ? "rotate-180" : ""}`} />
                            </button>
                          )}
                          <a
                            href={event.joe_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`${ACTION_CLASS} border-border text-muted hover:border-primary/30 hover:text-primary`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            JOY
                          </a>
                          {event.lapcenter_url && (
                            <a
                              href={event.lapcenter_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`${ACTION_CLASS} border-border text-muted hover:border-accent/30 hover:text-accent`}
                            >
                              <BarChart3 className="h-3.5 w-3.5" />
                              <span className="sm:hidden">Lap</span>
                              <span className="hidden sm:inline">Lap Center</span>
                            </a>
                          )}
                          {event.lapcenter_event_id != null && (
                            <Link
                              href={`/results/${event.lapcenter_event_id}`}
                              className={`${ACTION_CLASS} border-primary/40 bg-primary/10 font-medium text-primary hover:bg-primary/20`}
                            >
                              <Route className="h-3.5 w-3.5" />
                              <span className="sm:hidden">分析</span>
                              <span className="hidden sm:inline">結果分析</span>
                            </Link>
                          )}
                        </div>
                      </div>
                      {hasEntries && entriesOpen && (
                        <EventEntries
                          eventId={event.joe_event_id}
                          state={entryState}
                          openTeams={openTeams}
                          onRetry={loadEntries}
                          onToggleTeam={toggleTeam}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {hasMore && (
            <button
              ref={loadMoreRef}
              onClick={() => setVisibleCount((c) => c + LOAD_MORE)}
              className="w-full rounded-lg border border-border bg-card py-3 text-sm text-muted transition-colors hover:border-primary/30 hover:text-foreground"
            >
              さらに表示（残り {filtered.length - visibleCount} 件）
            </button>
          )}
          {filtered.length === 0 && (
            <div className="rounded-lg border border-border bg-card py-16 text-center text-sm text-muted">
              条件に合うイベントがありません
            </div>
          )}
        </div>
      ) : (
        <div>
          <div className="mb-4 flex items-center justify-center gap-4">
            <button
              onClick={() => setCurrentMonth((p) => { const d = new Date(p.year, p.month - 1); return { year: d.getFullYear(), month: d.getMonth() }; })}
              className="rounded p-1 text-muted hover:bg-card hover:text-foreground"
            ><ChevronLeft className="h-5 w-5" /></button>
            <h2 className="text-base font-semibold">{currentMonth.year}年 {currentMonth.month + 1}月</h2>
            <button
              onClick={() => setCurrentMonth((p) => { const d = new Date(p.year, p.month + 1); return { year: d.getFullYear(), month: d.getMonth() }; })}
              className="rounded p-1 text-muted hover:bg-card hover:text-foreground"
            ><ChevronRight className="h-5 w-5" /></button>
          </div>

          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border">
            {["日", "月", "火", "水", "木", "金", "土"].map((d) => (
              <div key={d} className="bg-card p-2 text-center text-xs font-medium text-muted">{d}</div>
            ))}
            {calendarDays.map((day, i) => {
              const dayEvents = day ? getEventsForDay(day) : [];
              return (
                <div key={i} className={`min-h-[72px] p-1 ${day ? "bg-surface" : "bg-background"}`}>
                  {day && (
                    <>
                      <span className="text-[11px] text-muted">{day}</span>
                      {dayEvents.map((e) => (
                        <a
                          key={e.joe_event_id}
                          href={e.joe_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`mt-0.5 flex items-center gap-0.5 truncate rounded px-1 py-0.5 text-[11px] font-medium text-foreground hover:bg-primary/25 ${
                            e.recently_updated ? "bg-warning/20" : "bg-primary/15"
                          }`}
                        >
                          {e.recently_updated && <Bell className="h-2 w-2 flex-shrink-0 text-warning" />}
                          <FullText className="truncate">{e.name}</FullText>
                        </a>
                      ))}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {eventsInMonth.length > 0 && (
            <div className="mt-6 space-y-1.5">
              <h3 className="mb-2 text-xs font-semibold text-muted">今月のイベント</h3>
              {eventsInMonth.map((e) => (
                <a key={e.joe_event_id} href={e.joe_url} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-2 rounded-lg border border-border bg-card p-2.5 text-sm transition-all hover:border-primary/30 hover:bg-card-hover">
                  <span className="font-medium text-primary">{formatDate(e.date)}</span>
                  <span className="text-border-strong">|</span>
                  {e.recently_updated && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-warning">
                      <Bell className="h-2.5 w-2.5" />
                      {e.update_label || "更新"}
                    </span>
                  )}
                  <FullText className="flex-1 truncate">{e.name}</FullText>
                  <span className="text-xs text-muted">{e.prefecture}</span>
                  <ExternalLink className="h-3 w-3 flex-shrink-0 text-muted" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface EventEntriesProps {
  eventId: number;
  state: EntryState;
  openTeams: Set<string>;
  onRetry: (eventId: number) => void;
  onToggleTeam: (eventId: number, affiliation: string) => void;
}

/** イベントの行の下に出すエントリーリスト（所属一覧 → エントリー者の2段アコーディオン） */
function EventEntries({ eventId, state, openTeams, onRetry, onToggleTeam }: EventEntriesProps) {
  const loaded = state && state !== "loading" && state !== "error" ? state : null;

  return (
        <div className="border-t border-border px-4 py-1 pb-3">
          {state === "loading" && (
            <p className="flex items-center gap-1.5 py-3 text-xs text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              読み込み中...
            </p>
          )}
          {state === "error" && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-xs text-negative">
              エントリーリストを取得できませんでした
              <button
                onClick={() => onRetry(eventId)}
                className="rounded-md border border-border px-2 py-1 font-medium text-foreground transition-colors hover:bg-card-hover"
              >
                再読み込み
              </button>
            </p>
          )}
          {loaded && loaded.teams.length === 0 && (
            <p className="py-3 text-xs text-muted">エントリーはまだありません</p>
          )}
          {loaded && loaded.teams.length > 0 && (
            <div className="space-y-1">
              {loaded.teams.map((team) => {
                const teamKey = `${eventId}:${team.affiliation}`;
                const teamOpen = openTeams.has(teamKey);
                return (
                  <div key={teamKey} className="overflow-hidden rounded-md border border-border/60 bg-surface">
                    <button
                      onClick={() => onToggleTeam(eventId, team.affiliation)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-card-hover"
                      aria-expanded={teamOpen}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <ChevronRight className={`h-3 w-3 flex-shrink-0 text-muted transition-transform ${teamOpen ? "rotate-90" : ""}`} />
                        <Users className="h-3 w-3 flex-shrink-0 text-muted" />
                        <FullText className="truncate font-medium">{team.affiliation}</FullText>
                      </span>
                      <span className="flex-shrink-0 rounded bg-tag px-1.5 py-0.5 text-[11px] text-muted">
                        {team.count}人
                      </span>
                    </button>
                    {teamOpen && (
                      <ul className="border-t border-border/60 px-3 py-1">
                        {team.entries.map((entry, i) => (
                          <li key={i} className="flex items-center gap-2 py-1 text-xs">
                            <span className="w-16 flex-shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-center text-[11px] font-medium text-primary">
                              {entry.className || "-"}
                            </span>
                            <span className="flex-shrink-0">{entry.name}</span>
                            {entry.affiliation && (
                              <FullText className="min-w-0 truncate text-[11px] text-muted">{entry.affiliation}</FullText>
                            )}
                            {entry.members && (
                              <FullText className="flex-shrink-0 truncate text-[11px] text-muted">（{entry.members}）</FullText>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
  );
}
