"use client";

import { useEffect } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { Plus, X } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProfileSection } from "@/components/profile/profile-section";
import { useT } from "@/components/i18n/i18n-provider";
import { useUpdateProfile } from "@/hooks/use-update-profile";
import { getApiErrorMessage } from "@/lib/i18n/api-errors";
import type { MessageKey } from "@/lib/i18n/messages";
import type { LanguageLevelValue, ProfileDTO, StartAvailabilityValue } from "@/lib/api-types";
import { PROFILE_LANGUAGE_MAX_LENGTH, PROFILE_LANGUAGES_MAX_COUNT } from "@/lib/profile/limits";
import {
  LANGUAGE_LEVEL_VALUES,
  LANGUAGE_SUGGESTIONS,
  SALARY_CURRENCY_OPTIONS,
  START_AVAILABILITY_VALUES,
} from "@/lib/profile/profile-options";
import {
  EMPLOYMENT_TYPE_VALUES,
  WORK_FORMAT_VALUES,
  searchFormSchema,
  searchFormValuesFromProfile,
  searchFormValuesToPayload,
  type SearchFormValues,
} from "@/lib/profile/profile-form";

const NO_PERIOD = "NONE";
const NO_CURRENCY = "NONE";
const NO_START = "NONE";
const NO_VISA = "NONE";
const LANGUAGE_LIST_ID = "profile-language-suggestions";

const START_LABEL_KEYS: Record<StartAvailabilityValue, MessageKey> = {
  IMMEDIATELY: "profile.search.startImmediately",
  ONE_WEEK: "profile.search.startOneWeek",
  TWO_WEEKS: "profile.search.startTwoWeeks",
  ONE_MONTH: "profile.search.startOneMonth",
  TWO_MONTHS: "profile.search.startTwoMonths",
  THREE_MONTHS: "profile.search.startThreeMonths",
};

const PERIOD_LABEL_KEYS: Record<"HOUR" | "MONTH" | "YEAR", MessageKey> = {
  HOUR: "profile.search.periodHour",
  MONTH: "profile.search.periodMonth",
  YEAR: "profile.search.periodYear",
};

const EMPLOYMENT_LABEL_KEYS: Record<(typeof EMPLOYMENT_TYPE_VALUES)[number], MessageKey> = {
  FULL_TIME: "profile.search.fullTime",
  PART_TIME: "profile.search.partTime",
  CONTRACT: "profile.search.contract",
};

const WORK_FORMAT_LABEL_KEYS: Record<(typeof WORK_FORMAT_VALUES)[number], MessageKey> = {
  REMOTE: "profile.search.remote",
  ONSITE: "profile.search.onsite",
  HYBRID: "profile.search.hybrid",
};

type CheckboxGroupProps<T extends string> = {
  legend: string;
  name: string;
  options: Array<{ value: T; label: string }>;
  value: T[];
  onChange: (next: T[]) => void;
};

function CheckboxGroup<T extends string>({ legend, name, options, value, onChange }: CheckboxGroupProps<T>) {
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <div className="flex flex-col">
        {options.map((option) => {
          const id = `profile-${name}-${option.value}`;
          const checked = value.includes(option.value);
          return (
            <div key={option.value} className="flex min-h-11 items-center gap-3 px-1">
              <Checkbox
                id={id}
                checked={checked}
                onCheckedChange={(next) =>
                  onChange(next === true ? [...value, option.value] : value.filter((item) => item !== option.value))
                }
              />
              <Label htmlFor={id} className="min-h-11 flex-1 cursor-pointer text-sm">
                {option.label}
              </Label>
            </div>
          );
        })}
      </div>
    </FieldSet>
  );
}

export function SearchPreferencesSection({ profile }: { profile: ProfileDTO }) {
  const t = useT();
  const mutation = useUpdateProfile();
  const form = useForm<SearchFormValues>({
    resolver: zodResolver(searchFormSchema),
    defaultValues: searchFormValuesFromProfile(profile),
  });
  const { register, control, handleSubmit, reset, watch } = form;
  const { errors, isDirty } = form.formState;
  const languages = useFieldArray({ control, name: "languages" });
  const currentCurrency = watch("salaryCurrency").trim().toUpperCase();

  useEffect(() => {
    if (!isDirty) reset(searchFormValuesFromProfile(profile));
  }, [profile, isDirty, reset]);

  const periodItems = [
    { value: NO_PERIOD, label: t("profile.search.noPeriod") },
    ...(["HOUR", "MONTH", "YEAR"] as const).map((value) => ({ value, label: t(PERIOD_LABEL_KEYS[value]) })),
  ];

  const currencyCodes: string[] = [...SALARY_CURRENCY_OPTIONS];
  const currencyItems = [
    { value: NO_CURRENCY, label: t("profile.search.noPeriod") },
    ...currencyCodes.map((code) => ({ value: code, label: code })),
    ...(currentCurrency && !currencyCodes.includes(currentCurrency)
      ? [{ value: currentCurrency, label: t("profile.search.otherCurrency", { code: currentCurrency }) }]
      : []),
  ];

  const startItems = [
    { value: NO_START, label: t("profile.search.startNotSet") },
    ...START_AVAILABILITY_VALUES.map((value) => ({ value, label: t(START_LABEL_KEYS[value]) })),
  ];

  const visaItems = [
    { value: NO_VISA, label: t("profile.search.visaNotSet") },
    { value: "NO", label: t("profile.search.visaNo") },
    { value: "YES", label: t("profile.search.visaYes") },
  ];

  const levelItems = LANGUAGE_LEVEL_VALUES.map((value: LanguageLevelValue) => ({
    value,
    label: value === "NATIVE" ? t("profile.search.levelNative") : value,
  }));

  function onSubmit(values: SearchFormValues) {
    mutation.mutate(searchFormValuesToPayload(values), {
      onSuccess: (updated) => {
        reset(searchFormValuesFromProfile(updated));
        toast.success(t("profile.saved"));
      },
      onError: (error) => toast.error(getApiErrorMessage(t, error, "profile.saveFailed")),
    });
  }

  return (
    <ProfileSection title={t("profile.search.title")} description={t("profile.search.description")}>
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_10rem]">
          <Field data-invalid={errors.salaryAmount !== undefined}>
            <FieldLabel htmlFor="profile-salaryAmount">{t("profile.search.salaryAmount")}</FieldLabel>
            <Input
              id="profile-salaryAmount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              aria-invalid={errors.salaryAmount !== undefined}
              className="h-11 sm:h-9"
              {...register("salaryAmount")}
            />
            <FieldError errors={[errors.salaryAmount]} />
          </Field>
          <Field data-invalid={errors.salaryCurrency !== undefined}>
            <FieldLabel htmlFor="profile-salaryCurrency">{t("profile.search.salaryCurrency")}</FieldLabel>
            <Controller
              control={control}
              name="salaryCurrency"
              render={({ field }) => (
                <Select
                  value={field.value.trim() === "" ? NO_CURRENCY : field.value.trim().toUpperCase()}
                  items={currencyItems}
                  onValueChange={(next) => field.onChange(next === NO_CURRENCY ? "" : next)}
                >
                  <SelectTrigger
                    id="profile-salaryCurrency"
                    className="h-11 w-full sm:h-9"
                    aria-invalid={errors.salaryCurrency !== undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencyItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError errors={[errors.salaryCurrency]} />
          </Field>
          <Field data-invalid={errors.salaryPeriod !== undefined}>
            <FieldLabel htmlFor="profile-salaryPeriod">{t("profile.search.salaryPeriod")}</FieldLabel>
            <Controller
              control={control}
              name="salaryPeriod"
              render={({ field }) => (
                <Select
                  value={field.value === "" ? NO_PERIOD : field.value}
                  items={periodItems}
                  onValueChange={(next) => field.onChange(next === NO_PERIOD ? "" : next)}
                >
                  <SelectTrigger
                    id="profile-salaryPeriod"
                    className="h-11 w-full sm:h-9"
                    aria-invalid={errors.salaryPeriod !== undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {periodItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError errors={[errors.salaryPeriod]} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="profile-startAvailability">{t("profile.search.startAvailability")}</FieldLabel>
            <Controller
              control={control}
              name="startAvailability"
              render={({ field }) => (
                <Select
                  value={field.value === "" ? NO_START : field.value}
                  items={startItems}
                  onValueChange={(next) => field.onChange(next === NO_START ? "" : next)}
                >
                  <SelectTrigger id="profile-startAvailability" className="h-11 w-full sm:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {startItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="profile-visaSponsorship">{t("profile.search.visaSponsorship")}</FieldLabel>
            <Controller
              control={control}
              name="visaSponsorship"
              render={({ field }) => (
                <Select
                  value={field.value === "" ? NO_VISA : field.value}
                  items={visaItems}
                  onValueChange={(next) => field.onChange(next === NO_VISA ? "" : next)}
                >
                  <SelectTrigger id="profile-visaSponsorship" className="h-11 w-full sm:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {visaItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
        </div>

        <FieldSet>
          <FieldLegend variant="label">{t("profile.search.languages")}</FieldLegend>
          <p className="text-sm text-muted-foreground">{t("profile.search.languagesHint")}</p>
          <datalist id={LANGUAGE_LIST_ID}>
            {LANGUAGE_SUGGESTIONS.map((language) => (
              <option key={language} value={language} />
            ))}
          </datalist>
          <div className="flex flex-col gap-3">
            {languages.fields.map((item, index) => {
              const languageError = errors.languages?.[index]?.language;
              const languageName = watch(`languages.${index}.language`).trim() || t("profile.search.language");
              return (
                <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-start gap-2">
                  <Field data-invalid={languageError !== undefined}>
                    <FieldLabel htmlFor={`profile-language-${index}`} className="sr-only">
                      {t("profile.search.language")}
                    </FieldLabel>
                    <Input
                      id={`profile-language-${index}`}
                      type="text"
                      autoComplete="off"
                      list={LANGUAGE_LIST_ID}
                      maxLength={PROFILE_LANGUAGE_MAX_LENGTH}
                      placeholder={t("profile.search.languagePlaceholder")}
                      aria-invalid={languageError !== undefined}
                      className="h-11 sm:h-9"
                      {...register(`languages.${index}.language`)}
                    />
                    <FieldError errors={[languageError]} />
                  </Field>
                  <Controller
                    control={control}
                    name={`languages.${index}.level`}
                    render={({ field }) => (
                      <Select value={field.value} items={levelItems} onValueChange={field.onChange}>
                        <SelectTrigger
                          className="h-11 w-full sm:h-9"
                          aria-label={`${t("profile.search.level")}: ${languageName}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {levelItems.map((level) => (
                            <SelectItem key={level.value} value={level.value}>
                              {level.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 sm:size-9"
                    aria-label={t("profile.search.removeLanguage", { language: languageName })}
                    onClick={() => languages.remove(index)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={languages.fields.length >= PROFILE_LANGUAGES_MAX_COUNT}
            onClick={() => languages.append({ language: "", level: "B2" })}
          >
            <Plus aria-hidden="true" />
            {t("profile.search.addLanguage")}
          </Button>
        </FieldSet>

        <div className="grid gap-6 sm:grid-cols-2">
          <Controller
            control={control}
            name="employmentTypes"
            render={({ field }) => (
              <CheckboxGroup
                legend={t("profile.search.employmentTypes")}
                name="employment"
                options={EMPLOYMENT_TYPE_VALUES.map((value) => ({ value, label: t(EMPLOYMENT_LABEL_KEYS[value]) }))}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
          <Controller
            control={control}
            name="workFormats"
            render={({ field }) => (
              <CheckboxGroup
                legend={t("profile.search.workFormats")}
                name="work-format"
                options={WORK_FORMAT_VALUES.map((value) => ({ value, label: t(WORK_FORMAT_LABEL_KEYS[value]) }))}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </div>

        <div className="flex justify-end border-t border-[var(--gh-border)] pt-4">
          <Button type="submit" disabled={!isDirty || mutation.isPending} aria-busy={mutation.isPending}>
            {mutation.isPending ? t("common.saving") : t("common.save")}
          </Button>
        </div>
      </form>
    </ProfileSection>
  );
}
