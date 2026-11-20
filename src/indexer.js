/**
 * Asianc.id Catalog Indexer
 * Crawls https://asianc.id/drama-list
 * Indexes all 19,333+ titles with release year, country, status, and mapped genres.
 * Auto-partitions output into <75 MB files (data/catalog/asianc_catalog_part1.json).
 */

import fs from 'node:fs';
import path from 'node:path';
import { HttpClient } from './client.js';
import { parseCatalogItems } from './parser.js';
import { saveCatalogPartitions, saveJsonFile } from './partition.js';
import {
    CATALOG_DIR,
    CHECKPOINT_PATH,
    DEFAULT_DELAY_MS,
    DEFAULT_COOLDOWN_MS
} from './config.js';

function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        isTest: false,
        limit: Infinity,
        delayMs: DEFAULT_DELAY_MS,
        cooldownMs: DEFAULT_COOLDOWN_MS
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--test') {
            options.isTest = true;
            options.limit = 10;
        } else if (args[i] === '--limit' && args[i + 1]) {
            options.limit = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--all') {
            options.limit = Infinity;
        } else if (args[i] === '--delay' && args[i + 1]) {
            options.delayMs = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--cooldown' && args[i + 1]) {
            const mins = parseFloat(args[i + 1]);
            if (!isNaN(mins) && mins > 0) {
                options.cooldownMs = mins * 60 * 1000;
            }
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
        catalog: {
            totalDramas: 0,
            isComplete: false,
            updatedAt: null
        },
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

export async function runIndexer() {
    const opts = parseArgs();
    const client = new HttpClient({ delayMs: opts.delayMs, cooldownMs: opts.cooldownMs });

    if (!fs.existsSync(CATALOG_DIR)) {
        fs.mkdirSync(CATALOG_DIR, { recursive: true });
    }

    const checkpoint = loadCheckpoint();
    const testOutputFile = path.join(CATALOG_DIR, 'asianc_catalog_test.json');

    console.log(`\n======================================================`);
    console.log(`         🚀 ASIANC.ID CATALOG INDEXER                 `);
    console.log(`======================================================`);
    console.log(`- Mode:       ${opts.isTest ? 'TEST (10 titles)' : 'FULL CRAWL'}`);
    console.log(`- Endpoint:   https://asianc.id/drama-list`);
    console.log(`- Delay:      ${opts.delayMs} ms`);
    console.log(`- Cooldown:   ${(opts.cooldownMs / 60000).toFixed(1)} mins`);
    console.log(`- Storage:    ${opts.isTest ? 'asianc_catalog_test.json' : 'Auto-partitioned (<75 MB)'}`);
    console.log(`======================================================\n`);

    const startTime = Date.now();

    console.log('[Indexer] 🌐 Fetching complete drama list from https://asianc.id/drama-list...');
    const html = await client.getDramaListHtml();
    if (!html) {
        throw new Error('Failed to retrieve catalog HTML from https://asianc.id/drama-list');
    }

    console.log(`[Indexer] 📄 Received ${html.length} bytes. Parsing drama cards...`);
    const allParsed = parseCatalogItems(html);
    console.log(`[Indexer] 🔍 Found ${allParsed.length} drama cards.`);

    // Deduplicate by slug
    const catalogMap = new Map();
    for (const item of allParsed) {
        if (!catalogMap.has(item.slug)) {
            catalogMap.set(item.slug, item);
        }
    }

    let items = Array.from(catalogMap.values());
    if (opts.limit < items.length) {
        items = items.slice(0, opts.limit);
    }

    // Save to disk
    if (opts.isTest) {
        saveJsonFile(testOutputFile, items);
        console.log(`[Indexer] 💾 Saved ${items.length} test titles to ${path.basename(testOutputFile)}`);
    } else {
        saveCatalogPartitions(CATALOG_DIR, items);
        console.log(`[Indexer] 💾 Saved ${items.length} titles across partitioned catalog files in data/catalog/`);

        checkpoint.catalog = {
            totalDramas: items.length,
            isComplete: true,
            updatedAt: new Date().toISOString()
        };
        saveCheckpoint(checkpoint);
    }

    // Aggregate statistics
    const countryCounts = new Map();
    const statusCounts = new Map();
    for (const item of items) {
        const c = item.country || 'Unknown';
        countryCounts.set(c, (countryCounts.get(c) || 0) + 1);
        const s = item.status || 'Unknown';
        statusCounts.set(s, (statusCounts.get(s) || 0) + 1);
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`\n======================================================`);
    console.log(`[Indexer] 🎉 Catalog Indexing Complete!`);
    console.log(`- Total Titles Indexed: ${items.length}`);
    console.log(`- Total Elapsed:        ${elapsed}s`);
    console.log(`- By Country:`);
    for (const [c, count] of Array.from(countryCounts.entries()).sort((a, b) => b[1] - a[1])) {
        console.log(`  * ${c}: ${count}`);
    }
    console.log(`- By Status:`);
    for (const [s, count] of statusCounts) {
        console.log(`  * ${s}: ${count}`);
    }
    console.log(`======================================================\n`);
}

if (process.argv[1] && process.argv[1].endsWith('indexer.js')) {
    runIndexer().catch(err => {
        console.error('[Indexer] Fatal error:', err);
        process.exit(1);
    });
}
