(() => {
  const loadedRuntime = window.__jtAutofillRuntime;
  const orphaned = !loadedRuntime || !loadedRuntime.id;
  if (!window.__jtAutofillLoaded || orphaned) {
    window.__jtAutofillRuntime = chrome.runtime;
    window.__jtAutofillLoaded = import(`${chrome.runtime.getURL("autofill/content.js")}?v=${Date.now()}`).then(
      () => true,
      () => {
        window.__jtAutofillLoaded = null;
        return false;
      },
    );
  }
  return window.__jtAutofillLoaded;
})();
