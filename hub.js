/* Shinobi Saga Hub (up131) - page logic. Talks to the game worker's /api/hub/* routes. No third-party backend, no trackers.
   Every piece of user text goes through HubCore.text() / HubCore.body() before it touches innerHTML. */
(function () {
  "use strict";
  var C = window.HubCore, d = document, W = window;
  var $ = function (s, r) { return (r || d).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || d).querySelectorAll(s)); };
  var E = C.esc, T = C.text;
  var MOCK = typeof W.HUB_MOCK === "function" ? W.HUB_MOCK : null;
  var SECTIONS = [["home", "Home"], ["activity", "Activity"], ["discussions", "Discussions"], ["bugs", "Bugs"], ["features", "Features"], ["news", "News"],
    ["chat", "Chat"], ["trending", "Trending"], ["members", "Members"], ["search", "Search"], ["profile", "Profile"], ["admin", "Admin"]];
  var BOARDS = {
    discussions: { title: "Discussions", desc: "Talk strategy, share builds, or just hang out.", noun: "discussion", games: ["legacy", "life", "both", "community"] },
    bugs: { title: "Bug Reports", desc: "Something broken? Tell us what happened and how to make it happen again.", noun: "bug report", games: ["legacy", "life"] },
    features: { title: "Feature Ideas", desc: "Ideas that would make the games better. Like the ones you want most.", noun: "idea", games: ["legacy", "life", "both"] },
    news: { title: "Announcements", desc: "News from the team.", noun: "announcement", games: ["legacy", "life", "both", "community"] },
  };
  var AVS = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"];
  var REASONS = [["spam", "Spam"], ["harassment", "Harassment"], ["inappropriate", "Inappropriate"], ["misinformation", "Misinformation"], ["other", "Other"]];

  // ------------------------------------------------------------------ state
  function load(k, dflt) { try { var v = JSON.parse(W.localStorage.getItem(k)); return v == null ? dflt : v; } catch (e) { return dflt; } }
  function save(k, v) { try { W.localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var me = load("ssh_me", null);
  if (!me || !/^g-[0-9a-z]{12,32}$/.test(me.uid || "") || !me.k) { me = C.newId(); me.joined = false; save("ssh_me", me); }
  var adminKey = ""; try { adminKey = W.sessionStorage.getItem("ssh_adm") || ""; } catch (e) {}
  var S = { sec: "home", online: null, feed: null, boards: {}, open: {}, updates: null, status: null, members: null, logShown: 8, filt: {}, viewMember: null, chatTimer: 0, lastChat: 0 };

  // ------------------------------------------------------------------ network
  function timeoutFetch(url, opt, ms) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null, t;
    if (ctl) { opt = opt || {}; opt.signal = ctl.signal; t = setTimeout(function () { ctl.abort(); }, ms || 9000); }
    return fetch(url, opt).finally(function () { clearTimeout(t); });
  }
  function api(method, op, data) {
    data = data || {};
    var p;
    if (MOCK) p = Promise.resolve(MOCK(method, op, JSON.parse(JSON.stringify(data))));
    else if (method === "GET") {
      var qs = Object.keys(data).filter(function (k) { return data[k] != null && data[k] !== ""; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(data[k]); }).join("&");
      p = timeoutFetch(C.API + "/api/hub/" + op + (qs ? "?" + qs : ""), { method: "GET", cache: "no-store" }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); });
    } else {
      p = timeoutFetch(C.API + "/api/hub/" + op, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); });
    }
    return p.then(function (r) { setOnline(true); return r; }, function () { setOnline(false); return { s: 0, j: { error: "offline" } }; });
  }
  function authed(o) { o = o || {}; o.uid = me.uid; o.k = me.k; return o; }
  function setOnline(v) {
    if (S.online === v) return; S.online = v;
    var n = $("#note");
    if (v) { n.classList.remove("show"); return; }
    n.innerHTML = "Community posts are taking a short break right now. The Play button and the update log still work, and this page keeps trying on its own.";
    n.classList.add("show");
  }
  function getUpdates() {
    var fb = function () { return C.filterUpdates(W.HUB_FALLBACK_UPDATES || { entries: [] }); };
    if (MOCK) return Promise.resolve(C.filterUpdates(W.HUB_MOCK_UPDATES || W.HUB_FALLBACK_UPDATES || { entries: [] }));
    return timeoutFetch(C.UPDATES_URL, { cache: "no-store" }, 8000).then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { var f = C.filterUpdates(j); if (!f.entries.length) throw 0; f.live = true; return f; }).catch(fb);
  }
  function getStatus() {
    if (MOCK) return Promise.resolve(W.HUB_MOCK_STATUS || null);
    return timeoutFetch(C.API + "/api/status", { cache: "no-store" }, 7000).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  // ------------------------------------------------------------------ bits
  function toast(m) { var t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove("show"); }, 2600); }
  function avSrc(a) { a = AVS.indexOf(a) >= 0 ? a : "a1"; return (W.HUB_AV && W.HUB_AV[a]) || "avatars/" + a + ".svg"; }
  function av(a, cls) { return '<img class="av ' + (cls || "") + '" alt="" loading="lazy" src="' + E(avSrc(a)) + '">'; }
  function ago(t) { return C.ago(t, Date.now()); }
  function err(r, fallback) {
    if (r.s === 0) return toast("Can't reach the community server right now");
    if (r.j && r.j.join) { toast("Pick a display name first"); go("profile"); return; }
    toast((r.j && r.j.error) || fallback || "Something went wrong");
  }
  function needName() { if (me.joined) return false; toast("Pick a display name first"); go("profile"); return true; }
  function chips(p) {
    var h = "";
    if (p.pin) h += '<span class="chip gold">📌 Pinned</span>';
    if (p.status) { var st = p.status; h += '<span class="chip ' + (st === "fixed" || st === "done" ? "ok" : st === "wontfix" || st === "declined" ? "bad" : st === "planned" || st === "confirmed" ? "gold" : "") + '">' + E(C.label("status", st)) + "</span>"; }
    if (p.game) h += '<span class="chip">' + E(C.label("game", p.game)) + "</span>";
    if (p.cat) h += '<span class="chip">' + E(C.label("cat", p.cat)) + "</span>";
    if (p.sev) h += '<span class="chip ' + (p.sev === "breaking" ? "bad" : "") + '">' + E(C.label("sev", p.sev)) + "</span>";
    if (p.tag) h += '<span class="chip">' + E({ pc: "PC", mobile: "Mobile", both: "PC + Mobile" }[p.tag] || "") + "</span>";
    if (p.tags) h += String(T(p.tags)).split(/[,#]/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 5).map(function (x) { return '<span class="chip">#' + x + "</span>"; }).join("");
    return h ? '<div class="chips">' + h + "</div>" : "";
  }

  // ------------------------------------------------------------------ nav / routing
  function navHtml() {
    var c = (S.feed && S.feed.counts) || {};
    return SECTIONS.filter(function (s) { return s[0] !== "admin" || adminKey; }).map(function (s) {
      var n = c[s[0]] ? '<span class="n">' + E(c[s[0]]) + "</span>" : "";
      return '<a href="#' + s[0] + '" data-sec="' + s[0] + '"' + (S.sec === s[0] ? ' class="on" aria-current="page"' : "") + ">" + E(s[1]) + n + "</a>";
    }).join("");
  }
  function drawNav() { $("#nav").innerHTML = navHtml(); var on = $("#nav .on"); if (on && on.scrollIntoView) try { on.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {} }
  function go(sec) { if (location.hash !== "#" + sec) location.hash = sec; else route(); }
  function route() {
    var h = (location.hash || "#home").slice(1), parts = h.split("/"), sec = parts[0];
    if (!SECTIONS.some(function (s) { return s[0] === sec; })) sec = "home";
    S.sec = sec; if (sec === "members") S.viewMember = parts[1] && /^g-[0-9a-z]{12,32}$/.test(parts[1]) ? parts[1] : null;
    if (BOARDS[sec] && parts[1]) S.open[sec + ":" + parts[1]] = true;
    $$(".sec").forEach(function (el) { el.classList.toggle("on", el.id === "s-" + sec); });
    drawNav(); render(sec);
    if (sec === "chat") startChat(); else stopChat();
    try { W.scrollTo(0, 0); } catch (e) {}
  }

  // ------------------------------------------------------------------ renderers
  function render(sec) {
    if (sec === "home") return renderHome();
    if (sec === "activity") return refreshFeed().then(renderActivity);
    if (BOARDS[sec]) return renderBoard(sec);
    if (sec === "chat") return renderChat();
    if (sec === "trending") return refreshFeed().then(renderTrending);
    if (sec === "members") return renderMembers();
    if (sec === "search") return renderSearch();
    if (sec === "profile") return renderProfile();
    if (sec === "admin") return renderAdmin();
  }
  function refreshFeed() {
    return api("GET", "feed", { uid: me.uid }).then(function (r) { if (r.s === 200) { S.feed = r.j; drawNav(); } return S.feed; });
  }

  function statusHtml() {
    var L = C.statusLabel(S.status);
    return '<div class="card"><h3>Server status</h3><div class="pill ' + L.state + '"><i></i><span>' + E(L.text) + "</span></div>" +
      (L.note ? '<p class="small mu" style="margin:8px 0 0">' + E(L.note) + "</p>" : "") + "</div>";
  }
  function logHtml(n, withMore) {
    var u = S.updates; if (!u) return '<div class="empty">Loading the update log…</div>';
    if (!u.entries.length) return '<div class="empty">No updates to show yet.</div>';
    var h = '<div class="log">' + u.entries.slice(0, n).map(function (e) {
      return '<div class="ent"><span class="v">' + E(e.v) + '</span><span class="d">' + E(e.date) + "</span><ul>" + e.items.map(function (it) { return "<li>" + E(it) + "</li>"; }).join("") + "</ul></div>";
    }).join("") + "</div>";
    if (withMore && u.entries.length > n) h += '<div style="text-align:center;margin-top:8px"><button class="btn ghost sm" data-act="moreLog">Show older updates</button></div>';
    if (!u.live) h += '<p class="small mu" style="margin:8px 0 0">Showing the saved copy of the update log; the live one will appear when it loads.</p>';
    return h;
  }
  function renderHome() {
    var el = $("#s-home"), c = (S.feed && S.feed.counts) || {}, latestV = S.updates && S.updates.entries[0] ? S.updates.entries[0].v : "";
    el.innerHTML =
      '<div class="card hero"><h1>Shinobi <span>Saga</span> Hub</h1><p>The home of the Shinobi Saga games. Jump in, catch the latest updates, report bugs, pitch ideas and chat with other players.</p>' +
      '<div class="heroBtns"><a class="btn gold big" target="_blank" rel="noopener" href="' + E(C.GAME_URL) + '">▶ Play Shinobi Legacy</a>' +
      '<a class="btn ghost" href="#news">What\'s new' + (latestV ? " · " + E(latestV) : "") + "</a></div></div>" +
      '<div class="grid games" style="margin-top:12px">' +
      '<div class="card game"><span class="tag">Live</span><h3>Shinobi Legacy: Remastered</h3><p class="mu small" style="margin:0">A 3D ninja action RPG in your browser. Train techniques, take on missions and battle in the arena.</p><a class="btn" target="_blank" rel="noopener" href="' + E(C.GAME_URL) + '">▶ Play now</a></div>' +
      '<div class="card game"><span class="tag">Live</span><h3>Shinobi: Life Unbound</h3><p class="mu small" style="margin:0">A ninja life sim: build your days, your friendships and your path.</p><a class="btn ghost" target="_blank" rel="noopener" href="' + E(C.LIFE_URL) + '">Open Life Unbound</a></div></div>' +
      '<div class="grid stats" style="margin-top:12px">' + [["discussions", "Discussions"], ["bugs", "Bug reports"], ["features", "Ideas"]].map(function (x) {
        return '<a class="card stat" style="text-decoration:none;color:inherit" href="#' + x[0] + '"><b>' + E(c[x[0]] || 0) + "</b><span>" + x[1] + "</span></a>"; }).join("") +
      '<a class="card stat" style="text-decoration:none;color:inherit" href="#members"><b>' + E((S.feed && S.feed.members) || 0) + "</b><span>Members</span></a></div>" +
      '<div class="grid homeGrid" style="margin-top:12px"><div class="card"><div class="head"><h3 style="margin:0">Latest updates</h3><span class="sp"></span><a class="small" href="#news">Full log</a></div>' + logHtml(2) + "</div>" +
      '<div class="grid" style="align-content:start">' + statusHtml() + '<div class="card"><div class="head"><h3 style="margin:0">Community</h3><span class="sp"></span><a class="small" href="#activity">All activity</a></div><div id="homeAct">' + actHtml(5) + "</div></div></div></div>";
    if (!S.feed) refreshFeed().then(function () { if (S.sec === "home") renderHome(); });
  }
  function actHtml(n) {
    if (!S.feed) return S.online === false ? '<div class="empty">Posts will show here when the community server is back.</div>' : '<div class="empty">Loading…</div>';
    var a = S.feed.activity || []; if (!a.length) return '<div class="empty">No posts yet. Be the first to say hi in <a href="#chat">Chat</a>!</div>';
    return a.slice(0, n).map(function (x) {
      var where = x.b === "chat" ? "in Chat" : (x.k === "reply" ? "replied to " : "posted ") + (x.title ? "“" + T(x.title) + "”" : "in " + E((BOARDS[x.b] || {}).title || x.b));
      var href = x.b === "chat" ? "#chat" : "#" + x.b + "/" + E(x.id);
      return '<a class="post" style="text-decoration:none;color:inherit;margin:10px 0" href="' + href + '">' + av(x.av, "sm") + '<div class="pb"><div class="pm"><b>' + T(x.name) + "</b><span>" + where + "</span><span>· " + E(ago(x.at)) + '</span></div><div class="px clip small">' + T(x.body) + "</div></div></a>";
    }).join("");
  }
  function renderActivity() {
    $("#s-activity").innerHTML = '<div class="head"><h2>Activity</h2><span class="sp"></span><button class="btn ghost sm" data-act="refresh">Refresh</button></div><div class="card">' + actHtml(40) + "</div>";
  }
  function renderTrending() {
    var t = (S.feed && S.feed.trending) || [];
    $("#s-trending").innerHTML = '<div class="head"><h2>Trending</h2><span class="mu small">Most liked and replied in the last 30 days</span></div>' +
      (S.feed ? (t.length ? '<div class="grid">' + t.map(function (p) { return postCard(p, p.b, true); }).join("") + "</div>" : '<div class="card empty">Nothing trending yet.</div>') : '<div class="card empty">' + (S.online === false ? "Trending posts will show here when the community server is back." : "Loading…") + "</div>");
  }

  // --- boards
  function postCard(p, b, showBoard) {
    var key = b + ":" + p.id, open = !!S.open[key], mine = p.uid === me.uid;
    var h = '<article class="card post" data-b="' + E(b) + '" data-id="' + E(p.id) + '">' + av(p.av) + '<div class="pb">' +
      '<div class="pm"><a href="#members/' + E(p.uid) + '" style="color:inherit;text-decoration:none"><b>' + T(p.name) + "</b></a><span>· " + E(ago(p.at)) + "</span>" + (p.edited ? "<span>· edited</span>" : "") + (showBoard ? '<span class="chip">' + E((BOARDS[b] || {}).title || b) + "</span>" : "") + "</div>" +
      (p.title != null ? '<div class="pt" data-act="toggle">' + T(p.title) + "</div>" : "") + chips(p) +
      '<div class="px' + (open ? "" : " clip") + '">' + C.body(p.body) + "</div>" +
      '<div class="acts"><button class="ab' + (p.liked ? " on" : "") + '" data-act="like" aria-pressed="' + (p.liked ? "true" : "false") + '">' + (p.liked ? "★" : "☆") + " " + E(p.likes || 0) + "</button>" +
      '<button class="ab" data-act="toggle">💬 ' + E(p.nrep || 0) + (open ? " · Hide" : "") + "</button>" +
      (mine ? '<button class="ab" data-act="del">Delete</button>' : '<button class="ab" data-act="report">Report</button>') +
      (adminKey ? '<button class="ab" data-act="pin">' + (p.pin ? "Unpin" : "Pin") + '</button><button class="ab" data-act="adel">Remove</button>' +
        (p.status ? '<select class="ab" data-act="status">' + ({ bugs: ["open", "confirmed", "fixed", "wontfix"], features: ["idea", "planned", "done", "declined"] }[b] || []).map(function (s) { return '<option value="' + s + '"' + (s === p.status ? " selected" : "") + ">" + E(C.label("status", s)) + "</option>"; }).join("") + "</select>" : "") : "") + "</div>" +
      '<div class="repSlot"></div>';
    if (open) {
      h += '<div class="reps">' + (p.replies || []).map(function (r) {
        return '<div class="rep" data-rid="' + E(r.id) + '">' + av(r.av, "sm") + '<div class="pb"><div class="pm"><b>' + T(r.name) + "</b><span>· " + E(ago(r.at)) + "</span>" + (adminKey ? '<button class="ab" data-act="delrep">Remove</button>' : "") + '</div><div class="px small">' + C.body(r.body) + "</div></div></div>";
      }).join("") + '<form class="f" data-form="reply" style="margin-top:8px"><textarea name="body" maxlength="600" placeholder="Write a reply…" required style="min-height:60px"></textarea><div class="fbar"><button class="btn sm">Reply</button></div></form></div>';
    }
    return h + "</div></article>";
  }
  function opt(list, kind, first) { return (first ? '<option value="">' + E(first) + "</option>" : "") + list.map(function (v) { return '<option value="' + v + '">' + E(C.label(kind, v)) + "</option>"; }).join(""); }
  function composer(b) {
    var B = BOARDS[b], g = '<label>Game<select name="game">' + opt(B.games, "game") + "</select></label>";
    if (b === "news" && !adminKey) return "";
    var f = '<details class="card compose" style="margin-bottom:12px"><summary class="btn">＋ New ' + E(B.noun) + '</summary><form class="f" data-form="post" data-b="' + b + '" style="margin-top:12px">';
    if (b === "bugs") f += '<div class="row2">' + g + '<label>Category<select name="cat">' + opt(["gameplay", "ui", "saves", "performance", "crash", "balance", "other"], "cat") + '</select></label></div><div class="row2"><label>Severity<select name="sev">' + opt(["minor", "moderate", "breaking"], "sev") + '</select></label><label>Device<select name="tag"><option value="pc">PC</option><option value="mobile">Mobile</option><option value="both">Both</option></select></label></div>' +
      '<label>Title<input name="title" maxlength="90" required placeholder="Short summary of the bug"></label><label>What happens?<textarea name="body" maxlength="1500" required placeholder="What did you expect, and what happened instead?"></textarea></label><label>Steps to make it happen (optional)<textarea name="steps" maxlength="450" style="min-height:60px" placeholder="1. Open… 2. Press…"></textarea></label>';
    else if (b === "features") f += '<div class="row2">' + g + '<label>Category<select name="cat">' + opt(["gameplay", "content", "ui", "social", "qol", "other"], "cat") + '</select></label></div><label>Title<input name="title" maxlength="90" required placeholder="Your idea in a few words"></label><label>Details<textarea name="body" maxlength="2000" required placeholder="How would it work? Why would it be fun?"></textarea></label>';
    else if (b === "discussions") f += '<div class="row2">' + g + '<label>Tags<input name="tags" maxlength="60" placeholder="builds, pvp"></label></div><label>Title<input name="title" maxlength="90" required placeholder="What do you want to talk about?"></label><label>Your take<textarea name="body" maxlength="2000" required></textarea></label>';
    else if (b === "news") f += '<div class="row2"><label>Type<select name="cat">' + opt(["update", "patch", "peek", "upcoming", "maintenance", "event", "dev"], "cat") + "</select></label>" + g + '</div><label>Title<input name="title" maxlength="90" required></label><label>Announcement<textarea name="body" maxlength="2000" required></textarea></label>';
    return f + '<div class="fbar"><span class="cnt">Posting as ' + (me.joined ? T(me.name) : '<a href="#profile">pick a name</a>') + '</span><button class="btn">Post</button></div></form></details>';
  }
  function renderBoard(b) {
    var el = $("#s-" + b), B = BOARDS[b];
    var top = '<div class="head"><h2>' + E(B.title) + '</h2><span class="sp"></span><span class="filters"><select data-filt="game" aria-label="Filter by game">' + opt(B.games, "game", "All games") + "</select>" +
      (b === "bugs" || b === "features" ? '<select data-filt="status" aria-label="Filter by status">' + opt(b === "bugs" ? ["open", "confirmed", "fixed", "wontfix"] : ["idea", "planned", "done", "declined"], "status", "Any status") + "</select>" : "") + "</span></div>" +
      '<p class="mu small" style="margin:-6px 0 12px">' + E(B.desc) + "</p>";
    var news = b === "news" ? '<div class="card" style="margin-bottom:12px"><div class="head"><h3 style="margin:0">Game update log</h3><span class="sp"></span><a class="btn sm gold" target="_blank" rel="noopener" href="' + E(C.GAME_URL) + '">▶ Play</a></div>' + logHtml(S.logShown, true) + "</div><h3>Announcements</h3>" : "";
    var draw = function () {
      var L = S.boards[b], f = S.filt[b] || {};
      var list = L ? L.filter(function (p) { return (!f.game || p.game === f.game) && (!f.status || p.status === f.status); }) : null;
      var openDetails = $("details.compose", el) && $("details.compose", el).open;
      el.innerHTML = top + news + composer(b) + (list == null ? '<div class="card empty">' + (S.online === false ? "Posts will show here when the community server is back." : "Loading…") + "</div>" :
        list.length ? '<div class="grid">' + list.map(function (p) { return postCard(p, b); }).join("") + "</div>" : '<div class="card empty">Nothing here yet' + (b === "news" ? "." : ". Start the first " + E(B.noun) + "!") + "</div>");
      $$("select[data-filt]", el).forEach(function (s) { s.value = f[s.getAttribute("data-filt")] || ""; });
      if (openDetails && $("details.compose", el)) $("details.compose", el).open = true;
    };
    S.redraw = S.redraw || {}; S.redraw[b] = draw; draw();
    return api("GET", "board", { b: b, uid: me.uid, limit: 100 }).then(function (r) { if (r.s === 200) S.boards[b] = r.j.items || []; if (S.sec === b) draw(); });
  }
  function updatePost(b, item) {
    var L = S.boards[b]; if (L) for (var i = 0; i < L.length; i++) if (L[i].id === item.id) L[i] = item;
    if (S.feed && S.feed.trending) S.feed.trending = S.feed.trending.map(function (p) { return p.id === item.id ? item : p; });
    redraw();
  }
  function redraw() { if (BOARDS[S.sec] && S.redraw && S.redraw[S.sec]) S.redraw[S.sec](); else if (S.sec === "trending") renderTrending(); else if (S.sec === "search") drawSearch(); else if (S.sec === "members") drawMember(); }
  function findPost(b, id) {
    var pools = [S.boards[b] || [], (S.feed && S.feed.trending) || [], S.searchItems || [], S.memberPosts || []];
    for (var i = 0; i < pools.length; i++) for (var j = 0; j < pools[i].length; j++) if (pools[i][j].id === id) return pools[i][j];
    return null;
  }

  // --- chat
  function renderChat() {
    $("#s-chat").innerHTML = '<div class="head"><h2>Chat</h2><span class="mu small">Be kind. Messages are short and the oldest ones roll off.</span></div><div class="card chat"><div class="chatList" id="chatList"><div class="empty">Loading…</div></div>' +
      '<form class="chatBar" data-form="chat"><input name="body" maxlength="300" autocomplete="off" placeholder="' + (me.joined ? "Say something…" : "Pick a name in Profile to chat") + '" aria-label="Chat message"><button class="btn">Send</button></form></div>';
    loadChat(true);
  }
  function loadChat(scroll) {
    return api("GET", "board", { b: "chat", uid: me.uid, limit: 80 }).then(function (r) {
      var box = $("#chatList"); if (!box) return;
      if (r.s !== 200) { if (r.s === 0) box.innerHTML = '<div class="empty">Chat will be back when the community server is reachable.</div>'; return; }
      var items = r.j.items || [], last = items.length ? items[items.length - 1].at : 0;
      if (last === S.lastChat && box.getAttribute("data-n") === String(items.length)) return;
      var near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      S.lastChat = last; box.setAttribute("data-n", items.length);
      box.innerHTML = items.length ? items.map(function (m) {
        return '<div class="cm' + (m.uid === me.uid ? " me" : "") + '">' + av(m.av, "sm") + '<div class="pb"><div class="pm"' + (m.uid === me.uid ? ' style="justify-content:flex-end"' : "") + "><b>" + T(m.name) + "</b><span>" + E(ago(m.at)) + '</span></div><div class="px">' + T(m.body) + "</div></div></div>";
      }).join("") : '<div class="empty">No messages yet. Say hi!</div>';
      if (scroll || near) box.scrollTop = box.scrollHeight;
    });
  }
  function startChat() { stopChat(); S.chatTimer = setInterval(function () { if (!d.hidden && S.sec === "chat") loadChat(false); }, 5000); }
  function stopChat() { if (S.chatTimer) clearInterval(S.chatTimer); S.chatTimer = 0; }

  // --- members
  function renderMembers() {
    var el = $("#s-members");
    if (S.viewMember) {
      el.innerHTML = '<div class="head"><a class="btn ghost sm" href="#members">← Members</a></div><div id="memView"><div class="card empty">Loading…</div></div>';
      return api("GET", "member", { u: S.viewMember, uid: me.uid }).then(function (r) { S.memberData = r.s === 200 ? r.j : null; S.memberPosts = S.memberData ? S.memberData.posts : []; drawMember(); });
    }
    el.innerHTML = '<div class="head"><h2>Members</h2><span class="mu small" id="memTotal"></span></div><div id="memList"><div class="card empty">Loading…</div></div>';
    return api("GET", "members", { limit: 200 }).then(function (r) {
      var box = $("#memList"); if (!box) return;
      if (r.s !== 200) { box.innerHTML = '<div class="card empty">' + (r.s === 0 ? "Members will show here when the community server is back." : "Couldn't load members.") + "</div>"; return; }
      $("#memTotal").textContent = r.j.total + (r.j.total === 1 ? " member" : " members");
      box.innerHTML = r.j.items.length ? '<div class="grid members">' + r.j.items.map(function (m) {
        return '<a class="card mem" style="text-decoration:none;color:inherit" href="#members/' + E(m.uid) + '">' + av(m.av) + '<div class="pb"><b>' + T(m.name) + (m.admin ? ' <span class="chip gold">Team</span>' : "") + '</b><span class="mu small">' + E(m.posts) + " posts · " + E(m.likes) + " likes</span></div></a>";
      }).join("") + "</div>" : '<div class="card empty">No members yet. <a href="#profile">Be the first</a>!</div>';
    });
  }
  function drawMember() {
    var box = $("#memView"); if (!box) return; var r = S.memberData;
    if (!r) { box.innerHTML = '<div class="card empty">That member couldn\'t be found.</div>'; return; }
    var m = r.member;
    box.innerHTML = '<div class="card prof">' + av(m.av, "lg") + '<div class="pb"><h2 style="margin:0">' + T(m.name) + '</h2><div class="mu small">Joined ' + E(new Date(m.joined).toLocaleDateString()) + " · " + E(m.posts) + " posts · " + E(m.replies) + " replies · " + E(m.likes) + " likes</div>" + (m.bio ? '<p style="margin:6px 0 0">' + T(m.bio) + "</p>" : "") + "</div></div>" +
      (adminKey && m.uid !== me.uid ? '<div class="acts"><button class="ab" data-act="ban" data-u="' + E(m.uid) + '">Block posting</button><button class="ab" data-act="unban" data-u="' + E(m.uid) + '">Allow posting</button></div>' : "") +
      '<h3 style="margin-top:14px">Posts</h3>' + (r.posts.length ? '<div class="grid">' + r.posts.map(function (p) { return postCard(p, p.b, true); }).join("") + "</div>" : '<div class="card empty">No posts yet.</div>');
  }

  // --- search
  function renderSearch() {
    $("#s-search").innerHTML = '<div class="head"><h2>Search</h2></div><form class="f" data-form="search"><input name="q" type="search" maxlength="60" placeholder="Search posts, replies and names…" aria-label="Search" value="' + E(S.q || "") + '"></form><div id="searchOut" style="margin-top:12px"></div>';
    var i = $("#s-search input"); i.addEventListener("input", function () { clearTimeout(S.sT); S.sT = setTimeout(function () { doSearch(i.value); }, 350); });
    if (S.q) doSearch(S.q); else drawSearch();
  }
  function doSearch(q) {
    S.q = q.trim(); if (S.q.length < 2) { S.searchItems = null; return drawSearch(); }
    api("GET", "search", { q: S.q, uid: me.uid }).then(function (r) { S.searchItems = r.s === 200 ? r.j.items : []; S.searchOff = r.s === 0; drawSearch(); });
  }
  function drawSearch() {
    var o = $("#searchOut"); if (!o) return;
    if (!S.searchItems) { o.innerHTML = '<div class="card empty">Type at least 2 letters.</div>'; return; }
    o.innerHTML = S.searchOff ? '<div class="card empty">Search works when the community server is reachable.</div>' : S.searchItems.length ? '<div class="grid">' + S.searchItems.map(function (p) { return postCard(p, p.b, true); }).join("") + "</div>" : '<div class="card empty">No matches for “' + E(S.q) + "”.</div>";
  }

  // --- profile
  function renderProfile() {
    var el = $("#s-profile"), a = AVS.indexOf(me.av) >= 0 ? me.av : "a1";
    el.innerHTML = '<div class="head"><h2>' + (me.joined ? "Your profile" : "Join the hub") + '</h2></div><div class="card"><form class="f" data-form="join">' +
      '<label>Display name<input name="name" maxlength="24" minlength="2" required value="' + T(me.name || "") + '" placeholder="2 to 24 letters"></label>' +
      '<label>Avatar</label><div class="avpick">' + AVS.map(function (x) { return '<button type="button" data-av="' + x + '" class="' + (x === a ? "on" : "") + '" aria-label="Avatar ' + x.slice(1) + '">' + av(x, "lg") + "</button>"; }).join("") + "</div>" +
      '<input type="hidden" name="av" value="' + a + '"><label>Greeting / bio (optional)<input name="bio" maxlength="160" value="' + T(me.bio || "") + '" placeholder="Main build, favourite mission, anything"></label>' +
      '<div class="fbar"><span class="cnt">No password needed. Your guest ID stays on this device.</span><button class="btn">' + (me.joined ? "Save" : "Join") + "</button></div></form></div>" +
      (me.joined ? '<p class="small mu">See how you look to others on <a href="#members/' + E(me.uid) + '">your public page</a>.</p>' : "");
  }

  // --- admin
  function renderAdmin() {
    var el = $("#s-admin");
    if (!adminKey) {
      el.innerHTML = '<div class="head"><h2>Admin</h2></div><div class="card"><form class="f" data-form="admin"><label>Admin key<input name="key" type="password" autocomplete="current-password" required></label><div class="fbar"><span class="cnt">Checked by the server. Kept only until you close this tab.</span><button class="btn">Unlock</button></div></form></div>';
      return;
    }
    el.innerHTML = '<div class="head"><h2>Admin</h2><span class="sp"></span><button class="btn ghost sm" data-act="lock">Lock</button></div>' +
      '<div class="card"><p class="small mu" style="margin:0">Unlocked. Pin, remove and status buttons now show on every post. Post announcements from <a href="#news">News</a>; block or allow a member from their page in <a href="#members">Members</a>.</p></div>' +
      '<div class="head" style="margin-top:14px"><h3 style="margin:0">Reports</h3><span class="sp"></span><button class="btn ghost sm" data-act="clearReports">Clear all</button></div><div id="reports"><div class="card empty">Loading…</div></div>';
    api("POST", "admin", { adminKey: adminKey, op: "reports" }).then(function (r) {
      var box = $("#reports"); if (!box) return;
      if (r.s !== 200) { box.innerHTML = '<div class="card empty">' + E((r.j && r.j.error) || "Couldn't load reports") + "</div>"; return; }
      box.innerHTML = r.j.items.length ? '<div class="grid">' + r.j.items.map(function (x) {
        return '<div class="card" data-b="' + E(x.b) + '" data-id="' + E(x.id) + '"><div class="pm"><span class="chip bad">' + E(x.reason) + "</span><span>" + E((BOARDS[x.b] || { title: "Chat" }).title) + "</span><span>· " + E(ago(x.at)) + "</span></div>" +
          (x.gone ? '<p class="mu small">Already removed.</p>' : (x.title ? '<div class="pt">' + T(x.title) + "</div>" : "") + '<div class="px small">' + T(x.body) + "</div>") + (x.note ? '<p class="small mu">Note: ' + T(x.note) + "</p>" : "") +
          (x.gone ? "" : '<div class="acts"><button class="ab" data-act="adel">Remove post</button></div>') + "</div>";
      }).join("") + "</div>" : '<div class="card empty">No reports. 🎉</div>';
    });
  }

  // ------------------------------------------------------------------ events
  d.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-act],[data-av]") : null; if (!t) return;
    if (t.hasAttribute("data-av")) { e.preventDefault(); $$(".avpick button").forEach(function (x) { x.classList.toggle("on", x === t); }); $('[name="av"]').value = t.getAttribute("data-av"); return; }
    var act = t.getAttribute("data-act"); if (t.tagName === "SELECT") return;
    var card = t.closest("[data-id]"), b = card && card.getAttribute("data-b"), id = card && card.getAttribute("data-id");
    if (act === "moreLog") { S.logShown += 15; return redraw(); }
    if (act === "refresh") return refreshFeed().then(renderActivity);
    if (act === "toggle") { S.open[b + ":" + id] = !S.open[b + ":" + id]; return redraw(); }
    if (act === "like") { if (needName()) return; t.disabled = true; return api("POST", "like", authed({ b: b, id: id })).then(function (r) { t.disabled = false; if (r.s !== 200) return err(r); var p = findPost(b, id); if (p) { p.likes = r.j.likes; p.liked = r.j.liked; updatePost(b, p); } }); }
    if (act === "del") { if (!confirm("Delete your post?")) return; return api("POST", "delete", authed({ b: b, id: id })).then(function (r) { if (r.s !== 200) return err(r); toast("Deleted"); dropPost(b, id); }); }
    if (act === "report") {
      var slot = $(".repSlot", card); if (!slot) return;
      slot.innerHTML = '<form class="f" data-form="report" style="margin-top:8px"><div class="row2"><select name="reason">' + REASONS.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + "</option>"; }).join("") + '</select><input name="note" maxlength="200" placeholder="Anything to add? (optional)"></div><div class="fbar"><button type="button" class="btn ghost sm" data-act="unreport">Cancel</button><button class="btn sm">Send report</button></div></form>';
      return;
    }
    if (act === "unreport") { var s2 = t.closest(".repSlot"); if (s2) s2.innerHTML = ""; return; }
    if (act === "pin") { var p0 = findPost(b, id); return adm({ op: p0 && p0.pin ? "unpin" : "pin", b: b, id: id }).then(function (r) { if (r) { toast(r.item.pin ? "Pinned" : "Unpinned"); reloadBoard(b); } }); }
    if (act === "adel") { if (!confirm("Remove this post for everyone?")) return; return adm({ op: "del", b: b, id: id }).then(function (r) { if (r) { toast("Removed"); dropPost(b, id); if (S.sec === "admin") renderAdmin(); } }); }
    if (act === "delrep") { var rid = t.closest("[data-rid]").getAttribute("data-rid"); return adm({ op: "delReply", b: b, id: id, rid: rid }).then(function (r) { if (r) { toast("Reply removed"); updatePost(b, r.item); } }); }
    if (act === "ban" || act === "unban") return adm({ op: act, u: t.getAttribute("data-u") }).then(function (r) { if (r) toast(act === "ban" ? "This member can no longer post" : "This member can post again"); });
    if (act === "clearReports") { if (!confirm("Clear all reports?")) return; return adm({ op: "clearReports" }).then(function (r) { if (r) renderAdmin(); }); }
    if (act === "lock") { adminKey = ""; try { W.sessionStorage.removeItem("ssh_adm"); } catch (x) {} toast("Admin locked"); drawNav(); return go("home"); }
  });
  d.addEventListener("change", function (e) {
    var t = e.target;
    if (t.matches && t.matches("select[data-filt]")) { var sec = S.sec; S.filt[sec] = S.filt[sec] || {}; S.filt[sec][t.getAttribute("data-filt")] = t.value; return redraw(); }
    if (t.matches && t.matches('select[data-act="status"]')) { var c = t.closest("[data-id]"); adm({ op: "status", b: c.getAttribute("data-b"), id: c.getAttribute("data-id"), status: t.value }).then(function (r) { if (r) { toast("Status: " + C.label("status", r.item.status)); updatePost(r.item.b, r.item); } }); }
  });
  d.addEventListener("submit", function (e) {
    var f = e.target, kind = f.getAttribute("data-form"); if (!kind) return; e.preventDefault();
    var v = {}; $$("input,select,textarea", f).forEach(function (x) { if (x.name) v[x.name] = x.value; });
    var btn = $("button:not([type=button])", f); var busy = function (on) { if (btn) btn.disabled = on; };
    if (kind === "search") return doSearch(v.q || "");
    if (kind === "join") {
      busy(true);
      return api("POST", "join", authed({ name: v.name, av: v.av, bio: v.bio })).then(function (r) {
        busy(false); if (r.s !== 200) return err(r);
        me.name = C.unesc(r.j.member.name); me.av = r.j.member.av; me.bio = C.unesc(r.j.member.bio || ""); var first = !me.joined; me.joined = true; save("ssh_me", me);
        toast(first ? "Welcome, " + me.name + "!" : "Profile saved"); renderProfile();
      });
    }
    if (kind === "admin") {
      busy(true);
      return api("POST", "admin", { adminKey: v.key, op: "check" }).then(function (r) {
        busy(false); if (r.s !== 200) return err(r, "Wrong admin key");
        adminKey = v.key; try { W.sessionStorage.setItem("ssh_adm", adminKey); } catch (x) {} toast("Admin unlocked"); drawNav(); renderAdmin();
      });
    }
    if (needName()) return;
    if (kind === "post") {
      var b = f.getAttribute("data-b"), body = (v.body || "").trim();
      if (v.steps && v.steps.trim()) body += "\n\nSteps:\n" + v.steps.trim();
      var data = authed({ b: b, title: v.title, body: body, game: v.game, cat: v.cat, sev: v.sev, tag: v.tag, tags: v.tags });
      if (b === "news") data.adminKey = adminKey;
      busy(true);
      return api("POST", "post", data).then(function (r) {
        busy(false); if (r.s !== 200) return err(r);
        toast("Posted!"); S.boards[b] = [r.j.item].concat(S.boards[b] || []); S.feed = null; if (S.redraw[b]) S.redraw[b](); reloadBoard(b);
      });
    }
    if (kind === "reply") {
      var card = f.closest("[data-id]"); busy(true);
      return api("POST", "reply", authed({ b: card.getAttribute("data-b"), id: card.getAttribute("data-id"), body: v.body })).then(function (r) { busy(false); if (r.s !== 200) return err(r); updatePost(r.j.item.b, r.j.item); });
    }
    if (kind === "report") {
      var c2 = f.closest("[data-id]"); busy(true);
      return api("POST", "report", { uid: me.uid, b: c2.getAttribute("data-b"), id: c2.getAttribute("data-id"), reason: v.reason, note: v.note }).then(function (r) { busy(false); if (r.s !== 200) return err(r); toast("Thanks, the team will take a look"); f.parentNode.innerHTML = ""; });
    }
    if (kind === "chat") {
      if (!(v.body || "").trim()) return; var inp = $("input", f); busy(true);
      return api("POST", "post", authed({ b: "chat", body: v.body })).then(function (r) { busy(false); if (r.s !== 200) return err(r); inp.value = ""; loadChat(true); });
    }
  });
  function adm(o) { o.adminKey = adminKey; return api("POST", "admin", o).then(function (r) { if (r.s !== 200) { err(r); return null; } return r.j; }); }
  function dropPost(b, id) {
    if (S.boards[b]) S.boards[b] = S.boards[b].filter(function (p) { return p.id !== id; });
    if (S.feed && S.feed.trending) S.feed.trending = S.feed.trending.filter(function (p) { return p.id !== id; });
    if (S.searchItems) S.searchItems = S.searchItems.filter(function (p) { return p.id !== id; });
    if (S.memberData) S.memberData.posts = S.memberData.posts.filter(function (p) { return p.id !== id; });
    redraw();
  }
  function reloadBoard(b) { return api("GET", "board", { b: b, uid: me.uid, limit: 100 }).then(function (r) { if (r.s === 200) { S.boards[b] = r.j.items; redraw(); } }); }

  // ------------------------------------------------------------------ boot
  function paintStatus() {
    var L = C.statusLabel(S.status), p = $("#status");
    p.className = "pill " + L.state; $("span", p).textContent = L.text; p.title = L.note || "Game server status";
  }
  function boot() {
    W.addEventListener("hashchange", route);
    route();
    getUpdates().then(function (u) { S.updates = u; if (S.sec === "home") renderHome(); else if (S.sec === "news" && S.redraw && S.redraw.news) S.redraw.news(); });
    var st = function () { getStatus().then(function (s) { S.status = s; paintStatus(); if (S.sec === "home") renderHome(); }); };
    st(); setInterval(function () { if (!d.hidden) st(); }, 60000);
    refreshFeed().then(function () { if (S.sec === "home") renderHome(); });
    setInterval(function () { if (d.hidden) return; if (S.online === false || S.sec === "home" || S.sec === "activity") refreshFeed().then(function () { if (S.sec === "home") renderHome(); else if (S.sec === "activity") renderActivity(); }); }, 45000);
  }
  if (d.readyState === "loading") d.addEventListener("DOMContentLoaded", boot); else boot();
})();
