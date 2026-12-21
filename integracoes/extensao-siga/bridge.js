// Ponte entre a página do SIGA (hook.js) e a extensão (background.js).
window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data) return;
  const data = event.data;
  if (data.__sigaPonte === true) {
    chrome.runtime.sendMessage({ type: "siga-activities", activities: data.activities, total: data.total });
  } else if (data.__sigaFoto === true) {
    const { aid, file_id, form, name, image, thumb } = data;
    chrome.runtime.sendMessage({ type: "siga-photo", photo: { aid, file_id, form, name, image, thumb } });
  } else if (data.__sigaChecado === true) {
    chrome.runtime.sendMessage({ type: "siga-checked", aid: data.aid, found: data.found });
  } else if (data.__sigaEstado === true) {
    const { templateReady, listReady, queue, current, sent, checked, errors } = data;
    chrome.runtime.sendMessage({ type: "siga-state", state: { templateReady, listReady, queue, current, sent, checked, errors } });
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "siga-pending" && Array.isArray(message.items)) {
    window.postMessage({ __sigaPedido: true, items: message.items }, window.location.origin);
  }
});
