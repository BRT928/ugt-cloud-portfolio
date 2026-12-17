# UGT Cloud Portfolio

Product portfolio site: https://brt928.github.io/ugt-cloud-portfolio/

**Since 17 Dec 2026 the site's `data/` files are the source of truth.** The portfolio is edited in the browser
on the site itself. The Excel file `UGT_Product_Portfolio_2026.xlsx` no longer syncs to the site.

- Editor: https://brt928.github.io/ugt-cloud-portfolio/edit.html (sign in once with a fine-grained GitHub token
  for `BRT928/ugt-cloud-portfolio` with **Contents: Read and write**; the token stays only in that browser)
- Readiness overview: https://brt928.github.io/ugt-cloud-portfolio/readiness.html

## Data

- `data/products.json` — the 2026 product register (all product fields)
- `data/projects.json` — internal projects
- `data/plans.json` — readiness checklist items, and per product (by line #) the checklist statuses, feature roadmap and initiatives

Every save from the editor is a commit, so the history is in git.

## Build and deploy

Every push to `main` runs `.github/workflows/pages.yml`: it validates `data/*.json`, runs
`python3 tools/preview_build.py` and deploys the result (`_site/`) to GitHub Pages with GitHub Actions (~1 minute).
GitHub Pages is served by **GitHub Actions**, not from the `docs/` folder any more. `docs/` is the old
Excel-generated site, kept only for reference.

Local build: `python3 tools/preview_build.py` (output in `_site/`).

## Legacy Excel tooling (unused)

`build.py`, `sync.py`, `state.json` and `SYNC_STEPS.md` belong to the old Excel → site sync. They are kept but not used.
Do not run `sync.py --apply`: it would rebuild `docs/` from Excel and overwrite the docs in this repo.
The pre-editor state of the site is tagged `pre-editor-backup`.
