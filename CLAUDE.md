# Self Pay Estimate Builder: notes for working on this repo

Owner: Tyler Fox, Operations Manager, SERVPRO Team Fox. He describes changes in plain language (bullet wording, template text, new options); you make them, test, build, and push only when he's happy.

## Layout
- `src/app/` is the source. `index.html` is the UI. `engine.js` fills the Word templates, does the totals, the office swap and work days. `xact.js` parses the Xactimate PDF text and turns line items into bullets (the `ROOM` table and `enforce()` hold the house rules). `template.js` holds the 7 Word templates as base64: water, mold, smg, bio, hvac, wtd, gc.
- `src/build.py` builds `src/dist/Self Pay Estimate Builder.html`, a single offline file, and the GitHub Pages site at the repo root (`index.html`, `sw.js`, `manifest.webmanifest`, `version.json`, `changelog.txt`). Never edit the root `index.html` by hand.
- `src/changelog.txt` is the changelog. Add a new entry at the top for every release. The build embeds it, and it shows when you click the version.
- `src/tests/` holds the tests. Training PDFs are NOT in the repo because they have customer info. Set `TRAIN_DIR` to a folder with `<Name>_xact.pdf` files plus a `tests.json`, or skip the tests that need them. They come from the Training Set folder under Estimate Templates on SharePoint.

## Release steps
1. `cd src && npm ci` (first time only)
2. Edit `src/app/*`, then run the tests: `node tests/rtest4.js` (must print `mismatches 0`), `node tests/t16.js`, `t17.js` (card fee by office), `t15.js`, `t13.js`, and the Playwright tests `python3 tests/test4.py`, `test7.py`, `test8.py`, `test9.py` (new code flag), `test10.py` (multi-line notes).
3. Add a changelog entry, run `python3 build.py`, then put the printed build code into the entry and run it again. The build code ignores the changelog text.
4. Commit and push to `main`. GitHub Pages publishes in about 2 minutes. Open copies show an "update available" bar.
5. Also update "Self Pay Estimate Builder Changelog.txt" in Tyler's Work Folder on SharePoint (Company Files > Public > Tyler's Work Folder).

## Rules that matter
- Version = release date MMDD.YYYY, plus a 6-character build code.
- Saved file name: `[Job Number] Estimate.docx`. Never put "Self Pay" in it.
- Totals must tie out to the Xactimate Line Item Total. Money rounds in cents, with half cents rounding up.
- North office (Waldwick): letterhead "SERVPRO of Northwest Bergen #12184" and "SERVPRO of NW Rockland #12185", 151 Crescent Ave., Waldwick, NJ 07463, 201-236-2400, officeNW@servproteamfox.com, NJ HIC# 13VH13269900, NY HIC# H-24-250. Credit card fee: 2.5% on North estimates, 3% on Freehold, always worded "will include", never "may". Any Kaivac bullet reads "Pressure washing of floor area".
- Job numbers ending GC or ODOR use the General Cleaning template and are never mold.
- Work days are required for water, mold, smg, wtd and gc. Entering n prints "(n-1)-(n+3) days".
- Never commit customer data: training PDFs, finished estimates, real names or addresses.
- Write in plain language, with no em dashes.
