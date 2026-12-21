const server = document.getElementById("server");
const key = document.getElementById("key");
const status = document.getElementById("status");

function show(last) {
  if (!last) return;
  status.className = last.ok ? "ok" : "erro";
  status.textContent = `Último envio: ${new Date(last.at).toLocaleTimeString("pt-BR")}\n` +
    `${last.read} atividade(s) lidas no SIGA · ${last.sent} com ordem\n${last.message}`;
}

chrome.storage.local.get(["server", "key", "lastStatus"]).then((data) => {
  server.value = data.server || "http://192.168.45.152:8766";
  key.value = data.key || "";
  show(data.lastStatus);
});
chrome.storage.onChanged.addListener((changes) => { if (changes.lastStatus) show(changes.lastStatus.newValue); });
document.getElementById("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ server: server.value.trim(), key: key.value.trim() });
  status.className = "ok";
  status.textContent = "Configuração salva. O próximo envio acontece em até 1 minuto.";
});
