export const FIELD_KINDS = [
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
  "salary",
  "coverLetter",
  "cv",
  "linkedin",
  "position",
  "salutation",
  "other",
];

const OTHER = Object.freeze({ kind: "other", confidence: "low" });

const DENIED_TYPES = new Set(["password", "hidden", "submit", "button", "image", "reset", "search"]);

const DENIED_AUTOCOMPLETE = /^(cc-|current-password|new-password|one-time-code)/;

const DENIED_NAME_PHRASES = [
  "password",
  "passwd",
  "pwd",
  "card",
  "cardnumber",
  "cc",
  "ccnumber",
  "cvv",
  "cvc",
  "csc",
  "iban",
  "payment",
  "creditcard",
  "credit card",
  "captcha",
  "recaptcha",
  "hcaptcha",
  "otp",
  "one time code",
  "verification code",
  "sms code",
  "2fa",
  "q",
  "search",
  "query",
];

const DENIED_TEXT = /captcha|password|парол|cvv|card number|номер картки|номер карты/;

const UNRELATED_NAME_PHRASES = [
  "flag",
  "report",
  "complaint",
  "country code",
  "dial code",
  "phone code",
  "calling code",
];

const UNRELATED_TEXT = /\breport\b|problem|проблем|скарг|жалоб|country code|dial code|calling code|код країни|код страны/;

const AUTOCOMPLETE_KINDS = {
  "honorific-prefix": "salutation",
  "given-name": "firstName",
  "family-name": "lastName",
  name: "fullName",
  email: "email",
  tel: "phone",
  "tel-national": "phone",
  "street-address": "street",
  "address-line1": "street",
  "postal-code": "postalCode",
  "address-level2": "city",
  "address-level1": "region",
  "country-name": "country",
  country: "country",
};

const NAME_RULES = [
  ["salutation", ["salutation", "honorific", "honorific prefix"]],
  ["linkedin", ["linkedin", "linked in"]],
  ["email", ["email", "e mail", "mail", "emailaddress"]],
  ["firstName", ["first name", "firstname", "fname", "given name", "givenname", "name first", "forename"]],
  ["lastName", ["last name", "lastname", "lname", "surname", "family name", "familyname", "name last"]],
  ["fullName", ["full name", "fullname", "your name", "candidate name", "applicant name", "contact name"]],
  ["phone", ["phone", "telephone", "tel", "mobile", "cell", "phonenumber"]],
  ["postalCode", ["zip", "zipcode", "postal", "postcode", "post code", "postalcode"]],
  ["street", ["street", "address", "address1", "address line1", "address line 1", "addressline1"]],
  ["location", ["location"]],
  ["city", ["city", "town"]],
  ["region", ["region", "state", "province", "oblast"]],
  ["country", ["country"]],
  ["salary", ["salary", "compensation"]],
  ["coverLetter", ["cover letter", "coverletter", "motivation", "message"]],
];

const TEXT_RULES = [
  ["salutation", /salutation|honorific|form of address|zwrot grzecznościowy|звертання|обращение/],
  ["linkedin", /linked\s?in/],
  [
    "position",
    /(position|role|job|vacancy) (that )?(you('re| are)? )?(apply|applying) for|applying for( the)? (position|role|job)|desired position|stanowisko, na kt|aplikujesz na|посад[аиу],? на як|вакансі[яю],? на як|должность,? на котор/,
  ],
  ["street", /postal address|mailing address|поштов\S*\s+адрес|почтов\S*\s+адрес/],
  ["postalCode", /\bzip\b|postal|post ?code|індекс|индекс|kod pocztowy/],
  ["email", /e-?mail|\bmail\b|пошт|почт|електронн|электронн/],
  [
    "fullName",
    /^name$|full name|your name|first and last name|name and surname|повне ім'я|ім'я (та|і|й) прізвище|ім'я,? прізвище|прізвище,? ім'я|піб|п\.і\.б|полное имя|имя и фамилия|имя,? фамилия|фамилия,? имя|фио|ф\.и\.о|imi[ęe] i nazwisko/,
  ],
  ["firstName", /first name|given name|forename|ім'я|имя|imi[ęe]/],
  ["lastName", /last name|surname|family name|прізвище|фамилия|nazwisko/],
  ["phone", /phone|mobile|\btel\b|телефон|мобільн|мобильн|telefon|kom[óo]rk/],
  ["street", /street|address|вулиц|адрес|улиц|\bulica\b|\badres\b/],
  [
    "location",
    /location|where are you based|based in|місцезнаходження|місце проживання|розташування|локаці|местоположение|местонахождение|место проживания|локаци|miejsce zamieszkania/,
  ],
  ["city", /\bcity\b|\btown\b|місто|міста|населений пункт|город|населенный пункт|miasto|miejscowo/],
  ["region", /region|\bstate\b|province|област|регіон|регион/],
  ["country", /country|країн|стран|\bkraj\b/],
  ["salary", /salary|compensation|expected pay|desired pay|зарплат|заробітн|заработн|оклад|wynagrodzen|wymagania finansowe|oczekiwania finansowe/],
  [
    "coverLetter",
    /cover(ing)? letter|motivation|\bmessage\b|супровідн|мотивац|повідомлення|(^| )лист( |$)|сопроводительн|сообщени|(^| )письмо( |$)|list motywacyjny/,
  ],
];

const CV_TEXT = /\bcv\b|resume|résumé|curriculum vitae|резюме/;
const NOT_CV_TEXT = /autofill|auto-fill|\bothers?\b|additional|portfolio|cover letter|photo|avatar|інш|додатков|портфоліо|фото|другие|другое|дополнительн|портфолио/;
const CV_NAME_PHRASES = ["cv", "resume", "curriculum vitae"];

const TEXT_INPUT_TYPES = new Set(["", "text", "email", "tel"]);
const INPUT_KINDS = new Set([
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
  "salary",
  "linkedin",
  "position",
]);
const URL_KINDS = new Set(["linkedin"]);
const NUMBER_KINDS = new Set(["phone", "postalCode", "salary"]);
const TEXTAREA_KINDS = new Set(["coverLetter", "street", "salary"]);
const SELECT_KINDS = new Set(["country", "region", "city", "salutation"]);
const COMBOBOX_KINDS = new Set(["salutation"]);
const SALUTATION_WORDS = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "pan", "pani", "пан", "пані", "herr", "frau", "господин", "госпожа"]);
const NO_KINDS = new Set();
const NAME_PART_KINDS = new Set(["firstName", "lastName"]);

const MAX_LABEL_CHARS = 80;
const CONFIDENT_LABEL_CHARS = 40;

function lower(value) {
  return String(value ?? "").toLowerCase().trim();
}

function tokens(value) {
  return String(value ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9а-яіїєґё]+/g, " ")
    .trim();
}

function hasPhrase(normalized, phrases) {
  if (!normalized) return false;
  const padded = ` ${normalized} `;
  return phrases.some((phrase) => padded.includes(` ${phrase} `));
}

function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[’ʼ`´‘]/g, "'")
    .replace(/[*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function autocompleteToken(value) {
  const parts = lower(value).split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

function textSources(d) {
  const primary = [d.label, d.ariaLabel, d.placeholder].map(normalizeText);
  const near = normalizeText(d.nearText);
  const hasExplicit = normalizeText(d.label) || normalizeText(d.ariaLabel);
  return hasExplicit ? primary.filter(Boolean) : [...primary, near].filter(Boolean);
}

function allowedKinds(tag, type) {
  if (tag === "combobox") return COMBOBOX_KINDS;
  if (tag === "textarea") return TEXTAREA_KINDS;
  if (tag === "select") return SELECT_KINDS;
  if (type === "number") return NUMBER_KINDS;
  if (type === "url") return URL_KINDS;
  if (TEXT_INPUT_TYPES.has(type)) return INPUT_KINDS;
  return NO_KINDS;
}

function isUnrelated(d, names) {
  if (names.some((value) => hasPhrase(value, UNRELATED_NAME_PHRASES))) return true;
  return [d.label, d.ariaLabel, d.placeholder].some((text) => UNRELATED_TEXT.test(normalizeText(text)));
}

function matchName(normalized, allowed) {
  for (const [kind, phrases] of NAME_RULES) {
    if (allowed.has(kind) && hasPhrase(normalized, phrases)) return kind;
  }
  return null;
}

function matchText(text, allowed) {
  if (text.length > MAX_LABEL_CHARS || text.includes("?")) return null;
  for (const [kind, pattern] of TEXT_RULES) {
    if (allowed.has(kind) && pattern.test(text)) {
      return { kind, confidence: text.length <= CONFIDENT_LABEL_CHARS ? "high" : "low" };
    }
  }
  return null;
}

function nameFromAutocomplete(d, allowed) {
  for (const text of textSources(d)) {
    const match = matchText(text, allowed);
    if (match && NAME_PART_KINDS.has(match.kind)) return { kind: match.kind, confidence: "high" };
  }
  return { kind: "fullName", confidence: "high" };
}

function classifyFile(d, names) {
  for (const text of [d.label, d.ariaLabel, d.placeholder, d.nearText].map(normalizeText)) {
    if (!text) continue;
    if (NOT_CV_TEXT.test(text)) return OTHER;
    if (CV_TEXT.test(text)) return { kind: "cv", confidence: "high" };
  }
  if (names.some((value) => hasPhrase(value, CV_NAME_PHRASES))) return { kind: "cv", confidence: "high" };
  return OTHER;
}

function isSalutationOptions(options) {
  if (!Array.isArray(options)) return false;
  const words = options.map((option) => lower(option).replace(/[.\s]/g, ""));
  return words.filter((word) => SALUTATION_WORDS.has(word)).length >= 2;
}

export function isDeniedField(d) {
  const type = lower(d.type);
  if (DENIED_TYPES.has(type)) return true;
  if (DENIED_AUTOCOMPLETE.test(autocompleteToken(d.autocomplete))) return true;
  if ([tokens(d.name), tokens(d.id)].some((value) => hasPhrase(value, DENIED_NAME_PHRASES))) return true;
  return [d.label, d.ariaLabel, d.placeholder].some((text) => DENIED_TEXT.test(normalizeText(text)));
}

export function classifyField(d) {
  if (isDeniedField(d)) return OTHER;
  const tag = lower(d.tag);
  const type = lower(d.type);
  const names = [tokens(d.name), tokens(d.id)].filter(Boolean);
  if (tag === "input" && type === "file") return classifyFile(d, names);
  const allowed = allowedKinds(tag, type);
  if (allowed.size === 0) return OTHER;
  if (isUnrelated(d, names)) return OTHER;
  if (tag === "select" && isSalutationOptions(d.options)) return { kind: "salutation", confidence: "high" };

  const fromAutocomplete = AUTOCOMPLETE_KINDS[autocompleteToken(d.autocomplete)];
  if (fromAutocomplete && allowed.has(fromAutocomplete)) {
    return fromAutocomplete === "fullName" ? nameFromAutocomplete(d, allowed) : { kind: fromAutocomplete, confidence: "high" };
  }
  if (type === "email") return { kind: "email", confidence: "high" };
  if (type === "tel") return { kind: "phone", confidence: "high" };

  for (const normalized of names) {
    const kind = matchName(normalized, allowed);
    if (kind) return { kind, confidence: "high" };
  }
  for (const text of textSources(d)) {
    const match = matchText(text, allowed);
    if (match) return match;
  }
  if (names.includes("name") && allowed.has("fullName")) return { kind: "fullName", confidence: "high" };
  return OTHER;
}
