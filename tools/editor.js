/* UGT portfolio site editor. Saves data/*.json to GitHub via the REST contents API.
   The token is kept only in this browser's localStorage (key ugt-preview-token). */
(function () {
  "use strict";
  var REPO = window.UGT_REPO || "BRT928/ugt-cloud-portfolio";
  var API = "https://api.github.com/repos/" + REPO + "/contents/";
  var TOKEN_KEY = "ugt-preview-token";
  var FILES = { products: "data/products.json", projects: "data/projects.json", plans: "data/plans.json", options: "data/options.json" };
  var STAGES = ["Production", "Pre-Production", "Deployment", "Development", "Pre-Development", "Wishlist", "Pipeline", "Terminated"];
  var HEADS = ["Universal Cloud", "Public Cloud", "Private Cloud", "Colocation", "SMB", "Bare Metal", "Standalone", "Cross-portfolio"];
  var TYPES = ["", "Product", "Sub-Prod", "Tools", "Solution"];
  var FEATURE_STAGES = ["Idea", "Planned", "In development", "Beta", "Released"];
  var INIT_STAGES = ["Idea", "Evaluation", "Approved", "Rejected", "Parked"];
  var CHECK = [["done", "Done"], ["progress", "In progress"], ["missing", "Missing"]];
  var FIELDS = [
    ["n", "Line # (number)", "number"], ["product", "Product name", "text"], ["type", "Type", "select", null, "type"],
    ["headProducts", "Platform", "multi", "wide", "headProducts"], ["group", "Category", "select", null, "group"], ["cls", "Class", "select", null, "cls"],
    ["technology", "Technology / vendor", "text"], ["stage", "Stage", "select", null, "stage"], ["due", "Due (quarter)", "quarter"],
    ["cpo", "CPO (commercial owner)", "select", null, "cpo", "Unassigned"], ["tpo", "TPO (technical owner)", "select", null, "tpo", "Unassigned"], ["portalName", "Portal name", "text"],
    ["description", "Description", "area", "wide"],
    ["pddf", "PDDF phase", "select", null, "pddf", "Not set"], ["pddfUrl", "PDDF PDF link", "text"],
    ["whereUsed", "Where can it be used", "where", "wide"], ["statusUpdate", "Status update", "area", "wide"]
  ];

  var data = { products: [], projects: [], plans: {}, options: {} };
  var base = { products: "", projects: "", plans: "", options: "" };   // text as loaded / last saved
  var sha = { products: null, projects: null, plans: null, options: null };
  var tab = "products", selP = null, selJ = 0, q = "";
  var login = null, busy = false;

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; } }
  function ser(x) { return JSON.stringify(x, null, 2) + "\n"; }
  function b64decode(s) {
    var bin = atob(s.replace(/\s/g, "")); var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  function b64encode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function slug(s) { return (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "item"; }
  function uid(p) { return p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function setMsg(text, cls, html) {
    var m = $("ed-msg"); m.className = "msg " + (cls || "");
    if (html) m.innerHTML = html; else m.textContent = text;
  }
  function dirtyKeys() { return Object.keys(FILES).filter(function (k) { return ser(data[k]) !== base[k]; }); }
  function hasPending() { return dirtyKeys().length > 0 || pendingOptionEdits(); }
  function refreshBar() {
    var d = dirtyKeys();
    var pend = pendingOptionEdits();
    $("ed-discard").disabled = !(d.length || pend) || busy;
    $("ed-save").disabled = !(d.length || pend) || busy || !login;
    if (busy) return;
    if (!d.length && pend) { setMsg("Unsaved changes: renamed option (applied when you Save)" + (login ? "" : " — sign in to save"), "ed-msg-dirty"); return; }
    if (d.length) setMsg("Unsaved changes: " + d.map(function (k) { return FILES[k]; }).join(", ") + (login ? "" : " — sign in to save"), "ed-msg-dirty");
  }
  function changed() { refreshBar(); }

  function api(path, opts) {
    opts = opts || {};
    var h = { "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (token()) h["Authorization"] = "Bearer " + token();
    if (opts.body) h["Content-Type"] = "application/json";
    return fetch(path, { method: opts.method || "GET", headers: h, body: opts.body, cache: "no-store" });
  }
  function getRemote(k) {
    return api(API + FILES[k] + "?ref=main&t=" + Date.now()).then(function (r) {
      if (!r.ok) throw new Error("GET " + FILES[k] + " → HTTP " + r.status);
      return r.json();
    }).then(function (j) { return { sha: j.sha, text: b64decode(j.content) }; });
  }
  function loadAll() {
    setMsg("Loading data…");
    var keys = Object.keys(FILES);
    function soft(k, pr) { // options.json is optional until first saved
      if (k !== "options") return pr;
      return pr.then(function (r) { return r; }, function () { return { sha: null, text: "{}" }; });
    }
    var p = login
      ? Promise.all(keys.map(function (k) { return soft(k, getRemote(k)); }))
      : Promise.all(keys.map(function (k) {
          return soft(k, fetch(FILES[k] + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
            if (!r.ok) throw new Error(FILES[k] + " → HTTP " + r.status); return r.text();
          }).then(function (t) { return { sha: null, text: t }; }));
        }));
    return p.then(function (res) {
      res.forEach(function (r, i) {
        var k = keys[i]; data[k] = JSON.parse(r.text); sha[k] = r.sha; base[k] = ser(data[k]);
      });
      if (!data.plans.products) data.plans.products = {};
      if (!data.plans.checklistItems) data.plans.checklistItems = [];
      if (!data.options || typeof data.options !== "object" || Array.isArray(data.options)) data.options = {};
      base.options = ser(data.options);
      normaliseOptions();
      var m = /#p=(\d+)/.exec(location.hash);
      if (m && data.products.some(function (x) { return String(x.n) === m[1]; })) selP = Number(m[1]);
      if (selP === null && data.products.length) selP = data.products[0].n;
      setMsg(login ? "Data loaded from GitHub. Make your changes, then Save." : "Viewing only — sign in above to save changes.");
      render(); refreshBar();
    }).catch(function (e) { setMsg("Could not load data: " + e.message, "ed-msg-err"); });
  }

  // ---------- auth ----------
  function showAuth() {
    $("ed-auth-out").classList.toggle("ed-hidden", !!login);
    $("ed-auth-in").classList.toggle("ed-hidden", !login);
    if (login) $("ed-login").textContent = login;
  }
  function verify() {
    if (!token()) { login = null; showAuth(); return Promise.resolve(); }
    return api("https://api.github.com/repos/" + REPO).then(function (r) {
      if (r.status === 401) throw new Error("token rejected (expired or wrong)");
      if (!r.ok) throw new Error("this token cannot see " + REPO + " (HTTP " + r.status + ")");
      return r.json();
    }).then(function (j) {
      if (j.permissions && j.permissions.push === false) throw new Error("token has no write access (Contents: Read and write needed)");
      return api("https://api.github.com/user").then(function (r) { return r.ok ? r.json() : {}; }).then(function (u) { login = u.login || "GitHub user"; });
    }).catch(function (e) {
      login = null;
      try { localStorage.removeItem(TOKEN_KEY); } catch (x) {}
      $("ed-auth-msg").textContent = "Sign-in failed: " + e.message; $("ed-auth-msg").className = "msg ed-msg-err";
    }).then(showAuth);
  }
  $("ed-signin").addEventListener("click", function () {
    var t = $("ed-token").value.trim();
    if (!t) return;
    try { localStorage.setItem(TOKEN_KEY, t); } catch (e) {}
    $("ed-token").value = "";
    $("ed-auth-msg").textContent = "Checking…"; $("ed-auth-msg").className = "msg";
    verify().then(function () { if (login && !dirtyKeys().length) loadAll(); else refreshBar(); });
  });
  $("ed-signout").addEventListener("click", function () {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    login = null; showAuth(); refreshBar();
    setMsg("Signed out. The token was removed from this browser.");
  });

  // ---------- save ----------
  function putFile(k, text, curSha) {
    var body = { message: "Edit " + FILES[k] + " via site editor", content: b64encode(text), branch: "main" };
    if (curSha) body.sha = curSha;
    return api(API + FILES[k], { method: "PUT", body: JSON.stringify(body) });
  }
  function saveOne(k) {
    var text = ser(data[k]);
    return putFile(k, text, sha[k]).then(function (r) {
      if (r.ok) return r.json();
      if (r.status === 409 || r.status === 422) {
        // conflict: somebody saved in between. Refetch the latest sha and decide.
        return getRemote(k).then(function (rem) {
          var same = false;
          try { same = ser(JSON.parse(rem.text)) === base[k]; } catch (e) {}
          if (!same && !confirm(FILES[k] + " was changed somewhere else since you opened the editor.\n\nOK = overwrite it with your version\nCancel = keep theirs (your unsaved changes to this file stay on screen)")) {
            throw new Error(FILES[k] + " changed elsewhere — not saved. Reload the page to see the latest version.");
          }
          return putFile(k, text, rem.sha).then(function (r2) {
            if (!r2.ok) throw new Error("save of " + FILES[k] + " failed (HTTP " + r2.status + ")");
            return r2.json();
          });
        });
      }
      if (r.status === 401) throw new Error("token rejected — sign in again");
      if (r.status === 403 || r.status === 404) throw new Error("no write access to " + REPO + " (HTTP " + r.status + ")");
      throw new Error("save of " + FILES[k] + " failed (HTTP " + r.status + ")");
    }).then(function (j) { sha[k] = j.content.sha; base[k] = text; });
  }
  function validate() {
    var seen = {}, errs = [];
    data.products.forEach(function (p) {
      if (!Number.isInteger(p.n) || p.n < 1) errs.push("“" + (p.product || "?") + "” needs a whole line number ≥ 1");
      else if (seen[p.n]) errs.push("line #" + p.n + " is used twice"); seen[p.n] = 1;
      if (!(p.product || "").trim()) errs.push("product #" + p.n + " has no name");
    });
    data.projects.forEach(function (p, i) { if (!(p.product || "").trim()) errs.push("internal project " + (i + 1) + " has no name"); });
    return errs;
  }
  $("ed-save").addEventListener("mousedown", function () { flushOptionEdits(); });
  $("ed-save").addEventListener("click", function () {
    if (!login) return;
    flushOptionEdits();
    var errs = validate();
    if (errs.length) { setMsg("Not saved: " + errs.slice(0, 3).join("; "), "ed-msg-err"); return; }
    var keys = dirtyKeys(); busy = true; refreshBar(); setMsg("Saving…");
    keys.reduce(function (p, k) { return p.then(function () { return saveOne(k); }); }, Promise.resolve())
      .then(function () {
        busy = false; refreshBar();
        setMsg("", "ed-msg-ok", "✓ Saved — live on the site in about 1 minute. · შენახულია, საიტზე ~1 წუთში გამოჩნდება. " +
          '<a href="https://github.com/' + REPO + '/actions" target="_blank" rel="noopener">progress</a>');
      })
      .catch(function (e) { busy = false; refreshBar(); setMsg("Not saved: " + e.message, "ed-msg-err"); });
  });
  $("ed-discard").addEventListener("click", function () {
    if (!confirm("Discard all unsaved changes?")) return;
    Array.prototype.forEach.call(document.querySelectorAll("input.ed-optinput"), function (inp) { inp.value = inp.getAttribute("data-optval"); });
    Object.keys(FILES).forEach(function (k) { data[k] = JSON.parse(base[k]); });
    normaliseOptions();
    render(); refreshBar(); setMsg("Changes discarded.");
  });
  window.addEventListener("beforeunload", function (e) { if (hasPending()) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- tabs ----------
  Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (b) {
    b.addEventListener("click", function () {
      flushOptionEdits();
      tab = b.getAttribute("data-tab");
      Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (x) { x.classList.toggle("active", x === b); });
      render();
    });
  });


  // ---------- option lists (data/options.json) ----------
  function normaliseOptions() {
    if (!data.options || typeof data.options !== "object" || Array.isArray(data.options)) data.options = {};
  }
  var OPT_LISTS = [
    ["stage", "Stage (product lifecycle)"], ["type", "Type"], ["headProducts", "Platform (head products)"],
    ["group", "Category"], ["cls", "Class"], ["cpo", "CPO (commercial owner)"], ["tpo", "TPO (technical owner)"],
    ["pddf", "PDDF phase"], ["whereUsed", "Where can it be used"], ["due", "Due (quarters)"],
    ["featureStage", "Feature stage"], ["featureOwner", "Feature owner"], ["initiativeStage", "Initiative stage"], ["decision", "Initiative decision"]
  ];
  var NEW = "__new__";
  function fixSpell(s) { return typeof s === "string" ? s.replace(/\bStandart\b/g, "Standard") : s; }
  function escRe(s) { return s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"); }
  function optList(list) {
    if (!data.options || typeof data.options !== "object") data.options = {};
    if (!Array.isArray(data.options[list])) data.options[list] = [];
    return data.options[list];
  }
  function addOption(list, v) {
    v = fixSpell((v || "").trim());
    if (!v) return null;
    var L = optList(list);
    var hit = L.filter(function (x) { return x.toLowerCase() === v.toLowerCase(); })[0];
    if (hit) return hit;
    L.push(v); changed();
    return v;
  }
  function askNew(list) {
    var v = prompt("+ ახალი / Add new:");
    if (v === null) return null;
    return addOption(list, v);
  }
  // ---------- where used ----------
  var WHERE_KNOWN = ["Universal Cloud", "Public Cloud", "Private Cloud", "Colocation", "SMB", "Bare Metal", "Standalone", "Cross-portfolio"];
  function parseWhere(text) {
    var raw0 = (text || "").trim();
    if (!raw0) return { sel: [], raw: false };
    if (/everywhere|every platform/i.test(raw0)) return { sel: ["Everywhere, in every platform"], raw: false };
    var rest = raw0, found = [];
    var known = WHERE_KNOWN.slice();
    ((data.options && data.options.whereUsed) || []).forEach(function (x) { if (known.indexOf(x) < 0 && x !== "Everywhere, in every platform") known.push(x); });
    known.sort(function (a, b) { return b.length - a.length; }).forEach(function (name) {
      var re = new RegExp(name.trim().split(/\s+/).map(escRe).join("\\s*"), "ig");
      if (re.test(rest)) { found.push(name); rest = rest.replace(re, " "); }
    });
    if (rest.replace(/[\s,;\/+&|.-]+/g, "") !== "") return { sel: [], raw: true, text: raw0 };
    var order = WHERE_KNOWN.concat(((data.options && data.options.whereUsed) || []));
    found.sort(function (a, b) { return (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99); });
    return { sel: found, raw: false };
  }

  // ---------- quarters ----------
  function toQuarter(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).trim(), m;
    if ((m = /^(\d{4})\s*[-\/]?\s*Q\s*([1-4])$/i.exec(s)) || (m = /^(\d{4})\s+([1-4])\s*Q$/i.exec(s))) return m[1] + " Q" + m[2];
    if ((m = /^Q\s*([1-4])\s*[-\/,]?\s*(\d{4})$/i.exec(s))) return m[2] + " Q" + m[1];
    if ((m = /^(\d{4})[-\/.](\d{1,2})(?:[-\/.](\d{1,2}))?(?:[T ].*)?$/.exec(s))) {
      var mo = +m[2]; if (mo >= 1 && mo <= 12) return m[1] + " Q" + Math.ceil(mo / 3);
    }
    if ((m = /^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})$/.exec(s))) {
      var a = +m[1], b = +m[2];
      if (a > 12 && b <= 12) return m[3] + " Q" + Math.ceil(b / 3);
      if (b > 12 && a <= 12) return m[3] + " Q" + Math.ceil(a / 3);
      return null; // ambiguous day/month
    }
    var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{4})$/.exec(s)) && MON[m[1].slice(0, 3).toLowerCase()]) return m[2] + " Q" + Math.ceil(MON[m[1].slice(0, 3).toLowerCase()] / 3);
    if ((m = /^(\d{4})\s+([A-Za-z]{3,9})\.?$/.exec(s)) && MON[m[2].slice(0, 3).toLowerCase()]) return m[1] + " Q" + Math.ceil(MON[m[2].slice(0, 3).toLowerCase()] / 3);
    return null;
  }

  // values used in the data, so nothing already in use disappears from a dropdown
  function planRows() {
    var plans = (data.plans && data.plans.products) || {};
    return Object.keys(plans).map(function (k) { return plans[k] || {}; });
  }
  function usedValues(list) {
    var out = [], A = data.products.concat(data.projects), rows = planRows();
    function add(v) { if (typeof v === "string" && v.trim()) out.push(v.trim()); }
    if (list === "headProducts") A.forEach(function (p) { (p.headProducts || []).forEach(add); });
    else if (list === "featureTags") A.forEach(function (p) { (p.features || []).forEach(add); });
    else if (list === "whereUsed") A.forEach(function (p) { parseWhere(p.whereUsed).sel.forEach(add); });
    else if (list === "featureStage") rows.forEach(function (r) { (r.features || []).forEach(function (f) { add(f.stage); }); });
    else if (list === "featureOwner") rows.forEach(function (r) { (r.features || []).forEach(function (f) { add(f.owner); }); });
    else if (list === "initiativeStage") rows.forEach(function (r) { (r.initiatives || []).forEach(function (f) { add(f.stage); }); });
    else if (list === "decision") rows.forEach(function (r) { (r.initiatives || []).forEach(function (f) { add(f.decision); }); });
    else if (list === "due") { A.forEach(function (p) { add(toQuarter(p.due)); }); rows.forEach(function (r) { (r.features || []).forEach(function (f) { add(toQuarter(f.due)); }); }); }
    else A.forEach(function (p) { add(p[list]); });
    return out;
  }
  function choices(list, current) {
    var out = [];
    function add(v) { if (v && out.indexOf(v) < 0) out.push(v); }
    ((data.options && data.options[list]) || []).forEach(add);
    usedValues(list).forEach(add);
    (Array.isArray(current) ? current : [current]).forEach(function (c) { if (typeof c === "string") add(c.trim()); });
    return out;
  }
  var PLAN_LISTS = ["featureStage", "featureOwner", "initiativeStage", "decision"];
  function usageCount(list, v) {
    var n = 0, A = data.products.concat(data.projects), rows = planRows();
    function eq(x) { return typeof x === "string" && x.trim() === v; }
    rows.forEach(function (r) {
      if (list === "featureStage") (r.features || []).forEach(function (f) { if (eq(f.stage)) n++; });
      if (list === "featureOwner") (r.features || []).forEach(function (f) { if (eq(f.owner)) n++; });
      if (list === "initiativeStage") (r.initiatives || []).forEach(function (f) { if (eq(f.stage)) n++; });
      if (list === "decision") (r.initiatives || []).forEach(function (f) { if (eq(f.decision)) n++; });
      if (list === "due") (r.features || []).forEach(function (f) { if (toQuarter(f.due) === v || eq(f.due)) n++; });
    });
    A.forEach(function (p) {
      if (list === "headProducts") { if ((p.headProducts || []).some(eq)) n++; }
      else if (list === "featureTags") { if ((p.features || []).some(eq)) n++; }
      else if (list === "whereUsed") { if (parseWhere(p.whereUsed).sel.indexOf(v) >= 0) n++; }
      else if (list === "due") { if (toQuarter(p.due) === v || eq(p.due)) n++; }
      else if (PLAN_LISTS.indexOf(list) < 0 && eq(p[list])) n++;
    });
    return n;
  }
  // rename (newV) or remove (newV = null) a value everywhere it is stored
  function replaceEverywhere(list, oldV, newV) {
    var A = data.products.concat(data.projects), rows = planRows();
    function rep(x) { return typeof x === "string" && x.trim() === oldV ? newV : x; }
    function repArr(a) {
      if (!Array.isArray(a)) return a;
      var out = [];
      a.forEach(function (x) { var y = rep(x); if (y !== null && y !== "" && out.indexOf(y) < 0) out.push(y); });
      return out;
    }
    A.forEach(function (p) {
      if (list === "headProducts") p.headProducts = repArr(p.headProducts);
      else if (list === "featureTags") p.features = repArr(p.features);
      else if (list === "whereUsed") {
        var w = parseWhere(p.whereUsed);
        if (!w.raw && w.sel.indexOf(oldV) >= 0) {
          var sel = repArr(w.sel);
          p.whereUsed = sel.length ? (sel.length === 1 && sel[0] === "Everywhere, in every platform" ? sel[0] : sel.join("\n")) : null;
        }
      } else if (list === "due") {
        if (toQuarter(p.due) === oldV || (typeof p.due === "string" && p.due.trim() === oldV)) p.due = newV;
      } else if (PLAN_LISTS.indexOf(list) < 0 && typeof p[list] === "string" && p[list].trim() === oldV) p[list] = newV;
    });
    rows.forEach(function (r) {
      (r.features || []).forEach(function (f) {
        if (list === "featureStage" && typeof f.stage === "string" && f.stage.trim() === oldV) f.stage = newV || "";
        if (list === "featureOwner" && typeof f.owner === "string" && f.owner.trim() === oldV) f.owner = newV || "";
        if (list === "due" && (toQuarter(f.due) === oldV || (typeof f.due === "string" && f.due.trim() === oldV))) f.due = newV || "";
      });
      (r.initiatives || []).forEach(function (f) {
        if (list === "initiativeStage" && typeof f.stage === "string" && f.stage.trim() === oldV) f.stage = newV || "";
        if (list === "decision" && typeof f.decision === "string" && f.decision.trim() === oldV) f.decision = newV || "";
      });
    });
  }

  function quarterPicker(get, set, rerender) {
    var wrap = el("div", { class: "ed-quarter" });
    if (rerender) setTimeout(function () { var lab = wrap.closest("label"); if (lab && lab.parentElement && lab.parentElement.classList.contains("ed-form")) lab.classList.add("ed-duewide"); }, 0);
    var v = get(), s = v === null || v === undefined ? "" : String(v);
    var qv = toQuarter(s);
    var unmapped = s.trim() !== "" && !qv;
    var year = el("select", { class: "ed-qy", "aria-label": "Year" }), q = el("select", { class: "ed-qq", "aria-label": "Quarter" });
    var years = {};
    var now = new Date().getFullYear();
    for (var y = now - 1; y <= now + 5; y++) years[y] = 1;
    choices("due").forEach(function (d) { var m = /^(\d{4}) Q[1-4]$/.exec(d); if (m) years[+m[1]] = 1; });
    if (qv) years[+qv.slice(0, 4)] = 1;
    var NONE = "— თარიღის გარეშე / No date —";
    if (unmapped) year.appendChild(el("option", { value: "__keep__", disabled: "disabled" }, ["ახლა / current: “" + s.trim() + "”"]));
    year.appendChild(el("option", { value: "" }, [NONE]));
    Object.keys(years).map(Number).sort().forEach(function (yy) { year.appendChild(el("option", { value: String(yy) }, [String(yy)])); });
    q.appendChild(el("option", { value: "" }, ["Quarter"]));
    ["Q1", "Q2", "Q3", "Q4"].forEach(function (x) { q.appendChild(el("option", { value: x }, [x])); });
    if (qv) { year.value = qv.slice(0, 4); q.value = qv.slice(5); }
    else if (unmapped) year.value = "__keep__";
    else year.value = "";
    var hint = el("span", { class: "ed-help ed-qhint" });
    function upd(e) {
      if (e && e.target === year && !year.value) q.value = "";          // "No date" chosen: reset the quarter too
      if (year.value && year.value !== "__keep__" && q.value) { var nv = year.value + " " + q.value; set(nv); addOption("due", nv); rerender && rerender(); return; }
      if (!year.value && !q.value) { set(null); rerender && rerender(); return; }
      // only a year or only a quarter chosen: nothing is saved yet
      var kept = qv ? qv : (unmapped ? "“" + s.trim() + "”" : null);
      hint.textContent = (year.value && year.value !== "__keep__" ? "კვარტალიც აირჩიე / choose a quarter too" : "წელიც აირჩიე / choose a year too") +
        (kept ? " — მანამდე რჩება / until then it stays " + kept : " — მანამდე თარიღის გარეშე / until then: no date");
    }
    year.addEventListener("change", upd); q.addEventListener("change", upd);
    wrap.appendChild(year); wrap.appendChild(q); wrap.appendChild(hint);
    if (qv && s !== qv) wrap.appendChild(el("span", { class: "ed-help", text: "saved as “" + s + "” → " + qv + " when changed" }));
    if (unmapped) wrap.appendChild(el("span", { class: "ed-keep", title: "Kept as written because it is not a clear quarter", text: "ახლა / current: “" + s + "”" }));
    return wrap;
  }

  // ---------- dropdown widgets ----------
  function selectWidget(list, get, set, rerender, emptyLabel) {
    var v = get(); v = v === null || v === undefined ? "" : String(v);
    var opts = choices(list, v);
    var s = el("select", { class: "ed-select" });
    s.appendChild(el("option", { value: "" }, [emptyLabel || "—"]));
    opts.forEach(function (o) { s.appendChild(el("option", { value: o }, [o])); });
    s.appendChild(el("option", { value: NEW }, ["+ ახალი / Add new"]));
    s.value = v.trim();
    s.addEventListener("change", function () {
      if (s.value === NEW) {
        var nv = askNew(list);
        if (nv) set(nv);
        rerender();
        return;
      }
      set(s.value || null);
    });
    return s;
  }
  function multiWidget(list, get, set, rerender) {
    var cur = (get() || []).slice();
    var w = el("div", { class: "ed-heads" });
    var all = choices(list, cur);
    all.forEach(function (h) {
      var on = cur.indexOf(h) >= 0;
      var b = el("button", { type: "button", class: "chip" + (on ? " active" : "") }, [h]);
      b.addEventListener("click", function () {
        var c = (get() || []).slice(), i = c.indexOf(h);
        if (i >= 0) c.splice(i, 1); else c.push(h);
        set(all.filter(function (x) { return c.indexOf(x) >= 0; }).concat(c.filter(function (x) { return all.indexOf(x) < 0; })));
        rerender();
      });
      w.appendChild(b);
    });
    w.appendChild(el("button", { type: "button", class: "chip ed-new", onclick: function () {
      var nv = askNew(list); if (nv) { var c = (get() || []).slice(); if (c.indexOf(nv) < 0) c.push(nv); set(c); }
      rerender();
    } }, ["+ ახალი / Add new"]));
    return w;
  }
  function whereWidget(rec, rerender) {
    var w = parseWhere(rec.whereUsed);
    var box = el("div");
    if (w.raw) box.appendChild(el("div", { class: "ed-keep", text: "ახლა / current: “" + w.text + "” (kept as written; pick below to replace)" }));
    var sel = w.raw ? [] : w.sel;
    var chips = el("div", { class: "ed-heads" });
    var all = choices("whereUsed", sel);
    function write(c) {
      var ordered = all.filter(function (x) { return c.indexOf(x) >= 0; });
      rec.whereUsed = ordered.length ? (ordered.length === 1 && ordered[0] === "Everywhere, in every platform" ? ordered[0] : ordered.join("\n")) : null;
      changed(); rerender();
    }
    all.forEach(function (h) {
      var on = sel.indexOf(h) >= 0;
      var b = el("button", { type: "button", class: "chip" + (on ? " active" : "") }, [h]);
      b.addEventListener("click", function () {
        var c = sel.slice(), i = c.indexOf(h);
        if (h === "Everywhere, in every platform") c = i >= 0 ? [] : [h];
        else { c = c.filter(function (x) { return x !== "Everywhere, in every platform"; }); if (i >= 0) c.splice(c.indexOf(h), 1); else c.push(h); }
        write(c);
      });
      chips.appendChild(b);
    });
    chips.appendChild(el("button", { type: "button", class: "chip ed-new", onclick: function () {
      var nv = askNew("whereUsed"); if (nv) { var c = sel.filter(function (x) { return x !== "Everywhere, in every platform"; }); if (c.indexOf(nv) < 0) c.push(nv); write(c); } else rerender();
    } }, ["+ ახალი / Add new"]));
    box.appendChild(chips);
    return box;
  }

  // ---------- field widgets ----------
  function fieldInput(rec, f, onChange) {
    var key = f[0], kind = f[2], v = rec[key], w;
    var label;
    function set(val) { rec[key] = val; onChange && onChange(key); changed(); }
    function rerender() {
      var fresh = fieldInput(rec, f, onChange);
      label.replaceWith(fresh);
    }
    if (kind === "number") {
      w = el("input", { type: "number", min: "1", step: "1", value: v == null ? "" : v });
      w.addEventListener("input", function () { set(w.value === "" ? null : parseInt(w.value, 10)); });
    } else if (kind === "select") {
      w = withEdit(f[4], selectWidget(f[4], function () { return rec[key]; }, function (nv) { set(nv); }, rerender, f[5]), function () { render(); });
    } else if (kind === "multi") {
      w = withEdit(f[4], multiWidget(f[4], function () { return rec[key] || []; }, function (nv) { set(nv); }, rerender), function () { render(); });
    } else if (kind === "where") {
      w = withEdit("whereUsed", whereWidget(rec, rerender), function () { render(); });
    } else if (kind === "quarter") {
      w = quarterPicker(function () { return rec[key]; }, function (nv) { set(nv); }, rerender);
    } else if (kind === "lines") {
      w = el("textarea", { rows: "3" }); w.value = (v || []).join("\n");
      w.addEventListener("input", function () { set(w.value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean)); });
    } else if (kind === "area") {
      w = el("textarea", { rows: "3", class: "ka" }); w.value = v || "";
      w.addEventListener("input", function () { set(w.value.trim() ? w.value : null); });
    } else {
      w = el("input", { type: "text", value: v || "" });
      w.addEventListener("input", function () { set(w.value.trim() ? w.value : null); });
    }
    label = el("label", { class: f[3] === "wide" ? "wide" : null }, [f[1], w]);
    return label;
  }

  function itemList(items, label, onSel, isSel, addLabel, onAdd) {
    var list = el("div", { class: "ed-list" });
    var search = el("input", { type: "search", placeholder: "Search", value: q });
    function draw() {
      list.innerHTML = "";
      var qq = search.value.toLowerCase(); q = search.value;
      items().forEach(function (it, i) {
        var txt = label(it, i);
        if (qq && txt.toLowerCase().indexOf(qq) < 0) return;
        var mm = /^(#\d+)\s([\s\S]*)$/.exec(txt);
        var b = el("button", { type: "button", class: isSel(it, i) ? "sel" : "" },
          mm ? [el("span", { class: "n", text: mm[1] }), mm[2]] : [txt]);
        b.addEventListener("click", function () { onSel(it, i); });
        list.appendChild(b);
      });
    }
    search.addEventListener("input", draw); draw();
    return el("div", { class: "panel" }, [
      search, list,
      el("div", { class: "ed-actions" }, [el("button", { type: "button", class: "ed-btn", onclick: onAdd }, [addLabel])])
    ]);
  }

  // ---------- products tab ----------
  function planOf(n, create) {
    var P = data.plans.products, k = String(n);
    if (!P[k] && create) P[k] = { checklist: {}, features: [], initiatives: [] };
    return P[k];
  }
  function moveplan(oldN, newN) {
    var P = data.plans.products;
    if (oldN === newN || !P[String(oldN)]) return;
    if (P[String(newN)]) return; // never overwrite
    P[String(newN)] = P[String(oldN)]; delete P[String(oldN)];
  }
  function renderProducts(main) {
    var prods = data.products;
    var cur = prods.filter(function (p) { return p.n === selP; })[0];
    var left = itemList(function () { return prods; }, function (p) { return "#" + p.n + " " + (p.product || "(no name)"); },
      function (p) { selP = p.n; history.replaceState(null, "", "#p=" + p.n); render(); },
      function (p) { return cur && p === cur; }, "+ Add product", function () {
        var n = prods.reduce(function (m, p) { return Math.max(m, p.n || 0); }, 0) + 1;
        prods.push({ n: n, product: "New product", headProducts: [], type: "Product", group: null, cls: null, technology: "", stage: "Pipeline", due: null, cpo: null, tpo: null, description: null, portalName: null, pddf: null, pddfUrl: null, statusUpdate: null, whereUsed: null });
        selP = n; changed(); render();
      });
    var right = el("div");
    if (!cur) { right.appendChild(el("div", { class: "empty" }, ["No product selected."])); }
    else {
      var form = el("div", { class: "ed-form" });
      FIELDS.forEach(function (f) {
        form.appendChild(fieldInput(cur, f, function (key) {
          if (key === "n") { if (Number.isInteger(cur.n)) { moveplan(selP, cur.n); selP = cur.n; } }
          if (key === "product" || key === "n") { var s = left.querySelector("input"); s.dispatchEvent(new Event("input")); }
        }));
      });
      right.appendChild(el("div", { class: "panel" }, [
        el("div", { class: "plan-head" }, [el("h2", { text: cur.product || "Product" }),
          el("a", { class: "chip", href: "product-" + cur.n + ".html", target: "_blank" }, ["Open page ↗"]),
          el("button", { type: "button", class: "ed-btn danger small", onclick: function () {
            if (!confirm("Delete “" + cur.product + "” (#" + cur.n + ") and its checklist, features and initiatives?")) return;
            prods.splice(prods.indexOf(cur), 1); delete data.plans.products[String(cur.n)];
            selP = prods.length ? prods[0].n : null; changed(); render();
          } }, ["Delete product"])]),
        form]));
      right.appendChild(planEditor(cur.n));
    }
    main.appendChild(el("div", { class: "ed-grid" }, [left, right]));
  }

  function planEditor(n) {
    var pl = planOf(n, false) || { checklist: {}, features: [], initiatives: [] };
    function ensure() { var real = planOf(n, true); if (real !== pl) { Object.assign(real, pl); pl = real; } if (!pl.checklist) pl.checklist = {}; if (!pl.features) pl.features = []; if (!pl.initiatives) pl.initiatives = []; return pl; }
    var box = el("div", { class: "panel mt" });
    // example flag
    var exc = el("input", { type: "checkbox", checked: !!pl.example });
    exc.addEventListener("change", function () { var p = ensure(); if (exc.checked) p.example = true; else delete p.example; changed(); });
    box.appendChild(el("div", { class: "plan-head" }, [el("h2", { text: "Readiness checklist" }),
      el("label", { style: "flex-direction:row;align-items:center;gap:.4rem;font-size:.8rem;display:flex" }, [exc, "Example data (ნიმუში)"])]));
    var items = data.plans.checklistItems;
    if (!items.length) box.appendChild(el("p", { class: "ed-help", text: "No checklist items defined — add them in the “Checklist items” tab." }));
    var grid = el("div", { class: "ed-check" });
    items.forEach(function (it) {
      var st = (pl.checklist || {})[it.id] || "missing";
      var seg = el("div", { class: "ed-seg" });
      CHECK.forEach(function (c) {
        var b = el("button", { type: "button", class: "chip st-" + c[0] + (st === c[0] ? " active" : "") }, [c[1]]);
        b.addEventListener("click", function () {
          var p = ensure(); p.checklist[it.id] = c[0];
          Array.prototype.forEach.call(seg.children, function (x) { x.classList.toggle("active", x === b); });
          changed();
        });
        seg.appendChild(b);
      });
      grid.appendChild(el("span", { text: it.label })); grid.appendChild(seg);
    });
    box.appendChild(grid);
    // features
    box.appendChild(rowsEditor("Feature roadmap", "Features you build on the product (not the product itself).", function () { return ensure().features; }, pl.features || [],
      [["title", "Feature", "text", "wide"], ["stage", "Stage", "sel", "featureStage"], ["owner", "Owner", "sel", "featureOwner"], ["due", "Due (quarter)", "quarter"], ["note", "Note", "text", "wide"]],
      function () { return { id: uid("f"), title: "", stage: "Idea", owner: "", due: "", note: "" }; }, "+ Add feature"));
    box.appendChild(rowsEditor("Initiatives", "Ideas being evaluated. Keep rejected / parked ones with the reason.", function () { return ensure().initiatives; }, pl.initiatives || [],
      [["title", "Initiative", "text", "wide"], ["stage", "Stage", "sel", "initiativeStage"], ["decision", "Decision", "sel", "decision"], ["estimate", "Estimate / evaluation", "text", "wide"], ["reason", "Reason", "text", "wide"]],
      function () { return { id: uid("i"), title: "", stage: "Idea", estimate: "", decision: "", reason: "" }; }, "+ Add initiative"));
    return box;
  }

  function rowsEditor(title, help, getArr, initial, cols, make, addLabel) {
    var wrap = el("div", { class: "ed-section" }, [el("h3", { text: title }), el("p", { class: "ed-help", text: help })]);
    var list = el("div");
    function draw(arr) {
      list.innerHTML = "";
      if (!arr.length) list.appendChild(el("p", { class: "ed-help", text: "None yet." }));
      arr.forEach(function (row, i) {
        var r = el("div", { class: "ed-row" });
        cols.forEach(function (c) {
          var w;
          if (c[2] === "sel") {
            (function (c) {
              var lab;
              function rr() { lab.replaceWith(mk()); }
              function mk() {
                var ww = withEdit(c[3], selectWidget(c[3], function () { return row[c[0]]; }, function (nv) { row[c[0]] = nv || ""; changed(); }, rr), function () { render(); });
                lab = el("label", { class: c[4] === "wide" ? "wide" : null }, [c[1], ww]);
                return lab;
              }
              r.appendChild(mk());
            })(c);
            return;
          } else if (c[2] === "quarter") {
            (function (c) {
              var lab;
              function rr() { lab.replaceWith(mk()); }
              function mk() {
                var ww = quarterPicker(function () { return row[c[0]]; }, function (nv) { row[c[0]] = nv || ""; changed(); }, rr);
                lab = el("label", null, [c[1], ww]);
                return lab;
              }
              r.appendChild(mk());
            })(c);
            return;
          } else {
            w = el("input", { type: "text", value: row[c[0]] || "" });
            w.addEventListener("input", function () { row[c[0]] = w.value; changed(); });
          }
          r.appendChild(el("label", { class: c[3] === "wide" ? "wide" : null }, [c[1], w]));
        });
        var ctr = el("div", { class: "ed-seg" }, [
          row.example ? el("span", { class: "ex-badge", text: "ნიმუში / example" }) : null,
          el("button", { type: "button", class: "ed-btn small", title: "Move up", onclick: function () { if (i) { var a = getArr(); a.splice(i - 1, 0, a.splice(i, 1)[0]); changed(); draw(a); } } }, ["↑"]),
          el("button", { type: "button", class: "ed-btn small danger", onclick: function () { if (!confirm("Remove “" + (row.title || "this row") + "”?")) return; var a = getArr(); a.splice(i, 1); changed(); draw(a); } }, ["Remove"])
        ]);
        r.appendChild(ctr);
        list.appendChild(r);
      });
    }
    draw(initial);
    wrap.appendChild(list);
    wrap.appendChild(el("div", { class: "ed-actions" }, [el("button", { type: "button", class: "ed-btn", onclick: function () { var a = getArr(); a.push(make()); changed(); draw(a); } }, [addLabel])]));
    return wrap;
  }

  // ---------- internal projects tab ----------
  function renderProjects(main) {
    var arr = data.projects;
    if (selJ >= arr.length) selJ = arr.length - 1;
    var cur = arr[selJ];
    var left = itemList(function () { return arr; }, function (p) { return p.product || "(no name)"; },
      function (p, i) { selJ = i; render(); }, function (p, i) { return i === selJ; }, "+ Add internal project", function () {
        var used = {}; arr.forEach(function (p) { used[p.id] = 1; });
        var id = "new-project", k = 2; while (used[id]) id = "new-project-" + (k++);
        arr.push({ n: arr.length + 1, product: "New project", headProducts: [], type: "Tools", group: null, cls: null, technology: "", stage: "Pipeline", due: null, cpo: null, tpo: null, description: null, portalName: null, pddf: null, pddfUrl: null, statusUpdate: null, whereUsed: null, id: id });
        selJ = arr.length - 1; changed(); render();
      });
    var right = el("div");
    if (!cur) right.appendChild(el("div", { class: "empty" }, ["No internal projects."]));
    else {
      var form = el("div", { class: "ed-form" });
      FIELDS.filter(function (f) { return f[0] !== "n"; }).forEach(function (f) {
        form.appendChild(fieldInput(cur, f, function (key) { if (key === "product") { var s = left.querySelector("input"); s.dispatchEvent(new Event("input")); } }));
      });
      right.appendChild(el("div", { class: "panel" }, [
        el("div", { class: "plan-head" }, [el("h2", { text: cur.product || "Project" }),
          el("a", { class: "chip", href: "project-" + cur.id + ".html", target: "_blank" }, ["Open page ↗"]),
          el("button", { type: "button", class: "ed-btn danger small", onclick: function () {
            if (!confirm("Delete internal project “" + cur.product + "”?")) return;
            arr.splice(selJ, 1); selJ = 0; changed(); render();
          } }, ["Delete project"])]),
        el("p", { class: "ed-help", text: "Page address: project-" + cur.id + ".html (kept stable when you rename)." }),
        form]));
    }
    main.appendChild(el("div", { class: "ed-grid" }, [left, right]));
  }

  // ---------- checklist items tab ----------
  function renderItems(main) {
    var items = data.plans.checklistItems;
    var box = el("div", { class: "panel mt" }, [el("h2", { text: "Checklist items" }),
      el("p", { class: "ed-help", text: "The list every product is checked against. Rename, reorder, add or remove items. Removing an item hides it from all products." })]);
    var list = el("div");
    function draw() {
      list.innerHTML = "";
      items.forEach(function (it, i) {
        var inp = el("input", { type: "text", value: it.label });
        inp.addEventListener("input", function () { it.label = inp.value; changed(); });
        list.appendChild(el("div", { class: "ed-row", style: "grid-template-columns:1fr auto" }, [
          el("label", null, ["Item " + (i + 1), inp]),
          el("div", { class: "ed-seg" }, [
            el("button", { type: "button", class: "ed-btn small", onclick: function () { if (i) { items.splice(i - 1, 0, items.splice(i, 1)[0]); changed(); draw(); } } }, ["↑"]),
            el("button", { type: "button", class: "ed-btn small", onclick: function () { if (i < items.length - 1) { items.splice(i + 1, 0, items.splice(i, 1)[0]); changed(); draw(); } } }, ["↓"]),
            el("button", { type: "button", class: "ed-btn small danger", onclick: function () {
              if (!confirm("Remove “" + it.label + "” from the checklist of every product?")) return;
              items.splice(i, 1);
              Object.keys(data.plans.products).forEach(function (k) { var c = data.plans.products[k].checklist; if (c) delete c[it.id]; });
              changed(); draw();
            } }, ["Remove"])])
        ]));
      });
    }
    draw();
    box.appendChild(list);
    box.appendChild(el("div", { class: "ed-actions" }, [el("button", { type: "button", class: "ed-btn", onclick: function () {
      var label = prompt("New checklist item name:"); if (!label || !label.trim()) return;
      var id = slug(label), k = 2, used = {}; items.forEach(function (x) { used[x.id] = 1; });
      var base0 = id; while (used[id]) id = base0 + "-" + (k++);
      items.push({ id: id, label: label.trim() }); changed(); draw();
    } }, ["+ Add item"])]));
    main.appendChild(box);
  }



  // ---------- shared option editing (Options tab + ✎ panel) ----------
  var EDIT_TIP = "არჩევნების რედაქტირება / Edit options";
  function listLabel(key) {
    var L = OPT_LISTS.filter(function (x) { return x[0] === key; })[0];
    return L ? L[1] : key;
  }
  // Returns true if something changed.
  function renameOption(key, v, raw) {
    var nv = fixSpell((raw || "").trim());
    if (!nv || nv === v) return false;
    var all = choices(key);
    var clash = all.filter(function (x) { return x !== v && x.toLowerCase() === nv.toLowerCase(); })[0];
    if (clash && !confirm("“" + clash + "” already exists. Merge “" + v + "” into it?")) return false;
    if (clash) nv = clash;
    var Lo = optList(key), i = Lo.indexOf(v);
    if (i >= 0) { if (Lo.indexOf(nv) >= 0) Lo.splice(i, 1); else Lo[i] = nv; }  // keep position
    else if (Lo.indexOf(nv) < 0) Lo.push(nv);
    replaceEverywhere(key, v, nv);
    changed();
    return true;
  }
  function removeOption(key, v) {
    var used = usageCount(key, v);
    var msg = "Remove “" + v + "” from " + listLabel(key) + "?";
    if (used) msg += "\n\nIt is used " + used + " time(s). OK = also clear it there (the products stay, only this value is emptied)\nCancel = keep everything as it is";
    if (!confirm(msg)) return false;
    var Lo = optList(key), i = Lo.indexOf(v); if (i >= 0) Lo.splice(i, 1);
    if (used) replaceEverywhere(key, v, null);
    changed();
    return true;
  }
  function moveOption(key, v, d) {
    var Lo = optList(key);
    // values that are in use but not stored yet: store the shown order first so they can move too
    choices(key).forEach(function (x) { if (Lo.indexOf(x) < 0) Lo.push(x); });
    var i = Lo.indexOf(v), j = i + d;
    if (i < 0 || j < 0 || j >= Lo.length) return false;
    Lo.splice(j, 0, Lo.splice(i, 1)[0]); changed();
    return true;
  }
  // one option row: inline input (rename), ↑ ↓, Remove
  function optionRow(key, v, stored, afterChange) {
    var inList = stored.indexOf(v) >= 0;
    var used = usageCount(key, v);
    var inp = el("input", { type: "text", value: v, class: "ka ed-optinput", "data-optkey": key, "data-optval": v, title: "Type to rename", "aria-label": "Rename " + v });
    var applied = false;
    function apply() {
      if (applied) return;
      applied = true;
      var ok = renameOption(key, v, inp.value);
      if (!ok) { inp.value = v; applied = false; return; }
      afterChange();
    }
    inp.addEventListener("change", apply);
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); apply(); }
      else if (e.key === "Escape") { inp.value = v; applied = true; inp.blur(); applied = false; }
    });
    inp.addEventListener("input", function () { refreshBar(); });
    var pos = stored.indexOf(v);
    var info = el("span", { class: "ed-help", text: (used ? "used " + used + "×" : "not used") + (inList ? "" : " · in use, not in list") });
    return el("div", { class: "ed-row ed-optrow" }, [
      el("label", null, [info, el("span", { class: "ed-optwrap" }, [inp, el("span", { class: "ed-pencil-hint", "aria-hidden": "true", text: "✎" })])]),
      el("div", { class: "ed-seg" }, [
        el("button", { type: "button", class: "ed-btn small", title: "Move up", disabled: pos === 0, onclick: function () { flushOptionEdits(); if (moveOption(key, v, -1)) afterChange(); } }, ["↑"]),
        el("button", { type: "button", class: "ed-btn small", title: "Move down", disabled: pos >= 0 && pos === stored.length - 1, onclick: function () { flushOptionEdits(); if (moveOption(key, v, 1)) afterChange(); } }, ["↓"]),
        inList ? null : el("button", { type: "button", class: "ed-btn small", onclick: function () { addOption(key, v); afterChange(); } }, ["Keep in list"]),
        el("button", { type: "button", class: "ed-btn small danger", onclick: function () { if (removeOption(key, v)) afterChange(); } }, ["Remove"])
      ])
    ]);
  }
  // apply typed-but-not-yet-committed renames (e.g. before Save or switching tabs)
  function flushOptionEdits() {
    var inputs = Array.prototype.slice.call(document.querySelectorAll("input.ed-optinput"));
    var any = false;
    inputs.forEach(function (inp) {
      var v = inp.getAttribute("data-optval");
      if (inp.value.trim() !== v && inp.value.trim() !== "") { inp.dispatchEvent(new Event("change")); any = true; }
    });
    return any;
  }
  function pendingOptionEdits() {
    return Array.prototype.slice.call(document.querySelectorAll("input.ed-optinput")).some(function (inp) {
      return inp.value.trim() !== inp.getAttribute("data-optval") && inp.value.trim() !== "";
    });
  }

  // ---------- ✎ panel for one list ----------
  var panelKey = null, panelAfter = null;
  function editBtn(list, after) {
    return el("button", { type: "button", class: "ed-btn small ed-optedit", title: EDIT_TIP, "aria-label": EDIT_TIP + ": " + listLabel(list), "data-editlist": list,
      onclick: function (e) { e.preventDefault(); openOptionsPanel(list, after); } }, ["✎"]);
  }
  function withEdit(list, widget, after) {
    return el("div", { class: "ed-withbtn" }, [widget, editBtn(list, after)]);
  }
  function closeOptionsPanel() {
    flushOptionEdits();
    var m = document.getElementById("ed-optmodal"); if (m) m.remove();
    panelKey = null;
    var cb = panelAfter; panelAfter = null;
    if (cb) cb(); else render();
  }
  function openOptionsPanel(key, after) {
    flushOptionEdits();
    var old = document.getElementById("ed-optmodal"); if (old) old.remove();
    panelKey = key; panelAfter = after || null;
    var modal = el("div", { id: "ed-optmodal", class: "ed-modal", role: "dialog", "aria-modal": "true", "aria-label": EDIT_TIP });
    modal.addEventListener("mousedown", function (e) {
      if (e.target === modal) { closeOptionsPanel(); return; }
      // keep focus in a renamed input so the panel isn't redrawn before a button's click lands
      if (e.target.closest && e.target.closest("button")) e.preventDefault();
    });
    document.body.appendChild(modal);
    drawOptionsPanel();
  }
  function drawOptionsPanel() {
    var modal = document.getElementById("ed-optmodal"); if (!modal || !panelKey) return;
    var key = panelKey;
    modal.innerHTML = "";
    var stored = (data.options && data.options[key]) || [];
    var all = choices(key);
    var body = el("div", { class: "ed-modal-list" });
    if (!all.length) body.appendChild(el("p", { class: "ed-help", text: "No options yet." }));
    all.forEach(function (v) { body.appendChild(optionRow(key, v, stored, function () { drawOptionsPanel(); render(); })); });
    var panel = el("div", { class: "panel ed-modal-panel" }, [
      el("div", { class: "plan-head" }, [el("h2", { text: listLabel(key) }),
        el("button", { type: "button", class: "ed-btn small", title: "Close", onclick: closeOptionsPanel }, ["✕"])]),
      el("p", { class: "ed-help", text: "✎ " + EDIT_TIP + ". Rename by typing over a name (everything that uses it is renamed too), reorder with ↑ ↓, remove, or add a new one. Changes are saved together with your other edits when you press Save." }),
      body,
      el("div", { class: "ed-actions" }, [
        el("button", { type: "button", class: "ed-btn", onclick: function () { var nv = askNew(key); if (nv) { drawOptionsPanel(); render(); } } }, ["+ ახალი / Add new"]),
        el("button", { type: "button", class: "ed-btn primary", onclick: closeOptionsPanel }, ["Done"])
      ])
    ]);
    modal.appendChild(panel);
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && document.getElementById("ed-optmodal") && !/ed-optinput/.test((e.target.className || ""))) closeOptionsPanel(); });

  // ---------- options tab ----------
  var STAGE_LISTS = ["featureStage", "initiativeStage"];
  function renderOptions(main) {
    var box = el("div", { class: "panel mt" }, [el("h2", { text: "Options" }),
      el("p", { class: "ed-help", text: "Choices offered in the dropdowns. Add a new option, rename one (every product / feature / initiative that uses it is renamed too) or remove one. A value that is still used somewhere stays available in its dropdown even if removed here, so nothing in use is lost. Saved in data/options.json together with the other changes." })]);
    OPT_LISTS.forEach(function (L) {
      var key = L[0];
      var sec = el("div", { class: "ed-section ed-optlist", "data-optlist": key }, [el("h3", { text: L[1] })]);
      var stored = (data.options && data.options[key]) || [];
      var all = choices(key);
      if (!all.length) sec.appendChild(el("p", { class: "ed-help", text: "No options yet." }));
      all.forEach(function (v) { sec.appendChild(optionRow(key, v, stored, function () { render(); })); });
      sec.appendChild(el("div", { class: "ed-actions" }, [el("button", { type: "button", class: "ed-btn", onclick: function () {
        var nv = askNew(key); if (nv) render();
      } }, ["+ ახალი / Add new"])]));
      if (STAGE_LISTS.indexOf(key) >= 0) sec.appendChild(el("p", { class: "ed-help", text: "The order here is the order of the steps / stages on the site and in the dropdowns. Use ↑ ↓ to reorder." }));
      box.appendChild(sec);
    });
    main.appendChild(box);
  }

  function render() {
    var main = $("ed-main"); main.innerHTML = "";
    if (tab === "products") renderProducts(main);
    else if (tab === "projects") renderProjects(main);
    else if (tab === "options") renderOptions(main);
    else renderItems(main);
  }

  window.addEventListener("hashchange", function () {
    var m = /#p=(\d+)/.exec(location.hash);
    if (m && data.products.some(function (x) { return String(x.n) === m[1]; })) {
      selP = Number(m[1]); tab = "products";
      Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (x) { x.classList.toggle("active", x.getAttribute("data-tab") === "products"); });
      render();
    }
  });
  verify().then(loadAll);
})();
