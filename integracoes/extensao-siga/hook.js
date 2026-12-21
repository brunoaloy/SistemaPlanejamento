// Roda dentro da página do SIGA. Lê a resposta da lista de atividades que a própria
// página já pede ao servidor (m=Grid&a=get) e repete esse mesmo pedido a cada minuto.
(() => {
  const REFRESH_MS = 60000;
  let last = null; // último pedido da lista: url, corpo e cabeçalhos

  const orderOf = (row) => {
    const preferred = String(row["2165"] || "").trim();
    if (/^\d{10}$/.test(preferred)) return preferred;
    for (const value of Object.values(row)) {
      const text = String(value ?? "").trim();
      if (/^600\d{7}$/.test(text)) return text;
    }
    return "";
  };

  const publish = (text) => {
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
    window.postMessage({ __sigaPonte: true, activities, total: rows.length }, window.location.origin);
  };

  // Fotos: quando o SIGA sincroniza os detalhes de uma atividade, a resposta traz os
  // formulários enviados (delta.FormData). Para cada foto dos formulários de fotografia,
  // baixa o arquivo pelo mesmo link do botão de download, reduz e repassa à extensão.
  const sentPhotos = new Set();
  const debug = (window.__sigaPonteDebug = { syncs: 0, forms: 0, files: 0, sent: 0, errors: [] });
  const shrink = async (blob) => {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.7 });
    const bytes = new Uint8Array(await small.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  };
  const collectPhotos = async (text) => {
    let data;
    try { data = JSON.parse(text); } catch { return; }
    const forms = data?.delta?.FormData;
    debug.syncs++;
    if (!forms || typeof forms !== "object") return;
    for (const form of Object.values(forms)) {
      if (!/foto/i.test(String(form?.form_label || "")) || !form.activity_id) continue;
      let values;
      try { values = typeof form.form_data === "string" ? JSON.parse(form.form_data) : form.form_data; } catch { continue; }
      // Procura em qualquer nível campos { "<entidade>": { "<campo>": { "v": "{...file_id...}" } } }.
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
      debug.forms++; debug.files += files.length;
      for (const { entity, prop, file } of files) {
        {
          if (!file?.file_id || sentPhotos.has(file.file_id)) continue;
          sentPhotos.add(file.file_id);
          const url = `/index.php?m=attribute&a=download&sentity=11&eid=${encodeURIComponent(form.form_data_id)}` +
            `&attr_id=${entity}.${prop}&fid=${file.file_id}&ts=${Date.now()}`;
          try {
            const response = await fetch(url, { credentials: "include" });
            if (!response.ok) { sentPhotos.delete(file.file_id); continue; }
            const image = await shrink(await response.blob());
            window.postMessage({ __sigaFoto: true, aid: String(form.activity_id), file_id: String(file.file_id),
              form: String(form.form_label), name: String(file.name || "").replace(/,.*$/, ""), image }, window.location.origin);
            debug.sent++;
          } catch (error) { sentPhotos.delete(file.file_id); debug.errors.push(String(error).slice(0, 120)); }
        }
      }
    }
  };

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
    if (this.__sigaUrl && this.__sigaUrl.includes("m=sync")) {
      this.addEventListener("load", () => { if (this.status === 200) void collectPhotos(this.responseText); });
    }
    if (this.__sigaUrl && this.__sigaUrl.includes("m=Grid") && this.__sigaUrl.includes("a=get")) {
      if (!this.__sigaReplay) last = { url: this.__sigaUrl, method: this.__sigaMethod, body, headers: this.__sigaHeaders };
      this.addEventListener("load", () => { if (this.status === 200) publish(this.responseText); });
    }
    return send.apply(this, arguments);
  };

  setInterval(() => {
    if (!last) return;
    const request = new XMLHttpRequest();
    request.__sigaReplay = true;
    request.open(last.method, last.url, true);
    for (const [name, value] of last.headers) request.setRequestHeader(name, value);
    request.send(last.body);
  }, REFRESH_MS);
})();
