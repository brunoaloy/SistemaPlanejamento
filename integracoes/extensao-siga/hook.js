// Roda dentro da página do SIGA (Oracle Field Service).
// 1. Lista: lê a resposta da lista de atividades que a página já pede (m=Grid&a=get) sem repetir pedidos: o SIGA recusa reenvios (SESSION_DESTROYED).
// 2. Fotos: lê os formulários de fotografia que chegam na sincronização (m=sync) e baixa as fotos pelo link de download.
// 3. A captura só é considerada concluída após a extensão persistir o envio na fila local.
(() => {
  const MAX_ORIGINAL = 10 * 1024 * 1024;
  let lastList = false;    // a página já carregou a lista nesta aba
  try { sessionStorage.removeItem("__sigaPonteLista"); } catch { /* sobra da versão 1.5.0 */ }
  let syncObserved = false;
  const sentPhotos = new Set();
  const state = (window.__sigaPonteDebug = { syncs: 0, forms: 0, files: 0, sent: 0, checked: 0, current: null, errors: [] });

  const post = (message) => window.postMessage(message, window.location.origin);
  const transmit = message => new Promise((resolve,reject)=>{
    const requestId=crypto.randomUUID();
    const listener=event=>{
      if(event.source!==window||event.origin!==location.origin||event.data?.__sigaAck!==true||event.data.requestId!==requestId)return;
      clearTimeout(timer);window.removeEventListener("message",listener);
      if(event.data.ok)resolve();else reject(new Error(event.data.error||"Fila local indisponível."));
    };
    const timer=setTimeout(()=>{window.removeEventListener("message",listener);reject(new Error("A extensão não confirmou a captura."))},15000);
    window.addEventListener("message",listener);post({...message,requestId});
  });
  // Sem sessão, o SIGA mostra a tela de login: a extensão só avisa, nunca preenche nem envia.
  const loginPage = () => [...document.querySelectorAll('input[type="password"]')].some((field) => field.offsetParent !== null);
  let usedAt = 0;          // último uso da aba pela pessoa, para não recarregar por cima de algo em andamento
  for (const name of ["keydown", "pointerdown", "wheel"]) window.addEventListener(name, () => { usedAt = Date.now(); }, { capture: true, passive: true });
  const report = () => post({ __sigaEstado: true, usedAt, templateReady: syncObserved, listReady: !!lastList, sessionLost: !!state.sessionLost || loginPage(), queue: 0,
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
      // Só é confiável a ordem da coluna "Número da Ordem" (2165); a busca em outras colunas é palpite.
      order_verified: /^\d{10}$/.test(String(row["2165"] || "").trim()),
      team: String(row.pname || ""),
      date: String(row._v?.D || data.currentResourceDate || ""),
      status: String(row.astatus || ""),
      start: String(row.ETA || ""),
      end: String(row.end_time || ""),
      lat: row.acoord_y ?? row._v?.y ?? null,
      lng: row.acoord_x ?? row._v?.x ?? null,
    })).filter((item) => item.aid && item.order);
    if(activities.length)void transmit({__sigaPonte:true,activities,total:rows.length,captured_at:new Date().toISOString()}).catch(error=>{fail(error.message);report()});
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
    bitmap.close();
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
          await transmit({ __sigaFoto: true, aid, file_id: String(file.file_id), form: String(form.form_label),
            name: String(file.name || "").replace(/,.*$/, ""), image: await toBase64(full), thumb: await toBase64(thumb) });
          state.sent++; report();
        } catch (error) { sentPhotos.delete(file.file_id); fail(`foto ${file.file_id}: ${error}`); report(); }
      }
    }
    return found;
  };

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
      syncObserved=true;
      this.addEventListener("load", () => { if (this.status === 200) void collectPhotos(this.responseText); });
    }
    if (url.includes("m=Grid") && url.includes("a=get")) {
      lastList = true;
      // Só lê a lista que a própria página pede. O SIGA recusa pedidos repetidos (SESSION_DESTROYED).
      this.addEventListener("load", () => {
        const text = this.responseText || "";
        const lost = this.status === 401 || this.status === 403 || /SESSION_DESTROYED/.test(text.slice(0, 200));
        if (lost !== !!state.sessionLost) { state.sessionLost = lost; report(); }
        if (this.status === 200 && !lost) publishList(text);
      });
    }
    return send.apply(this, arguments);
  };

  setInterval(report, 20000);
  window.addEventListener("load", () => setTimeout(report, 1500));
  report();
})();
