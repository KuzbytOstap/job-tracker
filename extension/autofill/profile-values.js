const PLAIN_KINDS = new Set([
  "firstName",
  "lastName",
  "fullName",
  "email",
  "phone",
  "street",
  "postalCode",
  "city",
  "region",
  "country",
  "location",
]);

const PERIOD_TEXT = { HOUR: "per hour", MONTH: "per month", YEAR: "per year" };

const DIAL_CODE = /\(\s*\+\s*(\d{1,4})\s*\)/;

function clean(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function joinPresent(parts, separator) {
  const present = parts.filter(Boolean);
  return present.length > 0 ? present.join(separator) : null;
}

function salaryValues(salary) {
  const amount = typeof salary?.amount === "number" && Number.isFinite(salary.amount) ? salary.amount : null;
  if (amount === null) return { amount: null, text: null };
  const text = [String(amount), clean(salary.currency), PERIOD_TEXT[salary.period] ?? null].filter(Boolean).join(" ");
  return { amount, text };
}

export function buildFillValues(profile) {
  const address = profile?.address ?? {};
  const firstName = clean(profile?.firstName);
  const lastName = clean(profile?.lastName);
  const city = clean(address.city);
  const country = clean(address.country);
  return {
    firstName,
    lastName,
    fullName: joinPresent([firstName, lastName], " "),
    email: clean(profile?.contactEmail),
    phone: clean(profile?.phone),
    street: clean(address.street),
    postalCode: clean(address.postalCode),
    city,
    region: clean(address.region),
    country,
    location: city ? joinPresent([city, country], ", ") : null,
    salary: salaryValues(profile?.salary),
  };
}

function dialCode(d) {
  for (const text of [d.nearText, d.label, d.placeholder]) {
    const match = DIAL_CODE.exec(String(text ?? ""));
    if (match) return match[1];
  }
  return null;
}

function phoneValue(phone, d) {
  if (!phone) return null;
  const code = dialCode(d);
  if (!code) return phone;
  const digits = phone.replace(/\D/g, "");
  if (!phone.trim().startsWith("+") || !digits.startsWith(code)) return null;
  return digits.slice(code.length) || null;
}

function salaryValue(salary, d) {
  if (String(d.type ?? "").toLowerCase() === "number") {
    return salary.amount === null ? null : String(Math.round(salary.amount));
  }
  return salary.text;
}

function rawValue(kind, d, values) {
  if (kind === "salary") return salaryValue(values.salary, d);
  if (kind === "phone") return phoneValue(values.phone, d);
  if (PLAIN_KINDS.has(kind)) return values[kind] ?? null;
  return null;
}

export function valueForField(kind, d, values) {
  const value = rawValue(kind, d, values);
  if (value === null || value === undefined) return null;
  const maxLength = Number(d.maxLength);
  if (maxLength > 0 && value.length > maxLength) return null;
  return value;
}
