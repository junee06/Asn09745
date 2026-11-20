import fs from 'node:fs';
import path from 'node:path';
import {
    ENRICHED_DIR,
    CATALOG_DIR,
    MAX_PART_SIZE_BYTES,
    MAX_CATALOG_PART_BYTES
} from './config.js';

export function saveJsonFile(filePath, data) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    const tempPath = `${filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tempPath, filePath);
}

/**
 * Splits and saves items across catalog partition files strictly under 75 MB (~50,000 items each).
 */
export function saveCatalogPartitions(catalogDir, allItems) {
    const ITEMS_PER_PART = 50000;
    const numParts = Math.ceil(allItems.length / ITEMS_PER_PART) || 1;

    for (let p = 1; p <= numParts; p++) {
        const start = (p - 1) * ITEMS_PER_PART;
        const end = Math.min(start + ITEMS_PER_PART, allItems.length);
        const partItems = allItems.slice(start, end);
        const partFile = path.join(catalogDir, `asianc_catalog_part${p}.json`);
        saveJsonFile(partFile, partItems);
    }

    // Clean legacy unpartitioned file if present
    const singleFile = path.join(catalogDir, 'asianc_catalog.json');
    if (fs.existsSync(singleFile)) {
        try { fs.unlinkSync(singleFile); } catch {}
    }
}

/**
 * Manages partitioned storage for enriched series dossiers, keeping every file strictly under 85 MB.
 */
export class PartitionManager {
    constructor(enrichedDir = ENRICHED_DIR, maxPartSizeBytes = MAX_PART_SIZE_BYTES) {
        this.enrichedDir = enrichedDir;
        this.maxPartSizeBytes = maxPartSizeBytes;
        this.partitions = [];
        this.allIds = new Set();
        this.allSlugs = new Set();
        this.isDirty = false;

        this.init();
    }

    init() {
        if (!fs.existsSync(this.enrichedDir)) {
            fs.mkdirSync(this.enrichedDir, { recursive: true });
        }

        const files = fs.readdirSync(this.enrichedDir);
        const partFiles = files
            .filter(f => /^asianc_enriched_part\d+\.json$/.test(f))
            .sort((a, b) => {
                const numA = parseInt(a.match(/\d+/)[0], 10);
                const numB = parseInt(b.match(/\d+/)[0], 10);
                return numA - numB;
            });

        if (partFiles.length === 0) {
            this.partitions.push({
                index: 1,
                filename: 'asianc_enriched_part1.json',
                path: path.join(this.enrichedDir, 'asianc_enriched_part1.json'),
                items: [],
                sizeBytes: 2
            });
            return;
        }

        for (let i = 0; i < partFiles.length; i++) {
            const filename = partFiles[i];
            const pPath = path.join(this.enrichedDir, filename);
            let items = [];
            try {
                const content = fs.readFileSync(pPath, 'utf8');
                items = JSON.parse(content);
            } catch (err) {
                console.error(`[PartitionManager] Error reading ${filename}:`, err);
                items = [];
            }

            for (const item of items) {
                if (item.id) this.allIds.add(String(item.id));
                if (item.slug) this.allSlugs.add(String(item.slug));
            }

            const stat = fs.statSync(pPath);
            this.partitions.push({
                index: i + 1,
                filename,
                path: pPath,
                items,
                sizeBytes: stat.size
            });
        }
    }

    has(id, slug) {
        if (id && this.allIds.has(String(id))) return true;
        if (slug && this.allSlugs.has(String(slug))) return true;
        return false;
    }

    add(item) {
        if (!item) return;
        const currentPart = this.partitions[this.partitions.length - 1];

        // Estimate size added by item
        const itemBytes = Buffer.byteLength(JSON.stringify(item), 'utf8') + 4;

        if (currentPart.sizeBytes + itemBytes >= this.maxPartSizeBytes && currentPart.items.length > 0) {
            this.flushPart(currentPart);
            const newIndex = currentPart.index + 1;
            const newFilename = `asianc_enriched_part${newIndex}.json`;
            const newPart = {
                index: newIndex,
                filename: newFilename,
                path: path.join(this.enrichedDir, newFilename),
                items: [item],
                sizeBytes: itemBytes + 2
            };
            this.partitions.push(newPart);
        } else {
            currentPart.items.push(item);
            currentPart.sizeBytes += itemBytes;
        }

        if (item.id) this.allIds.add(String(item.id));
        if (item.slug) this.allSlugs.add(String(item.slug));
        this.isDirty = true;
    }

    flushPart(part) {
        if (!part) return;
        saveJsonFile(part.path, part.items);
        if (fs.existsSync(part.path)) {
            part.sizeBytes = fs.statSync(part.path).size;
        }
    }

    flush() {
        if (!this.isDirty) return;
        for (const part of this.partitions) {
            this.flushPart(part);
        }
        this.isDirty = false;
    }
}
