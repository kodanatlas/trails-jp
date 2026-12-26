import { describe, expect, it } from "vitest";
import { liveLcEventId, liveLcUrl, LC_REUPLOADED_TARGET_IDS } from "../lapcenter-reupload";

describe("LapCenter が掲載し直した大会の読み替え", () => {
  it("古い番号は新しい番号へ、ほかはそのまま", () => {
    expect(liveLcEventId(10177)).toBe(10182);
    expect(liveLcEventId(9986)).toBe(9989);
    expect(liveLcEventId(10178)).toBe(10178);
  });

  it("保存済みの URL の event 番号も読み替える", () => {
    const url = "https://mulka2.com/lapcenter/lapcombat2/index.jsp?event=10177&file=1";
    expect(liveLcUrl(url)).toBe("https://mulka2.com/lapcenter/lapcombat2/index.jsp?event=10182&file=1");
    expect(liveLcUrl("https://example.com/?event=1")).toBe("https://example.com/?event=1");
  });

  it("読み替え先は自動突合で別の大会に使わせない", () => {
    expect(LC_REUPLOADED_TARGET_IDS).toEqual([9989, 10182]);
  });
});
