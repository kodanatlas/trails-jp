import { describe, expect, it } from "vitest";
import { sprintKeyFor } from "../road-to-sprint";

describe("sprintKeyFor", () => {
  it("エリートスプリントの総合・女子だけ対象", () => {
    expect(sprintKeyFor("elite_sprint", "S_Open")).toBe("SO");
    expect(sprintKeyFor("elite_sprint", "S_W")).toBe("SW");
    expect(sprintKeyFor("elite_forest", "M21E")).toBeNull();
    expect(sprintKeyFor("age_sprint", "S_無差別")).toBeNull();
  });
});
