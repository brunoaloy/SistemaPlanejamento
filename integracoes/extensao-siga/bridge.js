// Repassa à extensão o que hook.js leu na página do SIGA.
window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data || event.data.__sigaPonte !== true) return;
  chrome.runtime.sendMessage({ type: "siga-activities", activities: event.data.activities, total: event.data.total });
});
