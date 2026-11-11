export function readVacancyPane(withText) {
  const body = document.body;
  if (!body) return null;
  const APPLY = /apply|aplikuj|bewerb|postuler|candidatar|candidatura|solicitar|відгукн|откликн|податис|подати заявку/i;
  const MAX_HEADER_DEPTH = 6;
  const MAX_HEADER_CHARS = 1500;
  const MIN_PANE_CHARS = 600;
  const bodyLength = withText ? (body.innerText || "").length : 0;
  const shown = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const labelOf = (element) =>
    (element.innerText || element.value || element.getAttribute("aria-label") || "").trim();
  const headingIn = (root) => {
    for (const selector of ["h1", "h2", "[role='heading']"]) {
      const found = [...root.querySelectorAll(selector)].find(
        (element) => shown(element) && (element.innerText || "").trim().length >= 3,
      );
      if (found) return found;
    }
    return null;
  };
  const controls = [
    ...document.querySelectorAll("button, a[href], [role='button'], input[type='submit'], input[type='button']"),
  ].filter((element) => {
    const label = labelOf(element);
    return label.length > 0 && label.length <= 40 && APPLY.test(label) && shown(element);
  });

  let best = null;
  for (const control of controls) {
    let header = control.parentElement;
    let depth = 0;
    while (header && header !== body && depth < MAX_HEADER_DEPTH && !headingIn(header)) {
      header = header.parentElement;
      depth += 1;
    }
    if (!header || header === body || (header.innerText || "").length > MAX_HEADER_CHARS) continue;
    const heading = headingIn(header);
    if (!heading) continue;

    const columnWidth = header.getBoundingClientRect().width * 1.3;
    let pane = header;
    while (pane.parentElement && pane.parentElement !== body) {
      const parent = pane.parentElement;
      if ((pane.innerText || "").length >= MIN_PANE_CHARS && parent.getBoundingClientRect().width > columnWidth) break;
      pane = parent;
    }
    const paneText = pane.innerText || "";
    const headingText = heading.innerText.trim();
    const title = headingText.replace(/\s+/g, " ").slice(0, 200);
    const at = paneText.indexOf(headingText);
    const before = at > 0 ? paneText.slice(Math.max(0, at - 80), at) : "";
    const source = `${before}|${title}`.toLowerCase().replace(/\s+/g, " ").trim();
    let hash = 5381;
    for (let index = 0; index < source.length; index += 1) hash = ((hash * 33) ^ source.charCodeAt(index)) >>> 0;
    const usable = withText && paneText.length >= MIN_PANE_CHARS && paneText.length < bodyLength * 0.85;
    const size = parseFloat(getComputedStyle(heading).fontSize) || 0;
    if (best && best.size >= size) continue;
    best = { size, element: pane, pane: { id: hash.toString(36), title, text: usable ? paneText : "" } };
  }
  if (!best) return null;

  const wanted = best.pane.title.toLowerCase();
  let listed = false;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && !listed; node = walker.nextNode()) {
    if (best.element.contains(node)) continue;
    listed = (node.nodeValue || "").replace(/\s+/g, " ").trim().toLowerCase() === wanted;
  }
  return { ...best.pane, listed };
}

export function withVacancyPane(page, pane) {
  if (!page || !pane || !pane.id) return page;
  const pageTitle = page.title || "";
  const title = pane.title && !pageTitle.toLowerCase().includes(pane.title.toLowerCase()) ? pane.title : pageTitle;
  const narrower = pane.text && pane.text.length < (page.pageText || "").length;
  return {
    ...page,
    vacancyId: pane.id,
    title,
    pageText: narrower ? pane.text : page.pageText,
  };
}

export async function runVacancyPane(tabId, withText) {
  try {
    const [entry] = await chrome.scripting.executeScript({ target: { tabId }, func: readVacancyPane, args: [withText] });
    return entry && entry.result ? entry.result : null;
  } catch {
    return null;
  }
}
