// Liga a página do SIGA ao Sistema de Planejamento e guarda o estado para o painel da extensão.
const DEFAULT_SERVER = "http://192.168.45.152:8766";
const SIGA_URL = "https://equatorialenergia.fs.ocs.oraclecloud.com/*";

const settings = async () => {
  const { server = DEFAULT_SERVER, key = "" } = await chrome.storage.local.get(["server", "key"]);
  return { base: server.replace(/\/$/, ""), key };
};
const call = async (path, body) => {
  const { base, key } = await settings();
  if (!key) throw new Error("Informe a chave de integração.");
  const response = await fetch(base + path, body === undefined
    ? { headers: { "X-Integracao-Chave": key } }
    : { method: "POST", headers: { "Content-Type": "application/json", "X-Integracao-Chave": key }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Erro ${response.status}`);
  return result;
};
const remember = async (patch) => {
  const { stats = {} } = await chrome.storage.local.get("stats");
  await chrome.storage.local.set({ stats: { ...stats, ...patch } });
};
const logError = async (text) => {
  const { stats = {} } = await chrome.storage.local.get("stats");
  const errors = [...(stats.errors || []), `${new Date().toLocaleTimeString("pt-BR")} ${text}`].slice(-5);
  await chrome.storage.local.set({ stats: { ...stats, errors } });
};

// Selo no ícone: verde quando tudo responde, laranja quando falta algo, vermelho quando o servidor não responde.
async function updateBadge() {
  const { stats = {}, page = {} } = await chrome.storage.local.get(["stats", "page"]);
  const fresh = (value, minutes) => value && Date.now() - new Date(value).getTime() < minutes * 60000;
  let text = "OK", color = "#16a34a";
  if (!stats.serverOk) { text = "!"; color = "#dc2626"; }
  else if (!fresh(page.at, 3) || !page.templateReady || !fresh(stats.listAt, 5)) { text = "…"; color = "#f59e0b"; }
  if (stats.serverOk && page.queue) text = String(Math.min(page.queue, 99));
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
}

// Ciclo: confere o servidor e manda as atividades concluídas sem fotos para a aba do SIGA.
async function cycle() {
  try {
    const status = await call("/api/integrations/siga/status");
    await remember({ serverOk: true, serverAt: new Date().toISOString(), server: status });
    const { page = {} } = await chrome.storage.local.get("page");
    if (page.templateReady && status.pending) {
      const { items } = await call("/api/integrations/siga/pending");
      const tabs = await chrome.tabs.query({ url: SIGA_URL });
      const target = tabs.find((tab) => tab.id === page.tabId) || tabs[0];
      if (target && items.length) await chrome.tabs.sendMessage(target.id, { type: "siga-pending", items }).catch(() => {});
    }
  } catch (error) {
    await remember({ serverOk: false, serverAt: new Date().toISOString() });
    await logError(`Servidor: ${error.message}`);
  }
  await updateBadge();
}

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create("ciclo", { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("ciclo", { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === "ciclo") void cycle(); });

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === "siga-activities" && Array.isArray(message.activities)) void sendList(message.activities, message.total);
  else if (message?.type === "siga-photo" && message.photo) void sendPhoto(message.photo);
  else if (message?.type === "siga-checked") void call("/api/integrations/siga/checked", { aid: String(message.aid), found: Number(message.found) || 0 }).catch((e) => logError(`Verificação: ${e.message}`));
  else if (message?.type === "siga-state") {
    void chrome.storage.local.set({ page: { ...message.state, at: new Date().toISOString(), tabId: sender.tab?.id } }).then(updateBadge);
  } else if (message?.type === "verificar-agora") {
    void cycle().then(() => reply({ ok: true }));
    return true;
  }
});

async function sendList(activities, total) {
  try {
    const result = await call("/api/integrations/siga", { activities });
    await remember({ listAt: new Date().toISOString(), listRead: total, listSaved: result.saved, serverOk: true });
  } catch (error) {
    await logError(`Lista: ${error.message}`);
  }
  await updateBadge();
}

async function sendPhoto(photo) {
  try {
    const result = await call("/api/integrations/siga/photos", photo);
    const { stats = {} } = await chrome.storage.local.get("stats");
    if (result.saved) await remember({ photosSent: (stats.photosSent || 0) + 1, lastPhotoAt: new Date().toISOString() });
  } catch (error) {
    await logError(`Foto ${photo.file_id}: ${error.message}`);
  }
}
