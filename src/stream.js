/**
 * Asianc.id Episode Stream Sources & Direct HLS M3U8 Decryptor
 * Resolves all streaming servers and decrypts AES-256-CBC encrypted master .m3u8 playlists.
 */

import crypto from 'node:crypto';
import { HttpClient } from './client.js';
import {
    BASE_URL,
    VIDBASIC_AES_KEY,
    VIDBASIC_AES_IV
} from './config.js';

/**
 * Decrypts AES-256-CBC cipher data from VidBasic player into direct .m3u8 stream URL.
 */
export function decryptVidBasic(cryptoValue, key = VIDBASIC_AES_KEY, iv = VIDBASIC_AES_IV) {
    if (!cryptoValue) return null;
    try {
        const keyBuf = Buffer.from(key, 'utf8');
        const ivBuf = Buffer.from(iv, 'utf8');
        const decipher = crypto.createDecipheriv('aes-256-cbc', keyBuf, ivBuf);
        let decrypted = decipher.update(cryptoValue, 'base64', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted.trim();
    } catch (err) {
        console.warn(`[Stream] Decryption error: ${err.message}`);
        return null;
    }
}

/**
 * Resolves all streaming servers and direct HLS .m3u8 streams for an Asianc episode.
 */
export async function resolveEpisodeStream(episodeSlugOrUrl, client = new HttpClient()) {
    let url = String(episodeSlugOrUrl);
    if (!url.startsWith('http')) {
        const cleanSlug = url.replace(/^\/+/, '').replace(/\.html$/, '');
        url = `${BASE_URL}/${cleanSlug}.html`;
    }

    const episodeSlug = url.replace(/^.*\//, '').replace(/\.html$/, '');
    const numMatch = episodeSlug.match(/-episode-(\d+)/i);
    const episodeNumber = numMatch ? parseInt(numMatch[1], 10) : null;

    // 1. Fetch Episode HTML
    const epHtml = await client.getEpisodeHtml(url);
    if (!epHtml) {
        throw new Error(`Could not fetch episode HTML from ${url}`);
    }

    // Extract episode title
    const titleMatch = epHtml.match(/<div class=["']name["'][^>]*>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
                       epHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const episodeTitle = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, '').trim() : episodeSlug;

    // Extract primary iframe embed
    const iframeMatch = epHtml.match(/<iframe[^>]*src=["']([^"']+)["']/i);
    let primaryEmbedUrl = iframeMatch ? iframeMatch[1].trim() : null;
    if (primaryEmbedUrl && primaryEmbedUrl.startsWith('//')) {
        primaryEmbedUrl = `https:${primaryEmbedUrl}`;
    }

    // Extract servers listed directly on episode page (muti_link)
    const pageServerMatches = [...epHtml.matchAll(/<li[^>]*class=["']([^"']*)["'][^>]*data-video=["']([^"']+)["'][^>]*>([\s\S]*?)<\/li>/gi)];

    let primaryM3u8 = null;
    const servers = [];
    const subtitles = [];

    // 2. Fetch Embed Player HTML to uncover all mirrors & encrypted stream
    if (primaryEmbedUrl) {
        try {
            const embedHtml = await client.getEmbedHtml(primaryEmbedUrl, url);
            if (embedHtml) {
                // Find server mirrors from .list-server-items li.linkserver
                const embedServerMatches = [...embedHtml.matchAll(/<li[^>]*class=["'][^"']*linkserver[^"']*["'][^>]*data-provider=["']?([^"'>\s]+)?["']?[^>]*data-video=["']?([^"'>\s]+)?["']?[^>]*>([\s\S]*?)<\/li>/gi)];

                for (const sm of embedServerMatches) {
                    const provider = (sm[1] || '').trim();
                    let videoSrc = (sm[2] || '').trim();
                    const serverName = sm[3].replace(/<[^>]+>/g, '').trim();

                    if (videoSrc.startsWith('/')) {
                        const parsedEmbed = new URL(primaryEmbedUrl);
                        videoSrc = `${parsedEmbed.origin}${videoSrc}`;
                    }

                    // Standard Server: fetch 3rdplayer and decrypt HLS .m3u8
                    if (videoSrc.includes('3rdplayer.html')) {
                        try {
                            const playerHtml = await client.get3rdPlayerHtml(videoSrc, primaryEmbedUrl);
                            if (playerHtml) {
                                const cryptoMatch = playerHtml.match(/data-name=["']crypto["'][^>]*data-value=["']([^"']+)["']/i) ||
                                                    playerHtml.match(/data-value=["']([^"']+)["'][^>]*data-name=["']crypto["']/i);
                                if (cryptoMatch) {
                                    const decrypted = decryptVidBasic(cryptoMatch[1]);
                                    if (decrypted) {
                                        primaryM3u8 = decrypted;
                                        servers.push({
                                            name: serverName,
                                            provider: provider || 'standard',
                                            embed_url: videoSrc,
                                            stream_url: decrypted,
                                            type: 'hls',
                                            headers: {
                                                'Referer': 'https://vidbasic.top/'
                                            }
                                        });
                                        continue;
                                    }
                                }
                            }
                        } catch (err) {
                            console.warn(`[Stream] Could not decrypt Standard Server: ${err.message}`);
                        }
                    }

                    servers.push({
                        name: serverName,
                        provider,
                        embed_url: videoSrc,
                        type: 'iframe'
                    });
                }
            }
        } catch (err) {
            console.warn(`[Stream] Could not inspect embed player ${primaryEmbedUrl}: ${err.message}`);
        }
    }

    // Fallback: add page-level servers if not already populated
    if (servers.length === 0 && pageServerMatches.length > 0) {
        for (const psm of pageServerMatches) {
            const rawName = psm[3].replace(/<[^>]+>/g, '').trim();
            let vUrl = psm[2].trim();
            if (vUrl.startsWith('//')) vUrl = `https:${vUrl}`;
            servers.push({
                name: rawName,
                provider: psm[1].trim(),
                embed_url: vUrl,
                type: 'iframe'
            });
        }
    }

    return {
        episode_number: episodeNumber,
        episode_title: episodeTitle,
        episode_slug: episodeSlug,
        episode_url: url,
        primary_embed_url: primaryEmbedUrl,
        primary_m3u8: primaryM3u8,
        servers,
        subtitles
    };
}

// Standalone CLI runner
if (process.argv[1] && process.argv[1].endsWith('stream.js')) {
    const args = process.argv.slice(2);
    let target = null;

    for (let i = 0; i < args.length; i++) {
        if ((args[i] === '--url' || args[i] === '-u') && args[i + 1]) {
            target = args[i + 1];
            i++;
        } else if ((args[i] === '--drama' || args[i] === '-d') && args[i + 1]) {
            const drama = args[i + 1];
            const ep = args[i + 3] === '--episode' ? args[i + 4] : (args[i + 2] === '--episode' ? args[i + 3] : '1');
            target = `${BASE_URL}/${drama}-episode-${ep}.html`;
            i += 2;
        } else if (!target && !args[i].startsWith('-')) {
            target = args[i];
        }
    }

    if (!target) {
        console.log('Usage: node src/stream.js --url "https://asianc.id/a-trap-called-desire-2026-episode-62.html"');
        console.log('   or: node src/stream.js --drama "a-trap-called-desire-2026" --episode 62');
        process.exit(1);
    }

    console.log(`\n======================================================`);
    console.log(`        🎬 ASIANC.ID EPISODE STREAM EXTRACTOR        `);
    console.log(`======================================================`);
    console.log(`- Target: ${target}\n`);

    resolveEpisodeStream(target).then(res => {
        console.log(`[Stream] ✅ Resolved Episode: "${res.episode_title}" (#${res.episode_number})`);
        console.log(`- Primary Embed: ${res.primary_embed_url}`);
        if (res.primary_m3u8) {
            console.log(`- Direct M3U8:   ${res.primary_m3u8}`);
        }
        console.log(`- Available Servers (${res.servers.length}):`);
        for (const s of res.servers) {
            console.log(`  * [${s.name}] (${s.provider}): ${s.stream_url || s.embed_url}`);
        }
        console.log(`======================================================\n`);
        console.log(JSON.stringify(res, null, 2));
    }).catch(err => {
        console.error('[Stream] Fatal error:', err);
        process.exit(1);
    });
}
