// Roda dentro da página do SIGA (Oracle Field Service).
// 1. Lista: lê a resposta da lista de atividades que a página já pede (m=Grid&a=get) e repete esse pedido a cada minuto.
// 2. Fotos: lê os formulários de fotografia que chegam na sincronização (m=sync) e baixa as fotos pelo link de download.
// 3. Busca automática: para as atividades concluídas que o sistema ainda não tem, repete a sincronização
//    SÓ DE LEITURA do próprio SIGA (sem fila de ações), uma atividade por vez.
(() => {
  const LIST_REFRESH_MS = 60000;
  const FETCH_GAP_MS = 8000;
  // Desligado: o SIGA encerra a sessão (SESSION_DESTROYED) quando a sincronização é repetida.
  const AUTO_FETCH = false;
  const MAX_ORIGINAL = 10 * 1024 * 1024;
  let lastList = null;     // último pedido da lista: url, método, corpo e cabeçalhos
  let pullTemplate = null; // último pedido de sincronização só de leitura feito pela página
  const queue = [];        // atividades a buscar: { aid, date }
  const queued = new Set();
  const sentPhotos = new Set();
  const state = (window.__sigaPonteDebug = { syncs: 0, forms: 0, files: 0, sent: 0, checked: 0, current: null, errors: [] });

  const post = (message) => window.postMessage(message, window.location.origin);
  const report = () => post({ __sigaEstado: true, templateReady: !!pullTemplate, listReady: !!lastList, queue: queue.length,
    current: state.current, sent: state.sent, checked: state.checked, errors: state.errors.slice(-3) });
  const fail = (text) => { state.errors.push(`${new Date().toLocaleTimeString("pt-BR")} ${String(text).slice(0, 140)}`); if (state.errors.length > 10) state.errors.shift(); };

  // ---------- Lista de atividades ----------
  const orderOf = (row) => {
    const preferred = String(row["2165"] || "").trim();
    if (/^\d{10}$/.test(preferred)) return preferred;
    for (const value of Object.values(row)) {
      const text = String(value ?? "").trim();
      if (/^600\d{7}$/.test(text)) return text;
    }
    return "";
  };
  const publishList = (text) => {
    let data;
    try { data = JSON.parse(text); } catch { return; }
    const rows = Array.isArray(data?.activitiesRows) ? data.activitiesRows : null;
    if (!rows) return;
    const activities = rows.map((row) => ({
      aid: String(row.aid || ""),
      order: orderOf(row),
      team: String(row.pname || ""),
      date: String(row._v?.D || data.currentResourceDate || ""),
      status: String(row.astatus || ""),
      start: String(row.ETA || ""),
      end: String(row.end_time || ""),
      lat: row.acoord_y ?? row._v?.y ?? null,
      lng: row.acoord_x ?? row._v?.x ?? null,
    })).filter((item) => item.aid && item.order);
    post({ __sigaPonte: true, activities, total: rows.length });
  };

  // ---------- Fotos ----------
  const toBase64 = async (blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  };
  const resize = async (blob, maxSide, quality) => {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.convertToBlob({ type: "image/jpeg", quality });
  };
  const photoFiles = (form) => {
    let values;
    try { values = typeof form.form_data === "string" ? JSON.parse(form.form_data) : form.form_data; } catch { return []; }
    // Campos de arquivo ficam como { "<entidade>": { "<campo>": { "v": "{...file_id...}" } } }, em qualquer nível.
    const files = [];
    const walk = (node, key, depth) => {
      if (!node || typeof node !== "object" || depth > 12) return;
      for (const [prop, cell] of Object.entries(node)) {
        if (/^\d+$/.test(key) && /^\d+$/.test(prop) && typeof cell?.v === "string" && cell.v.includes("file_id")) {
          try { files.push({ entity: key, prop, file: JSON.parse(cell.v) }); } catch { /* campo sem arquivo */ }
        } else {
          walk(cell, prop, depth + 1);
        }
      }
    };
    walk(values, "", 0);
    return files;
  };
  // Lê a resposta de sincronização, envia as fotos novas e devolve quantas fotos cada atividade tem.
  const collectPhotos = async (text) => {
    const found = {};
    let data;
    try { data = JSON.parse(text); } catch { return found; }
    state.syncs++;
    const forms = data?.delta?.FormData;
    if (!forms || typeof forms !== "object") return found;
    for (const form of Object.values(forms)) {
      if (!/foto/i.test(String(form?.form_label || "")) || !form.activity_id) continue;
      const aid = String(form.activity_id);
      const files = photoFiles(form);
      state.forms++; state.files += files.length;
      found[aid] = (found[aid] || 0) + files.length;
      for (const { entity, prop, file } of files) {
        if (!file?.file_id || sentPhotos.has(file.file_id)) continue;
        sentPhotos.add(file.file_id);
        const url = `/index.php?m=attribute&a=download&sentity=11&eid=${encodeURIComponent(form.form_data_id)}` +
          `&attr_id=${entity}.${prop}&fid=${file.file_id}&ts=${Date.now()}`;
        try {
          const response = await fetch(url, { credentials: "include" });
          if (!response.ok) throw new Error(`download ${response.status}`);
          const original = await response.blob();
          const isJpeg = /jpe?g/i.test(original.type) || /\.jpe?g/i.test(String(file.name || ""));
          const full = isJpeg && original.size <= MAX_ORIGINAL ? original : await resize(original, 3000, 0.85);
          const thumb = await resize(original, 480, 0.7);
          post({ __sigaFoto: true, aid, file_id: String(file.file_id), form: String(form.form_label),
            name: String(file.name || "").replace(/,.*$/, ""), image: await toBase64(full), thumb: await toBase64(thumb) });
          state.sent++;
        } catch (error) { sentPhotos.delete(file.file_id); fail(`foto ${file.file_id}: ${error}`); }
      }
    }
    return found;
  };

  // ---------- Busca automática ----------
  const isPullOnly = (body) => body instanceof FormData && body.has("aids") && body.has("requestedAid") &&
    ![...body.keys()].some((key) => key.startsWith("queue"));
  const fetchActivity = (item) => new Promise((resolve) => {
    if (!pullTemplate) return resolve(null);
    const body = new FormData();
    for (const [key, value] of pullTemplate.entries) {
      if (key === "aids") body.append(key, "[]"); // como o SIGA faz ao abrir uma atividade: com a lista vazia ele devolve os formulários
      else if (key === "requestedAid") body.append(key, item.aid);
      else if (key === "requestedDate" && /^\d{4}-\d{2}-\d{2}$/.test(item.date || "")) body.append(key, item.date);
      else body.append(key, value);
    }
    if (!isPullOnly(body)) return resolve(null); // nunca envia fila de ações
    const request = new XMLHttpRequest();
    request.__sigaReplay = true;
    request.addEventListener("load", () => { if (request.status === 401 || request.status === 403 || /SESSION_DESTROYED/i.test(request.responseText || "")) lastList = null; });
    request.open("POST", pullTemplate.url, true);
    for (const [name, value] of pullTemplate.headers) request.setRequestHeader(name, value);
    request.onload = () => resolve(request.status === 200 ? request.responseText : null);
    request.onerror = () => resolve(null);
    request.send(body);
  });
  let working = false;
  const work = async () => {
    if (!AUTO_FETCH || working || !pullTemplate) return;
    working = true;
    try {
      while (queue.length && pullTemplate) {
        const item = queue.shift();
        state.current = item.aid; report();
        const text = await fetchActivity(item);
        if (text === null) { fail(`atividade ${item.aid}: o SIGA não respondeu`); queued.delete(item.aid); }
        else {
          const found = await collectPhotos(text);
          post({ __sigaChecado: true, aid: item.aid, found: found[item.aid] || 0 });
          state.checked++;
        }
        state.current = null; report();
        await new Promise((done) => setTimeout(done, FETCH_GAP_MS));
      }
    } finally { working = false; report(); }
  };
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.__sigaPedido !== true || !Array.isArray(event.data.items)) return;
    for (const item of event.data.items) {
      const aid = String(item?.aid || "");
      if (/^\d{1,15}$/.test(aid) && !queued.has(aid)) { queued.add(aid); queue.push({ aid, date: String(item.date || "") }); }
    }
    report();
    void work();
  });

  // ---------- Interceptação dos pedidos da própria página ----------
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  const setHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__sigaUrl = String(url);
    this.__sigaMethod = method;
    this.__sigaHeaders = [];
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (this.__sigaHeaders) this.__sigaHeaders.push([name, value]);
    return setHeader.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const url = this.__sigaUrl || "";
    if (url.includes("m=sync") && !this.__sigaReplay) {
      if (isPullOnly(body)) {
        const first = !pullTemplate;
        pullTemplate = { url, headers: this.__sigaHeaders, entries: [...body.entries()].filter(([, value]) => typeof value === "string") };
        if (first) { report(); void work(); }
      }
      this.addEventListener("load", () => { if (this.status === 200) void collectPhotos(this.responseText); });
    }
    if (url.includes("m=Grid") && url.includes("a=get")) {
      if (!this.__sigaReplay) lastList = { url, method: this.__sigaMethod, body, headers: this.__sigaHeaders };
      this.addEventListener("load", () => { if (this.status === 200) publishList(this.responseText); });
    }
    return send.apply(this, arguments);
  };

  setInterval(() => {
    if (!lastList || document.hidden) return;
    const request = new XMLHttpRequest();
    request.__sigaReplay = true;
    request.addEventListener("load", () => { if (request.status === 401 || request.status === 403 || /SESSION_DESTROYED/i.test(request.responseText || "")) lastList = null; });
    request.open(lastList.method, lastList.url, true);
    for (const [name, value] of lastList.headers) request.setRequestHeader(name, value);
    request.send(lastList.body);
  }, LIST_REFRESH_MS);
  setInterval(report, 20000);
  report();
})();
