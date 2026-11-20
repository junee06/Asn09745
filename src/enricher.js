/**
 * Asianc.id Detail Enrichment Engine
 * Reads indexed catalog, fetches full series dossiers & episode listings.
 * Resolves live stream sources & decrypted HLS playlists with scalable episode throttling.
 * Partitions output into <85 MB JSON files to safely satisfy GitHub's 100 MB limit.
 */

import fs from 'node:fs';
import path from 'node:path';
import { HttpClient } from './client.js';
import { PartitionManager } from './partition.js';
import { parseDramaDetail } from './parser.js';
import { resolveEpisodeStream } from './stream.js';
import {
    CATALOG_FILE,
    CATALOG_DIR,
    CHECKPOINT_PATH,
    DEFAULT_DELAY_MS,
    DEFAULT_COOLDOWN_MS,
    BASE_URL
} from './config.js';

function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        isTest: false,
        limit: Infinity,
        batchSize: Infinity,
        delayMs: DEFAULT_DELAY_MS,
        cooldownMs: DEFAULT_COOLDOWN_MS,
        maxMinutes: 270, // 4.5 hours safe limit for GitHub Actions
        maxPartMb: 85,
        targetId: null,
        targetUrl: null,
        streamMode: 'latest', // 'latest', 'all', 'none', 'first-and-last'
        streamLimit: 1        // max episodes to resolve streams for per drama
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--test') {
            options.isTest = true;
            options.limit = 5;
        } else if (args[i] === '--limit' && args[i + 1]) {
            const parsed = parseInt(args[i + 1], 10);
            options.limit = parsed > 0 ? parsed : Infinity;
            i++;
        } else if (args[i] === '--batch' && args[i + 1]) {
            const parsed = parseInt(args[i + 1], 10);
            options.batchSize = parsed > 0 ? parsed : Infinity;
            i++;
        } else if (args[i] === '--delay' && args[i + 1]) {
            options.delayMs = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--cooldown' && args[i + 1]) {
            const mins = parseFloat(args[i + 1]);
            if (!isNaN(mins) && mins > 0) {
                options.cooldownMs = mins * 60 * 1000;
            }
            i++;
        } else if (args[i] === '--max-minutes' && args[i + 1]) {
            options.maxMinutes = parseFloat(args[i + 1]);
            i++;
        } else if (args[i] === '--max-part-mb' && args[i + 1]) {
            options.maxPartMb = parseFloat(args[i + 1]);
            i++;
        } else if (args[i] === '--id' && args[i + 1]) {
            options.targetId = args[i + 1];
            i++;
        } else if (args[i] === '--url' && args[i + 1]) {
            options.targetUrl = args[i + 1];
            i++;
        } else if (args[i] === '--stream-mode' && args[i + 1]) {
            options.streamMode = args[i + 1].toLowerCase();
            i++;
        } else if (args[i] === '--stream-limit' && args[i + 1]) {
            options.streamLimit = parseInt(args[i + 1], 10);
            i++;
        }
    }

    return options;
}

function loadCheckpoint() {
    if (fs.existsSync(CHECKPOINT_PATH)) {
        try {
            return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));
        } catch {}
    }
    return {
        catalog: {},
        enrichment: {
            totalEnriched: 0,
            failedItems: {},
            lastUpdated: null
        }
    };
}

function saveCheckpoint(state) {
    if (!fs.existsSync(path.dirname(CHECKPOINT_PATH))) {
        fs.mkdirSync(path.dirname(CHECKPOINT_PATH), { recursive: true });
    }
    const tempPath = `${CHECKPOINT_PATH}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tempPath, CHECKPOINT_PATH);
}

/**
 * Loads catalog items from test file, single file, or partition files.
 */
export function loadAllCatalogItems(isTest = false) {
    if (isTest) {
        const testPath = path.join(CATALOG_DIR, 'asianc_catalog_test.json');
        if (fs.existsSync(testPath)) {
            return JSON.parse(fs.readFileSync(testPath, 'utf8'));
        }
    }

    if (!fs.existsSync(CATALOG_DIR)) return [];

    const files = fs.readdirSync(CATALOG_DIR);
    const partFiles = files
        .filter(f => /^asianc_catalog_part\d+\.json$/.test(f))
        .sort((a, b) => {
            const numA = parseInt(a.match(/\d+/)[0], 10);
            const numB = parseInt(b.match(/\d+/)[0], 10);
            return numA - numB;
        });

    if (partFiles.length > 0) {
        const allItems = [];
        for (const pf of partFiles) {
            const pPath = path.join(CATALOG_DIR, pf);
            try {
                const items = JSON.parse(fs.readFileSync(pPath, 'utf8'));
                if (Array.isArray(items)) allItems.push(...items);
            } catch (err) {
                console.error(`[Enricher] Error reading ${pf}: ${err.message}`);
            }
        }
        return allItems;
    }

    if (fs.existsSync(CATALOG_FILE)) {
        try {
            return JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
        } catch (err) {
            console.error(`[Enricher] Error reading ${path.basename(CATALOG_FILE)}: ${err.message}`);
        }
    }

    return [];
}

/**
 * Resolves streams for selected episodes based on streamMode and streamLimit.
 */
async function attachEpisodeStreams(dossier, opts, client) {
    if (!dossier || !dossier.episodes || dossier.episodes.length === 0) return;
    if (opts.streamMode === 'none') return;

    const episodes = dossier.episodes;
    let targetEpisodes = [];

    if (opts.streamMode === 'all') {
        targetEpisodes = episodes;
    } else if (opts.streamMode === 'first-and-last') {
        if (episodes.length === 1) {
            targetEpisodes = [episodes[0]];
        } else {
            targetEpisodes = [episodes[0], episodes[episodes.length - 1]];
        }
    } else {
        // 'latest' mode: select the newest N episodes (from the end of sorted array)
        const count = Math.min(opts.streamLimit || 1, episodes.length);
        targetEpisodes = episodes.slice(-count);
    }

    for (const ep of targetEpisodes) {
        try {
            const streamInfo = await resolveEpisodeStream(ep.url, client);
            if (streamInfo) {
                ep.stream = {
                    primary_embed_url: streamInfo.primary_embed_url,
                    primary_m3u8: streamInfo.primary_m3u8,
                    servers: streamInfo.servers
                };
            }
        } catch (err) {
            console.warn(`[Enricher] Could not resolve stream for episode #${ep.episode_number}: ${err.message}`);
        }
    }
}

export async function runEnricher() {
    const opts = parseArgs();
    const client = new HttpClient({ delayMs: opts.delayMs, cooldownMs: opts.cooldownMs });
    const maxPartSizeBytes = opts.maxPartMb * 1024 * 1024;
    const partitionManager = new PartitionManager(undefined, maxPartSizeBytes);
    const checkpoint = loadCheckpoint();
    const maxDurationMs = opts.maxMinutes * 60 * 1000;

    if (!checkpoint.enrichment) {
        checkpoint.enrichment = {
            totalEnriched: 0,
            failedItems: {},
            lastUpdated: null
        };
    }

    // 1. Single Drama Mode
    if (opts.targetId || opts.targetUrl) {
        const target = opts.targetUrl || opts.targetId;
        const pageUrl = String(target).startsWith('http')
            ? String(target)
            : `${BASE_URL}/drama-detail/${String(target).replace(/^\/+/, '')}`;

        console.log(`[Enricher] 🎯 Single target requested: ${pageUrl}`);
        const html = await client.getDramaDetailHtml(pageUrl);
        if (!html) {
            console.error(`[Enricher] ❌ Could not fetch HTML for: ${pageUrl}`);
            return;
        }

        const parsed = parseDramaDetail(html, pageUrl);
        // In single target mode, resolve stream for latest episode by default
        await attachEpisodeStreams(parsed, opts, client);
        console.log(JSON.stringify(parsed, null, 2));
        return;
    }

    // 2. Load Catalog Items
    const catalog = loadAllCatalogItems(opts.isTest);
    if (!catalog || catalog.length === 0) {
        console.error(`[Enricher] ❌ No catalog items found in ${CATALOG_DIR}!`);
        console.error(`Please run indexer first: npm run index:test (or npm run index:all)`);
        process.exit(1);
    }

    console.log(`[Enricher] 📂 Loaded ${catalog.length} titles from catalog.`);

    // 3. Filter Pending Items (not yet enriched)
    const pendingItems = [];
    for (const item of catalog) {
        if (!partitionManager.has(item.id, item.slug)) {
            pendingItems.push(item);
        }
    }

    console.log(`[Enricher] 📊 Status: ${partitionManager.allIds.size} already enriched, ${pendingItems.length} pending.`);

    if (pendingItems.length === 0) {
        console.log(`[Enricher] 🎉 All catalog titles are already fully enriched! Nothing to do.`);
        return;
    }

    const maxToProcess = Math.min(pendingItems.length, opts.limit, opts.batchSize);

    console.log(`\n======================================================`);
    console.log(`         🚀 ASIANC.ID ENRICHMENT WORKER               `);
    console.log(`======================================================`);
    console.log(`- Mode:         ${opts.isTest ? 'TEST (5 items)' : 'PRODUCTION'}`);
    console.log(`- Batch Size:   ${maxToProcess}`);
    console.log(`- Delay:        ${opts.delayMs} ms`);
    console.log(`- Stream Mode:  ${opts.streamMode} (limit: ${opts.streamLimit} ep/drama)`);
    console.log(`- Cooldown:     ${(opts.cooldownMs / 60000).toFixed(1)} mins`);
    console.log(`- Timeout:      ${opts.maxMinutes} mins`);
    console.log(`- Max Part:     ${opts.maxPartMb} MB`);
    console.log(`======================================================\n`);

    let processedCount = 0;
    let successCount = 0;
    let failedCount = 0;
    const startTime = Date.now();

    // Graceful interrupt handling
    process.on('SIGINT', () => {
        console.log('\n\n💾 Interrupted! Flushing dataset & checkpoint before exit...');
        partitionManager.flush();
        checkpoint.enrichment.totalEnriched = partitionManager.allIds.size;
        checkpoint.enrichment.lastUpdated = new Date().toISOString();
        saveCheckpoint(checkpoint);
        console.log('✅ Progress safely saved. You can resume anytime.\n');
        process.exit(0);
    });

    for (const item of pendingItems) {
        if (processedCount >= maxToProcess) break;

        // Safety timeout check
        if (Date.now() - startTime >= maxDurationMs) {
            console.log(`\n⏳ Safety time limit reached (${opts.maxMinutes} mins). Stopping gracefully to commit & push...`);
            break;
        }

        const pageUrl = item.url || `${BASE_URL}/drama-detail/${item.slug}`;

        try {
            const html = await client.getDramaDetailHtml(pageUrl);

            if (!html) {
                console.warn(`[Enricher] ⚠️ Drama "${item.title}" (${item.slug}): 404 or empty HTML.`);
                checkpoint.enrichment.failedItems[item.slug] = 'Empty / 404';
                failedCount++;
            } else {
                const enriched = parseDramaDetail(html, pageUrl);

                // Attach streams based on policy
                await attachEpisodeStreams(enriched, opts, client);

                enriched.enriched_at = new Date().toISOString();
                partitionManager.add(enriched);
                delete checkpoint.enrichment.failedItems[item.slug];
                successCount++;

                const epTotal = (enriched.episodes || []).length;
                const streamsFound = (enriched.episodes || []).filter(e => e.stream).length;
                console.log(`[${processedCount + 1}/${maxToProcess}] ✅ Enriched: "${enriched.title?.slice(0, 35)}..." (${epTotal} eps, ${streamsFound} streams resolved)`);
            }
        } catch (err) {
            console.error(`[Enricher] ❌ Error on drama "${item.slug}": ${err.message}`);
            checkpoint.enrichment.failedItems[item.slug] = err.message;
            failedCount++;
        }

        processedCount++;

        // Periodic checkpoint every 25 items
        if (processedCount % 25 === 0) {
            partitionManager.flush();
            checkpoint.enrichment.totalEnriched = partitionManager.allIds.size;
            checkpoint.enrichment.lastUpdated = new Date().toISOString();
            saveCheckpoint(checkpoint);
        }
    }

    // Final flush & save
    partitionManager.flush();
    checkpoint.enrichment.totalEnriched = partitionManager.allIds.size;
    checkpoint.enrichment.lastUpdated = new Date().toISOString();
    saveCheckpoint(checkpoint);

    const totalSec = ((Date.now() - startTime) / 1000).toFixed(1);
    const avgRate = totalSec > 0 ? (processedCount / totalSec).toFixed(2) : 0;

    console.log(`\n======================================================`);
    console.log(`[Enricher] 🎉 Batch Completed!`);
    console.log(`- Processed Items:  ${processedCount}`);
    console.log(`- Success:          ${successCount}`);
    console.log(`- Failed / Skipped: ${failedCount}`);
    console.log(`- Total Enriched:   ${partitionManager.allIds.size}`);
    console.log(`- Total Partitions: ${partitionManager.partitions.length}`);
    console.log(`- Elapsed:          ${totalSec}s (${avgRate} items/sec)`);
    console.log(`======================================================\n`);
}

if (process.argv[1] && process.argv[1].endsWith('enricher.js')) {
    runEnricher().catch(err => {
        console.error('[Enricher] Fatal error:', err);
        process.exit(1);
    });
}
