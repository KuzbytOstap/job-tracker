import { describe, expect, it } from "vitest";
import { cvLabelSuggestions } from "@/lib/profile/cv-label-suggestions";
import { CV_LABEL_SUGGESTIONS } from "@/lib/profile/profile-options";

describe("cvLabelSuggestions", () => {
  it("puts the most tracked positions first and then the common directions", () => {
    const result = cvLabelSuggestions(["Mobile Developer", "React Native Developer", " mobile developer ", ""]);

    expect(result.slice(0, 2)).toEqual(["Mobile Developer", "React Native Developer"]);
    expect(result.slice(2)).toEqual([...CV_LABEL_SUGGESTIONS]);
  });

  it("does not repeat a common direction that is already a tracked position", () => {
    const result = cvLabelSuggestions(["react native"]);

    expect(result.filter((label) => label.toLowerCase() === "react native")).toEqual(["react native"]);
  });

  it("keeps at most eight tracked positions", () => {
    const positions = Array.from({ length: 12 }, (_, index) => `Role ${index}`);

    expect(cvLabelSuggestions(positions).filter((label) => label.startsWith("Role"))).toHaveLength(8);
  });
});
