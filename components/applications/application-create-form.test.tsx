// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApplicationCreateForm } from "@/components/applications/application-create-form";
import { toast } from "sonner";
import {
  ApiError,
  analyzeApplicationFit,
  createApplication,
  extractApplicationFromPosting,
  generateCoverLetter,
  getAiAccessStatus,
  getAiUsageStatus,
  getCvs,
  requestMoreAiUsage,
} from "@/lib/api";
import type { ApplicationDTO, AiUsageStatusResponse } from "@/lib/api-types";
import type { ApplicationExtractionResponse } from "@/lib/application-extraction";
import { Status } from "@/app/generated/prisma/enums";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/api", () => ({
  createApplication: vi.fn(),
  extractApplicationFromPosting: vi.fn(),
  generateCoverLetter: vi.fn(),
  getCvs: vi.fn(),
  getAiAccessStatus: vi.fn(),
  requestAiAccess: vi.fn(),
  getAiUsageStatus: vi.fn(),
  requestMoreAiUsage: vi.fn(),
  analyzeApplicationFit: vi.fn(),
  ApiError: class ApiError extends Error {
    readonly status: number;
    readonly details?: unknown;
    constructor(status: number, message: string, details?: unknown) {
      super(message);
      this.status = status;
      this.details = details;
    }
  },
}));

const createApplicationMock = vi.mocked(createApplication);
const extractApplicationFromPostingMock = vi.mocked(extractApplicationFromPosting);
const getAiAccessStatusMock = vi.mocked(getAiAccessStatus);
const getAiUsageStatusMock = vi.mocked(getAiUsageStatus);
const requestMoreAiUsageMock = vi.mocked(requestMoreAiUsage);
const generateCoverLetterMock = vi.mocked(generateCoverLetter);
const getCvsMock = vi.mocked(getCvs);
const analyzeApplicationFitMock = vi.mocked(analyzeApplicationFit);

function fakeUsageStatus(overrides: Partial<AiUsageStatusResponse> = {}): AiUsageStatusResponse {
  return {
    resetAt: "2026-08-10T00:00:00.000Z",
    vacancy: { used: 0, limit: 10, exhausted: false, pendingRequest: false },
    hr: { used: 0, limit: 10, exhausted: false, pendingRequest: false },
    profile: { used: 0, limit: 50, exhausted: false, pendingRequest: false },
    coverLetter: { used: 0, limit: 20, exhausted: false, pendingRequest: false },
    fitAnalysis: { used: 0, limit: 30, exhausted: false, pendingRequest: false },
    formAnswers: { used: 0, limit: 20, exhausted: false, pendingRequest: false },
    tokens: { used: 0, limit: 20_000, exhausted: false, pendingRequest: false },
    ...overrides,
  };
}

function fakeApplication(overrides: Partial<ApplicationDTO> = {}): ApplicationDTO {
  return {
    id: "app-1",
    company: "Acme",
    position: "Engineer",
    platform: "DIRECT",
    link: null,
    status: Status.APPLIED,
    hasTestTask: false,
    testTaskDone: false,
    salaryExpectation: null,
    notes: null,
    jobPostingText: null,
    sourceUrls: [],
    coverLetterText: null,
    hrCallTranscript: null,
    appliedAt: "2026-07-10T00:00:00.000Z",
    lastActivityAt: "2026-07-10T00:00:00.000Z",
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z",
    effectiveStatus: Status.APPLIED,
    isAutoIgnored: false,
    statusChanges: [],
    hrInterviewQuestions: null,
    hrQuestionsGeneratedAt: null,
    ...overrides,
  };
}

function renderForm() {
  const queryClient = new QueryClient();
  const onCreated = vi.fn();
  const onCancel = vi.fn();
  const onDirtyChange = vi.fn();
  const onPendingChange = vi.fn();

  render(
    <QueryClientProvider client={queryClient}>
      <ApplicationCreateForm
        onCreated={onCreated}
        onCancel={onCancel}
        onDirtyChange={onDirtyChange}
        onPendingChange={onPendingChange}
      />
    </QueryClientProvider>,
  );

  return { onCreated, onCancel, onDirtyChange, onPendingChange };
}

async function fillRequiredFields(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Company"), "Acme");
  await user.type(screen.getByLabelText("Position"), "Engineer");
}

function fakeExtractionResponse(
  overrides: Partial<ApplicationExtractionResponse["result"]> = {},
): ApplicationExtractionResponse {
  return {
    result: {
      company: null,
      position: null,
      platform: null,
      link: null,
      salaryExpectation: null,
      notes: null,
      ...overrides,
    },
    sourceUrls: [],
    meta: { provider: "mock" },
  };
}

beforeEach(() => {
  createApplicationMock.mockReset();
  extractApplicationFromPostingMock.mockReset();
  getAiAccessStatusMock.mockReset();
  getAiAccessStatusMock.mockResolvedValue({ status: "APPROVED" });
  getAiUsageStatusMock.mockReset();
  getAiUsageStatusMock.mockResolvedValue(fakeUsageStatus());
  requestMoreAiUsageMock.mockReset();
  analyzeApplicationFitMock.mockReset();
  analyzeApplicationFitMock.mockResolvedValue({ status: "skipped", reason: "NO_CV_TEXT" });
  generateCoverLetterMock.mockReset();
  getCvsMock.mockReset();
  getCvsMock.mockResolvedValue([
    {
      id: "cv_1",
      label: "React Native",
      language: "en",
      isPrimary: true,
      fileName: "rn.pdf",
      fileSize: 1024,
      hasText: true,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    },
  ]);
});

afterEach(() => {
  cleanup();
});

describe("ApplicationCreateForm", () => {
  it("submits the existing payload shape plus null source texts when the AI panel was never used", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockResolvedValue(fakeApplication());
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    const payload = createApplicationMock.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(
      [
        "appliedAt",
        "company",
        "coverLetterText",
        "hasTestTask",
        "jobPostingText",
        "link",
        "notes",
        "platform",
        "position",
        "salaryExpectation",
      ].sort(),
    );
    expect(payload.company).toBe("Acme");
    expect(payload.position).toBe("Engineer");
    expect(payload.link).toBeUndefined();
    expect(payload.notes).toBeUndefined();
    expect(payload.jobPostingText).toBeNull();
    expect(payload.coverLetterText).toBeNull();
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  });

  it("resets and closes the form after a successful submission", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockResolvedValue(fakeApplication());
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText("Company")).toHaveValue(""));
  });

  it("keeps entered values when submission fails", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockRejectedValue(new Error("network error"));
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Company")).toHaveValue("Acme");
    expect(screen.getByLabelText("Position")).toHaveValue("Engineer");
  });

  it("keeps pasted source text in the form when the create request fails", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockRejectedValue(new Error("network error"));
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.type(screen.getByLabelText("Cover letter (optional)"), "cover letter text");
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Job posting")).toHaveValue("posting text");
    expect(screen.getByLabelText("Cover letter (optional)")).toHaveValue("cover letter text");
  });

  it("cancel does not submit and closes immediately when the form is untouched", async () => {
    const user = userEvent.setup();
    const { onCancel } = renderForm();

    await user.click(screen.getByRole("button", { name: /cancel/i }));

    expect(createApplicationMock).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("cancel on a dirty form asks for confirmation before discarding", async () => {
    const user = userEvent.setup();
    const { onCancel } = renderForm();

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    expect(createApplicationMock).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByText("Discard unsaved changes?")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /discard changes/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("places the Cancel and Save actions after Notes in normal document flow, with no duplicates", () => {
    renderForm();

    const notes = screen.getByLabelText("Notes");
    const cancelButton = screen.getByRole("button", { name: /^cancel$/i });
    const saveButton = screen.getByRole("button", { name: /add application/i });

    expect(screen.getAllByRole("button", { name: /^cancel$/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /add application/i })).toHaveLength(1);

    const position = notes.compareDocumentPosition(cancelButton);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notes.compareDocumentPosition(saveButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("pressing Enter in Notes inserts a newline instead of submitting", async () => {
    const user = userEvent.setup();
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    const notes = screen.getByLabelText("Notes");
    await user.click(notes);
    await user.keyboard("first line{Enter}second line");

    expect(createApplicationMock).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
    expect(notes).toHaveValue("first line\nsecond line");
  });
});

describe("ApplicationCreateForm AI-assisted extraction", () => {
  it("Analyze does not submit the application", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(fakeExtractionResponse());
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "Some posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(extractApplicationFromPostingMock).toHaveBeenCalledTimes(1));
    expect(createApplicationMock).not.toHaveBeenCalled();
  });

  it("fills empty allowed fields from a non-null extraction and leaves null fields untouched", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(
      fakeExtractionResponse({ company: "Acme", position: "Engineer", notes: "Summary" }),
    );
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text with mock partial marker");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(screen.getByLabelText("Company")).toHaveValue("Acme"));
    expect(screen.getByLabelText("Position")).toHaveValue("Engineer");
    expect(screen.getByLabelText("Notes")).toHaveValue("Summary");
    expect(screen.getByLabelText("Salary expectation")).toHaveValue("");
    expect(screen.getByLabelText("Vacancy link")).toHaveValue("");
  });

  it("does not overwrite a field the user already edited manually", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(fakeExtractionResponse({ company: "Other Co" }));
    renderForm();

    await user.type(screen.getByLabelText("Company"), "My Own Co");
    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(extractApplicationFromPostingMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Company")).toHaveValue("My Own Co");
  });

  it("leaves the applied date and test-task checkbox unchanged after extraction", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(
      fakeExtractionResponse({ company: "Acme", position: "Engineer" }),
    );
    renderForm();

    const appliedAtInput = screen.getByLabelText("Applied on") as HTMLInputElement;
    const appliedAtValueBefore = appliedAtInput.value;
    const testTaskCheckbox = screen.getByRole("checkbox", { name: /this application includes a test task/i });
    expect(testTaskCheckbox).not.toBeChecked();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(screen.getByLabelText("Company")).toHaveValue("Acme"));
    expect(appliedAtInput.value).toBe(appliedAtValueBefore);
    expect(testTaskCheckbox).not.toBeChecked();
  });

  it("does not create an application automatically after extraction", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(
      fakeExtractionResponse({ company: "Acme", position: "Engineer" }),
    );
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(screen.getByLabelText("Company")).toHaveValue("Acme"));
    expect(createApplicationMock).not.toHaveBeenCalled();
  });

  it("includes the pasted source text in the create payload exactly once, only on Save", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(
      fakeExtractionResponse({ company: "Acme", position: "Engineer" }),
    );
    createApplicationMock.mockResolvedValue(fakeApplication());
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));
    await waitFor(() => expect(screen.getByLabelText("Company")).toHaveValue("Acme"));
    expect(createApplicationMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    const payload = createApplicationMock.mock.calls[0][0];
    expect(Object.keys(payload).filter((key) => key === "jobPostingText")).toHaveLength(1);
    expect(payload.jobPostingText).toBe("posting text");
    expect(payload.coverLetterText).toBeNull();
  });

  it("includes both source texts, trimmed, when both are pasted", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockResolvedValue(fakeApplication());
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Job posting"), "  posting text  ");
    await user.type(screen.getByLabelText("Cover letter (optional)"), "  cover letter text  ");
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    const payload = createApplicationMock.mock.calls[0][0];
    expect(payload.jobPostingText).toBe("posting text");
    expect(payload.coverLetterText).toBe("cover letter text");
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  });

  it("normalizes a whitespace-only cover letter to null", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockResolvedValue(fakeApplication());
    renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Cover letter (optional)"), "   ");
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    const payload = createApplicationMock.mock.calls[0][0];
    expect(payload.coverLetterText).toBeNull();
  });

  it("preserves source text and form values when extraction fails", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockRejectedValue(new Error("network error"));
    renderForm();

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(extractApplicationFromPostingMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Job posting")).toHaveValue("posting text");
    expect(screen.getByLabelText("Company")).toHaveValue("Acme");
    expect(createApplicationMock).not.toHaveBeenCalled();
  });

  it("blocks duplicate Analyze clicks while a request is pending", async () => {
    const user = userEvent.setup();
    let resolveExtraction: (value: ApplicationExtractionResponse) => void = () => {};
    extractApplicationFromPostingMock.mockReturnValue(
      new Promise((resolve) => {
        resolveExtraction = resolve;
      }),
    );
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    const analyzeButton = screen.getByRole("button", { name: /analyze posting/i });
    await user.click(analyzeButton);
    await user.click(analyzeButton);
    await user.click(analyzeButton);

    expect(extractApplicationFromPostingMock).toHaveBeenCalledTimes(1);
    resolveExtraction(fakeExtractionResponse());
  });

  it("clears pasted source text after a successful application create", async () => {
    const user = userEvent.setup();
    extractApplicationFromPostingMock.mockResolvedValue(fakeExtractionResponse());
    createApplicationMock.mockResolvedValue(fakeApplication());
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));
    await waitFor(() => expect(extractApplicationFromPostingMock).toHaveBeenCalledTimes(1));

    await fillRequiredFields(user);
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(createApplicationMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText("Job posting")).toHaveValue(""));
  });

  it("Cancel with pasted source text asks for confirmation before discarding", async () => {
    const user = userEvent.setup();
    const { onCancel } = renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByText("Discard unsaved changes?")).toBeInTheDocument();
  });
});

describe("ApplicationCreateForm AI access gating", () => {
  it("shows a locked notice with a Request AI access action for NOT_REQUESTED and blocks Analyze", async () => {
    getAiAccessStatusMock.mockResolvedValue({ status: "NOT_REQUESTED" });
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");

    await waitFor(() => expect(screen.getByText("AI features are locked")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Request AI access" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /analyze posting/i })).not.toBeInTheDocument();
    expect(extractApplicationFromPostingMock).not.toHaveBeenCalled();
  });

  it("shows a pending notice for PENDING and blocks Analyze", async () => {
    getAiAccessStatusMock.mockResolvedValue({ status: "PENDING" });
    renderForm();

    await waitFor(() => expect(screen.getByText("AI access request pending")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /analyze posting/i })).not.toBeInTheDocument();
  });

  it("shows a suspended notice for SUSPENDED and blocks Analyze", async () => {
    getAiAccessStatusMock.mockResolvedValue({ status: "SUSPENDED" });
    renderForm();

    await waitFor(() => expect(screen.getByText("AI access is suspended")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /analyze posting/i })).not.toBeInTheDocument();
  });

  it("hides the entire panel for REJECTED", async () => {
    getAiAccessStatusMock.mockResolvedValue({ status: "REJECTED" });
    renderForm();

    await waitFor(() => expect(screen.queryByText("Fill from job posting")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /analyze posting/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toBeInTheDocument();
  });
});

describe("ApplicationCreateForm AI quota gating", () => {
  it("shows the vacancy quota notice with usage/limit/reset and blocks Analyze when the vacancy limit is exhausted", async () => {
    getAiUsageStatusMock.mockResolvedValue(
      fakeUsageStatus({ vacancy: { used: 10, limit: 10, exhausted: true, pendingRequest: false } }),
    );
    renderForm();

    await waitFor(() => expect(screen.getByText("Daily vacancy analysis limit reached")).toBeInTheDocument());
    expect(screen.getByText(/Used 10 \/ 10 today/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /analyze posting/i })).not.toBeInTheDocument();
    expect(extractApplicationFromPostingMock).not.toHaveBeenCalled();
  });

  it("shows the token quota notice when only the shared token budget is exhausted", async () => {
    getAiUsageStatusMock.mockResolvedValue(
      fakeUsageStatus({ tokens: { used: 20_000, limit: 20_000, exhausted: true, pendingRequest: false } }),
    );
    renderForm();

    await waitFor(() => expect(screen.getByText("Daily AI token limit reached")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /analyze posting/i })).not.toBeInTheDocument();
  });

  it("does not block Analyze when only the (unrelated) HR limit is exhausted", async () => {
    getAiUsageStatusMock.mockResolvedValue(
      fakeUsageStatus({ hr: { used: 10, limit: 10, exhausted: true, pendingRequest: false } }),
    );
    renderForm();

    await waitFor(() => expect(getAiUsageStatusMock).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /analyze posting/i })).toBeInTheDocument();
    expect(screen.queryByText(/limit reached/i)).not.toBeInTheDocument();
  });

  it("requests more usage and shows the pending state, preventing a duplicate submission", async () => {
    getAiUsageStatusMock.mockResolvedValue(
      fakeUsageStatus({ vacancy: { used: 10, limit: 10, exhausted: true, pendingRequest: false } }),
    );
    requestMoreAiUsageMock.mockResolvedValue({ status: "PENDING" });
    const user = userEvent.setup();
    renderForm();

    const requestButton = await screen.findByRole("button", { name: "Request more usage" });
    await user.click(requestButton);

    await waitFor(() => expect(requestMoreAiUsageMock).toHaveBeenCalledWith("VACANCY_LIMIT"));
    await waitFor(() =>
      expect(screen.getByText("More usage requested — awaiting admin approval.")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Request more usage" })).not.toBeInTheDocument();
  });

  it("shows the specific exhausted reason instead of a generic error when Analyze is rejected for quota", async () => {
    extractApplicationFromPostingMock.mockRejectedValue(
      new ApiError(429, "Daily vacancy generation limit reached.", { code: "VACANCY_LIMIT_REACHED" }),
    );
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /analyze posting/i }));

    await waitFor(() => expect(screen.getByText("Daily vacancy analysis limit reached")).toBeInTheDocument());
    expect(screen.queryByText("Daily vacancy generation limit reached.")).not.toBeInTheDocument();
    expect(getAiUsageStatusMock).toHaveBeenCalled();
  });
});

describe("ApplicationCreateForm cover letter generation", () => {
  it("keeps the generate button disabled until a job posting is pasted", () => {
    renderForm();

    expect(screen.getByRole("button", { name: "Generate cover letter" })).toBeDisabled();
  });

  it("writes the generated letter into the cover letter field using the typed company and position", async () => {
    generateCoverLetterMock.mockResolvedValue({ status: "ok", letter: "Generated letter text" });
    const user = userEvent.setup();
    renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Job posting"), "We need an engineer");
    await user.click(screen.getByRole("button", { name: "Generate cover letter" }));
    await user.click(await screen.findByRole("button", { name: "Generate" }));
    await user.click(await screen.findByRole("button", { name: "Use letter" }));

    await waitFor(() => expect(screen.getByLabelText("Cover letter (optional)")).toHaveValue("Generated letter text"));
    expect(generateCoverLetterMock).toHaveBeenCalledWith({
      vacancyText: "We need an engineer",
      company: "Acme",
      position: "Engineer",
      cvId: "cv_1",
    });
  });
});

describe("ApplicationCreateForm fit analysis auto run", () => {
  it("analyzes the fit of a created application that has a job posting", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockResolvedValue(fakeApplication({ id: "app-42", jobPostingText: "posting text" }));
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(analyzeApplicationFitMock).toHaveBeenCalledTimes(1));
    expect(analyzeApplicationFitMock.mock.calls[0][0]).toBe("app-42");
  });

  it("does not analyze an application created without a job posting", async () => {
    const user = userEvent.setup();
    createApplicationMock.mockResolvedValue(fakeApplication({ jobPostingText: null }));
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(analyzeApplicationFitMock).not.toHaveBeenCalled();
  });

  it("keeps the creation flow untouched when the analysis fails", async () => {
    const user = userEvent.setup();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    analyzeApplicationFitMock.mockRejectedValue(new ApiError(500, "boom"));
    createApplicationMock.mockResolvedValue(fakeApplication({ jobPostingText: "posting text" }));
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(analyzeApplicationFitMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Company")).toHaveValue(""));
  });

  it("ignores a skipped analysis silently", async () => {
    const user = userEvent.setup();
    vi.mocked(toast.error).mockClear();
    analyzeApplicationFitMock.mockResolvedValue({ status: "skipped", reason: "AI_ACCESS_REQUIRED" });
    createApplicationMock.mockResolvedValue(fakeApplication({ jobPostingText: "posting text" }));
    const { onCreated } = renderForm();

    await fillRequiredFields(user);
    await user.type(screen.getByLabelText("Job posting"), "posting text");
    await user.click(screen.getByRole("button", { name: /add application/i }));

    await waitFor(() => expect(analyzeApplicationFitMock).toHaveBeenCalledTimes(1));
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
