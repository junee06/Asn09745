/**
 * Asianc.id Episode Iframe Stream Extractor
 * Iterates through enriched series dossiers in data/enriched/
 * Resolves permanent player embed iframes and download links for episodes.
 * Does NOT resolve or store short-lived/expiring .m3u8 playlists.
 */

import fs from 'node:fs';
import path from 'node:path';
import { HttpClient } from './client.js';
import { resolveEpisodeStream } from './stream.js';
import { saveJsonFile } from './partition.js';
import {
    ENRICHED_DIR,
    DEFAULT_DELAY_MS,
    DEFAULT_COOLDOWN_MS,
    CHECKPOINT_PATH
} from './config.js';

function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        isTest: false,
        limit: Infinity,
        batchSize: Infinity,
        targetDrama: null,
        latestOnly: false,
        delayMs: DEFAULT_DELAY_MS,
        cooldownMs: DEFAULT_COOLDOWN_MS
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--test') {
            options.isTest = true;
            options.limit = 5;
        } else if ((args[i] === '--drama' || args[i] === '-d') && args[i + 1]) {
            options.targetDrama = args[i + 1].trim();
            i++;
        } else if (args[i] === '--limit' && args[i + 1]) {
            const parsed = parseInt(args[i + 1], 10);
            options.limit = parsed > 0 ? parsed : Infinity;
            i++;
        } else if (args[i] === '--batch' && args[i + 1]) {
            const parsed = parseInt(args[i + 1], 10);
            options.batchSize = parsed > 0 ? parsed : Infinity;
            i++;
        } else if (args[i] === '--latest') {
            options.latestOnly = true;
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

export async function runEpisodeExtractor() {
    const opts = parseArgs();
    const client = new HttpClient({ delayMs: opts.delayMs, cooldownMs: opts.cooldownMs });

    if (!fs.existsSync(ENRICHED_DIR)) {
        console.error(`[Episodes] ❌ Enriched directory does not exist: ${ENRICHED_DIR}`);
        console.error(`Please run metadata enrichment first: node src/enricher.js --stream-mode none`);
        process.exit(1);
    }

    const files = fs.readdirSync(ENRICHED_DIR);
    const partFiles = files
        .filter(f => /^asianc_enriched_part\d+\.json$/.test(f))
        .sort((a, b) => {
            const numA = parseInt(a.match(/\d+/)[0], 10);
            const numB = parseInt(b.match(/\d+/)[0], 10);
            return numA - numB;
        });

    if (partFiles.length === 0) {
        console.error(`[Episodes] ❌ No enriched partition files found in ${ENRICHED_DIR}`);
        console.error(`Please run metadata enrichment first: node src/enricher.js --stream-mode none`);
        process.exit(1);
    }

    console.log(`\n======================================================`);
    console.log(`       🎬 ASIANC.ID EPISODE IFRAME EXTRACTOR          `);
    console.log(`======================================================`);
    console.log(`- Mode:       ${opts.isTest ? 'TEST (5 episodes)' : (opts.targetDrama ? `Single Drama: ${opts.targetDrama}` : 'BATCH')}`);
    console.log(`- Target:     Permanent Iframes only (No expiring .m3u8)`);
    console.log(`- Scope:      ${opts.latestOnly ? 'Latest Episode Only' : 'All Episodes'}`);
    console.log(`- Delay:      ${opts.delayMs} ms`);
    console.log(`- Partitions: ${partFiles.length} file(s) found`);
    console.log(`======================================================\n`);

    const maxToProcess = Math.min(opts.limit, opts.batchSize);
    let processedCount = 0;
    let successCount = 0;
    let failedCount = 0;
    let totalPendingInDb = 0;
    const startTime = Date.now();

    // Load partitions into memory structure
    const partitions = [];
    for (const pf of partFiles) {
        const filePath = path.join(ENRICHED_DIR, pf);
        try {
            const dramas = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            partitions.push({ filename: pf, filePath, dramas, isDirty: false });
        } catch (err) {
            console.error(`[Episodes] Could not read ${pf}: ${err.message}`);
        }
    }

    // Save dirty partitions helper
    const flushDirty = () => {
        for (const p of partitions) {
            if (p.isDirty) {
                saveJsonFile(p.filePath, p.dramas);
                p.isDirty = false;
            }
        }
    };

    // Safe SIGINT exit handler
    process.on('SIGINT', () => {
        console.log('\n\n💾 Interrupted! Saving resolved episode iframes before exit...');
        flushDirty();
        console.log('✅ Progress safely saved. You can resume anytime.\n');
        process.exit(0);
    });

    // Collect target episodes to process
    const tasks = [];
    for (const p of partitions) {
        for (const drama of p.dramas) {
            if (opts.targetDrama && drama.slug !== opts.targetDrama && drama.id !== opts.targetDrama) {
                continue;
            }

            if (!drama.episodes || drama.episodes.length === 0) continue;

            const targetEps = opts.latestOnly
                ? [drama.episodes[drama.episodes.length - 1]]
                : drama.episodes;

            for (const ep of targetEps) {
                if (!ep.stream || !ep.stream.primary_iframe) {
                    totalPendingInDb++;
                    tasks.push({ partition: p, drama, episode: ep });
                }
            }
        }
    }

    console.log(`[Episodes] 📊 Found ${totalPendingInDb} total pending episodes without iframe streams.`);
    if (tasks.length === 0) {
        console.log(`[Episodes] 🎉 All episodes already have permanent iframe sources! Nothing to do.\n`);
        return;
    }

    const runTasks = tasks.slice(0, maxToProcess);
    console.log(`[Episodes] 🚀 Starting extraction for ${runTasks.length} episode(s)...\n`);

    for (let i = 0; i < runTasks.length; i++) {
        const { partition, drama, episode } = runTasks[i];

        try {
            const streamInfo = await resolveEpisodeStream(episode.url, client);

            if (streamInfo) {
                episode.stream = {
                    primary_iframe: streamInfo.primary_iframe,
                    download_url: streamInfo.download_url,
                    servers: streamInfo.servers
                };
                partition.isDirty = true;
                successCount++;

                const sCount = (streamInfo.servers || []).length;
                console.log(`[${i + 1}/${runTasks.length}] ✅ "${drama.title?.slice(0, 25)}..." Ep #${episode.episode_number} (${sCount} servers, DL: ${streamInfo.download_url ? 'YES' : 'NO'})`);
            } else {
                console.warn(`[${i + 1}/${runTasks.length}] ⚠️ No stream found for "${drama.slug}" Ep #${episode.episode_number}`);
                failedCount++;
            }
        } catch (err) {
            console.error(`[${i + 1}/${runTasks.length}] ❌ Error on "${drama.slug}" Ep #${episode.episode_number}: ${err.message}`);
            failedCount++;
        }

        processedCount++;

        // Periodic flush every 25 items
        if (processedCount % 25 === 0) {
            flushDirty();
        }
    }

    // Final flush
    flushDirty();

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    const avgRate = elapsedSec > 0 ? (processedCount / elapsedSec).toFixed(2) : 0;

    console.log(`\n======================================================`);
    console.log(`[Episodes] 🎉 Episode Extraction Complete!`);
    console.log(`- Episodes Processed: ${processedCount}`);
    console.log(`- Success:            ${successCount}`);
    console.log(`- Failed:             ${failedCount}`);
    console.log(`- Elapsed:            ${elapsedSec}s (${avgRate} ep/sec)`);
    console.log(`======================================================\n`);
}

if (process.argv[1] && process.argv[1].endsWith('episodes.js')) {
    runEpisodeExtractor().catch(err => {
        console.error('[Episodes] Fatal error:', err);
        process.exit(1);
    });
}
