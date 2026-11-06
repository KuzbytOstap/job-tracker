const MIN_RECOGNIZED_FIELDS = 2;

function isCandidate(form) {
  if (form.hasPassword || form.isSearch || form.isReport || form.isSubscribe || form.isContact) return false;
  return Boolean(form.hasFile || form.hasTextarea || form.recognizedCount >= MIN_RECOGNIZED_FIELDS);
}

export function pickApplicationForm(forms) {
  let best = null;
  forms.forEach((form, index) => {
    if (!isCandidate(form)) return;
    if (best === null || form.recognizedCount > forms[best].recognizedCount) best = index;
  });
  return best;
}
