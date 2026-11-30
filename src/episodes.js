/**
 * Asianc.id Episode Iframe Stream Extractor
 * Iterates through enriched series dossiers in data/enriched/
 * Resolves permanent player embed iframes and download links for episodes,
 * and saves them to sharded files under data/episodes/ (strictly < 85 MB).
 * Supports multi-worker sharding (--worker-id / --total-workers),
 * graceful time limits (--max-minutes), and --check for GHA auto-continue.
 */

import fs from 'node:fs';
import path from 'node:path';
import { HttpClient } from './client.js';
import { resolveEpisodeStream } from './stream.js';
import { saveJsonFile } from './partition.js';
import {
    ENRICHED_DIR,
    EPISODES_DIR,
    DEFAULT_DELAY_MS,
    DEFAULT_COOLDOWN_MS,
    MAX_PART_SIZE_BYTES
} from './config.js';

function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        isTest: false,
        isCheck: false,
        limit: Infinity,
        batchSize: Infinity,
        targetDrama: null,
        latestOnly: false,
        delayMs: DEFAULT_DELAY_MS,
        cooldownMs: DEFAULT_COOLDOWN_MS,
        maxMinutes: 270,
        maxPartMb: 85,
        workerId: null,
        totalWorkers: 1
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--test') {
            options.isTest = true;
            options.limit = 5;
        } else if (args[i] === '--check') {
            options.isCheck = true;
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
        } else if (args[i] === '--max-minutes' && args[i + 1]) {
            const mins = parseFloat(args[i + 1]);
            if (!isNaN(mins) && mins > 0) options.maxMinutes = mins;
            i++;
        } else if (args[i] === '--max-part-mb' && args[i + 1]) {
            const mb = parseFloat(args[i + 1]);
            if (!isNaN(mb) && mb > 0) options.maxPartMb = mb;
            i++;
        } else if (args[i] === '--worker-id' && args[i + 1]) {
            const w = parseInt(args[i + 1], 10);
            options.workerId = w > 0 ? w : null;
            i++;
        } else if (args[i] === '--total-workers' && args[i + 1]) {
            const t = parseInt(args[i + 1], 10);
            options.totalWorkers = t > 0 ? t : 1;
            i++;
        }
    }

    return options;
}

function hashString(str) {
    let h = 0;
    const s = String(str || '0');
    for (let i = 0; i < s.length; i++) {
        h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return h;
}

function belongsToWorker(drama, workerId, totalWorkers) {
    if (!workerId || !totalWorkers || totalWorkers <= 1) return true;
    const rawId = parseInt(drama?.id, 10);
    const keyNum = !Number.isNaN(rawId) ? Math.abs(rawId) : hashString(drama?.slug || drama?.title);
    return (keyNum % totalWorkers) === (workerId - 1);
}

class EpisodePartitionWriter {
    constructor(episodesDir, maxPartBytes, workerId = null, silent = false) {
        this.episodesDir = episodesDir;
        this.maxPartBytes = maxPartBytes || MAX_PART_SIZE_BYTES;
        this.workerId = workerId;
        this.silent = silent;
        this.resolvedUrls = new Set();
        this.ownedParts = [];
        this.activePart = null;
        this._init();
    }

    _makeFilename(partNum) {
        return this.workerId
            ? `asianc_episodes_w${this.workerId}_part${partNum}.json`
            : `asianc_episodes_part${partNum}.json`;
    }

    _init() {
        if (!fs.existsSync(this.episodesDir)) {
            fs.mkdirSync(this.episodesDir, { recursive: true });
        }

        const files = fs.readdirSync(this.episodesDir);
        const regex = /^asianc_episodes(?:_w(\d+))?_part(\d+)\.json$/;
        const partFiles = [];

        for (const f of files) {
            const m = f.match(regex);
            if (m) {
                partFiles.push({
                    file: f,
                    fileWorkerId: m[1] ? parseInt(m[1], 10) : null,
                    partNum: parseInt(m[2], 10)
                });
            }
        }

        partFiles.sort((a, b) => {
            const wa = a.fileWorkerId ?? 0;
            const wb = b.fileWorkerId ?? 0;
            if (wa !== wb) return wa - wb;
            return a.partNum - b.partNum;
        });

        for (const pf of partFiles) {
            const fullPath = path.join(this.episodesDir, pf.file);
            let items = [];
            try {
                items = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                if (!Array.isArray(items)) items = [];
            } catch {
                items = [];
            }
            const size = fs.statSync(fullPath).size;
            for (const it of items) {
                if (it?.url) this.resolvedUrls.add(it.url);
            }

            const isOwned = this.workerId ? pf.fileWorkerId === this.workerId : pf.fileWorkerId === null;
            if (isOwned) {
                this.ownedParts.push({ filePath: fullPath, partNum: pf.partNum, items, size, dirty: false });
            }
        }

        if (this.ownedParts.length === 0) {
            const firstPath = path.join(this.episodesDir, this._makeFilename(1));
            this.activePart = { filePath: firstPath, partNum: 1, items: [], size: 0, dirty: false };
            this.ownedParts.push(this.activePart);
        } else {
            this.activePart = this.ownedParts[this.ownedParts.length - 1];
            if (this.activePart.size >= this.maxPartBytes) {
                this._rotate();
            }
        }

        if (!this.silent) {
            console.log(`[Episodes] 📂 Loaded ${this.resolvedUrls.size} already-resolved episode(s) across data/episodes/. Active output: ${path.basename(this.activePart.filePath)}`);
        }
    }

    _rotate() {
        const nextNum = this.ownedParts.length + 1;
        const nextPath = path.join(this.episodesDir, this._makeFilename(nextNum));
        this.activePart = { filePath: nextPath, partNum: nextNum, items: [], size: 0, dirty: false };
        this.ownedParts.push(this.activePart);
    }

    has(url) {
        return Boolean(url && this.resolvedUrls.has(url));
    }

    add(record) {
        const estBytes = JSON.stringify(record).length + 4;
        if (this.activePart.size + estBytes >= this.maxPartBytes && this.activePart.items.length > 0) {
            this.flush();
            this._rotate();
        }
        this.activePart.items.push(record);
        this.activePart.size += estBytes;
        this.activePart.dirty = true;
        if (record.url) this.resolvedUrls.add(record.url);
    }

    flush() {
        for (const part of this.ownedParts) {
            if (part.dirty) {
                saveJsonFile(part.filePath, part.items);
                part.dirty = false;
                part.size = fs.statSync(part.filePath).size;
            }
        }
    }
}

export async function runEpisodeExtractor() {
    const opts = parseArgs();

    if (!fs.existsSync(ENRICHED_DIR)) {
        console.error(`[Episodes] ❌ Enriched directory does not exist: ${ENRICHED_DIR}`);
        process.exit(1);
    }

    const partFiles = fs.readdirSync(ENRICHED_DIR)
        .filter(f => /^asianc_enriched_part\d+\.json$/.test(f))
        .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));

    if (partFiles.length === 0) {
        console.error(`[Episodes] ❌ No enriched partition files found in ${ENRICHED_DIR}`);
        process.exit(1);
    }

    const maxPartBytes = opts.maxPartMb * 1024 * 1024;
    const writer = new EpisodePartitionWriter(EPISODES_DIR, maxPartBytes, opts.workerId, opts.isCheck);

    // Collect target episodes to process
    const tasks = [];
    for (const pf of partFiles) {
        const filePath = path.join(ENRICHED_DIR, pf);
        let dramas = [];
        try {
            dramas = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } catch (err) {
            if (!opts.isCheck) console.error(`[Episodes] Could not read ${pf}: ${err.message}`);
            continue;
        }

        for (const drama of dramas) {
            if (opts.targetDrama && drama.slug !== opts.targetDrama && drama.id !== opts.targetDrama) {
                continue;
            }
            if (!belongsToWorker(drama, opts.workerId, opts.totalWorkers)) {
                continue;
            }
            if (!drama.episodes || drama.episodes.length === 0) continue;

            const targetEps = opts.latestOnly
                ? [drama.episodes[drama.episodes.length - 1]]
                : drama.episodes;

            for (const ep of targetEps) {
                const alreadyInEnriched = Boolean(ep.stream && ep.stream.primary_iframe);
                const alreadyInEpisodes = writer.has(ep.url);
                if (!alreadyInEnriched && !alreadyInEpisodes) {
                    tasks.push({ drama, episode: ep });
                }
            }
        }
    }

    if (opts.isCheck) {
        if (tasks.length > 0) {
            console.log(`CONTINUE ${tasks.length}`);
            process.exit(0);
        } else {
            console.log('COMPLETE 0');
            process.exit(1);
        }
    }

    const client = new HttpClient({ delayMs: opts.delayMs, cooldownMs: opts.cooldownMs });
    const maxExecutionMs = opts.maxMinutes * 60 * 1000;
    const startTime = Date.now();

    console.log(`\n======================================================`);
    console.log(`       🎬 ASIANC.ID EPISODE IFRAME EXTRACTOR          `);
    console.log(`======================================================`);
    console.log(`- Mode:       ${opts.isTest ? 'TEST (5 episodes)' : (opts.targetDrama ? `Single Drama: ${opts.targetDrama}` : 'BATCH')}`);
    if (opts.workerId && opts.totalWorkers > 1) {
        console.log(`- Shard:      Worker ${opts.workerId} / ${opts.totalWorkers}`);
    }
    console.log(`- Scope:      ${opts.latestOnly ? 'Latest Episode Only' : 'All Episodes'}`);
    console.log(`- Max Mins:   ${opts.maxMinutes} mins`);
    console.log(`- Max Part:   ${opts.maxPartMb} MB`);
    console.log(`- Pending:    ${tasks.length} episode(s)`);
    console.log(`======================================================\n`);

    if (tasks.length === 0) {
        console.log(`[Episodes] 🎉 All episodes in this shard already have permanent iframe sources! Nothing to do.\n`);
        return;
    }

    let isTerminating = false;
    const handleExit = () => {
        if (isTerminating) return;
        isTerminating = true;
        console.log('\n\n💾 Interrupted! Saving resolved episode iframes before exit...');
        writer.flush();
        console.log('✅ Progress safely saved. You can resume anytime.\n');
        process.exit(0);
    };
    process.on('SIGINT', handleExit);
    process.on('SIGTERM', handleExit);

    const maxToProcess = Math.min(opts.limit, opts.batchSize);
    const runTasks = tasks.slice(0, maxToProcess);
    let processedCount = 0;
    let successCount = 0;
    let failedCount = 0;

    console.log(`[Episodes] 🚀 Starting extraction for ${runTasks.length} episode(s)...\n`);

    for (let i = 0; i < runTasks.length; i++) {
        if (Date.now() - startTime >= maxExecutionMs) {
            console.log(`\n⏳ Max execution time reached (${opts.maxMinutes} mins). Gracefully pausing run.`);
            break;
        }

        const { drama, episode } = runTasks[i];

        try {
            const streamInfo = await resolveEpisodeStream(episode.url, client);

            if (streamInfo) {
                writer.add({
                    drama_id: drama.id,
                    drama_slug: drama.slug,
                    drama_title: drama.title,
                    episode_number: episode.episode_number,
                    url: episode.url,
                    stream: {
                        primary_iframe: streamInfo.primary_iframe,
                        download_url: streamInfo.download_url,
                        servers: streamInfo.servers
                    },
                    extracted_at: new Date().toISOString()
                });
                successCount++;

                const sCount = (streamInfo.servers || []).length;
                console.log(`[${i + 1}/${runTasks.length}] ✅ "${drama.title?.slice(0, 25)}..." Ep #${episode.episode_number} (${sCount} servers, DL: ${streamInfo.download_url ? 'YES' : 'NO'})`);
            } else {
                console.warn(`[${i + 1}/${runTasks.length}] ⚠️ No stream found for "${drama.slug}" Ep #${episode.episode_number}`);
                writer.add({
                    drama_id: drama.id,
                    drama_slug: drama.slug,
                    drama_title: drama.title,
                    episode_number: episode.episode_number,
                    url: episode.url,
                    stream: null,
                    status: 'no_stream',
                    extracted_at: new Date().toISOString()
                });
                failedCount++;
            }
        } catch (err) {
            console.error(`[${i + 1}/${runTasks.length}] ❌ Error on "${drama.slug}" Ep #${episode.episode_number}: ${err.message}`);
            writer.add({
                drama_id: drama.id,
                drama_slug: drama.slug,
                drama_title: drama.title,
                episode_number: episode.episode_number,
                url: episode.url,
                stream: null,
                status: 'error',
                error: err.message,
                extracted_at: new Date().toISOString()
            });
            failedCount++;
        }

        processedCount++;

        if (processedCount % 25 === 0) {
            writer.flush();
        }
    }

    writer.flush();

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    const avgRate = elapsedSec > 0 ? (processedCount / elapsedSec).toFixed(2) : 0;

    console.log(`\n======================================================`);
    console.log(`[Episodes] 🎉 Episode Extraction Batch Complete!`);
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
