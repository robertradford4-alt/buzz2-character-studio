# Buzz 2 Character & Dialogue Builder

The studio that lets you build a character, write their lines, and export a walk and an idle built from a single photo — plus the three files you can download from it.

**Run it here: https://robertradford4-alt.github.io/buzz2-character-studio/**

The same studio is also published at https://buzz-2-studio-unzuwc.freebuff.site.

## What is here

| Path | What it is |
| --- | --- |
| `index.html`, `app.css`, `js/` | the studio itself — a static web app, nothing to build |
| `assets/starter-board.png` | the character board a brand-new project opens with, cut into views, walk, idle and faces the first time it loads |
| `downloads/Buzz2-PC.zip` | the PC edition: the same studio as a folder you can open without a web server, with the starter boards inside it too, already keyed out to transparency |
| `downloads/buzz2-puppet-rig-kit.zip` | the rig: the Python scripts that turn a photo into the walk and the idle, with the guide as `README.md` inside |
| `downloads/buzz2-animations-sheets.zip` | sprite sheets and preview GIFs for all three animations |

## What a new project starts with

An empty library does not stay empty: the studio cuts the character board into eighteen pieces the first time it opens — a full board, front / side / back views, six walk poses, four idle stands and four faces — and sets up two animations, `walk` at 12 fps and `idle` at 10 fps, ready to press Play. It happens once, only when the library is empty, and it never puts anything back that you delete. The board's black backdrop is keyed out of the shipped image, so the panels come in on transparency and the walk and the idle play over whatever is behind them instead of on a black rectangle.

The PC edition does the same and, on top of that, still opens with its 24 ready-made game frames and three animations — 42 images in all.

## Opening the studio

Either use the link at the top of this page, or download the repo (**Code → Download ZIP**, or `git clone`), unzip it, and double-click `index.html`. It runs in the browser as it is: no server, no install, no account. Work is saved in the browser's own storage.

The PC edition is the same thing in a folder: unzip `downloads/Buzz2-PC.zip` and open the `index.html` inside it. Some browsers refuse to run local pages this way — if yours does, use one of the links above.

## Where the animation work lives

The rig and its guide are inside `downloads/buzz2-puppet-rig-kit.zip`. Extract it and read its `README.md`: it covers the one 256 × 638 cell all three animations share, the repeat recipe, the checks every render runs (sliding feet, shoulders and hips), and what this approach cannot do — including why the arm swing takes a little of the denim with it, and why a hand-traced arm mask was tried and dropped.

The photo the pipeline was built on is not in this repo; the guide explains how to point the scripts at a new one.

## How this repo stays current

`.github/workflows/sync-from-site.yml` copies the published studio and its three downloads from the live site and commits them here, byte for byte. It runs on every push to `main`, and you can start it by hand from the **Actions** tab.

GitHub Pages serves this repository at https://robertradford4-alt.github.io/buzz2-character-studio/ and rebuilds whenever `main` changes.
