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
