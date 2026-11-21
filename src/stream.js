/**
 * Asianc.id Episode Stream & Download Iframe Sources Extractor
 * Extracts permanent player iframe embeds and download mirrors for each episode.
 */

import { HttpClient } from './client.js';
import { BASE_URL } from './config.js';

/**
 * Resolves all stream & download iframe sources for an Asianc episode.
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

    // 1. Fetch Episode Page HTML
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

    // Extract download link if present and not "#"
    let downloadUrl = null;
    const downloadMatch = epHtml.match(/<li[^>]*class=["'][^"']*download[^"']*["'][^>]*>[\s\S]*?<a[^>]*href=["']([^"']+)["']/i) ||
                          epHtml.match(/<a[^>]*class=["'][^"']*download[^"']*["'][^>]*href=["']([^"']+)["']/i);
    if (downloadMatch && downloadMatch[1] && downloadMatch[1] !== '#' && !downloadMatch[1].startsWith('javascript:')) {
        downloadUrl = downloadMatch[1].startsWith('//') ? `https:${downloadMatch[1]}` : downloadMatch[1];
    }

    const servers = [];

    // Always include Standard Server
    if (primaryEmbedUrl) {
        servers.push({
            name: 'Standard Server',
            provider: 'standard',
            iframe_src: primaryEmbedUrl
        });

        // 2. Query VidBasic ?json endpoint for all iframe mirrors
        try {
            const jsonUrl = `${primaryEmbedUrl}?json`;
            const jsonBody = await client.get(jsonUrl, { 'Referer': url });
            if (jsonBody) {
                const mirrorMap = JSON.parse(jsonBody);
                for (const [provider, mirrorUrl] of Object.entries(mirrorMap)) {
                    if (mirrorUrl && typeof mirrorUrl === 'string') {
                        const name = provider.charAt(0).toUpperCase() + provider.slice(1);
                        servers.push({
                            name,
                            provider: provider.toLowerCase(),
                            iframe_src: mirrorUrl
                        });
                    }
                }
            }
        } catch (jsonErr) {
            // Fallback: parse server mirrors from embed player DOM
            try {
                const embedHtml = await client.getEmbedHtml(primaryEmbedUrl, url);
                if (embedHtml) {
                    const serverMatches = [...embedHtml.matchAll(/<li[^>]*class=["'][^"']*linkserver[^"']*["'][^>]*data-provider=["']?([^"'>\s]+)?["']?[^>]*data-video=["']?([^"'>\s]+)?["']?[^>]*>([\s\S]*?)<\/li>/gi)];
                    for (const sm of serverMatches) {
                        const provider = (sm[1] || '').trim();
                        let videoSrc = (sm[2] || '').trim();
                        const serverName = sm[3].replace(/<[^>]+>/g, '').trim();

                        if (videoSrc.startsWith('/')) {
                            const parsedEmbed = new URL(primaryEmbedUrl);
                            videoSrc = `${parsedEmbed.origin}${videoSrc}`;
                        }

                        if (!servers.some(s => s.iframe_src === videoSrc)) {
                            servers.push({
                                name: serverName,
                                provider: provider.toLowerCase(),
                                iframe_src: videoSrc
                            });
                        }
                    }
                }
            } catch {}
        }
    }

    // Fallback: extract page-level servers from .muti_link
    const pageServerMatches = [...epHtml.matchAll(/<li[^>]*class=["']([^"']*)["'][^>]*data-video=["']([^"']+)["'][^>]*>([\s\S]*?)<\/li>/gi)];
    for (const psm of pageServerMatches) {
        const rawName = psm[3].replace(/<[^>]+>/g, '').trim();
        let vUrl = psm[2].trim();
        if (vUrl.startsWith('//')) vUrl = `https:${vUrl}`;
        if (!servers.some(s => s.iframe_src === vUrl)) {
            servers.push({
                name: rawName,
                provider: psm[1].trim().toLowerCase(),
                iframe_src: vUrl
            });
        }
    }

    return {
        episode_number: episodeNumber,
        episode_title: episodeTitle,
        episode_slug: episodeSlug,
        episode_url: url,
        primary_iframe: primaryEmbedUrl,
        download_url: downloadUrl,
        servers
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
    console.log(`        🎬 ASIANC.ID EPISODE STREAM & DOWNLOAD       `);
    console.log(`======================================================`);
    console.log(`- Target: ${target}\n`);

    resolveEpisodeStream(target).then(res => {
        console.log(`[Stream] ✅ Resolved Episode: "${res.episode_title}" (#${res.episode_number})`);
        console.log(`- Primary Iframe: ${res.primary_iframe}`);
        console.log(`- Download Link:  ${res.download_url || 'Via embed players (Vidhide/Streamwish)'}`);
        console.log(`- Available Servers (${res.servers.length}):`);
        for (const s of res.servers) {
            console.log(`  * [${s.name}] (${s.provider}): ${s.iframe_src}`);
        }
        console.log(`======================================================\n`);
        console.log(JSON.stringify(res, null, 2));
    }).catch(err => {
        console.error('[Stream] Fatal error:', err);
        process.exit(1);
    });
}
