import { describe, expect, it } from "vitest";
import type { CvIdentitySuggestionsDTO, ProfileDTO } from "@/lib/api-types";
import { buildIdentityRows, identityPatch, type IdentityFieldKey } from "@/lib/profile/identity";

const EMPTY_PROFILE: ProfileDTO = {
  firstName: null,
  lastName: null,
  contactEmail: null,
  phone: null,
  address: { street: null, postalCode: null, city: null, region: null, country: null },
  salary: { amount: null, currency: null, period: null },
  employmentTypes: [],
  workFormats: [],
  languages: [],
  startAvailability: null,
  needsVisaSponsorship: null,
  linkedinUrl: null,
  salutation: null,
  coverLetterPrompt: null,
  defaultCoverLetterPrompt: "Default",
};

const SUGGESTIONS: CvIdentitySuggestionsDTO = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: "+380 50 000 0000",
  city: "Lviv",
  linkedin: "https://www.linkedin.com/in/ada",
  languages: [
    { language: "English", level: "B2" },
    { language: "Ukrainian", level: "NATIVE" },
  ],
};

const ALL_UNCHECKED: Record<IdentityFieldKey, boolean> = {
  firstName: false,
  lastName: false,
  contactEmail: false,
  phone: false,
  city: false,
  linkedinUrl: false,
  languages: false,
};

describe("buildIdentityRows", () => {
  it("proposes every field that the CV gave and the profile lacks, all ticked by default", () => {
    const rows = buildIdentityRows(SUGGESTIONS, EMPTY_PROFILE);

    expect(rows.map((row) => row.key)).toEqual(["firstName", "lastName", "contactEmail", "phone", "city", "linkedinUrl", "languages"]);
    expect(rows.every((row) => row.defaultChecked)).toBe(true);
    expect(rows.every((row) => row.current === null)).toBe(true);
  });

  it("leaves out fields the CV did not give and fields that already match the profile", () => {
    const rows = buildIdentityRows(
      { ...SUGGESTIONS, lastName: null, phone: "   ", linkedin: null },
      {
        ...EMPTY_PROFILE,
        firstName: "Ada",
        address: { ...EMPTY_PROFILE.address, city: " Lviv " },
        languages: [
          { language: "english", level: "B2" },
          { language: "Ukrainian", level: "NATIVE" },
        ],
      },
    );

    expect(rows.map((row) => row.key)).toEqual(["contactEmail"]);
  });

  it("proposes a different value for a filled field but leaves it unticked", () => {
    const rows = buildIdentityRows(SUGGESTIONS, { ...EMPTY_PROFILE, firstName: "Ada L." });

    const first = rows.find((row) => row.key === "firstName");
    expect(first).toEqual({ key: "firstName", suggested: "Ada", current: "Ada L.", defaultChecked: false });
  });

  it("returns nothing when no suggestion adds anything", () => {
    const empty: CvIdentitySuggestionsDTO = {
      firstName: null,
      lastName: null,
      email: null,
      phone: null,
      city: null,
      linkedin: null,
      languages: [],
    };

    expect(buildIdentityRows(empty, EMPTY_PROFILE)).toEqual([]);
  });
});

describe("identityPatch", () => {
  it("includes only the ticked fields and puts the city under address", () => {
    const rows = buildIdentityRows(SUGGESTIONS, EMPTY_PROFILE);

    const patch = identityPatch(rows, { ...ALL_UNCHECKED, firstName: true, city: true });

    expect(patch).toEqual({ firstName: "Ada", address: { city: "Lviv" } });
  });

  it("returns an empty patch when nothing is ticked", () => {
    const rows = buildIdentityRows(SUGGESTIONS, EMPTY_PROFILE);

    expect(identityPatch(rows, ALL_UNCHECKED)).toEqual({});
  });

  it("replaces the profile languages with the ticked CV languages", () => {
    const rows = buildIdentityRows(SUGGESTIONS, {
      ...EMPTY_PROFILE,
      languages: [{ language: "English", level: "B1" }],
    });

    expect(rows.find((row) => row.key === "languages")).toMatchObject({
      suggested: "English B2, Ukrainian NATIVE",
      current: "English B1",
      defaultChecked: false,
    });
    expect(identityPatch(rows, { ...ALL_UNCHECKED, languages: true })).toEqual({ languages: SUGGESTIONS.languages });
  });

  it("puts a ticked LinkedIn link at the top level of the patch", () => {
    const rows = buildIdentityRows(SUGGESTIONS, EMPTY_PROFILE);

    expect(identityPatch(rows, { ...ALL_UNCHECKED, linkedinUrl: true })).toEqual({
      linkedinUrl: "https://www.linkedin.com/in/ada",
    });
  });

  it("never includes a field that was not proposed even if it is marked", () => {
    const rows = buildIdentityRows({ ...SUGGESTIONS, phone: null }, EMPTY_PROFILE);

    const patch = identityPatch(rows, { ...ALL_UNCHECKED, phone: true });

    expect(patch).toEqual({});
  });
});
