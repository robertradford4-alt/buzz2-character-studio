# Buzz 2 Character & Dialogue Builder

The studio that lets you build a character, write their lines, and export a walk and an idle built from a single photo — plus the three files you can download from it.

**Live version: https://buzz-2-studio-unzuwc.freebuff.site**

## What is here

| Path | What it is |
| --- | --- |
| `index.html`, `app.css`, `js/` | the studio itself — a static web app, nothing to build |
| `downloads/Buzz2-PC.zip` | the PC edition: the same studio as a folder you can open without a web server |
| `downloads/buzz2-puppet-rig-kit.zip` | the rig: the Python scripts that turn a photo into the walk and the idle, with the guide as `README.md` inside |
| `downloads/buzz2-animations-sheets.zip` | sprite sheets and preview GIFs for all three animations |

## Opening the studio

Double-click `index.html`. It runs in the browser as it is: no server, no install, no account. Work is saved in the browser's own storage.

The PC edition is the same thing in a folder: unzip `Buzz2-PC.zip` and open the `index.html` inside it. Some browsers refuse to run local pages this way — if yours does, use the live link above.

## Where the animation work lives

The rig and its guide are inside `downloads/buzz2-puppet-rig-kit.zip`. Extract it and read its `README.md`: it covers the one 256 × 638 cell all three animations share, the repeat recipe, the checks every render runs (sliding feet, shoulders and hips), and what this approach cannot do — including why the arm swing takes a little of the denim with it and why a hand-traced mask was tried and dropped.

The photo the pipeline was built on is not in this repo; the guide explains how to point the scripts at a new one.

## How this repo stays current

`.github/workflows/sync-from-site.yml` copies the published studio and its three downloads from the live site and commits them here, byte for byte. It runs on every push to `main`, and you can start it by hand from the **Actions** tab.

This repository is private. To make it public, go to **Settings → General → Danger Zone → Change visibility**.
