// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApplicationEditForm } from "@/components/applications/application-edit-form";
import { generateCoverLetter, getAiAccessStatus, getAiUsageStatus, getCvs, updateApplication } from "@/lib/api";
import type { ApplicationDTO } from "@/lib/api-types";
import { Status } from "@/app/generated/prisma/enums";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/api", () => ({
  updateApplication: vi.fn(),
  generateCoverLetter: vi.fn(),
  getAiAccessStatus: vi.fn(),
  getAiUsageStatus: vi.fn(),
  getCvs: vi.fn(),
  ApiError: class ApiError extends Error {},
}));

const updateApplicationMock = vi.mocked(updateApplication);
const generateCoverLetterMock = vi.mocked(generateCoverLetter);
const getAiAccessStatusMock = vi.mocked(getAiAccessStatus);
const getAiUsageStatusMock = vi.mocked(getAiUsageStatus);
const getCvsMock = vi.mocked(getCvs);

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

function renderForm(application: ApplicationDTO) {
  const queryClient = new QueryClient();
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  const onDirtyChange = vi.fn();
  const onPendingChange = vi.fn();

  render(
    <QueryClientProvider client={queryClient}>
      <ApplicationEditForm
        application={application}
        onSaved={onSaved}
        onCancel={onCancel}
        onDirtyChange={onDirtyChange}
        onPendingChange={onPendingChange}
      />
    </QueryClientProvider>,
  );

  return { onSaved, onCancel, onDirtyChange, onPendingChange };
}

beforeEach(() => {
  updateApplicationMock.mockReset();
  generateCoverLetterMock.mockReset();
  getAiAccessStatusMock.mockReset();
  getAiAccessStatusMock.mockResolvedValue({ status: "APPROVED" });
  getAiUsageStatusMock.mockReset();
  getAiUsageStatusMock.mockResolvedValue({
    resetAt: "2026-11-04T00:00:00.000Z",
    vacancy: { used: 0, limit: 10, exhausted: false, pendingRequest: false },
    hr: { used: 0, limit: 10, exhausted: false, pendingRequest: false },
    profile: { used: 0, limit: 50, exhausted: false, pendingRequest: false },
    coverLetter: { used: 0, limit: 20, exhausted: false, pendingRequest: false },
    fitAnalysis: { used: 0, limit: 30, exhausted: false, pendingRequest: false },
    formAnswers: { used: 0, limit: 20, exhausted: false, pendingRequest: false },
    tokens: { used: 0, limit: 20_000, exhausted: false, pendingRequest: false },
  });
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

describe("ApplicationEditForm — cover letter generation", () => {
  it("puts the generated letter into the cover letter field using the live form values", async () => {
    generateCoverLetterMock.mockResolvedValue({ status: "ok", letter: "Generated letter text" });
    const user = userEvent.setup();
    renderForm(fakeApplication({ jobPostingText: "We need an engineer" }));

    await user.click(screen.getByRole("button", { name: "Generate cover letter" }));
    await user.click(await screen.findByRole("button", { name: "Generate" }));
    await user.click(await screen.findByRole("button", { name: "Use letter" }));

    await waitFor(() => expect(screen.getByLabelText("Cover letter")).toHaveValue("Generated letter text"));
    expect(generateCoverLetterMock).toHaveBeenCalledWith({
      vacancyText: "We need an engineer",
      company: "Acme",
      position: "Engineer",
      cvId: "cv_1",
    });
  });

  it("keeps the stored letter when the replacement is declined", async () => {
    generateCoverLetterMock.mockResolvedValue({ status: "ok", letter: "Generated letter text" });
    const user = userEvent.setup();
    renderForm(fakeApplication({ jobPostingText: "We need an engineer", coverLetterText: "Stored cover letter" }));

    await user.click(screen.getByRole("button", { name: "Generate cover letter" }));
    await user.click(await screen.findByRole("button", { name: "Generate" }));
    await user.click(await screen.findByRole("button", { name: "Use letter" }));
    await user.click(await screen.findByRole("button", { name: "Keep current" }));

    expect(screen.getByLabelText("Cover letter")).toHaveValue("Stored cover letter");
  });
});

describe("ApplicationEditForm — source materials", () => {
  it("initializes the source-material fields from the stored application", () => {
    const application = fakeApplication({
      jobPostingText: "Stored posting text",
      coverLetterText: "Stored cover letter",
    });
    renderForm(application);

    expect(screen.getByLabelText("Job posting")).toHaveValue("Stored posting text");
    expect(screen.getByLabelText("Cover letter")).toHaveValue("Stored cover letter");
  });

  it("expands the section by default when source text is already stored", () => {
    const application = fakeApplication({ jobPostingText: "Stored posting text" });
    renderForm(application);

    expect(screen.getByLabelText("Job posting")).toHaveValue("Stored posting text");
  });

  it("saves edited source text through the existing update mutation", async () => {
    const user = userEvent.setup();
    const application = fakeApplication({ jobPostingText: "Original posting" });
    updateApplicationMock.mockResolvedValue(fakeApplication({ jobPostingText: "Edited posting" }));
    const { onSaved } = renderForm(application);

    const jobPostingField = screen.getByLabelText("Job posting");
    await user.clear(jobPostingField);
    await user.type(jobPostingField, "Edited posting");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(updateApplicationMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateApplicationMock.mock.calls[0];
    expect(payload.jobPostingText).toBe("Edited posting");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it("clearing a source-text field saves null", async () => {
    const user = userEvent.setup();
    const application = fakeApplication({
      jobPostingText: "Original posting",
      coverLetterText: "Original cover letter",
    });
    updateApplicationMock.mockResolvedValue(fakeApplication({ jobPostingText: null, coverLetterText: null }));
    renderForm(application);

    await user.clear(screen.getByLabelText("Job posting"));
    await user.clear(screen.getByLabelText("Cover letter"));
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(updateApplicationMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateApplicationMock.mock.calls[0];
    expect(payload.jobPostingText).toBeNull();
    expect(payload.coverLetterText).toBeNull();
  });

  it("preserves entered source text when the update request fails", async () => {
    const user = userEvent.setup();
    const application = fakeApplication({ jobPostingText: "Original posting" });
    updateApplicationMock.mockRejectedValue(new Error("network error"));
    renderForm(application);

    const jobPostingField = screen.getByLabelText("Job posting");
    await user.clear(jobPostingField);
    await user.type(jobPostingField, "Edited posting");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(updateApplicationMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Job posting")).toHaveValue("Edited posting");
  });
});

describe("ApplicationEditForm — HR call transcript", () => {
  it("hides the field before the application has reached HR_CALL", () => {
    const application = fakeApplication({ status: Status.APPLIED, statusChanges: [] });
    renderForm(application);

    expect(screen.queryByLabelText("HR call transcript")).not.toBeInTheDocument();
  });

  it("shows the field once the application is at HR_CALL", () => {
    const application = fakeApplication({ status: Status.HR_CALL });
    renderForm(application);

    expect(screen.getByLabelText("HR call transcript")).toBeInTheDocument();
  });

  it("shows the field for later statuses that passed through HR_CALL", () => {
    const application = fakeApplication({
      status: Status.TECH_INTERVIEW,
      statusChanges: [
        {
          id: "sc-1",
          applicationId: "app-1",
          fromStatus: Status.HR_CALL,
          toStatus: Status.TECH_INTERVIEW,
          changedAt: "2026-07-11T00:00:00.000Z",
        },
      ],
    });
    renderForm(application);

    expect(screen.getByLabelText("HR call transcript")).toBeInTheDocument();
  });

  it("shows the field when a transcript is already stored, even before HR_CALL", () => {
    const application = fakeApplication({ status: Status.APPLIED, hrCallTranscript: "Earlier notes" });
    renderForm(application);

    expect(screen.getByLabelText("HR call transcript")).toHaveValue("Earlier notes");
  });

  it("saves edited transcript text through the existing update mutation", async () => {
    const user = userEvent.setup();
    const application = fakeApplication({ status: Status.HR_CALL, hrCallTranscript: "Original notes" });
    updateApplicationMock.mockResolvedValue(fakeApplication({ hrCallTranscript: "Edited notes" }));
    const { onSaved } = renderForm(application);

    const transcriptField = screen.getByLabelText("HR call transcript");
    await user.clear(transcriptField);
    await user.type(transcriptField, "Edited notes");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(updateApplicationMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateApplicationMock.mock.calls[0];
    expect(payload.hrCallTranscript).toBe("Edited notes");
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });
});
