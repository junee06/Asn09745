/**
 * Asianc.id Continuous Runner Checker
 * Checks if pending catalog titles remain for GitHub Actions self-trigger.
 */

import fs from 'node:fs';
import { PartitionManager } from './partition.js';
import { loadAllCatalogItems } from './enricher.js';

function checkContinue() {
    const catalog = loadAllCatalogItems(false);
    const partitionManager = new PartitionManager();

    let pending = 0;
    for (const item of catalog) {
        if (!partitionManager.has(item.id, item.slug)) {
            pending++;
        }
    }

    const shouldContinue = pending > 0;
    console.log(`[Check-Continue] Total Catalog: ${catalog.length}`);
    console.log(`[Check-Continue] Enriched:      ${partitionManager.allIds.size}`);
    console.log(`[Check-Continue] Pending:       ${pending}`);
    console.log(`[Check-Continue] Should Loop:   ${shouldContinue}`);

    // Set GitHub Action output if running in GHA
    if (process.env.GITHUB_OUTPUT) {
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `should_continue=${shouldContinue}\n`);
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `pending_count=${pending}\n`);
    }

    process.exit(shouldContinue ? 0 : 1);
}

checkContinue();
