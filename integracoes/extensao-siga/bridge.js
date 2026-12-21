// Repassa à extensão o que hook.js leu na página do SIGA.
window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data.__sigaPonte === true) {
    chrome.runtime.sendMessage({ type: "siga-activities", activities: event.data.activities, total: event.data.total });
  } else if (event.data.__sigaFoto === true) {
    const { aid, file_id, form, name, image } = event.data;
    chrome.runtime.sendMessage({ type: "siga-photo", photo: { aid, file_id, form, name, image } });
  }
});
