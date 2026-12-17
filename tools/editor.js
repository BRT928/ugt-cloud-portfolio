/* UGT portfolio site editor. Saves data/*.json to GitHub via the REST contents API.
   The token is kept only in this browser's localStorage (key ugt-preview-token). */
(function () {
  "use strict";
  var REPO = window.UGT_REPO || "BRT928/ugt-cloud-portfolio";
  var API = "https://api.github.com/repos/" + REPO + "/contents/";
  var TOKEN_KEY = "ugt-preview-token";
  var FILES = { products: "data/products.json", projects: "data/projects.json", plans: "data/plans.json" };
  var STAGES = ["Production", "Pre-Production", "Deployment", "Development", "Pre-Development", "Wishlist", "Pipeline", "Terminated"];
  var HEADS = ["Universal Cloud", "Public Cloud", "Private Cloud", "Colocation", "SMB", "Bare Metal", "Standalone", "Cross-portfolio"];
  var TYPES = ["", "Product", "Sub-Prod", "Tools", "Solution"];
  var FEATURE_STAGES = ["Idea", "Planned", "In development", "Beta", "Released"];
  var INIT_STAGES = ["Idea", "Evaluation", "Approved", "Rejected", "Parked"];
  var CHECK = [["done", "Done"], ["progress", "In progress"], ["missing", "Missing"]];
  var FIELDS = [
    ["n", "Line # (number)", "number"], ["product", "Product name", "text"], ["type", "Type", "type"],
    ["headProducts", "Platform", "heads", "wide"], ["group", "Category", "text"], ["cls", "Class", "text"],
    ["technology", "Technology / vendor", "text"], ["stage", "Stage", "stage"], ["due", "Due (e.g. 2027 Q1)", "text"],
    ["cpo", "CPO (commercial owner)", "text"], ["tpo", "TPO (technical owner)", "text"], ["portalName", "Portal name", "text"],
    ["description", "Description", "area", "wide"], ["features", "Feature tags (one per line)", "lines", "wide"],
    ["pddf", "PDDF phase", "text"], ["pddfUrl", "PDDF PDF link", "text"],
    ["whereUsed", "Where can it be used", "area", "wide"], ["statusUpdate", "Status update", "area", "wide"]
  ];

  var data = { products: [], projects: [], plans: {} };
  var base = { products: "", projects: "", plans: "" };   // text as loaded / last saved
  var sha = { products: null, projects: null, plans: null };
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
  function refreshBar() {
    var d = dirtyKeys();
    $("ed-discard").disabled = !d.length || busy;
    $("ed-save").disabled = !d.length || busy || !login;
    if (busy) return;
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
    var p = login
      ? Promise.all(keys.map(getRemote))
      : Promise.all(keys.map(function (k) {
          return fetch(FILES[k] + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
            if (!r.ok) throw new Error(FILES[k] + " → HTTP " + r.status); return r.text();
          }).then(function (t) { return { sha: null, text: t }; });
        }));
    return p.then(function (res) {
      res.forEach(function (r, i) {
        var k = keys[i]; data[k] = JSON.parse(r.text); sha[k] = r.sha; base[k] = ser(data[k]);
      });
      if (!data.plans.products) data.plans.products = {};
      if (!data.plans.checklistItems) data.plans.checklistItems = [];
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
  $("ed-save").addEventListener("click", function () {
    if (!login) return;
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
    Object.keys(FILES).forEach(function (k) { data[k] = JSON.parse(base[k]); });
    render(); refreshBar(); setMsg("Changes discarded.");
  });
  window.addEventListener("beforeunload", function (e) { if (dirtyKeys().length) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- tabs ----------
  Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (b) {
    b.addEventListener("click", function () {
      tab = b.getAttribute("data-tab");
      Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (x) { x.classList.toggle("active", x === b); });
      render();
    });
  });

  // ---------- field widgets ----------
  function fieldInput(rec, f, onChange) {
    var key = f[0], kind = f[2], v = rec[key], w;
    function set(val) { rec[key] = val; onChange && onChange(key); changed(); }
    if (kind === "number") {
      w = el("input", { type: "number", min: "1", step: "1", value: v == null ? "" : v });
      w.addEventListener("input", function () { set(w.value === "" ? null : parseInt(w.value, 10)); });
    } else if (kind === "type" || kind === "stage") {
      var opts = kind === "type" ? TYPES.slice() : STAGES.slice();
      if (v && opts.indexOf(v) < 0) opts.push(v);
      w = el("select", null, opts.map(function (o) { return el("option", { value: o, selected: o === (v || "") }, [o || "—"]); }));
      w.addEventListener("change", function () { set(w.value || null); });
    } else if (kind === "heads") {
      var cur = (v || []).slice();
      w = el("div", { class: "ed-heads" });
      var all = HEADS.slice(); cur.forEach(function (h) { if (all.indexOf(h) < 0) all.push(h); });
      all.forEach(function (h) {
        var b = el("button", { type: "button", class: "chip" + (cur.indexOf(h) >= 0 ? " active" : "") }, [h]);
        b.addEventListener("click", function () {
          var i = cur.indexOf(h); if (i >= 0) cur.splice(i, 1); else cur.push(h);
          b.classList.toggle("active", i < 0);
          set(all.filter(function (x) { return cur.indexOf(x) >= 0; }));
        });
        w.appendChild(b);
      });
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
    return el("label", { class: f[3] === "wide" ? "wide" : null }, [f[1], w]);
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
        prods.push({ n: n, product: "New product", headProducts: [], type: "Product", group: null, cls: null, technology: "", stage: "Pipeline", due: null, cpo: null, tpo: null, description: null, portalName: null, features: [], pddf: null, pddfUrl: null, statusUpdate: null, whereUsed: null });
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
      [["title", "Feature", "text", "wide"], ["stage", "Stage", FEATURE_STAGES], ["owner", "Owner", "text"], ["due", "Due", "text"], ["note", "Note", "text", "wide"]],
      function () { return { id: uid("f"), title: "", stage: "Idea", owner: "", due: "", note: "" }; }, "+ Add feature"));
    box.appendChild(rowsEditor("Initiatives", "Ideas being evaluated. Keep rejected / parked ones with the reason.", function () { return ensure().initiatives; }, pl.initiatives || [],
      [["title", "Initiative", "text", "wide"], ["stage", "Stage", INIT_STAGES], ["decision", "Decision", "text"], ["estimate", "Estimate / evaluation", "text", "wide"], ["reason", "Reason", "text", "wide"]],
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
          if (Array.isArray(c[2])) {
            w = el("select", null, c[2].map(function (o) { return el("option", { value: o, selected: o === row[c[0]] }, [o]); }));
            w.addEventListener("change", function () { row[c[0]] = w.value; changed(); });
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
        arr.push({ n: arr.length + 1, product: "New project", headProducts: [], type: "Tools", group: null, cls: null, technology: "", stage: "Pipeline", due: null, cpo: null, tpo: null, description: null, portalName: null, features: [], pddf: null, pddfUrl: null, statusUpdate: null, whereUsed: null, id: id });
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

  function render() {
    var main = $("ed-main"); main.innerHTML = "";
    if (tab === "products") renderProducts(main);
    else if (tab === "projects") renderProjects(main);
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
