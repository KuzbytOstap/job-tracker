import { describe, expect, it } from "vitest";
import { withVacancyPane } from "./vacancy-pane.js";

const page = {
  title: "Recommended Jobs For You | Glassdoor Job Search",
  pageText: "list of many vacancies ".repeat(100),
};

describe("withVacancyPane", () => {
  it("narrows the page to the opened vacancy and takes its title", () => {
    const merged = withVacancyPane(page, { id: "a1", title: "Java Full Stack Developer", text: "Java pane text" });
    expect(merged.vacancyId).toBe("a1");
    expect(merged.title).toBe("Java Full Stack Developer");
    expect(merged.pageText).toBe("Java pane text");
  });

  it("keeps a page title that already names the vacancy and the page text when the pane is not narrower", () => {
    const own = { title: "Java Full Stack Developer at Robotics", pageText: "short" };
    const merged = withVacancyPane(own, { id: "a1", title: "Java Full Stack Developer", text: "longer pane text" });
    expect(merged.title).toBe("Java Full Stack Developer at Robotics");
    expect(merged.pageText).toBe("short");
  });

  it("leaves the page untouched without a pane", () => {
    expect(withVacancyPane(page, null)).toBe(page);
    expect(withVacancyPane(null, { id: "a1" })).toBeNull();
  });
});
