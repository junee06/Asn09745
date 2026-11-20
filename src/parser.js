import {
    BASE_URL,
    COUNTRY_MAP,
    STATUS_MAP,
    GENRE_MAP
} from './config.js';

/**
 * Normalizes text by removing HTML tags and excess whitespace.
 */
export function cleanText(str) {
    if (!str) return '';
    return str
        .replace(/<[^>]+>/g, ' ')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#039;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Parses all 19,333+ drama cards from the single /drama-list catalog page.
 */
export function parseCatalogItems(html) {
    if (!html) return [];
    const items = [];
    const itemRegex = /<li[^>]*class=["']([^"']*filter-item[^"']*)["'][^>]*data-genre=["']?(\[[^"'>]*\])?["']?[^>]*>([\s\S]*?)<\/li>/gi;

    for (const match of html.matchAll(itemRegex)) {
        const classNames = match[1] || '';
        const rawGenres = match[2] || '[]';
        const innerHtml = match[3] || '';

        // Extract URL & title
        const aMatch = innerHtml.match(/<a[^>]*href=["']([^"']*\/drama-detail\/[^"']+)["'][^>]*title=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/i) ||
                      innerHtml.match(/<a[^>]*href=["']([^"']*\/drama-detail\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!aMatch) continue;

        const href = aMatch[1].trim();
        const slug = href.replace(/^.*\/drama-detail\//, '').replace(/\/$/, '').trim();
        if (!slug) continue;

        const title = cleanText(aMatch[2] || aMatch[3]);
        const fullUrl = href.startsWith('http') ? href : `${BASE_URL}${href.startsWith('/') ? '' : '/'}${href}`;

        // Extract year
        const yearMatch = innerHtml.match(/<span class=["']year["'][^>]*>(\d{4})<\/span>/i) ||
                          classNames.match(/year_(\d{4})/i);
        const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

        // Extract country
        const countryMatch = classNames.match(/country_(\d+)/i);
        const countryId = countryMatch ? countryMatch[1] : null;
        const country = countryId && COUNTRY_MAP[countryId] ? COUNTRY_MAP[countryId] : null;

        // Extract status
        const isCompleted = classNames.includes('status_completed');
        const isOngoing = classNames.includes('status_ongoing');
        const status = isOngoing ? 'Ongoing' : (isCompleted ? 'Completed' : null);

        // Extract genres
        let genreIds = [];
        try {
            genreIds = JSON.parse(rawGenres);
        } catch {}
        const genres = Array.isArray(genreIds) 
            ? genreIds.map(gid => GENRE_MAP[String(gid)]).filter(Boolean)
            : [];

        items.push({
            id: slug,
            slug,
            title,
            url: fullUrl,
            year,
            country_id: countryId ? parseInt(countryId, 10) : null,
            country,
            status,
            genre_ids: genreIds,
            genres
        });
    }

    return items;
}

/**
 * Parses series detail page HTML (/drama-detail/${slug}).
 */
export function parseDramaDetail(html, canonicalUrl = '') {
    if (!html) return null;

    const slug = canonicalUrl ? canonicalUrl.replace(/^.*\/drama-detail\//, '').replace(/\/$/, '').trim() : '';

    // Title
    const titleMatch = html.match(/<div class=["']info["'][^>]*>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
                       html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = titleMatch ? cleanText(titleMatch[1]) : '';

    // Poster URL
    const posterMatch = html.match(/<div class=["']thumb["'][^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["']/i) ||
                        html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
    const posterUrl = posterMatch ? posterMatch[1].trim() : null;

    // Other names
    let otherNames = [];
    const otherNameMatch = html.match(/<p class=["']other_name["'][^>]*>([\s\S]*?)<\/p>/i);
    if (otherNameMatch) {
        const raw = cleanText(otherNameMatch[1].replace(/<span>.*?<\/span>/i, ''));
        otherNames = raw.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    }

    // Synopsis / Description
    let synopsis = null;
    const descMatch = html.match(/<p[^>]*>\s*<span>\s*Description:\s*<\/span>\s*<\/p>\s*<p>([\s\S]*?)<\/p>/i) ||
                      html.match(/<span>\s*Description:\s*<\/span>[\s\S]*?<p>([\s\S]*?)<\/p>/i);
    if (descMatch) {
        synopsis = cleanText(descMatch[1]);
    }

    // Metadata extraction helper
    const extractMeta = (label) => {
        const regex = new RegExp(`<p[^>]*>\\s*<span>\\s*${label}:?\\s*<\\/span>([\\s\\S]*?)<\\/p>`, 'i');
        const m = html.match(regex);
        return m ? cleanText(m[1]) : null;
    };

    const episodesCountStr = extractMeta('Episodes');
    const episodesCount = episodesCountStr ? (parseInt(episodesCountStr, 10) || null) : null;
    const duration = extractMeta('Duration');
    const contentRating = extractMeta('Content Rating');
    const airsOn = extractMeta('Airs On');
    const producer = extractMeta('Producer');
    const country = extractMeta('Country');
    const status = extractMeta('Status');
    const releasedYearStr = extractMeta('Released');
    const releaseYear = releasedYearStr ? (parseInt(releasedYearStr, 10) || null) : null;

    // Genres
    let genres = [];
    const genreMatch = html.match(/<p[^>]*>\s*<span>\s*Genre:\s*<\/span>([\s\S]*?)<\/p>/i);
    if (genreMatch) {
        genres = [...genreMatch[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
            .map(m => cleanText(m[1]))
            .filter(Boolean);
    }

    // Trailer
    const trailerMatch = html.match(/<iframe[^>]*class=["'][^"']*trailer[^"']*["'][^>]*src=["']([^"']+)["']/i) ||
                         html.match(/<a[^>]*href=["'](https?:\/\/(?:www\.)?youtube\.com\/[^\s"']+)["'][^>]*>/i);
    const trailerUrl = trailerMatch ? trailerMatch[1].trim() : null;

    // Episodes list (from ul.list-episode)
    const episodes = [];
    const epUlMatch = html.match(/<ul[^>]*class=["'][^"']*list-episode[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i);
    if (epUlMatch) {
        const epLiRegex = /<li[^>]*>[\s\S]*?<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/li>/gi;
        for (const epMatch of epUlMatch[1].matchAll(epLiRegex)) {
            const epHref = epMatch[1].trim();
            const epInner = epMatch[2] || '';

            const epSlug = epHref.replace(/^.*\//, '').replace(/\.html$/, '').trim();
            const epUrl = epHref.startsWith('http') ? epHref : `${BASE_URL}${epHref.startsWith('/') ? '' : '/'}${epHref}`;

            // Episode title
            const epTitleMatch = epInner.match(/<h3[^>]*class=["']title["'][^>]*>([\s\S]*?)<\/h3>/i);
            const epTitle = epTitleMatch ? cleanText(epTitleMatch[1]) : cleanText(epInner);

            // Subtitle type (SUB / RAW / DUB)
            const typeMatch = epInner.match(/<span[^>]*class=["']type\s+([^"']+)["'][^>]*>([\s\S]*?)<\/span>/i);
            const epType = typeMatch ? cleanText(typeMatch[1] || typeMatch[2]) : 'SUB';

            // Air time / time ago
            const timeMatch = epInner.match(/<span[^>]*class=["']time["'][^>]*>([\s\S]*?)<\/span>/i);
            const timeAgo = timeMatch ? cleanText(timeMatch[1]) : null;

            // Episode number
            const numMatch = epSlug.match(/-episode-(\d+)/i) || epTitle.match(/Episode\s+(\d+)/i);
            const episodeNumber = numMatch ? parseInt(numMatch[1], 10) : null;

            episodes.push({
                episode_number: episodeNumber,
                title: epTitle,
                slug: epSlug,
                url: epUrl,
                type: epType,
                time_ago: timeAgo
            });
        }
    }

    // Sort episodes ascending (episode 1, 2, ... N)
    episodes.sort((a, b) => (a.episode_number || 0) - (b.episode_number || 0));

    return {
        id: slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        title,
        slug: slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        url: canonicalUrl,
        other_names: otherNames,
        poster_url: posterUrl,
        synopsis,
        country,
        status: status || 'Completed',
        release_year: releaseYear,
        episodes_count: episodesCount || episodes.length,
        total_episodes_available: episodes.length,
        duration,
        content_rating: contentRating,
        airs_on: airsOn,
        original_network: producer,
        genres,
        trailer_url: trailerUrl,
        episodes
    };
}
