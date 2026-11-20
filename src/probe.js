/**
 * Asianc.id Connectivity Probe
 */

import { HttpClient } from './client.js';
import { BASE_URL, DRAMA_LIST_URL } from './config.js';

async function probe() {
    console.log(`\n======================================================`);
    console.log(`        🔍 ASIANC.ID CONNECTIVITY PROBE               `);
    console.log(`======================================================\n`);

    const client = new HttpClient({ delayMs: 100 });
    const targets = [
        { name: 'Base Domain', url: BASE_URL },
        { name: 'Drama Catalog', url: DRAMA_LIST_URL },
        { name: 'Sample Drama Detail', url: `${BASE_URL}/drama-detail/a-trap-called-desire-2026` },
        { name: 'Sample Episode Stream', url: `${BASE_URL}/a-trap-called-desire-2026-episode-62.html` },
        { name: 'VidBasic Player Domain', url: 'https://vidbasic.top/' }
    ];

    for (const t of targets) {
        const start = Date.now();
        try {
            const body = await client.get(t.url);
            const ms = Date.now() - start;
            if (body && body.length > 0) {
                console.log(`✅ [${t.name}] OK (${body.length} bytes, ${ms}ms) -> ${t.url}`);
            } else {
                console.warn(`⚠️ [${t.name}] Empty response (${ms}ms) -> ${t.url}`);
            }
        } catch (err) {
            const ms = Date.now() - start;
            console.error(`❌ [${t.name}] FAILED (${ms}ms) -> ${t.url}: ${err.message}`);
        }
    }

    console.log(`\n======================================================\n`);
}

probe().catch(err => {
    console.error('Probe failed:', err);
    process.exit(1);
});
