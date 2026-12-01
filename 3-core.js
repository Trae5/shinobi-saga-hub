/* Shinobi Saga Hub (up131) - pure helpers shared by the page, the preview and the tests. No network, no DOM. */
(function (root) {
  "use strict";
  var C = {};
  C.GAME_URL = "https://trae5.github.io/shinobi-legacy-2/classic/";
  C.UPDATES_URL = "https://trae5.github.io/shinobi-legacy-2/classic/updates.json";
  C.LIFE_URL = "https://trae5.github.io/shinobi-life-unbound/";
  C.HUB_URL = "https://trae5.github.io/shinobi-saga-hub/";
  C.API = "https://shinobi-legacy.sotrixy08.workers.dev";

  // Escape text before it goes into innerHTML. The worker already escapes on write, so text from it is decoded
  // once (unesc) and escaped again here: no double "&amp;amp;", and nothing from a post can become markup.
  C.esc = function (s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  C.unesc = function (s) {
    return String(s == null ? "" : s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  };
  C.text = function (s) { return C.esc(C.unesc(s)); };
  // post body: escape, then turn line breaks into <br> and plain https links into safe anchors
  C.body = function (s) {
    var t = C.text(s);
    t = t.replace(/https:\/\/(?:(?!&(?:quot|#39|lt|gt);)[^\s<>"']){3,200}/g, function (u) {
      var clean = u.replace(/[.,!?)]+$/, ""), tail = u.slice(clean.length);
      return '<a href="' + clean + '" target="_blank" rel="noopener noreferrer nofollow">' + clean + "</a>" + tail;
    });
    return t.replace(/\n/g, "<br>");
  };

  // ---- update log rules: never anything about Story Mode; hide entries/items that start with "Soul Society:"
  var LEAD = /^[\s\u2000-\u2BFF\u2E00-\u2E7F\u3000-\u303F\uFE0F\u200D\uD83C-\uDBFF\uDC00-\uDFFF*\-\u2022.:#>|_~`"'()\[\]]+/;
  C.stripLead = function (s) { return String(s == null ? "" : s).replace(LEAD, ""); };
  C.isStory = function (s) { return /story[\s_-]*mode/i.test(String(s == null ? "" : s)); };
  C.isSoulSociety = function (s) { return /^soul\s*society\s*:/i.test(C.stripLead(s)); };
  // Shelved Bleach-world content (Soul Society / Bleach world): also hidden, since it is shelved and uses another
  // series' names. Set HubCore.HIDE_SHELVED = false to show those lines again (the two rules above always apply).
  C.HIDE_SHELVED = true;
  C.isShelved = function (s) { return /\bsoul\s*society\b|\bbleach\s*world\b|\bhueco\s*mundo\b|\bgotei\b|\bespada\b|\bquincy\b|\bkarakura\b/i.test(String(s == null ? "" : s)); };
  C.hideItem = function (s) { return C.isStory(s) || C.isSoulSociety(s) || (C.HIDE_SHELVED && C.isShelved(s)); };
  C.filterUpdates = function (data) {
    var list = data && Array.isArray(data.entries) ? data.entries : Array.isArray(data) ? data : [];
    var out = [];
    list.forEach(function (e) {
      if (!e || typeof e !== "object") return;
      var head = [e.v, e.title, e.name, e.date].filter(Boolean).join(" ");
      if (C.isStory(head) || C.isSoulSociety(e.title || e.name || "")) return;
      var items = (Array.isArray(e.items) ? e.items : []).filter(function (it) { return typeof it === "string" && it.trim() && !C.hideItem(it); });
      if (!items.length) return;
      out.push({ v: String(e.v || ""), date: String(e.date || ""), items: items });
    });
    return { version: out.length ? out[0].v : String((data && data.version) || ""), entries: out };
  };

  // ---- server status (worker /api/status) to a small label; its free-text message passes the same rules
  C.statusLabel = function (s) {
    if (!s || typeof s !== "object") return { state: "unknown", text: "Status unavailable", note: "" };
    var note = typeof s.message === "string" && !C.hideItem(s.message) ? s.message.slice(0, 160) : "";
    if (s.shutdown || s.maintenance) {
      var until = s.until ? new Date(s.until) : null;
      return { state: "maint", text: "Maintenance" + (until && !isNaN(until) ? " until " + until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""), note: note };
    }
    return { state: "up", text: "Servers online", note: note };
  };

  C.ago = function (t, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - t) / 1000));
    if (s < 45) return "just now"; if (s < 3600) return Math.round(s / 60) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago"; if (s < 86400 * 30) return Math.round(s / 86400) + "d ago";
    return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
  };
  C.newId = function (rnd) {
    var a = "0123456789abcdefghijklmnopqrstuvwxyz", id = "g-", k = "", cr = typeof crypto !== "undefined" && crypto.getRandomValues ? crypto : null;
    // the private key k is what proves "this is me" to the server, so use the browser's secure random numbers when there are any
    var r = rnd || (cr ? function () { var u = new Uint32Array(1); cr.getRandomValues(u); return u[0] / 4294967296; } : Math.random);
    for (var i = 0; i < 20; i++) id += a[Math.floor(r() * 36)];
    for (var j = 0; j < 40; j++) k += a[Math.floor(r() * 36)];
    return { uid: id, k: k };
  };
  C.LABELS = {
    game: { legacy: "Shinobi Legacy", life: "Life Unbound", both: "Both games", community: "Community" },
    cat: { gameplay: "Gameplay", ui: "Menus & UI", saves: "Saves", performance: "Performance", crash: "Crash", balance: "Balance", other: "Other",
      content: "New content", social: "Social", qol: "Quality of life", update: "Game update", patch: "Patch notes", peek: "Sneak peek",
      upcoming: "Upcoming feature", maintenance: "Maintenance", event: "Event", dev: "Dev update" },
    sev: { minor: "Minor", moderate: "Moderate", breaking: "Game-breaking" },
    status: { open: "Open", confirmed: "Confirmed", fixed: "Fixed", wontfix: "Won't fix", idea: "Idea", planned: "Planned", done: "Done", declined: "Declined" },
  };
  C.label = function (kind, v) { return (C.LABELS[kind] && C.LABELS[kind][v]) || ""; };

  if (typeof module !== "undefined" && module.exports) module.exports = C; else root.HubCore = C;
})(typeof window !== "undefined" ? window : this);
