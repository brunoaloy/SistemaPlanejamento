// Envia as atividades ao Sistema de Planejamento e guarda o resultado para a tela de opções.
const DEFAULT_SERVER = "http://192.168.45.152:8766";

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "siga-photo" && message.photo) { void forwardPhoto(message.photo); return; }
  if (message?.type !== "siga-activities" || !Array.isArray(message.activities)) return;
  void forward(message.activities, message.total);
});

async function forwardPhoto(photo) {
  const { server = DEFAULT_SERVER, key = "", photosSent = 0 } = await chrome.storage.local.get(["server", "key", "photosSent"]);
  if (!key) return;
  try {
    const response = await fetch(server.replace(/\/$/, "") + "/api/integrations/siga/photos", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Integracao-Chave": key },
      body: JSON.stringify(photo),
    });
    if (response.ok) await chrome.storage.local.set({ photosSent: photosSent + 1, lastPhotoAt: new Date().toISOString() });
  } catch {
    // O servidor fora do ar não deve interromper a leitura do SIGA.
  }
}

async function forward(activities, total) {
  const { server = DEFAULT_SERVER, key = "" } = await chrome.storage.local.get(["server", "key"]);
  const status = { at: new Date().toISOString(), read: total, sent: activities.length };
  if (!key) {
    await chrome.storage.local.set({ lastStatus: { ...status, ok: false, message: "Informe a chave de integração." } });
    return;
  }
  try {
    const response = await fetch(server.replace(/\/$/, "") + "/api/integrations/siga", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Integracao-Chave": key },
      body: JSON.stringify({ activities }),
    });
    const result = await response.json().catch(() => ({}));
    await chrome.storage.local.set({
      lastStatus: { ...status, ok: response.ok, message: response.ok ? `${result.saved} atividade(s) gravada(s).` : result.error || `Erro ${response.status}` },
    });
  } catch (error) {
    await chrome.storage.local.set({ lastStatus: { ...status, ok: false, message: "Servidor do sistema inacessível." } });
  }
}
