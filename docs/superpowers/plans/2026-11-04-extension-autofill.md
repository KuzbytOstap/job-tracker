# Автозаповнення відгуків у розширенні: план (етап 1, ядро)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Розширення Job Tracker Capture вміє заповнити форму відгуку (контакти, адреса, лист, CV, звичайні згоди), пройти кроки «Відкрити» й «Далі», зберегти заявку в трекері й ясно сказати, що лишилось зробити, ніколи не натискаючи остаточну відправку.

**Architecture:** Чисті ES-модулі правил (розпізнавання полів, згод, кнопок, області форми, значень профілю, плану заповнення, підсумку) з vitest-тестами. DOM-шар (підписи за близькістю, збір форм, заповнення, клік, підсвітка кнопки відправки) як ES-модуль, що підвантажується в сторінку через класичний `loader.js` (динамічний `import(chrome.runtime.getURL(...))`). Оркестратор у service worker веде запуск і тримає стан у `chrome.storage.session`, popup лише показує стан і шле команди.

**Tech Stack:** Chrome MV3, звичайний JS (ES-модулі, без збірки), vitest (jsdom для DOM-тестів), наявний API трекера (сесійні куки).

**Spec:** `docs/superpowers/specs/2026-11-04-extension-autofill-design.md` (етап 1: розділи 2 до 9; етап 2 розділ 10 робиться окремим планом після перевірки етапу 1).

## Global Constraints

- Жодних змін у застосунку трекера (`app/`, `lib/`, `prisma/`) на етапі 1. Усе в `extension/` і (лише тести/документи) за потреби.
- Без нових залежностей, без збірки: ES-модулі, `type: "module"` для service worker. Без коментарів у коді. Мінімальні зміни. Наявний потік «Track application» у popup мусить працювати як раніше.
- Тести пишуться, але **не запускаються агентами** (запускає Остап: `npx vitest run extension`). Жодних git-команд, що змінюють дерево, жодних комітів.
- Розширення **ніколи** не натискає кнопку остаточної відправки; ніколи не торкається форм входу, пошуку, «повідомити про проблему», полів пароля й платіжних; ніколи не затирає непорожні поля; ніколи не пише значення форм у `console`, ніколи не зберігає особисті дані в `chrome.storage` довше за потрібне для запуску (лише `storage.session`).
- Ukrainian-тексти без тире (ні довгого, ні короткого). Усі рядки інтерфейсу EN і UK у `extension/strings.js`; `strings.test.js` вимагає збігу ключів.
- Тільки такі заблоковані сайти: `linkedin.com` і піддомени, плюс приватні сайти з наявного списку в `page-heuristics.js`.
- Версія в `manifest.json` стає `0.3.0`.
- Усі звернення до трекера (профіль, CV-файл, лист, збереження) виконуються з service worker або popup, **не** з контент-скрипта (куки не підуть).

## Review Focus

1. **Остаточна відправка.** Кнопки «Submit Application», «Submit», «Надіслати відгук», «Відправити» і будь-яка `type=submit` усередині форми з видимими полями без явних ознак кроків ніколи не натискаються, а DOM-шар перевіряє це ще раз незалежно від наказу оркестратора (тест у Task 1 і Task 2).
2. **Чужі форми.** DOU (форма входу з паролем і пошук), Djinni (форма «Повідомити про проблему»), форми підписки не заповнюються (тест на фікстурах у Task 2).
3. **Чекбокси.** «Зберегти повідомлення як шаблон» і «current and future recruitment» не ставляться, звичайна згода з політикою (Binariks) ставиться, інформаційний блок «Information Clause» не ставиться й не попереджає (тест у Task 1).
4. **Не затирати.** Непорожнє поле не змінюється, значення вписується так, щоб його побачили React/Vue-форми (нативний setter і події `input`, `change`) (тест у Task 2 і Task 1 `fill-plan`).
5. **Підсумок.** Кожен запуск закінчується одним висновком і однією дією; випадок DOU веде на «Перейти й продовжити», а не мовчки зупиняється (тест у Task 1 `run-summary`).

---

## Файли

- Створити (чисті, потік A): `extension/autofill/field-matcher.js`, `consent-rules.js`, `button-classifier.js`, `form-scope.js`, `profile-values.js`, `fill-plan.js`, `blocked-sites.js`, `run-summary.js` і поруч `*.test.js`.
- Створити (DOM, потік B): `extension/autofill/dom-labels.js`, `content.js`, `loader.js`, тести `dom-labels.test.js`, `content.test.js` (jsdom) з фікстурами реальних форм.
- Створити/змінити (оркестрація, потік C): `extension/api.js` (спільні запити), `extension/autofill/orchestrator.js`, `extension/background.js`, `extension/manifest.json`, `extension/popup.js` лише в частині імпорту `api.js` (виніс `request`, `AppError`, `SignInRequiredError`).
- Змінити (інтерфейс, потік D): `extension/popup.html`, `popup.js` (нова логіка автозаповнення), `popup.css`, `strings.js`, `strings.test.js`.

Потік C володіє `api.js`, і правку `popup.js` для імпорту робить **потік D** (щоб не було двох авторів одного файлу): C створює `api.js` з експортами, D переключає popup на нього.

## Контракти

**Дескриптор поля** (збирає DOM-шар, споживає `classifyField`):
`FieldDescriptor = { tag: "input"|"textarea"|"select", type: string, name: string, id: string, autocomplete: string, label: string, placeholder: string, ariaLabel: string, nearText: string, required: boolean, maxLength: number, options: string[] }` (`label` це явний підпис `label for`/обгортка/`aria-labelledby`, `nearText` це найближчий попередній текст у контейнері, `options` для `select`/радіо).

**Вид поля:** `FIELD_KINDS = ["firstName","lastName","fullName","email","phone","street","postalCode","city","region","country","location","salary","coverLetter","cv","other"]`.

**Скан сторінки** (відповідь контент-скрипта на `JT_SCAN`):
`Scan = { url: string, title: string, hasApplicationForm: boolean, hasStepEvidence: boolean, fields: ScanField[], consents: ScanConsent[], buttons: ScanButton[], submit: { id: string, text: string } | null, externalApply: { text: string, href: string } | null, pageText: string }`
`ScanField = { id: string, kind: FieldKind, confidence: "high"|"low", label: string, type: string, required: boolean, filled: boolean }`
`ScanConsent = { id: string, text: string, required: boolean, decision: "tick"|"warn"|"skip", reason: string, checked: boolean }`
`ScanButton = { id: string, text: string, kind: "open"|"next"|"submit"|"other" }`
`id` це ефемерний ключ, мапа `id → елемент` живе лише в пам'яті контент-скрипта.

**Протокол із контент-скриптом** (`chrome.tabs.sendMessage`):
- `{ type: "JT_SCAN" }` → `Scan`
- `{ type: "JT_FILL", fields: { id, value }[], ticks: string[], files: { id, name, mime, base64 }[] }` → `{ filled: string[], failed: { id, reason }[] }`
- `{ type: "JT_CLICK", id }` → `{ clicked: boolean, reason: string | null }` (контент-скрипт сам перевіряє, що кнопка має вид `open` чи `next`, інакше `clicked:false, reason:"not_allowed"`)
- `{ type: "JT_HIGHLIGHT_SUBMIT" }` → `{ found: boolean, label: string | null }`
Ін'єкція: `chrome.scripting.executeScript({ target: { tabId }, files: ["autofill/loader.js"] })`; `loader.js` ідемпотентний.

**План заповнення** (`buildFillPlan`): `FillPlan = { fields: { id, value }[], ticks: string[], files: { id }[], skipped: { id, kind, reason }[], warnings: { kind: "consent", text, reason }[] }` (файли тут лише позначені `id`, байти додає оркестратор).

**Звіт і підсумок:**
`RunReport = { blocked: "linkedin"|"private"|null, permissionMissing: boolean, noForm: boolean, filledCount: number, totalFillable: number, skipped: { kind, label, reason }[], warnings: { kind, text }[], consentsLeft: number, letter: "inserted"|"skipped_no_text"|"failed"|"not_needed", cv: "attached"|"no_field"|"failed"|"not_chosen", submit: { found: boolean, label: string | null }, externalApply: { href: string } | null, stoppedReason: "no_next"|"limit"|"cancelled"|null, stepsTaken: number, save: "saved"|"duplicate"|"not_requested"|"failed" , letterSaved: "saved"|"already_had"|"not_applicable"|"failed" }`
`Summary = { tone: "done"|"partial"|"handoff"|"blocked"|"needs_site"|"nothing", headline: { key: string, params: object }, items: { key: string, params: object }[], action: "none"|"review_and_submit"|"continue_on_company_site"|"grant_site" }`
Ключі рядків (мають існувати в `strings.js` EN і UK): `run.done`, `run.partial`, `run.handoff`, `run.blocked.linkedin`, `run.blocked.private`, `run.needsSite`, `run.nothing`, `run.item.skipped`, `run.item.consentWarn`, `run.item.consentLeft`, `run.item.letterInserted`, `run.item.letterSkippedNoText`, `run.item.letterFailed`, `run.item.cvAttached`, `run.item.cvNoField`, `run.item.cvFailed`, `run.item.stepsStopped`, `run.item.stepLimit`, `run.item.saved`, `run.item.duplicate`, `run.item.letterAlreadyHad`, `run.action.review`, `run.action.continue`, `run.action.grant`, `run.cta.continueOnSite`, `run.cta.grantSite`, `run.cta.forgetSite`.

**Протокол popup і service worker** (`chrome.runtime.sendMessage`, відповідь через `sendResponse`):
- `{ type: "JT_PROBE", tabId }` → `{ blocked: "linkedin"|"private"|null, origin: string, siteGranted: boolean, isKnownSite: boolean, hasApplicationForm: boolean, allFilled: boolean, externalApply: { href: string } | null, handoff: Handoff | null }`
- `{ type: "JT_RUN_START", tabId, mode: "fill"|"fill_and_save"|"save", cvId: string | null }` → `{ ok: boolean, error?: string }`
- `{ type: "JT_RUN_CANCEL", tabId }` → `{ ok: boolean }`
- `{ type: "JT_RUN_GET", tabId }` → `{ run: RunState | null }`
- `{ type: "JT_OPEN_EXTERNAL", tabId }` → `{ ok: boolean }` (відкриває `externalApply.href` у новій вкладці, записує `Handoff`, ставить мітку «→» на іконку нової вкладки)
- `RunState = { tabId, status: "running"|"done"|"error"|"cancelled", phase: "scan"|"profile"|"save"|"letter"|"fill"|"steps", mode, stepsTaken: number, report: RunReport | null, summary: Summary | null, letter: string | null, applicationId: string | null, error: { key: string, params: object } | null }`, зберігається в `chrome.storage.session` під ключем `jt-run:<tabId>`.
- `Handoff = { sourceTabId: number, vacancyText: string, title: string, applicationId: string | null, company: string | null, position: string | null, cvId: string | null, createdAt: number }` у `chrome.storage.session` під ключем `jt-handoff`; чинний 15 хвилин.
- Дозволи Chrome (`chrome.permissions.request/remove/contains`) викликає popup за кліком (жест користувача), оркестратор лише читає `contains`.

---

### Task 1: Чисті модулі правил (потік A)

**Files:**
- Create: `extension/autofill/field-matcher.js`, `consent-rules.js`, `button-classifier.js`, `form-scope.js`, `profile-values.js`, `fill-plan.js`, `blocked-sites.js`, `run-summary.js`
- Test: поруч `extension/autofill/<module>.test.js` для кожного

**Interfaces:**
- Produces:
  - `field-matcher.js`: `export const FIELD_KINDS`, `export function classifyField(d: FieldDescriptor): { kind: FieldKind, confidence: "high"|"low" }`, `export function isDeniedField(d: FieldDescriptor): boolean` (пароль, платіжні, капча, одноразовий код, прихований, `submit`, `button`, `image`)
  - `consent-rules.js`: `export function classifyConsent({ text: string, required: boolean }): { decision: "tick"|"warn"|"skip", reason: string }`
  - `button-classifier.js`: `export function classifyButton({ text: string, type: string, insideFormWithVisibleInputs: boolean, hasApplicationForm: boolean, hasStepEvidence: boolean }): "open"|"next"|"submit"|"other"`, `export function isClickable(kind: string): boolean` (true лише для `open`, `next`)
  - `form-scope.js`: `export function pickApplicationForm(forms: { hasPassword: boolean, isSearch: boolean, isReport: boolean, hasFile: boolean, hasTextarea: boolean, recognizedCount: number }[]): number | null`
  - `profile-values.js`: `export function buildFillValues(profile: ProfileDTO): FillValues` (`FillValues = { firstName, lastName, fullName, email, phone, street, postalCode, city, region, country, location, salary: { amount: number | null, text: string | null } }`, значення `string | null`), `export function valueForField(kind: FieldKind, d: FieldDescriptor, values: FillValues): string | null` (для `type=number` і kind `salary` повертає лише цифри суми; для телефону повертає національну частину, коли `nearText` містить код країни виду `(+380)`; `location` це `city` і `country` через кому, а коли країни немає лише `city`)
  - `fill-plan.js`: `export function buildFillPlan({ scan: Scan, values: FillValues, letter: string | null, cvChosen: boolean }): FillPlan` (не чіпає `filled:true`; лише `confidence:"high"`; лист лише у `coverLetter`; CV лише в найкращому полі `cv` (з позначкою `required`, інакше перше), решту `cv` пропускає; ticks лише `decision:"tick"` і не `checked`; warnings лише для `decision:"warn"`)
  - `blocked-sites.js`: `export function isBlockedHost(url: string): { blocked: boolean, reason: "linkedin"|"private"|null }`
  - `run-summary.js`: `export function buildSummary(report: RunReport): Summary`

- [ ] **Step 1: Тести** (кожен модуль у своєму файлі, дані зі спеціфікації розділ 8):
  - `field-matcher.test.js`: `autocomplete: "given-name"` дає `firstName/high`; `name:"email"` дає `email`; Binariks `name:"name", nearText:"Full Name"` дає `fullName`; `name:"location"` дає `location`; `name:"technology"` дає `other`; Zoho `name:"rec-form_36921000000003098", nearText:"First Name"` дає `firstName/high`, `nearText:"Last Name"` дає `lastName`, `nearText:"Email"` дає `email`; `textarea name:"message" placeholder:"Cover Letter"` дає `coverLetter`; Djinni `textarea id:"message", label:"Повідомлення"` дає `coverLetter`; Djinni `answer_173486` (довгий підпис питання) дає `other`; Djinni `flag_msg` textarea дає `other`; `type:"file"` з підписом «Resume \*» дає `cv`, з «Autofill Application» дає `other`, з «Others» дає `other`, з «Attach your CV» дає `cv`; `password`, `type:"hidden"`, `name:"card_number"` і `name:"q"` (пошук) дають `isDeniedField` true або `other`; слова EN, UK, RU (`ім'я`, `прізвище`, `телефон`, `имя`).
  - `consent-rules.test.js`: Binariks «Yes, I have read and agree to Binariks's Privacy Policy» (`required:false`) дає `tick`; «Я ознайомлений(а) і погоджуюсь з умовами використання» дає `tick`; Zoho «Consent to the processing of personal data for purposes of current and future recruitment processes» дає `warn`; «Information Clause In accordance with art. 13 ... Administrator inform you» дає `skip`; «Subscribe to our newsletter» дає `warn`; «I agree to share my data with third parties» дає `warn`; Djinni «Зберегти повідомлення як шаблон» дає `warn`; «Remember me» дає `warn`; порожній текст дає `skip`.
  - `button-classifier.test.js`: «Submit Application» type submit у формі з полями дає `submit`; «Надіслати відгук» дає `submit`; «Submit» дає `submit`; «Next» type submit у формі з полями **без** ознак кроків дає `submit`; «Next» з ознаками кроків дає `next`; «Далі» з ознаками дає `next`; «Відгукнутися на вакансію» без форми на сторінці дає `open`, з формою на сторінці дає `other` або `submit`; «Apply» всередині форми з полями дає `submit`; «Apply Now» поза формою без application form дає `open`; `isClickable("submit")` false.
  - `form-scope.test.js`: форма з паролем ніколи; пошукова; «report»; кілька кандидатів дає ту, що має найбільше `recognizedCount`; жодного кандидата дає `null`; DOU (пошук плюс вхід) дає `null`.
  - `profile-values.test.js` і `fill-plan.test.js`: `fullName` з імені й прізвища; `location` з міста й країни; `valueForField("phone", {nearText:"(+380)"}, ...)` віддає національну частину; `salary` для `type=number` це цифри; `buildFillPlan` не чіпає `filled:true`, не вписує `low`, ставить лише `tick`, збирає `warn` у warnings, повертає рівно одне CV-поле (`required` пріоритетно), лист лише в `coverLetter`.
  - `blocked-sites.test.js`: `https://www.linkedin.com/jobs/` і `https://uk.linkedin.com/` блокуються; `https://mail.google.com/` дає `private`; `https://djinni.co/` ні.
  - `run-summary.test.js`: повний успіх дає `tone:"done"` і `action:"review_and_submit"`; частковий дає `partial` з пунктами; `externalApply` ненульове й форми немає дає `handoff` і `continue_on_company_site`; `blocked:"linkedin"` дає `blocked`; `permissionMissing` без форми дає `needs_site` і `grant_site`; кожен ключ у виході є в списку ключів контракту.
- [ ] **Step 2: Реалізація** модулів за сигнатурами контракту. Словники правил EN, UK, RU (мій розсуд щодо RU) лише в цих модулях. Нічого не імпортує з `chrome.*` чи DOM.
- [ ] **Step 3: Для Остапа:** `npx vitest run extension/autofill` (не запускати агентам).

### Task 2: DOM-шар (потік B)

**Files:**
- Create: `extension/autofill/dom-labels.js`, `extension/autofill/content.js`, `extension/autofill/loader.js`
- Test: `extension/autofill/dom-labels.test.js`, `extension/autofill/content.test.js` (jsdom, `// @vitest-environment jsdom`)

**Interfaces:**
- Consumes: усе з Task 1 (`classifyField`, `isDeniedField`, `classifyConsent`, `classifyButton`, `pickApplicationForm`) за контрактом.
- Produces:
  - `dom-labels.js`: `export function describeField(el: Element): FieldDescriptor` (порядок підпису: `label for`, обгортка `label`, `aria-labelledby`, `aria-label`, `placeholder`, найближчий попередній текст у контейнері як `nearText`; `required` з `required`, `aria-required`, зірочка в підписі), `export function collectForms(doc: Document): { el: Element, fields: Element[], meta: { hasPassword, isSearch, isReport, hasFile, hasTextarea } }[]` (включно з «безформними» контейнерами, якщо поля поза `<form>`: група полів у найближчому спільному контейнері)
  - `content.js`: реєструє `chrome.runtime.onMessage` для протоколу контент-скрипта (`JT_SCAN`, `JT_FILL`, `JT_CLICK`, `JT_HIGHLIGHT_SUBMIT`) і експортує для тестів `export function scan(doc, win): Scan`, `export function fill(doc, win, payload): { filled, failed }`, `export function click(doc, id): { clicked, reason }`, `export function highlightSubmit(doc): { found, label }`
  - `loader.js`: класичний скрипт, ідемпотентний (`window.__jtAutofillLoaded`), робить `import(chrome.runtime.getURL("autofill/content.js"))`.

- [ ] **Step 1: Тести на фікстурах** (HTML-рядки, що відтворюють реальні форми зі спеціфікації розділ 8):
  - **Zoho:** поля з непрозорими `name="rec-form_..."` і підписом у сусідньому контейнері («First Name \*», «Last Name \*», «Email \*»), три `input type=file` з підписами «Autofill Application», «Resume \*», «Others»; два чекбокси (текст «current and future...» і «Information Clause»); `button type=submit` «Submit Application». Очікування: `scan` дає first/last/email `high`, CV лише в «Resume \*», `consents` без жодного `tick`, один `warn`, один `skip`, submit знайдено, **жодна кнопка не `open`/`next`**.
  - **Djinni:** `form#apply_form` з трьома `answer_*` textarea (required), `textarea#message` («Повідомлення»), чекбокс `save_msg_template`, `select[name=cv_file_upload_id]`, кнопка «Надіслати відгук»; друга форма «Повідомити про проблему» з `textarea[name=flag_msg]`. Очікування: `coverLetter` знайдено, `answer_*` kind `other`, чекбокс шаблону `warn`, друга форма ніколи не в області, `select` резюме не заповнюється.
  - **DOU:** форма пошуку (`input[name=q]`), форма входу (`input[type=email][name=username]`, `input[type=password]`), посилання `<a target=_blank href="https://dou.ua/goto/vacancy/?id=1">Відгукнутися на вакансію</a>`. Очікування: `hasApplicationForm:false`, `fields` порожні, `externalApply` містить `href`, кнопка відкриття має вид `open`.
  - **Binariks:** `input name=name` («Full Name»), `email`, `tel`, `location`, `technology`, `textarea[name=message][placeholder="Cover Letter"]`, `input type=file`, чекбокс «Yes, I have read and agree to Binariks's Privacy Policy», кнопка `Submit` type submit. Очікування: `fullName`, `email`, `phone`, `location` `high`, `technology` `other`, згода `tick`, submit знайдено.
  - `fill`: вписує значення через нативний setter і події `input` та `change` (перевірити лічильником подій), не змінює непорожнє поле, ставить `ticks`, для `select` вибирає опцію за підписом, для файлу створює `File` і встановлює `input.files` через `DataTransfer` (у jsdom допустима заглушка, перевірити ім'я файлу).
  - `click`: клікає `open` і `next`, **відмовляє** (`not_allowed`) для `submit` і `other`, навіть якщо `id` передано явно.
  - `highlightSubmit`: додає рамку кнопці відправки й прокручує до неї, **не** викликаючи `click` (шпигун на `click` не викликаний).
- [ ] **Step 2: Реалізація** за сигнатурами. Підпис за близькістю: найближчий попередній видимий текст у предках до 4 рівнів, без тексту самого поля. Мапа `id → елемент` у замиканні модуля. Невидимі, відключені, `readonly` елементи в `fields` не потрапляють. Нічого не логує в `console`.
- [ ] **Step 3: Для Остапа:** `npx vitest run extension/autofill` (не запускати агентам).

### Task 3: Оркестратор, API, manifest (потік C)

**Files:**
- Create: `extension/api.js`, `extension/autofill/orchestrator.js`
- Modify: `extension/background.js`, `extension/manifest.json`
- Test: `extension/api.test.js`, `extension/autofill/orchestrator.test.js` (лише чисті частини: вибір режиму, порядок кроків, формування запитів, обробка відповідей, з підстановкою `chrome`-заглушок)

**Interfaces:**
- Consumes: Task 1 (`buildFillPlan`, `buildFillValues`, `valueForField`, `buildSummary`, `isBlockedHost`, `classifyButton`/`isClickable`), протокол контент-скрипта з Task 2.
- Produces:
  - `api.js`: `export class AppError`, `export class SignInRequiredError`, `export async function request(path, init, timeoutMs)`, `export async function getJson(path)`, `export async function postJson(path, body)`, `export async function getBase64(path)` (байти PDF у base64), `export const TRACKER_URL` (реекспорт `config.js`); поведінка `request` ідентична нинішній з `popup.js` (кукі `credentials: "include"`, тайм-аут).
  - `orchestrator.js`: `export function registerOrchestrator()` (реєструє `chrome.runtime.onMessage` для протоколу popup і `chrome.tabs.onUpdated`, `chrome.tabs.onRemoved` для очищення станів), плюс чисті `export function chooseOrder(mode)` і `export function nextAction({ scan, stepsTaken, permissionGranted })`.
  - `manifest.json`: версія `0.3.0`, `background: { service_worker: "background.js", type: "module" }`, `host_permissions` додано `https://djinni.co/*`, `https://*.djinni.co/*`, `https://dou.ua/*`, `https://*.dou.ua/*`, `optional_host_permissions: ["https://*/*", "http://*/*"]`, `web_accessible_resources: [{ resources: ["autofill/*.js"], matches: ["<all_urls>"] }]`.
  - `background.js`: зберігає малювання іконки й викликає `registerOrchestrator()`.

- [ ] **Step 1: Тести:** `chooseOrder("fill_and_save")` це `["save","letter","fill"]`, `chooseOrder("fill")` це `["letter","fill"]`, `chooseOrder("save")` це `["save"]`; `nextAction`: без форми й без `open`-кнопки й без `externalApply` дає `stop_nothing`; без форми з `externalApply` дає `handoff`; без форми з `open`-кнопкою й дозволом дає `click_open`, без дозволу `needs_site`; з формою після заповнення й `next`-кнопкою дає `click_next`; після 8 кроків дає `stop_limit`; `api.js` повертає `SignInRequiredError` на 401 (з підстановкою `fetch`); `request` перериває за тайм-аутом.
- [ ] **Step 2: Реалізація запуску** (порядок для `fill_and_save` з розділу 7.4 спеціфікації): блок-перевірка; дозвіл; ін'єкція `loader.js`; `JT_SCAN`; профіль (`GET /api/profile`) і значення; збереження заявки (наявний `POST /api/applications/from-page` з тілом, як у поточному `popup.js`) і з відповіді `application` береться компанія, посада, `jobPostingText`; лист (`POST /api/profile/cover-letter` з `vacancyText`, `company`, `position`, `cvId`) лише коли є поле `coverLetter` і вакансійний текст схожий на вакансію (`looksLikeJobPage`); CV (`GET /api/profile/cvs/<id>/file` у base64) лише коли є поле `cv` і CV обрано; `buildFillPlan`; `JT_FILL`; цикл кроків до 8 за `nextAction` з очікуванням зміни сторінки; наприкінці `JT_HIGHLIGHT_SUBMIT`; `PATCH /api/applications/<id>` з `coverLetterText` і `expectedUpdatedAt` лише коли лист вставлено, заявку збережено **і в ній ще немає** `coverLetterText`; `buildSummary`; запис стану в `storage.session` на кожній фазі. Режим `fill` бере текст вакансії зі сторінки, де запуск почався (`pageText` скану), і тримає його в стані запуску; якщо він не схожий на вакансію, лист пропускається. Скасування (`JT_RUN_CANCEL`) зупиняє цикл між кроками. Передача DOU: `JT_OPEN_EXTERNAL` відкриває `externalApply.href`, пише `Handoff` і ставить `chrome.action.setBadgeText({ tabId: newTabId, text: "→" })`.
- [ ] **Step 3: Для Остапа:** `npx vitest run extension` (не запускати агентам).

### Task 4: Інтерфейс popup (потік D)

**Files:**
- Modify: `extension/popup.html`, `extension/popup.js`, `extension/popup.css`, `extension/strings.js`, `extension/strings.test.js`

**Interfaces:**
- Consumes: протокол popup і service worker; `api.js` з Task 3; `buildSummary` ключі зі списку контракту.
- Produces: нова зона «Автозаповнення» у popup за станами спеціфікації 4.1 і розділу 9: кнопки «Заповнити і зберегти», «Лише заповнити», «Зберегти»; вибір CV (список з `GET /api/profile/cvs`, за замовчуванням основне, лише з текстом не вимагається, бо тут потрібен файл); рядок дозволу сайту з кнопками «Дозволити на цьому сайті» (`chrome.permissions.request({ origins: [origin + "/*"] })` за кліком) і «Забути цей сайт» (`chrome.permissions.remove`); панель підсумку: заголовок, пункти, одна дія; кнопка «Скасувати» під час запуску; кнопка «Перейти й продовжити» для передачі DOU; на новій вкладці з наявним `handoff` popup починається з «Продовжити відгук на <вакансію>». Popup після відкриття запитує `JT_PROBE` і `JT_RUN_GET`, підписується на `chrome.storage.onChanged` для `jt-run:<tabId>`. `popup.js` також переключається на `api.js` замість власних `request`, `AppError`, `SignInRequiredError` (поведінка наявного потоку «Track application» не змінюється).
- Рядки: усі ключі `run.*` з контракту плюс ключі нових кнопок і підписів, EN і UK без тире, `strings.test.js` оновлено (збіг ключів, відсутність довгого й короткого тире в UK).

- [ ] **Step 1: Тести:** `strings.test.js` перевіряє, що кожен ключ контракту `run.*` існує в EN і UK й що UK не містить тире.
- [ ] **Step 2: Реалізація** інтерфейсу в стилі наявного (CSS-змінні, `prefers-reduced-motion`, клавіатурна доступність, `aria-live` для підсумку).
- [ ] **Step 3: Для Остапа:** `npx vitest run extension`; ручна перевірка: завантажити розпаковане розширення з `extension/`, відкрити Zoho, Djinni, Binariks, DOU (кроки перевірки в кінці).

---

## Ручна перевірка (Остап, після зеленого `npx vitest run extension`)

1. `chrome://extensions`, режим розробника, «Завантажити розпаковане», каталог `extension/`. Оновіть розширення після змін.
2. **Binariks:** відкрити сторінку вакансії, у popup «Лише заповнити»: заповнено «Full Name», Email, Phone, Location, лист, CV; згода з політикою поставлена; «Technology» порожнє; кнопка «Submit» підсвічена, **не натиснута**.
3. **Zoho:** на «I'm interested» дозволити сайт, «Лише заповнити»: First/Last/Email, CV у «Resume \*», згоди **не** поставлені (попередження про «current and future»), «Submit Application» підсвічена.
4. **Djinni:** лише поле «Повідомлення» з листом, шаблон не поставлений, питання роботодавця порожні, «Надіслати відгук» підсвічена.
5. **DOU:** на сторінці вакансії popup пропонує «Відгук залишають на сайті компанії. Перейти і продовжити?», кнопка відкриває нову вкладку з міткою «→», на новій вкладці popup пропонує «Продовжити відгук».
6. **LinkedIn:** popup пише, що тут розширення не працює.
7. «Заповнити і зберегти» на Binariks: заявка з'являється в трекері, у ній `coverLetterText`; повторний запуск каже «вже була» і не перезаписує лист.
