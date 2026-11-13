"use client";

import { useMemo } from "react";
import { useApplicationsQuery } from "@/hooks/use-applications";
import { cvLabelSuggestions } from "@/lib/profile/cv-label-suggestions";
import { CV_LANGUAGE_SUGGESTIONS } from "@/lib/profile/profile-options";

type CvFieldSuggestionsProps = {
  labelListId: string;
  languageListId: string;
};

export function CvFieldSuggestions({ labelListId, languageListId }: CvFieldSuggestionsProps) {
  const applications = useApplicationsQuery({});
  const labels = useMemo(
    () => cvLabelSuggestions((applications.data?.applications ?? []).map((application) => application.position)),
    [applications.data],
  );

  return (
    <>
      <datalist id={labelListId}>
        {labels.map((label) => (
          <option key={label} value={label} />
        ))}
      </datalist>
      <datalist id={languageListId}>
        {CV_LANGUAGE_SUGGESTIONS.map((language) => (
          <option key={language} value={language} />
        ))}
      </datalist>
    </>
  );
}
