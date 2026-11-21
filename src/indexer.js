/**
 * Asianc.id Catalog Indexer
 * Crawls all 27 character listing pages (char-start-{char}.html: #/other, A-Z).
 * Captures all 25,000+ drama titles without omitting any titles.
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
    DEFAULT_COOLDOWN_MS,
    CATALOG_CHARS,
    getDramaListCharUrl
} from './config.js';

function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        isTest: false,
        resume: false,
        targetChar: null,
        limit: Infinity,
        delayMs: 350,
        cooldownMs: DEFAULT_COOLDOWN_MS
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--test') {
            options.isTest = true;
            options.limit = 10;
        } else if (args[i] === '--resume') {
            options.resume = true;
        } else if ((args[i] === '--char' || args[i] === '-c') && args[i + 1]) {
            const c = args[i + 1].toLowerCase().trim();
            options.targetChar = c === '#' ? 'other' : c;
            i++;
        } else if (args[i] === '--limit' && args[i + 1]) {
            options.limit = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--all') {
            options.targetChar = null;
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
            completedChars: [],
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

/**
 * Loads existing catalog partitions from disk into a map.
 */
function loadExistingCatalogMap() {
    const map = new Map();
    if (!fs.existsSync(CATALOG_DIR)) return map;

    const files = fs.readdirSync(CATALOG_DIR);
    const partFiles = files
        .filter(f => /^asianc_catalog_part\d+\.json$/.test(f))
        .sort();

    for (const file of partFiles) {
        const filePath = path.join(CATALOG_DIR, file);
        try {
            const items = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (Array.isArray(items)) {
                for (const item of items) {
                    if (item.slug) map.set(item.slug, item);
                }
            }
        } catch (err) {
            console.error(`[Indexer] Could not load ${file}:`, err.message);
        }
    }

    return map;
}

export async function runIndexer() {
    const opts = parseArgs();
    const client = new HttpClient({ delayMs: opts.delayMs, cooldownMs: opts.cooldownMs });

    if (!fs.existsSync(CATALOG_DIR)) {
        fs.mkdirSync(CATALOG_DIR, { recursive: true });
    }

    const checkpoint = loadCheckpoint();
    if (!checkpoint.catalog) {
        checkpoint.catalog = {
            totalDramas: 0,
            completedChars: [],
            isComplete: false,
            updatedAt: null
        };
    }
    const completedCharsSet = new Set(Array.isArray(checkpoint.catalog.completedChars) ? checkpoint.catalog.completedChars : []);

    // Determine characters to process
    let targetChars = [];
    if (opts.targetChar) {
        targetChars = [opts.targetChar];
    } else if (opts.isTest) {
        targetChars = ['other'];
    } else if (opts.resume) {
        targetChars = CATALOG_CHARS.filter(c => !completedCharsSet.has(c));
    } else {
        targetChars = [...CATALOG_CHARS];
    }

    const catalogMap = opts.isTest ? new Map() : loadExistingCatalogMap();

    console.log(`\n======================================================`);
    console.log(`         🚀 ASIANC.ID CATALOG INDEXER                 `);
    console.log(`======================================================`);
    console.log(`- Mode:       ${opts.isTest ? 'TEST (10 titles)' : (opts.resume ? 'RESUME' : 'FULL CRAWL')}`);
    console.log(`- Characters: ${targetChars.join(', ')} (${targetChars.length} total)`);
    console.log(`- Delay:      ${opts.delayMs} ms`);
    console.log(`- Cooldown:   ${(opts.cooldownMs / 60000).toFixed(1)} mins`);
    console.log(`- Loaded:     ${catalogMap.size} existing unique titles`);
    console.log(`- Storage:    ${opts.isTest ? 'asianc_catalog_test.json' : 'Auto-partitioned (<75 MB)'}`);
    console.log(`======================================================\n`);

    const startTime = Date.now();
    const testOutputFile = path.join(CATALOG_DIR, 'asianc_catalog_test.json');

    // Graceful interrupt handling (Ctrl+C)
    const handleInterrupt = () => {
        console.log('\n\n💾 Interrupted! Saving catalog partitions & checkpoint before exit...');
        if (!opts.isTest) {
            saveCatalogPartitions(CATALOG_DIR, Array.from(catalogMap.values()));
            checkpoint.catalog.totalDramas = catalogMap.size;
            checkpoint.catalog.completedChars = Array.from(completedCharsSet);
            checkpoint.catalog.updatedAt = new Date().toISOString();
            saveCheckpoint(checkpoint);
        }
        console.log('✅ Progress safely saved. Resume anytime with: node src/indexer.js --resume\n');
        process.exit(0);
    };
    process.on('SIGINT', handleInterrupt);

    for (let i = 0; i < targetChars.length; i++) {
        const char = targetChars[i];
        const charUrl = getDramaListCharUrl(char);
        const charStartTime = Date.now();

        console.log(`[Char ${char.toUpperCase()} (${i + 1}/${targetChars.length})] 🌐 Fetching ${charUrl}...`);
        let html = null;
        try {
            html = await client.getDramaListCharHtml(char);
        } catch (err) {
            console.error(`[Char ${char.toUpperCase()}] ❌ Network error: ${err.message}`);
            continue;
        }

        if (!html) {
            console.warn(`[Char ${char.toUpperCase()}] ⚠️ No HTML returned.`);
            continue;
        }

        const cards = parseCatalogItems(html);
        let newCount = 0;
        for (const card of cards) {
            if (!catalogMap.has(card.slug)) {
                catalogMap.set(card.slug, card);
                newCount++;
            }
        }

        completedCharsSet.add(char);
        const charElapsed = ((Date.now() - charStartTime) / 1000).toFixed(2);
        console.log(`[Char ${char.toUpperCase()} (${i + 1}/${targetChars.length})] ✅ +${cards.length} cards (${newCount} new, Total: ${catalogMap.size}) | ${charElapsed}s`);

        if (opts.isTest) {
            let testItems = Array.from(catalogMap.values());
            if (opts.limit < testItems.length) testItems = testItems.slice(0, opts.limit);
            saveJsonFile(testOutputFile, testItems);
            console.log(`[Indexer] 💾 Saved ${testItems.length} test titles to ${path.basename(testOutputFile)}`);
            break;
        }

        // Save after each character to ensure no progress is lost
        saveCatalogPartitions(CATALOG_DIR, Array.from(catalogMap.values()));
        checkpoint.catalog.totalDramas = catalogMap.size;
        checkpoint.catalog.completedChars = Array.from(completedCharsSet);
        checkpoint.catalog.isComplete = completedCharsSet.size === CATALOG_CHARS.length;
        checkpoint.catalog.updatedAt = new Date().toISOString();
        saveCheckpoint(checkpoint);
    }

    process.removeListener('SIGINT', handleInterrupt);

    const totalItems = Array.from(catalogMap.values());
    const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(2);

    console.log(`\n======================================================`);
    console.log(`[Indexer] 🎉 Catalog Indexing Complete!`);
    console.log(`- Total Titles Indexed: ${totalItems.length}`);
    console.log(`- Characters Done:     ${completedCharsSet.size} / ${CATALOG_CHARS.length}`);
    console.log(`- Total Elapsed:        ${totalElapsed}s`);
    console.log(`======================================================\n`);
}

if (process.argv[1] && process.argv[1].endsWith('indexer.js')) {
    runIndexer().catch(err => {
        console.error('[Indexer] Fatal error:', err);
        process.exit(1);
    });
}
