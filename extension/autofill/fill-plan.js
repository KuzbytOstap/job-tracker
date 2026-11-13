import { valueForField } from "./profile-values.js";

function descriptorFor(field) {
  return {
    tag: field.tag ?? "",
    type: field.type ?? "",
    label: field.label ?? "",
    placeholder: field.placeholder ?? "",
    nearText: field.nearText ?? field.label ?? "",
    maxLength: field.maxLength ?? -1,
    options: Array.isArray(field.options) ? field.options : [],
  };
}

function pickCvField(cvFields) {
  return cvFields.find((field) => field.required) ?? cvFields[0] ?? null;
}

export function buildFillPlan({ scan, values, letter, cvChosen }) {
  const fields = [];
  const files = [];
  const skipped = [];
  const skip = (field, reason) => skipped.push({ id: field.id, kind: field.kind, reason });
  const allFields = scan?.fields ?? [];
  const cvAlreadyAttached = allFields.some((field) => field.kind === "cv" && field.filled);
  const hasLastNameField = allFields.some((field) => field.kind === "lastName");
  const cvFields = [];
  let letterPlaced = false;

  for (const field of allFields) {
    if (field.filled) continue;
    if (field.kind === "other") {
      skip(field, "unknown");
      continue;
    }
    if (field.confidence !== "high") {
      skip(field, "low_confidence");
      continue;
    }
    if (field.kind === "cv") {
      cvFields.push(field);
      continue;
    }
    if (field.kind === "coverLetter") {
      if (!letter) skip(field, "no_letter");
      else if (letterPlaced) skip(field, "extra_letter");
      else {
        fields.push({ id: field.id, value: letter });
        letterPlaced = true;
      }
      continue;
    }
    const kind = field.kind === "fullName" && hasLastNameField ? "firstName" : field.kind;
    const value = valueForField(kind, descriptorFor(field), values);
    if (value === null) skip(field, "no_value");
    else fields.push({ id: field.id, value });
  }

  if (!cvAlreadyAttached) {
    const target = cvChosen ? pickCvField(cvFields) : null;
    for (const field of cvFields) {
      if (field === target) files.push({ id: field.id });
      else skip(field, cvChosen ? "extra_cv" : "cv_not_chosen");
    }
  }

  const consents = scan?.consents ?? [];
  const masters = consents.filter((item) => item.reason === "accept_all");
  const others = consents.filter((item) => item.reason !== "accept_all");
  const allSafe = others.length > 0 && others.every((item) => item.checked || item.decision !== "warn");
  const masterTicks = allSafe ? masters.filter((item) => !item.checked).map((item) => item.id) : [];
  const ticks = [
    ...masterTicks,
    ...others.filter((item) => item.decision === "tick" && !item.checked).map((item) => item.id),
  ];
  const warnings = consents
    .filter((item) => item.decision === "warn" && !item.checked && !masterTicks.includes(item.id))
    .map((item) => ({ kind: "consent", text: item.text, reason: item.reason }));

  return { fields, ticks, files, skipped, warnings };
}
