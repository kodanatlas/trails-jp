import type { RoadToSprintData } from "./road-to-sprint";

// /data/road-to-sprint.json（ビルドで JOY から取り込んだ RoadTo全日本スプリントの表）を 1 回だけ読む。
// ランキングのページと選手ページのカードで共用する。読めなければ null。

let cache: Promise<RoadToSprintData | null> | null = null;

export function loadRoadToSprint(): Promise<RoadToSprintData | null> {
  if (!cache) {
    cache = fetch("/data/road-to-sprint.json")
      .then((r) => (r.ok ? (r.json() as Promise<RoadToSprintData>) : null))
      .catch(() => null);
  }
  return cache;
}
