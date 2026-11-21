/**
 * Asianc.id Database & Scraper Status CLI
 */

import fs from 'node:fs';
import path from 'node:path';
import {
    CATALOG_DIR,
    ENRICHED_DIR,
    CHECKPOINT_PATH
} from './config.js';

export function runStatus() {
    console.log(`\n======================================================`);
    console.log(`         🚀 ASIANC.ID SCRAPER DATABASE STATUS         `);
    console.log(`======================================================\n`);

    // 1. Catalog Status
    console.log(`📁 CATALOG INDEX:`);
    let catalogItems = [];
    const catalogFiles = [];

    if (fs.existsSync(CATALOG_DIR)) {
        const files = fs.readdirSync(CATALOG_DIR);
        const partFiles = files
            .filter(f => /^asianc_catalog(?:_part\d+|_test)?\.json$/.test(f))
            .sort();

        for (const f of partFiles) {
            const fp = path.join(CATALOG_DIR, f);
            const stat = fs.statSync(fp);
            try {
                const arr = JSON.parse(fs.readFileSync(fp, 'utf8'));
                if (Array.isArray(arr)) {
                    catalogItems.push(...arr);
                    catalogFiles.push({ file: f, count: arr.length, sizeMB: (stat.size / (1024 * 1024)).toFixed(2) });
                }
            } catch {}
        }
    }

    if (catalogFiles.length > 0) {
        for (const cf of catalogFiles) {
            console.log(`  * ${cf.file}: ${cf.count} titles (${cf.sizeMB} MB)`);
        }
        const countryCounts = new Map();
        const statusCounts = new Map();
        for (const item of catalogItems) {
            const c = item.country || 'Unknown';
            countryCounts.set(c, (countryCounts.get(c) || 0) + 1);
            const s = item.status || 'Unknown';
            statusCounts.set(s, (statusCounts.get(s) || 0) + 1);
        }
        console.log(`  ----------------------------------------------------`);
        console.log(`  - Total Titles Indexed: ${catalogItems.length}`);
        const topCountries = Array.from(countryCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
        console.log(`  - Top Countries: ${topCountries.map(([c, count]) => `${c}: ${count}`).join(', ')}`);
        console.log(`  - Statuses: ${Array.from(statusCounts.entries()).map(([s, count]) => `${s}: ${count}`).join(', ')}`);
    } else {
        console.log(`  (No catalog files found. Run "npm run index" or "npm run index:test")`);
    }

    console.log(`\n------------------------------------------------------\n`);

    // 2. Enriched Storage Status
    console.log(`📦 ENRICHED STORAGE (85 MB Partitions):`);
    let enrichedCount = 0;
    let totalSizeBytes = 0;
    const enrichedFiles = [];

    if (fs.existsSync(ENRICHED_DIR)) {
        const files = fs.readdirSync(ENRICHED_DIR);
        const partFiles = files
            .filter(f => /^asianc_enriched_part\d+\.json$/.test(f))
            .sort((a, b) => {
                const numA = parseInt(a.match(/\d+/)[0], 10);
                const numB = parseInt(b.match(/\d+/)[0], 10);
                return numA - numB;
            });

        for (const f of partFiles) {
            const fp = path.join(ENRICHED_DIR, f);
            const stat = fs.statSync(fp);
            totalSizeBytes += stat.size;
            try {
                const arr = JSON.parse(fs.readFileSync(fp, 'utf8'));
                if (Array.isArray(arr)) {
                    enrichedCount += arr.length;
                    enrichedFiles.push({ file: f, count: arr.length, sizeMB: (stat.size / (1024 * 1024)).toFixed(2) });
                }
            } catch {}
        }
    }

    if (enrichedFiles.length > 0) {
        for (const ef of enrichedFiles) {
            console.log(`  * ${ef.file}: ${ef.count} titles (${ef.sizeMB} MB)`);
        }
        console.log(`  ----------------------------------------------------`);
        console.log(`  - Total Enriched Titles: ${enrichedCount}`);
        console.log(`  - Total Data Footprint: ${(totalSizeBytes / (1024 * 1024)).toFixed(2)} MB across ${enrichedFiles.length} file(s)`);
    } else {
        console.log(`  (No enriched files yet. Run "npm run enrich:test" or "npm run enrich")`);
    }

    console.log(`\n------------------------------------------------------\n`);

    // 3. Progress and Checkpoint
    console.log(`📊 PROGRESS & COMPLETION:`);
    if (fs.existsSync(CHECKPOINT_PATH)) {
        try {
            const cp = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));
            const totalCatalog = cp.catalog?.totalDramas || catalogItems.length || 0;
            const totalEnr = cp.enrichment?.totalEnriched || enrichedCount;
            const pct = totalCatalog > 0 ? ((totalEnr / totalCatalog) * 100).toFixed(1) : '0.0';

            console.log(`  - Catalog Done:     ${cp.catalog?.isComplete ? '✅ YES' : '⏳ IN PROGRESS'}`);
            console.log(`  - Catalog Chars:    ${cp.catalog?.completedChars ? `${cp.catalog.completedChars.length} / 27` : 'N/A'}`);
            console.log(`  - Indexed Titles:   ${totalCatalog}`);
            console.log(`  - Enriched Titles:  ${totalEnr}`);
            console.log(`  - Enrichment Done:  ${pct}%`);
            console.log(`  - Last Checkpoint:  ${cp.enrichment?.lastUpdated || cp.catalog?.updatedAt || 'N/A'}`);
        } catch {
            console.log(`  (Could not parse checkpoint.json)`);
        }
    } else {
        console.log(`  (No checkpoint found yet)`);
    }

    console.log(`\n======================================================\n`);
}

if (process.argv[1] && process.argv[1].endsWith('status.js')) {
    runStatus();
}
