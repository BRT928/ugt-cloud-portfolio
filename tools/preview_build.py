#!/usr/bin/env python3
"""Build the editable UGT Cloud Portfolio site from data/*.json.

Reuses tools/build.py (the live site's generator) for the look and feel, then adds:
  * readiness checklist, feature roadmap and initiatives on every product page
  * readiness.html overview
  * edit.html in-browser editor (commits data/*.json through the GitHub API)
Output: _site/ (deployed to GitHub Pages by .github/workflows/pages.yml).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

TOOLS = Path(__file__).resolve().parent
REPO = TOOLS.parent
DATA = REPO / "data"
OUT = Path(os.environ.get("SITE_OUT", REPO / "_site"))
sys.path.insert(0, str(TOOLS))
import build as B  # noqa: E402

B.SITE = OUT
B.STATE = TOOLS / "__no_state__.json"
OWNER_REPO = os.environ.get("SITE_REPO", "BRT928/ugt-cloud-portfolio")

FEATURE_STAGES = ["Idea", "Planned", "In development", "Beta", "Released"]
INITIATIVE_STAGES = ["Idea", "Evaluation", "Approved", "Rejected", "Parked"]
CHECK_STATES = {"done": "Done", "progress": "In progress", "missing": "Missing"}
esc = B.esc


def load(name, default):
    p = DATA / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def normalise(products, projects):
    """Recompute derived fields from the editable ones (the editor only writes the editable ones)."""
    out_p = []
    for p in products:
        q = dict(p)
        q["n"] = int(q["n"])
        q["product"] = B.display_spelling((q.get("product") or "").strip()) or f"Product {q['n']}"
        heads = [h for h in (q.get("headProducts") or []) if h]
        q["headProducts"] = heads or ["Unplaced"]
        q["cls"] = q.get("cls") or q.get("category") or None
        q["category"] = q["cls"]
        q.pop("features", None)  # Feature tags field removed
        q["technology"] = B.display_spelling(q.get("technology") or "") or ""
        if q.get("portalName"):
            q["portalName"] = B.display_spelling(q["portalName"])
        for k in ("type", "group", "due", "cpo", "tpo", "description", "pddf", "pddfUrl", "statusUpdate", "whereUsed", "portalName"):
            q[k] = q.get(k) or None
        q["stage"] = q.get("stage") or "Pipeline"
        q["wherePlatforms"], q["whereEverywhere"] = B.parse_where_platforms(q.get("whereUsed") or "")
        q["kind"] = "product"
        q["href"] = f"product-{q['n']}.html"
        out_p.append(q)
    out_p.sort(key=lambda x: x["n"])
    used = set()
    out_j = []
    for i, p in enumerate(projects, 1):
        q = dict(p)
        q["product"] = B.display_spelling((q.get("product") or "").strip()) or f"Project {i}"
        q["n"] = q.get("n") or i
        q["headProducts"] = [h for h in (q.get("headProducts") or []) if h]
        q["cls"] = q.get("cls") or q.get("category") or None
        q["category"] = q["cls"]
        q.pop("features", None)  # Feature tags field removed
        q["technology"] = q.get("technology") or ""
        for k in ("type", "group", "due", "cpo", "tpo", "description", "pddf", "pddfUrl", "statusUpdate", "whereUsed", "portalName"):
            q[k] = q.get(k) or None
        q["stage"] = q.get("stage") or "Pipeline"
        q["wherePlatforms"], q["whereEverywhere"] = B.parse_where_platforms(q.get("whereUsed") or "")
        q["kind"] = "project"
        pid = q.get("id") or B.project_slug(q["product"])
        while pid in used:
            pid = pid + "-2"
        used.add(pid)
        q["id"] = pid
        q["href"] = f"project-{pid}.html"
        out_j.append(q)
    return out_p, out_j


def updated_label():
    tz = ZoneInfo("Asia/Tbilisi")
    try:
        iso = subprocess.check_output(["git", "-C", str(REPO), "log", "-1", "--format=%cI"], text=True).strip()
        dt = datetime.fromisoformat(iso).astimezone(tz)
    except Exception:
        dt = datetime.now(tz)
    return dt.strftime("%d %b %Y, %H:%M GET")


# ---------- plans helpers ----------
PLANS = {}
ITEMS = []


def plan_for(n):
    return (PLANS.get("products") or {}).get(str(n)) or {}


def checklist_stats(n):
    pl = plan_for(n)
    st = pl.get("checklist") or {}
    done = sum(1 for it in ITEMS if st.get(it["id"]) == "done")
    prog = [it["label"] for it in ITEMS if st.get(it["id"]) == "progress"]
    missing = [it["label"] for it in ITEMS if st.get(it["id"]) not in ("done", "progress")]
    return done, prog, missing, bool(st)


def example_badge(flag):
    return '<span class="ex-badge" title="Example data, not real">ნიმუში / example</span>' if flag else ""


def progress_bar(done, total):
    pct = round(100 * done / total) if total else 0
    return (f'<span class="rd-bar" title="{done}/{total} ready"><span style="width:{pct}%"></span></span>'
            f'<span class="rd-num">{done}/{total}</span>')


def plans_html(p):
    n = p["n"]
    pl = plan_for(n)
    ex = bool(pl.get("example"))
    done, prog, missing, has = checklist_stats(n)
    st = pl.get("checklist") or {}
    # checklist
    rows = []
    for it in ITEMS:
        s = st.get(it["id"]) or "missing"
        rows.append(f'<li class="ck ck-{s}"><span class="ck-ico" aria-hidden="true"></span>'
                    f'<span class="ck-label">{esc(it["label"])}</span><span class="ck-state">{CHECK_STATES.get(s, "Missing")}</span></li>')
    hint = "" if has else '<p class="muted plan-empty">Nothing marked yet — every item counts as missing. Mark items on the <a href="edit.html#p=' + str(n) + '">Edit</a> page.</p>'
    checklist = (f'<div class="panel plan-panel" id="readiness"><div class="plan-head"><h2>Readiness checklist</h2>{example_badge(ex)}'
                 f'<span class="rd">{progress_bar(done, len(ITEMS))}</span></div>{hint}'
                 f'<ul class="cklist">{"".join(rows)}</ul></div>')
    # features
    feats = pl.get("features") or []
    if feats:
        fr = []
        for f in feats:
            stg = f.get("stage") or "Idea"
            idx = FEATURE_STAGES.index(stg) if stg in FEATURE_STAGES else 0
            steps = "".join(
                f'<span class="step {"on" if i < idx else ("cur" if i == idx else "")}" title="{esc(s)}"><i></i><b>{esc(s)}</b></span>'
                for i, s in enumerate(FEATURE_STAGES))
            meta = " · ".join(x for x in (f"Owner: {esc(f['owner'])}" if f.get("owner") else "", f"Due: {esc(f['due'])}" if f.get("due") else "") if x)
            fr.append(f'<div class="feat">{example_badge(f.get("example"))}<div class="feat-top"><strong>{esc(f.get("title") or "Untitled feature")}</strong>'
                      f'<span class="fstage fs-{B.badge_class(stg)}">{esc(stg)}</span></div>'
                      f'<div class="steps">{steps}</div>'
                      + (f'<div class="meta">{meta}</div>' if meta else "")
                      + (f'<p class="ka feat-note">{esc(f["note"])}</p>' if f.get("note") else "") + '</div>')
        fbody = "".join(fr)
    else:
        fbody = '<p class="muted plan-empty">No features yet. Features are what you build on top of the product (not the product itself) — add them on the <a href="edit.html#p=' + str(n) + '">Edit</a> page.</p>'
    features = f'<div class="panel plan-panel" id="features"><div class="plan-head"><h2>Feature roadmap</h2>{example_badge(ex and feats)}<span class="muted">{len(feats)} feature{"s" if len(feats)!=1 else ""}</span></div>{fbody}</div>'
    # initiatives
    inits = pl.get("initiatives") or []
    if inits:
        ir = []
        for x in inits:
            stg = x.get("stage") or "Idea"
            reason = (f'<div class="init-reason"><span class="where-label">Reason</span><span class="ka">{esc(x["reason"])}</span></div>' if x.get("reason") else "")
            bits = []
            if x.get("estimate"):
                bits.append(f'<div><span class="where-label">Estimate / evaluation</span><span class="ka">{esc(x["estimate"])}</span></div>')
            if x.get("decision"):
                bits.append(f'<div><span class="where-label">Decision</span><span class="ka">{esc(x["decision"])}</span></div>')
            ir.append(f'<div class="init init-{B.badge_class(stg)}">{example_badge(x.get("example"))}<div class="feat-top"><strong>{esc(x.get("title") or "Untitled initiative")}</strong>'
                      f'<span class="istage is-{B.badge_class(stg)}">{esc(stg)}</span></div>{reason}{"".join(bits)}</div>')
        ibody = "".join(ir)
    else:
        ibody = '<p class="muted plan-empty">No initiatives yet. Ideas that are evaluated — and even rejected or parked — live here with the reason, so nobody re-opens them by accident.</p>'
    initiatives = f'<div class="panel plan-panel" id="initiatives"><div class="plan-head"><h2>Initiatives</h2>{example_badge(ex and inits)}<span class="muted">{len(inits)} initiative{"s" if len(inits)!=1 else ""}</span></div>{ibody}</div>'
    edit = f'<p class="plan-edit"><a class="chip" href="edit.html#p={n}">✎ Edit this product</a></p>'
    return f'<section class="section plans">{edit}{checklist}{features}{initiatives}</section>'


ORIG_PRODUCT_PAGE = B.build_product_page


def product_page(p, products, updated):
    html = ORIG_PRODUCT_PAGE(p, products, updated)
    block = plans_html(p)
    marker = '<section class="section">\n        <h2>Related on same platform'
    if marker in html:
        return html.replace(marker, block + "\n      " + marker, 1)
    return html.replace('<p class="footer">', block + '\n      <p class="footer">', 1)


B.build_product_page = product_page

ORIG_SHELL = B.shell


def shell(page, title, body, products, updated, extra_head="", extra_js=""):
    html = ORIG_SHELL(page, title, body, products, updated, extra_head, extra_js)
    add = (f'<a class="{"active" if page == "readiness" else ""}" href="readiness.html">Readiness</a>'
           f'<a class="{"active" if page == "edit" else ""}" href="edit.html">✎ Edit</a>')
    for active in ("", "active"):
        legend = f'<a class="{active}" href="glossary.html">Legend</a>'
        html = html.replace(legend, add + legend)
    html = html.replace(
        '<p class="footer">Built from UGT_Product_Portfolio_2026.xlsx · sheet “UGT Product Portfolio ALL” (products and internal projects).</p>',
        '<p class="footer">Data is edited on this site (<a href="edit.html">Edit</a>) and stored in data/*.json in the GitHub repo '
        + esc(OWNER_REPO) + '. Every save is kept in the repo history.</p>')
    return html


B.shell = shell


def build_readiness(products, updated):
    total = len(ITEMS)
    labels = [it["label"] for it in ITEMS]
    rows = []
    fcount = Counter()
    icount = Counter()
    for p in products:
        pl = plan_for(p["n"])
        done, prog, missing, has = checklist_stats(p["n"])
        feats = pl.get("features") or []
        inits = pl.get("initiatives") or []
        fc = Counter(f.get("stage") or "Idea" for f in feats)
        ic = Counter(x.get("stage") or "Idea" for x in inits)
        fcount.update(fc)
        icount.update(ic)
        level = "Ready" if done == total and total else ("Started" if done or prog else "Not started")
        miss_chips = "".join(f'<span class="miss">{esc(m)}</span>' for m in missing) or '<span class="muted">—</span>'
        prog_chips = "".join(f'<span class="miss prog">{esc(m)}</span>' for m in prog)
        fcell = " ".join(f'<span class="fstage fs-{B.badge_class(s)}">{esc(s)} {fc[s]}</span>' for s in FEATURE_STAGES if fc[s]) or '<span class="muted">—</span>'
        icell = " ".join(f'<span class="istage is-{B.badge_class(s)}">{esc(s)} {ic[s]}</span>' for s in INITIATIVE_STAGES if ic[s]) or '<span class="muted">—</span>'
        attrs = B.fattrs(p)
        attrs += f' data-f-ready="{esc(level)}" data-f-missing="{esc("|".join(missing) or "Nothing missing")}"'
        attrs += f' data-f-fstage="{esc("|".join(fc) or "No features")}" data-f-istage="{esc("|".join(ic) or "No initiatives")}"'
        rows.append(
            f'<tr{attrs}><td><a href="product-{p["n"]}.html#readiness"><strong>{esc(p["product"])}</strong></a>'
            f'{example_badge(pl.get("example"))}<div class="muted" style="font-size:.75rem">#{p["n"]} · {esc(", ".join(p["headProducts"]))}</div></td>'
            f'<td><span class="badge {B.badge_class(p["stage"])}">{esc(p["stage"])}</span></td>'
            f'<td data-sort="{done}"><span class="rd">{progress_bar(done, total)}</span></td>'
            f'<td class="miss-cell">{prog_chips}{miss_chips}</td><td>{fcell}</td><td>{icell}</td></tr>')
    groups = [
        ("ready", "Readiness", ["Ready", "Started", "Not started"]),
        ("missing", "Missing item", labels, ["Nothing missing"]),
        ("stage", "Stage", B.STAGES),
        ("head", "Platform", B.HEAD_ORDER, ["Unplaced"]),
        ("cpo", "Commercial owner", [], ["Unassigned"]),
        ("tpo", "Technical owner", [], ["Unassigned"]),
        ("fstage", "Feature stage", FEATURE_STAGES, ["No features"]),
        ("istage", "Initiative stage", INITIATIVE_STAGES, ["No initiatives"]),
    ]
    tot_f = " ".join(f'<span class="fstage fs-{B.badge_class(s)}">{esc(s)} {fcount[s]}</span>' for s in FEATURE_STAGES)
    tot_i = " ".join(f'<span class="istage is-{B.badge_class(s)}">{esc(s)} {icount[s]}</span>' for s in INITIATIVE_STAGES)
    ready_n = sum(1 for p in products if checklist_stats(p["n"])[0] == total and total)
    body = f"""
      <p class="eyebrow">Product readiness</p>
      <h1>Readiness</h1>
      <p class="lede">What each product still needs ({total} checklist items), plus its features and initiatives by stage. Click a product to open its checklist.</p>
      <div class="detail-grid">
        <div class="panel"><h2>Fully ready</h2><p style="font-size:1.6rem;margin:.5rem 0 0"><strong>{ready_n}</strong> <span class="muted" style="font-size:1rem">of {len(products)} products</span></p></div>
        <div class="panel"><h2>Features by stage</h2><p style="margin:.75rem 0 0;display:flex;flex-wrap:wrap;gap:.35rem">{tot_f}</p>
          <h2 style="margin-top:1rem">Initiatives by stage</h2><p style="margin:.75rem 0 0;display:flex;flex-wrap:wrap;gap:.35rem">{tot_i}</p></div>
      </div>
      {B.filter_bar(groups, "product", "Search products")}
      <div class="empty" id="fempty" hidden>No products match these filters.</div>
      <section class="section" data-fsection>
      <div class="table-wrap"><table class="readiness-table"><thead><tr><th>Product</th><th>Stage</th><th>Checklist</th><th>Missing / in progress</th><th>Features</th><th>Initiatives</th></tr></thead>
      <tbody>{"".join(rows)}</tbody></table></div></section>
"""
    return B.shell("readiness", "Readiness", body, products, updated)


def build_edit(products, updated):
    body = (TOOLS / "edit_body.html").read_text(encoding="utf-8")
    js = '<script>window.UGT_REPO = ' + json.dumps(OWNER_REPO) + ';</script>\n<script src="assets/editor.js"></script>'
    return B.shell("edit", "Edit", body, products, updated, extra_js=js)


def apply_stage_options(options):
    """Feature / initiative stages follow data/options.json order; stages used in plans are never dropped."""
    global FEATURE_STAGES, INITIATIVE_STAGES
    used_f, used_i = [], []
    for pl in (PLANS.get("products") or {}).values():
        used_f += [f.get("stage") for f in (pl.get("features") or []) if f.get("stage")]
        used_i += [x.get("stage") for x in (pl.get("initiatives") or []) if x.get("stage")]
    def merge(base, listed, used):
        out = [x for x in (listed or base) if isinstance(x, str) and x.strip()]
        for x in list(base) + list(used):
            if x not in out:
                out.append(x)
        return out
    FEATURE_STAGES = merge(FEATURE_STAGES, (options or {}).get("featureStage"), used_f)
    INITIATIVE_STAGES = merge(INITIATIVE_STAGES, (options or {}).get("initiativeStage"), used_i)


def main():
    global PLANS, ITEMS
    products, projects = normalise(load("products.json", []), load("projects.json", []))
    PLANS = load("plans.json", {})
    ITEMS = [it for it in (PLANS.get("checklistItems") or []) if it.get("id") and it.get("label")]
    apply_stage_options(load("options.json", {}))
    ns = [p["n"] for p in products]
    dup = [n for n, c in Counter(ns).items() if c > 1]
    if dup:
        raise SystemExit(f"Duplicate product numbers: {dup}")
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    B.CURRENT_PROJECTS = projects
    B.finalize_stages(products + projects)
    updated = updated_label()
    B.SITE.mkdir(parents=True, exist_ok=True)
    (OUT / "assets").mkdir(exist_ok=True)
    plans_css = (TOOLS / "plans.css").read_text(encoding="utf-8")
    (OUT / "assets" / "site.css").write_text(B.SHARED_CSS + B.stage_css() + B.FILTER_CSS + plans_css)
    (OUT / "assets" / "filter.js").write_text(B.FILTER_JS)
    order = ["Wishlist", "Pipeline", "Pre-Development", "Development", "Deployment", "Pre-Production", "Production", "Terminated"]
    (OUT / "assets" / "sort.js").write_text("window.UGT_STAGE_ORDER = " + json.dumps([x for x in order if x in B.STAGES] + [x for x in B.STAGES if x not in order]) + ";\n" + B.SORT_JS)
    # Table pages load the editor (table editing mode) only in a browser that has the saved editor token,
    # so anonymous visitors get exactly the same page and never download the editor.
    loader = ("\n;(function(){try{if(!localStorage.getItem(\"ugt-preview-token\")||document.getElementById(\"ed\"))return;}catch(e){return;}"
              "var s=document.createElement(\"script\");s.src=\"assets/editor.js\";document.body.appendChild(s);})();\n")
    (OUT / "assets" / "view.js").write_text(B.VIEW_JS + loader)
    B.copy_brand_assets()
    (OUT / "assets" / "resize.js").write_text(B.RESIZE_JS)
    (OUT / "assets" / "editor.js").write_text((TOOLS / "editor.js").read_text(encoding="utf-8"), encoding="utf-8")
    w = lambda name, html: (OUT / name).write_text(html, encoding="utf-8")
    w("index.html", B.build_overview(products, updated))
    w("products.html", B.build_products(products, updated))
    w("platforms.html", B.build_platforms(products, updated))
    for plat in B.platform_nav_list(products):
        w(f"{B.platform_slug(plat)}.html", B.build_platform_page(plat, products, updated))
    w("internal-projects.html", B.build_internal_projects(projects, products, updated))
    w("roadmap.html", B.build_roadmap(products, updated))
    w("owners.html", B.build_owners_index(products, updated))
    w("status.html", B.build_status_notes(products, [], updated))
    w("glossary.html", B.build_glossary(products, updated))
    codes = sorted({p["cpo"] for p in products if p["cpo"]} | {p["tpo"] for p in products if p["tpo"]})
    for code in codes:
        w(f"owner-{code}.html", B.build_owner_page(code, products, updated))
    for rec in products:
        w(f"product-{rec['n']}.html", B.build_product_page(rec, products, updated))
    for rec in projects:
        w(f"project-{rec['id']}.html", B.build_project_page(rec, products, updated))
    w("readiness.html", build_readiness(products, updated))
    w("edit.html", build_edit(products, updated))
    (OUT / "assets" / "data.js").write_text(
        "window.UGT_PRODUCTS = " + json.dumps(products, ensure_ascii=False) + ";\n"
        + "window.UGT_PROJECTS = " + json.dumps(projects, ensure_ascii=False) + ";\n"
        + "window.UGT_TGA_NNI = [];\n"
        + "window.UGT_UPDATED = " + json.dumps(updated) + ";\n", encoding="utf-8")
    shutil.copytree(DATA, OUT / "data")
    (OUT / ".nojekyll").write_text("")
    print(f"Site built: {len(products)} products, {len(projects)} internal projects, {len(ITEMS)} checklist items -> {OUT} (updated {updated})")


if __name__ == "__main__":
    main()
