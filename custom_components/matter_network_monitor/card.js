class MatterMonitorCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.hours = 24;
    this.mode = "Alle";
  }
  setConfig(config) {
    this.config = config;
    this.refs = [];
  }
  getCardSize() {
    return 8;
  }
  set hass(hass) {
    this.h = hass;
    const main =
      hass.states[this.config.entity || "sensor.matter_network_health"];
    const refs = [
      main,
      ...(main?.attributes.links || []).map(
        (id) =>
          hass.states[this.config.nodes?.[id] || "sensor.matter_link_" + id],
      ),
    ];
    if (
      refs.length === this.refs.length &&
      refs.every((v, i) => v === this.refs[i])
    )
      return;
    this.refs = refs;
    this.draw();
  }
  draw() {
    const root = this.shadowRoot;
    const old = root.querySelector("section")?.scrollTop || 0;
    const opened = new Set(
      [...root.querySelectorAll("details[open]")].map((d) => d.id),
    );
    root.replaceChildren();
    function add(parent, tag, text, cls) {
      const el = document.createElement(tag);
      if (text != null) el.textContent = text;
      if (cls) el.className = cls;
      parent.append(el);
      return el;
    }
    const card = add(root, "ha-card");
    add(
      root,
      "style",
      `
      ha-card{padding:18px;color:var(--primary-text-color,#182f41);font:14px/1.45 system-ui;display:block}
      header,nav,summary,.line{display:flex;align-items:center;gap:8px;justify-content:space-between}
      h2{font-size:19px;letter-spacing:-.4px;margin:0}strong{font-size:24px;color:var(--primary-color,#147d78)}
      small,aside{color:var(--secondary-text-color,#667580);font-size:12px;display:block}
      nav{margin:12px 0;justify-content:flex-start;flex-wrap:wrap}
      button{border:0;color:inherit;padding:7px 12px;border-radius:20px;cursor:pointer;background:var(--secondary-background-color,#edf1f4)}
      .active{color:white;background:#096f70}
      article{display:grid;grid-template-columns:repeat(4,1fr);margin:14px 0;gap:5px}
      article div{padding:9px 3px;text-align:center;border-radius:12px;background:var(--secondary-background-color,#edf1f4);font-size:18px}
      figure{height:48px;display:flex;margin:8px 0;align-items:end;gap:2px}
      i{flex:1;background:#249b8d;border-radius:3px;min-height:2px}
      p{font-size:13px;border-left:3px solid #e29a37;padding:5px 10px;margin:8px 0;overflow-wrap:anywhere}
      section{max-height:420px;overflow:auto}
      summary{cursor:pointer;padding:11px 1px;border-top:1px solid var(--divider-color,#dce5eb)}
      summary div{flex:1;overflow-wrap:anywhere}summary::-webkit-details-marker{display:none}
      b{height:10px;width:10px;display:inline-block;border-radius:50%;flex:none}
      aside{padding:0 0 12px 18px;overflow-wrap:anywhere}
      .mesh{display:grid;grid-template-columns: minmax(0,1fr) 12% minmax(0,1fr);align-items:center;row-gap:5px;margin:12px 0}
      .mesh div{height:3px;grid-column:2}
      .mesh span{border-radius:8px;padding:7px;background:var(--secondary-background-color,#edf1f4);text-align:center}
      .mesh span:first-child{grid-column:1;align-self:stretch;display:grid;align-content:center}
      .line{justify-content:flex-start;padding:4px 0}
    `,
    );
    const [main, ...nodes] = this.refs;
    let top = add(card, "header");
    add(top, "h2", "Matter · Netzwerk");
    if (!main || main.state === "unavailable") {
      add(
        card,
        "p",
        "Überwachung nicht verfügbar. Matter-Server und Entität prüfen.",
      );
      return;
    }
    const a = main.attributes;
    add(top, "strong", /^\d+$/.test(main.state) ? main.state + " %" : "–");
    if (!a.ready)
      add(card, "small", "Startphase · Benachrichtigungen pausiert");
    if (!a.map_available)
      add(
        card,
        "p",
        "Keine Karte verfügbar. Nur die Erreichbarkeit wird überwacht.",
      );
    let stats = add(card, "article");
    for (const [k, t] of [
      ["total", "Geräte"],
      ["offline", "Offline"],
      ["weak", "Schwach"],
      ["borders", "Border-R."],
    ])
      add(add(stats, "div", a[k] ?? "–"), "small", t);
    const tabs = (values, key, fmt) => {
      let nav = add(card, "nav");
      for (const v of values) {
        const el = add(nav, "button", fmt(v), v === this[key] ? "active" : "");
        el.onclick = () => {
          this[key] = v;
          this.draw();
        };
      }
    };
    tabs([24, 168, 720], "hours", (v) =>
      v === 24 ? "24 Std." : v / 24 + " Tage",
    );
    const fig = add(card, "figure");
    const size = this.hours === 24 ? 1 : 24,
      vals = (a.trend || []).slice(-this.hours);
    for (let i = 0; i < vals.length; i += size) {
      const points = vals.slice(i, i + size).filter(Number.isFinite);
      let bar = add(fig, "i");
      const date = new Date(Date.now() - (vals.length - i - 1) * 3600000);
      bar.title = date.toLocaleString("de-DE", {
        dateStyle: "short",
        timeStyle: "short",
      });
      if (!points.length) {
        bar.style.background = "#97a4ad";
        bar.title += " · keine Daten";
        continue;
      }
      let val = Math.min(...points);
      bar.style.height = val + "%";
      bar.title += " · " + val + " %";
      if (val < 100) bar.style.background = val < 90 ? "#cf5353" : "#de952e";
    }
    add(
      card,
      "small",
      "Netzwerkindex · Minimum je " +
        (size === 1 ? "Stunde" : "24 Std.") +
        " · Grau = keine Daten",
    );
    for (const t of a.tips || []) add(card, "p", t);
    tabs(["Alle", "Auffällig", "Thread", "Router"], "mode", (v) => v);
    const section = add(card, "section");
    const color = (q) =>
      ["#ce4252", "#df6734", "#d49d24", "#179884"][q] || "#8899a6";
    const rank = (r) =>
      !r.online ? 0 : r.weak || r.unstable ? 1 : (r.quality ?? 4);
    let rows = nodes
      .filter((n) => n && n.state !== "unavailable")
      .map((n) => n.attributes)
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    for (const r of rows) {
      if (
        (this.mode === "Auffällig" && rank(r) > 1) ||
        (this.mode === "Thread" && r.network !== "thread") ||
        (this.mode === "Router" && !["router", "leader"].includes(r.role))
      )
        continue;
      let d = add(section, "details");
      d.id = "node" + r.node_id;
      d.open = opened.has(d.id);
      let s = add(d, "summary");
      add(s, "b").style.background = r.online ? color(r.quality) : "#ce4252";
      add(
        add(s, "div", r.name),
        "small",
        [r.area, r.floor, r.network, "#" + r.node_id]
          .filter(Boolean)
          .join(" · "),
      );
      add(
        s,
        "span",
        !r.online
          ? "Offline"
          : r.rssi != null
            ? r.rssi + " dBm"
            : ["Kein Link", "Schwach", "Mittel", "Stark"][r.quality] ||
              "Online",
      );
      let sub = add(d, "aside");
      add(
        sub,
        "div",
        r.failures + " Ausfälle und " + r.moves + " Nachbarwechsel in 24 Std.",
      );
      if (r.frame_error != null || r.message_error != null)
        add(
          sub,
          "div",
          "Höchste Fehlerquote · Frames " +
            (r.frame_error ?? "–") +
            " % · Nachrichten " +
            (r.message_error ?? "–") +
            " %",
        );
      if (r.since)
        add(
          sub,
          "div",
          "Offline seit " + new Date(r.since * 1000).toLocaleString("de-DE"),
        );
      add(
        sub,
        "div",
        (r.role || "Rolle unbekannt") +
          " · " +
          r.neighbors +
          " direkte Nachbarn",
      );
      if (r.links?.length) {
        const mesh = add(sub, "div", null, "mesh");
        const origin = add(mesh, "span", r.name);
        origin.style.gridRow = "1 / span " + r.links.length;
        for (const [index, link] of r.links.entries()) {
          const wire = add(mesh, "div");
          wire.style.background = color(link.quality);
          wire.style.gridRow = index + 1;
          const dest = add(mesh, "span", link.name);
          dest.style.gridRow = index + 1;
          dest.style.gridColumn = 3;
        }
      }
      for (const link of r.links || []) {
        let line = add(sub, "div", null, "line");
        add(line, "b").style.background = color(link.quality);
        add(
          line,
          "span",
          "↔ " +
            link.name +
            " · " +
            (["Kein Link", "Schwach", "Mittel", "Stark"][link.quality] ||
              "Unbekannt") +
            (link.rssi == null ? "" : " · " + link.rssi + " dBm"),
        );
      }
    }
    if (!section.children.length)
      add(section, "small", "Keine passenden Geräte");
    section.scrollTop = old;
  }
}
if (!customElements.get("matter-network-monitor"))
  customElements.define("matter-network-monitor", MatterMonitorCard);
