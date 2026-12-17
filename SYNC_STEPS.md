# Portfolio data — source of truth (updated 17 Dec 2026)

**The site's `data/` files in `BRT928/ugt-cloud-portfolio` are now the source of truth.**
Tornike edits the portfolio in the browser at https://brt928.github.io/ugt-cloud-portfolio/edit.html.
Each save commits `data/products.json`, `data/projects.json` and/or `data/plans.json`, and the GitHub Action
`.github/workflows/pages.yml` rebuilds and deploys the site (GitHub Pages source: GitHub Actions).

**Excel no longer syncs.** The daily Excel → live site sync is paused and must stay off: running
`sync.py --apply` / `--force-apply` would rebuild `docs/` from the Excel and overwrite files in the repo.
`sync.py` is left in place but unused. Do not download the Excel for syncing.

If a question needs the current portfolio data, read `data/products.json`, `data/projects.json` and
`data/plans.json` from the repo (or `git pull` the local clone `/workspace/ugt-portfolio/repo`).

Site rules still apply: show the register product name (not the portal name), spell "Standard" not "Standart",
internal projects in their own section, stage colours follow the Excel hues softened, all filters use the same button style.
Never commit the .xlsx or any token.

Rollback to the pre-editor site: see the tag `pre-editor-backup` (commit 7222d5a); Pages must also be switched back to
"Deploy from a branch: main /docs".

---

## Old procedure (Excel → site), kept for reference only — do not use

The Excel source lived in Tornike's OneDrive (MCP namespace `user-Onedrive--tornike-gabunia-ugt-ge`,
item `01DXQX44UQPCQGPFTZKZBJ3BMECRZ5LYJJ`). The routine checked its metadata with `sync.py --check-only`,
downloaded it when changed, and ran `sync.py --apply`, which rebuilt `docs/` and pushed. GitHub Pages then served `/docs` on `main`.
