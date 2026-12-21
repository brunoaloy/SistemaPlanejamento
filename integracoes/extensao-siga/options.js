const $ = (id) => document.getElementById(id);
const hora = (value) => value ? new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "—";
const recente = (value, minutes) => !!value && Date.now() - new Date(value).getTime() < minutes * 60000;
const ponto = (id, nivel) => { $(id).className = "ponto " + nivel; };

async function render() {
  const { stats = {}, page = {}, key = "" } = await chrome.storage.local.get(["stats", "page", "key"]);
  const server = stats.server || {};
  const sigaAberto = recente(page.at, 3);
  const listaOk = recente(stats.listAt, 5);

  ponto("p-servidor", stats.serverOk ? "ok" : "erro");
  $("servidor").textContent = !key ? "sem chave" : stats.serverOk ? `conectado (${hora(stats.serverAt)})` : "sem resposta";
  ponto("p-siga", sigaAberto ? "ok" : "erro");
  $("siga").textContent = sigaAberto ? "aberta" : "fechada ou sem login";
  ponto("p-lista", listaOk ? "ok" : "aviso");
  $("lista").textContent = stats.listAt ? `${stats.listRead ?? 0} atividades às ${hora(stats.listAt)}` : "ainda não leu";

  const buscaAtiva = sigaAberto; // captura ao abrir a atividade no SIGA
  ponto("p-busca", buscaAtiva ? "ok" : "aviso");
  $("busca").textContent = buscaAtiva ? "ao abrir a atividade" : "aguardando o SIGA";
  $("agora").textContent = page.current ? `atividade ${page.current}` : "—";
  $("fila").textContent = sigaAberto ? String(page.queue ?? 0) : "—";
  $("pendentes").textContent = server.auto_fetch === false ? "Busca automática desativada" : (server.pending ?? "—");
  $("total").textContent = server.photos !== undefined ? `${server.photos} (${server.photos_mb} MB)` : "—";
  $("hoje").textContent = server.photos_today ?? "—";
  $("ultima").textContent = server.last_photo_at ? new Date(server.last_photo_at).toLocaleString("pt-BR") : "—";

  const dicas = [];
  if (!key) dicas.push("Abra Configuração e informe a chave de integração.");
  else if (!stats.serverOk) dicas.push("O Sistema de Planejamento não respondeu. Confira se o servidor está ligado e na mesma rede.");
  if (!sigaAberto) dicas.push("Abra o SIGA (Console Alocação) neste Chrome e faça login.");
  else dicas.push("As fotos são baixadas quando os detalhes de uma atividade concluída são abertos no SIGA.");
  if (sigaAberto && !listaOk) dicas.push("Para atualizar a lista, deixe uma aba do SIGA na visão em lista do grupo \"setup manutenção\".");
  $("dica").style.display = dicas.length ? "block" : "none";
  $("dica").textContent = dicas.join(" ");

  const erros = [...(stats.errors || []), ...(sigaAberto ? page.errors || [] : [])].slice(-5);
  $("secao-erros").style.display = erros.length ? "block" : "none";
  $("erros").textContent = erros.join("\n");

  const geral = $("geral");
  if (!key || !stats.serverOk) { geral.className = "erro"; geral.textContent = "Desconectada"; }
  else if (buscaAtiva && listaOk) { geral.className = "ok"; geral.textContent = "Conectada"; }
  else { geral.className = "aviso"; geral.textContent = "Parcial"; }
  if (!key) $("config").open = true;
}

chrome.storage.local.get(["server", "key"]).then((data) => {
  $("server").value = data.server || "http://192.168.45.152:8766";
  $("key").value = data.key || "";
});
$("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ server: $("server").value.trim(), key: $("key").value.trim() });
  await chrome.runtime.sendMessage({ type: "verificar-agora" });
  render();
});
$("verificar").addEventListener("click", async () => {
  $("verificar").disabled = true; $("verificar").textContent = "Verificando…";
  await chrome.runtime.sendMessage({ type: "verificar-agora" });
  $("verificar").disabled = false; $("verificar").textContent = "Verificar agora";
  render();
});
chrome.storage.onChanged.addListener(render);
render();
setInterval(render, 5000);
