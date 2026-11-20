# 🎬 Asianc.id Scraper, Direct HLS Decryptor & Database Builder

A standalone, production-ready web scraper, direct HLS video stream extractor, and partitioned database builder for [Asianc.id](https://asianc.id). Built in clean Node.js ESM with **zero external npm dependencies** and automated GitHub Actions support.

---

## 🌟 Key Architecture & Features

1. **Instant Catalog Indexing**:
   - Crawls `https://asianc.id/drama-list`.
   - Indexes all **19,333+ dramas in seconds**.
   - Extracts release years, countries (Korean, Japanese, Chinese, Taiwanese, Hong Kong, etc.), airing status (Ongoing/Completed), and 189 mapped genres.
   - Saves to auto-partitioned files in `data/catalog/asianc_catalog_part1.json` (<75 MB each).

2. **Rich Drama Detail Dossiers**:
   - Crawls `https://asianc.id/drama-detail/${slug}` (e.g. `a-trap-called-desire-2026`).
   - Extracts full synopsis, alternative titles, high-res posters, duration, content rating, networks/producers, airing dates, and **the complete episode index**.

3. **Solving the "1,000+ Episodes" Scaling Dilemma**:
   - Long-running dramas or variety shows (like *Running Man*) can have 500 to 1,000+ episodes.
   - Making 1,000 HTTP requests per drama locks up crawlers and exceeds GitHub Actions timeouts.
   - **Solution**:
     - **Tier 1 (Series Dossier)**: Indexes the full episode catalog with canonical URLs and air times.
     - **Tier 2 (Smart Stream Mode)**: Automatically resolves live streaming servers for the **latest N episodes** (`--stream-mode latest --stream-limit 1`) so ongoing dramas are immediately ready to play.
     - **Tier 3 (On-Demand Direct Resolver)**: Fast CLI and backend endpoint (`src/stream.js`) that resolves streams and decrypts AES-256-CBC playlists for *any* episode in under 350ms!

4. **Direct HLS `.m3u8` Stream Decryption**:
   - Intercepts player embed (`vidbasic.top/embed/...`).
   - Extracts all server mirrors (`Standard Server`, `Streamwish`, `Vidhide`, `Streamtape`, `Mixdrop`).
   - Decrypts the AES-256-CBC master `.m3u8` playlist (`https://hls.vidbasic.top/.../index.m3u8`) with built-in Node.js crypto (`crypto.createDecipheriv`).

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

# Full catalog index (all 19,333+ titles):
npm run index:all
```

---

### 2. Series Detail & Stream Enrichment

```powershell
# Test enrichment (5 series):
npm run enrich:test

# Full enrichment of pending series:
npm run enrich

# Enrich a specific drama by slug or URL:
node src/enricher.js --id "a-trap-called-desire-2026"
node src/enricher.js --url "https://asianc.id/drama-detail/a-trap-called-desire-2026"

# Stream extraction modes for episodes:
# Default: resolve stream for latest episode only (prevents 1,000+ episode bottlenecks)
node src/enricher.js --stream-mode latest --stream-limit 1

# Resolve stream for episode 1 and latest episode:
node src/enricher.js --stream-mode first-and-last

# Skip episode stream calls (metadata + full episode links only):
node src/enricher.js --stream-mode none

# Resolve streams for ALL episodes (use on specific drama or short series):
node src/enricher.js --id "a-trap-called-desire-2026" --stream-mode all
```

---

### 3. On-Demand Stream Extractor

Resolves all servers and decrypts direct HLS `.m3u8` for any episode:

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
