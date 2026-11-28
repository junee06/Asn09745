# 🎬 Asianc.id Scraper, Permanent Stream & Download Extractor & Database Builder

A standalone, production-ready web scraper, durable stream & download iframe extractor, and partitioned database builder for [Asianc.id](https://asianc.id). Built in clean Node.js ESM with **zero external npm dependencies** and automated GitHub Actions support.

---

## 🌟 Key Architecture & Features

1. **Complete 27-Character Catalog Indexing (# and A-Z)**:
   - Traverses all 27 character subpages `https://asianc.id/drama-list/char-start-{char}.html` (`#`/`other`, `A` through `Z`).
   - Indexes all **29,453+ titles with 100% coverage** (preventing the 10,000+ title omission caused by the main `/drama-list` preview cap).
   - Extracts release years, countries, airing status, and mapped genres.
   - Saves to auto-partitioned files in `data/catalog/asianc_catalog_part1.json` (<75 MB each).

2. **Rich Drama Detail Dossiers & Trailer Extraction**:
   - Crawls `https://asianc.id/drama-detail/${slug}` (e.g. `watashi-wo-moratte-tsuioku-hen-2024`).
   - Extracts full synopsis, alternative titles, high-res posters, duration, content rating, networks/producers, airing dates, and **the complete episode index**.
   - Robust trailer extraction matching `<div class="trailer">...<iframe src="...">`, JSON-LD schema `trailer.embedUrl`, and YouTube embeds.

3. **Permanent Iframe Sources for Stream & Download**:
   - Captures durable, unexpiring player iframes (`primary_iframe`, `download_url`, `servers`) across Standard Server, Streamwish, Vidhide, Doodstream, Streamtape, and Mixdrop.
   - Omits expiring session `.m3u8` playlists so cached records never go stale.

4. **Solving the "1,000+ Episodes" Scaling Dilemma**:
   - Long-running dramas or variety shows can have 500 to 1,000+ episodes.
   - **Solution**:
     - **Tier 1 (Series Dossier)**: Indexes the full episode catalog with canonical URLs and air times.
     - **Tier 2 (Smart Stream Mode)**: Automatically resolves permanent streaming iframe servers for the **latest N episodes** (`--stream-mode latest --stream-limit 1`) so newly released episodes are immediately ready.
     - **Tier 3 (On-Demand Direct Resolver)**: Fast CLI and backend endpoint (`src/stream.js`) that resolves all iframe mirrors for *any* episode on-demand in under 350ms.

5. **Safe Partitioning (<85 MB per file)**:
   - Partition files automatically split at 85 MB, staying safely below GitHub's 100 MB hard limit.

6. **Cloudflare & Rate-Limit Resiliency**:
   - Includes automatic **10–15 minute cooldown** with a live terminal countdown if Cloudflare rate limits trigger.

---

## 🚀 Quick Start & CLI Usage

### 1. Catalog Indexing

```powershell
cd NekoScrappers/Asianc_GHA

# Test indexer (first 10 titles):
npm run index:test

# Full catalog index (all 27 character pages, 29,453+ titles):
npm run index:all

# Index a single character (e.g. A or #):
node src/indexer.js --char a
node src/indexer.js --char #

# Resume indexing incomplete characters:
node src/indexer.js --resume
```

---

### 2. Series Detail Enrichment (Metadata & Episode Index)

Extracts complete drama dossiers (synopsis, trailer URL, genres, poster, full episode listing with canonical links) without making episode stream calls:

```powershell
# Full metadata enrichment (blazing fast, skips episode stream requests):
npm run enrich:meta
# or:
node src/enricher.js --stream-mode none

# Test metadata enrichment on 5 series:
node src/enricher.js --test --stream-mode none

# Enrich a specific drama by slug or URL:
node src/enricher.js --id "watashi-wo-moratte-tsuioku-hen-2024"
node src/enricher.js --url "https://asianc.id/drama-detail/a-trap-called-desire-2026"
```

---

### 3. Episode Iframe Streams Extraction

After metadata enrichment, extracts the permanent player embed iframes (Standard Server, Streamwish, Vidhide, Doodstream, Streamtape, Mixdrop) and download links for episodes into the database:

```powershell
# Test episode iframe extraction (5 episodes):
npm run episodes:test

# Resolve iframe sources for ALL pending episodes across the database:
npm run episodes
# or:
node src/episodes.js

# Resolve iframe sources for the LATEST episode of each drama (ideal for ongoing series):
npm run episodes:latest
# or:
node src/episodes.js --latest

# Resolve iframe sources for all episodes of a specific drama:
node src/episodes.js --drama "a-trap-called-desire-2026"

# Batch processing with custom limits:
node src/episodes.js --batch 100 --delay 250
```

---

### 4. On-Demand Stream Extractor

Resolves all permanent player iframes and download mirrors for any episode:

```powershell
# By full episode URL:
npm run stream -- --url "https://asianc.id/a-trap-called-desire-2026-episode-62.html"

# By drama slug and episode number:
npm run stream -- --drama "a-trap-called-desire-2026" --episode 62
```

---

### 4. Database Status & Inspection

```powershell
npm run status
```

---

### 5. Connectivity Probe

```powershell
npm run probe
```
