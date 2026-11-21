import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
    BASE_URL,
    DRAMA_LIST_URL,
    getDramaListCharUrl,
    HEADERS,
    DEFAULT_DELAY_MS,
    TIMEOUT_MS,
    MAX_RETRIES,
    DEFAULT_COOLDOWN_MS,
    COOKIE_JAR_PATH
} from './config.js';

const execFileAsync = promisify(execFile);
const CURL_BIN = process.platform === 'win32' ? 'curl.exe' : 'curl';

/**
 * Checks whether an HTTP response indicates a Cloudflare challenge or rate limit.
 */
export function isCloudflareChallenge(body = '', statusCode = 200) {
    if (statusCode === 429) return true;
    if (!body || typeof body !== 'string') return false;
    const lower = body.toLowerCase();
    if (statusCode === 403 || statusCode === 503) {
        if (lower.includes('cloudflare') || lower.includes('cf-chl') || lower.includes('just a moment') || lower.includes('turnstile') || lower.includes('challenge-platform')) {
            return true;
        }
    }
    if (lower.includes('<!doctype html') || lower.includes('<html')) {
        if (lower.includes('cf-chl') || lower.includes('challenge-platform') || lower.includes('just a moment...') || lower.includes('attention required! | cloudflare')) {
            return true;
        }
    }
    return false;
}

/**
 * Pauses execution for the specified duration while displaying a live countdown in the terminal.
 */
export async function sleepWithCountdown(durationMs, message = 'Cooldown in progress') {
    const start = Date.now();
    const end = start + durationMs;
    const isTTY = Boolean(process.stdout.isTTY);

    console.log(`\n======================================================`);
    console.log(`[Cooldown] 🛑 PAUSE TRIGGERED: ${message}`);
    console.log(`[Cooldown] ⏱️ Halting all requests for ${(durationMs / 60000).toFixed(1)} minutes.`);
    console.log(`[Cooldown] 💡 Tip: You can press Ctrl+C anytime to safely save progress and exit.`);
    console.log(`======================================================\n`);

    while (Date.now() < end) {
        const remainingMs = Math.max(0, end - Date.now());
        const totalSec = Math.ceil(remainingMs / 1000);
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        const timeStr = `${mins}m ${secs < 10 ? '0' : ''}${secs}s`;

        if (isTTY) {
            process.stdout.write(`\r[Cooldown] ⏳ Remaining: ${timeStr} until requests resume...       `);
        } else {
            if (totalSec % 60 === 0 || remainingMs <= 5000) {
                console.log(`[Cooldown] ⏳ Remaining: ${timeStr} until requests resume...`);
            }
        }

        const step = Math.min(1000, remainingMs);
        if (step <= 0) break;
        await new Promise(r => setTimeout(r, step));
    }

    if (isTTY) {
        process.stdout.write('\r[Cooldown] ⏳ 0m 00s remaining until requests resume...       \n');
    }
    console.log(`\n[Cooldown] ✅ Cooldown completed! Resuming requests now...\n`);
}

export class HttpClient {
    constructor(options = {}) {
        this.delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
        this.timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
        this.maxRetries = options.maxRetries ?? MAX_RETRIES;
        this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
        this.userAgent = options.userAgent || HEADERS['User-Agent'];
        this.headers = { ...HEADERS, ...(options.headers || {}) };
        this.lastRequestTime = 0;
        this.cookieJarPath = options.cookieJarPath || COOKIE_JAR_PATH;

        if (this.cookieJarPath) {
            const dir = path.dirname(this.cookieJarPath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        }
    }

    async throttle() {
        const now = Date.now();
        const elapsed = now - this.lastRequestTime;
        if (elapsed < this.delayMs) {
            await new Promise(resolve => setTimeout(resolve, this.delayMs - elapsed));
        }
        this.lastRequestTime = Date.now();
    }

    /**
     * Halts requests and enters cooldown when Cloudflare rate limits trigger.
     */
    async handleCooldown(url, reason = 'Cloudflare challenge / rate-limit detected') {
        console.warn(`\n[Client] ⚠️ Cloudflare challenge / rate-limit hit at: ${url}`);
        console.warn(`[Client] 🛑 Stopping all requests immediately.`);

        // Clear cookies to avoid reusing blocked challenge session tokens
        if (this.cookieJarPath && fs.existsSync(this.cookieJarPath)) {
            try {
                fs.unlinkSync(this.cookieJarPath);
                console.log(`[Client] 🧹 Cleared cookie jar (${path.basename(this.cookieJarPath)}) for fresh retry session.`);
            } catch {}
        }

        await sleepWithCountdown(this.cooldownMs, reason);
    }

    /**
     * Executes HTTP GET using system curl with retry logic, cookie jar, and full header emulation.
     */
    async get(url, customHeaders = {}, retries = this.maxRetries) {
        const timeoutSec = Math.max(5, Math.ceil(this.timeoutMs / 1000));
        let lastError = null;

        const effectiveHeaders = { ...this.headers, ...customHeaders };
        const headerArgs = [];
        for (const [k, v] of Object.entries(effectiveHeaders)) {
            if (k.toLowerCase() !== 'user-agent' && v !== undefined && v !== null && v !== '') {
                headerArgs.push('-H', `${k}: ${v}`);
            }
        }

        const cookieArgs = [];
        if (this.cookieJarPath) {
            cookieArgs.push('-c', this.cookieJarPath, '-b', this.cookieJarPath);
        }

        for (let attempt = 1; attempt <= retries; attempt++) {
            await this.throttle();

            // 1. Try system curl
            try {
                const { stdout } = await execFileAsync(CURL_BIN, [
                    '-sL',
                    '--compressed',
                    '--max-time', String(timeoutSec),
                    ...cookieArgs,
                    '-w', '\n__HTTP_STATUS__:%{http_code}',
                    '-A', effectiveHeaders['User-Agent'] || this.userAgent,
                    ...headerArgs,
                    url
                ], {
                    maxBuffer: 40 * 1024 * 1024,
                    windowsHide: true
                });

                if (stdout) {
                    const statusIdx = stdout.lastIndexOf('__HTTP_STATUS__:');
                    let statusCode = 200;
                    let body = stdout;
                    if (statusIdx !== -1) {
                        body = stdout.slice(0, statusIdx);
                        const statusStr = stdout.slice(statusIdx + '__HTTP_STATUS__:'.length).trim();
                        statusCode = parseInt(statusStr, 10) || 0;
                    }

                    if (statusCode === 404) return null;

                    if (statusCode === 429) {
                        await this.handleCooldown(url, `HTTP 429 Too Many Requests (attempt ${attempt}/${retries})`);
                        continue;
                    }

                    if (isCloudflareChallenge(body, statusCode)) {
                        await this.handleCooldown(url, `Cloudflare challenge detected (HTTP ${statusCode}, attempt ${attempt}/${retries})`);
                        continue;
                    }

                    if (statusCode >= 500) {
                        const waitMs = 3000 * attempt;
                        console.warn(`[Client] Server error (${statusCode}) on ${url}. Waiting ${waitMs / 1000}s...`);
                        await new Promise(r => setTimeout(r, waitMs));
                        continue;
                    }

                    if (statusCode >= 200 && statusCode < 300) {
                        return body;
                    }

                    lastError = new Error(`HTTP Error ${statusCode}: ${body.slice(0, 100)}`);
                }
            } catch (curlErr) {
                lastError = curlErr;

                // 2. Fallback to native fetch
                try {
                    const res = await fetch(url, {
                        headers: effectiveHeaders,
                        signal: AbortSignal.timeout(this.timeoutMs)
                    });
                    if (res.status === 404) return null;
                    if (res.status === 429) {
                        await this.handleCooldown(url, `Fetch HTTP 429 Too Many Requests`);
                        continue;
                    }
                    if (res.ok) {
                        const text = await res.text();
                        if (isCloudflareChallenge(text, res.status)) {
                            await this.handleCooldown(url, `Fetch Cloudflare challenge detected`);
                            continue;
                        }
                        return text;
                    }
                } catch (fetchErr) {
                    lastError = fetchErr;
                }
            }

            if (attempt === retries) {
                throw new Error(`Failed to GET ${url} after ${retries} attempts: ${lastError?.message || 'Unknown error'}`);
            }
            await new Promise(r => setTimeout(r, 1500 * attempt));
        }

        return null;
    }

    /**
     * Fetches the catalog HTML for a specific letter/character (# or a-z).
     */
    async getDramaListCharHtml(char) {
        const url = getDramaListCharUrl(char);
        return await this.get(url, {
            'Referer': DRAMA_LIST_URL
        });
    }

    /**
     * Fetches the preview catalog HTML from /drama-list.
     */
    async getDramaListHtml() {
        return await this.get(DRAMA_LIST_URL, {
            'Referer': BASE_URL
        });
    }

    /**
     * Fetches series detail page HTML for a given drama slug or URL.
     * Safely encodes URI and provides slug-normalization fallback on 404.
     */
    async getDramaDetailHtml(slugOrUrl) {
        let rawTarget = String(slugOrUrl).replace(/^\/+/, '');
        let url = rawTarget.startsWith('http')
            ? rawTarget
            : `${BASE_URL}/drama-detail/${rawTarget}`;

        const safeUrl = encodeURI(url);
        let html = await this.get(safeUrl, {
            'Referer': DRAMA_LIST_URL
        });

        // Fallback: If 404 or failed and URL contained spaces, try normalized kebab-case slug
        if (!html && (url.includes(' ') || url.includes('%20'))) {
            const rawSlug = url.split('/drama-detail/')[1] || rawTarget;
            const normalizedSlug = decodeURIComponent(rawSlug)
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '');

            if (normalizedSlug && normalizedSlug !== rawSlug) {
                const fallbackUrl = `${BASE_URL}/drama-detail/${normalizedSlug}`;
                try {
                    html = await this.get(fallbackUrl, {
                        'Referer': DRAMA_LIST_URL
                    });
                } catch {}
            }
        }

        return html;
    }

    /**
     * Fetches episode streaming page HTML.
     */
    async getEpisodeHtml(slugOrUrl) {
        let url = String(slugOrUrl);
        if (!url.startsWith('http')) {
            const cleanSlug = url.replace(/^\/+/, '').replace(/\.html$/, '');
            url = `${BASE_URL}/${cleanSlug}.html`;
        }
        return await this.get(url, {
            'Referer': BASE_URL
        });
    }

    /**
     * Fetches embed player HTML (e.g. vidbasic.top embed).
     */
    async getEmbedHtml(embedUrl, referer = BASE_URL) {
        return await this.get(embedUrl, {
            'Referer': referer
        });
    }
}
