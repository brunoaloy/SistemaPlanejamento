const $ = (id) => document.getElementById(id);
const hora = (value) => value ? new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "—";
const recente = (value, minutes) => !!value && Date.now() - new Date(value).getTime() < minutes * 60000;
const ponto = (id, nivel) => { $(id).className = "ponto " + nivel; };

async function render() {
  const { stats = {}, page = {}, key = "" } = await chrome.storage.local.get(["stats", "page", "key"]);
  const server = stats.server || {};
  const sigaAberto = recente(page.at, 3);
  const listaOk = recente(stats.listAt, 15);

  ponto("p-servidor", stats.serverOk ? "ok" : "erro");
  $("servidor").textContent = !key ? "sem chave" : stats.serverOk ? `conectado (${hora(stats.serverAt)})` : "sem resposta";
  ponto("p-siga", sigaAberto && !page.sessionLost ? "ok" : "erro");
  $("siga").textContent = page.sessionLost ? "pediu login de novo" : sigaAberto ? "aberta e conectada" : "fechada ou sem resposta";
  ponto("p-lista", listaOk ? "ok" : "aviso");
  $("lista").textContent = stats.listAt ? `${stats.listRead ?? 0} atividades às ${hora(stats.listAt)}` : "ainda não leu";

  $("outbox").textContent = (stats.queued||0)+" envios · "+(stats.queuedPhotos||0)+" fotos";
  $("capture").textContent = hora(server.list_captured_at||stats.listCapturedAt);
  $("activities").textContent = server.recent_activities ?? "—";
  $("concluded").textContent = server.recent_concluded ?? "—";
  $("missing").textContent = server.recent_missing_photos ?? "—";
  $("divergence").textContent = server.recent_divergences ?? "—";
  const buscaAtiva = sigaAberto && !page.sessionLost; // captura ao abrir a atividade no SIGA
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
  if(stats.failed) dicas.push(stats.failed+" envio(s) rejeitado(s), preservado(s) na fila. Verificar agora tenta novamente.");
  if(stats.queued) dicas.push("Envios guardados nesta máquina. A extensão tenta entregar quando o servidor voltar.");
  if (page.sessionLost) dicas.push("O SIGA pediu login. Clique em Abrir o SIGA e entre com a sua conta.");
  else if (!sigaAberto) dicas.push("Abra o SIGA (Console Alocação) neste Chrome e faça login.");
  else dicas.push("As fotos são baixadas quando os detalhes de uma atividade concluída são abertos no SIGA.");
  if (buscaAtiva && !listaOk) dicas.push("A lista só chega quando o SIGA carrega a lista do \"setup manutenção\" (ao abrir a lista ou apertar F5 nela). Com a aba em segundo plano, a extensão a atualiza a cada 10 minutos.");
  $("dica").style.display = dicas.length ? "block" : "none";
  $("dica").textContent = dicas.join(" ");

  const erros = [...(stats.errors || []), ...(sigaAberto ? page.errors || [] : [])].slice(-5);
  $("secao-erros").style.display = erros.length ? "block" : "none";
  $("erros").textContent = erros.join("\n");

  const geral = $("geral");
  if (!key || !stats.serverOk) { geral.className = "erro"; geral.textContent = "Desconectada"; }
  else if (buscaAtiva && listaOk && !stats.queued) { geral.className = "ok"; geral.textContent = "Conectada"; }
  else { geral.className = "aviso"; geral.textContent = "Parcial"; }
  if (!key) $("config").open = true;
}

chrome.storage.local.get(["server", "key", "keepOpen"]).then((data) => {
  $("keep").checked = data.keepOpen !== false;
  $("server").value = data.server || "http://192.168.45.152:8766";
  $("key").value = data.key || "";
});
$("keep").addEventListener("change", () => chrome.storage.local.set({ keepOpen: $("keep").checked }));
$("abrir").addEventListener("click", () => chrome.runtime.sendMessage({ type: "abrir-siga" }));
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
