const MIN_RECOGNIZED_FIELDS = 2;
const MIN_QUESTION_FIELDS = 2;

function isQuestionStep(form) {
  const questions = form.questionCount ?? 0;
  return questions > 0 && questions + (form.recognizedCount ?? 0) >= MIN_QUESTION_FIELDS && Boolean(form.hasProgressAction);
}

function isCandidate(form) {
  if (form.hasPassword || form.isSearch || form.isReport || form.isSubscribe || form.isContact) return false;
  return Boolean(
    form.hasFile || form.hasTextarea || form.recognizedCount >= MIN_RECOGNIZED_FIELDS || isQuestionStep(form),
  );
}

function formScore(form) {
  return form.recognizedCount + (form.fieldCount ?? 0) / 2;
}

export function pickApplicationForm(forms) {
  let best = null;
  forms.forEach((form, index) => {
    if (!isCandidate(form)) return;
    if (best === null || formScore(form) > formScore(forms[best])) best = index;
  });
  return best;
}

export function pickAnyForm(forms) {
  let best = null;
  forms.forEach((form, index) => {
    if (form.hasPassword || form.isSearch || form.isReport || form.isSubscribe || form.inPageChrome) return;
    if (!(form.fieldCount > 0)) return;
    if (best === null || form.fieldCount > forms[best].fieldCount) best = index;
  });
  return best;
}
