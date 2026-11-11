const BEYOND_SCOPE_RULES = [
  [
    "future_use",
    [
      /future/,
      /permanent recruitment/,
      /other (vacanc|position|job|role|opening|opportunit)/,
      /talent (pool|community|network)/,
      /candidate (database|pool)/,
      /майбутн/,
      /інш\S*\s+ваканс/,
      /баз\S*\s+кандидат/,
      /кадров\S*\s+резерв/,
      /будущ/,
      /друг\S*\s+ваканс/,
      /przyszł/,
    ],
  ],
  [
    "marketing",
    [
      /newsletter/,
      /subscri/,
      /marketing/,
      /promotion/,
      /special offer/,
      /\bnews\b/,
      /\bupdates?\b/,
      /job alert/,
      /\boffers?\b/,
      /promotional/,
      /\bevents?\b/,
      /(emails?|messages?) (about|from|with)/,
      /розсилк/,
      /новин/,
      /оновлен/,
      /(^|\s)акці/,
      /підписк/,
      /підписат/,
      /маркетинг/,
      /реклам/,
      /рассылк/,
      /новост/,
      /обновлени/,
      /(^|\s)акци/,
      /подписк/,
      /подписат/,
      /informacj\S* handlow/,
    ],
  ],
  [
    "third_parties",
    [
      /third[- ]part/,
      /\bpartners?\b/,
      /affiliate/,
      /group compan/,
      /other compan/,
      /треті\S*\s+(особ|сторон)/,
      /треть\S*\s+(лиц|сторон)/,
      /партнер/,
      /груп\S*\s+компан/,
      /інш\S*\s+компан/,
      /друг\S*\s+компан/,
      /podmiot\S* trzeci/,
    ],
  ],
  ["template", [/template/, /шаблон/]],
  ["remember_me", [/remember me/, /keep me (signed|logged)/, /stay (signed|logged)/, /запам'ят/, /запомн/]],
  ["biometric", [/biometric/, /біометр/, /биометр/]],
];

const INFORMATIONAL = [
  /information clause/,
  /in accordance with art/,
  /інформаційн/,
  /информационн/,
  /klauzul\S* informacyjn/,
  /informujemy/,
];

const AGREEMENT = [
  /\bi (hereby )?(have read|agree|consent|accept|confirm|acknowledge|understand)/,
  /^(yes|i agree|agree|accept|consent)\b/,
  /погоджу/,
  /(надаю|даю) згоду/,
  /(^|\s)згод(ен|на)(?![а-яіїєґ])/,
  /ознайомлен/,
  /підтверджу/,
  /соглас/,
  /ознакомлен/,
  /подтвержда/,
  /wyrażam zgod/,
  /akceptuj/,
  /zapoznał/,
  /potwierdzam/,
  /oświadczam/,
];

const STANDARD = [
  /privacy/,
  /terms/,
  /conditions/,
  /personal data/,
  /data protection/,
  /gdpr/,
  /processing of (my )?(personal )?(data|information)/,
  /information (provided|given|submitted)/,
  /true and (accurate|correct|complete)/,
  /accurate and complete/,
  /contact me (about|regarding) (this|my) application/,
  /умов/,
  /політик/,
  /конфіденційн/,
  /персональн/,
  /обробк/,
  /правил/,
  /достовірн/,
  /правдив/,
  /зв'язатися зі мною щодо/,
  /услови/,
  /политик/,
  /конфиденциальн/,
  /обработк/,
  /достоверн/,
  /связаться со мной по/,
  /dan\S* osobow/,
  /przetwarzani/,
  /\brodo\b/,
  /administrator\S*\s+(twoich |pani |pana )?danych/,
  /polityk\S* prywatno/,
  /regulamin/,
];

const RECRUITMENT = [
  /recruit/,
  /hiring process/,
  /application process/,
  /rekrutac/,
  /рекрут/,
  /підбор\S* персонал/,
  /відбор/,
  /працевлаштуван/,
  /подбор\S* персонал/,
  /отбор/,
  /трудоустройств/,
];

const ACCEPT_ALL = [
  /\ball (the )?(consents|agreements|of the above)\b/,
  /^(i )?(accept|agree|select|check|tick|mark)( to)? all\.?$/,
  /wszystkie zgody/,
  /zaznacz\S* wszystk/,
  /(усі|всі) згод/,
  /(обрати|позначити|відмітити) (усі|всі)/,
  /все согласи/,
  /(выбрать|отметить) все/,
];

const SHORT_LABEL_CHARS = 60;

function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’ʼ`´‘]/g, "'")
    .replace(/[*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}

export function classifyConsent({ text, required }) {
  const normalized = normalize(text);
  if (!normalized) return { decision: "skip", reason: "empty" };
  const agrees = matchesAny(normalized, AGREEMENT);
  const standard = matchesAny(normalized, STANDARD);
  const requiredForRecruitment = Boolean(required) && standard && matchesAny(normalized, RECRUITMENT);
  if (!agrees && !requiredForRecruitment && matchesAny(normalized, INFORMATIONAL)) {
    return required ? { decision: "tick", reason: "acknowledgement" } : { decision: "skip", reason: "informational" };
  }
  if (normalized.length <= SHORT_LABEL_CHARS && matchesAny(normalized, ACCEPT_ALL)) {
    return { decision: "warn", reason: "accept_all" };
  }
  const beyond = BEYOND_SCOPE_RULES.filter(([, patterns]) => matchesAny(normalized, patterns))
    .map(([reason]) => reason)
    .filter((reason) => !(reason === "future_use" && requiredForRecruitment));
  const blocking = beyond.find((reason) => reason !== "future_use");
  if (blocking) return { decision: "warn", reason: blocking };
  if (beyond.length > 0) return { decision: "tick", reason: "future_recruitment" };
  if (requiredForRecruitment) return { decision: "tick", reason: "standard" };
  if (standard && (agrees || normalized.length <= SHORT_LABEL_CHARS)) {
    return { decision: "tick", reason: "standard" };
  }
  return { decision: "warn", reason: required ? "unclear_required" : "unclear" };
}
