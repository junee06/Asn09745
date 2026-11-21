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
 * Parses drama cards from character listing pages (e.g. char-start-a.html)
 * or filter listing pages (/drama-list).
 */
export function parseCatalogItems(html) {
    if (!html) return [];
    const items = [];
    const seenSlugs = new Set();

    // Strategy 1: Check for filter-item cards (from /drama-list if present)
    const filterLiRegex = /<li[^>]*class=["']([^"']*filter-item[^"']*)["'][^>]*data-genre=["']?(\[[^"'>]*\])?["']?[^>]*>([\s\S]*?)<\/li>/gi;
    let foundFilterItems = false;

    for (const match of html.matchAll(filterLiRegex)) {
        foundFilterItems = true;
        const classNames = match[1] || '';
        const rawGenres = match[2] || '[]';
        const innerHtml = match[3] || '';

        const aMatch = innerHtml.match(/<a[^>]*href=["']([^"']*\/drama-detail\/[^"']+)["'][^>]*title=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/i) ||
                      innerHtml.match(/<a[^>]*href=["']([^"']*\/drama-detail\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!aMatch) continue;

        const href = aMatch[1].trim();
        const slug = href.replace(/^.*\/drama-detail\//, '').replace(/\/$/, '').trim();
        if (!slug || seenSlugs.has(slug)) continue;
        seenSlugs.add(slug);

        const rawTitle = cleanText(aMatch[2] || aMatch[3]);
        const yearMatch = rawTitle.match(/\((\d{4})\)$/) ||
                          innerHtml.match(/<span class=["']year["'][^>]*>(\d{4})<\/span>/i) ||
                          classNames.match(/year_(\d{4})/i);
        const year = yearMatch ? parseInt(yearMatch[1], 10) : null;
        const cleanTitle = rawTitle.replace(/\s*\(\d{4}\)$/, '').trim() || rawTitle;

        const countryMatch = classNames.match(/country_(\d+)/i);
        const countryId = countryMatch ? countryMatch[1] : null;
        const country = countryId && COUNTRY_MAP[countryId] ? COUNTRY_MAP[countryId] : null;

        const isCompleted = classNames.includes('status_completed');
        const isOngoing = classNames.includes('status_ongoing');
        const status = isOngoing ? 'Ongoing' : (isCompleted ? 'Completed' : null);

        let genreIds = [];
        try {
            genreIds = JSON.parse(rawGenres);
        } catch {}
        const genres = Array.isArray(genreIds)
            ? genreIds.map(gid => GENRE_MAP[String(gid)]).filter(Boolean)
            : [];

        const imgMatch = innerHtml.match(/<img[^>]*data-original=["']([^"']+)["']/i) ||
                         innerHtml.match(/<img[^>]*src=["']([^"']+)["']/i);
        let posterUrl = imgMatch ? imgMatch[1].trim() : null;
        if (posterUrl && posterUrl.includes('background.jpg')) posterUrl = null;

        const fullUrl = href.startsWith('http') ? href : `${BASE_URL}${href.startsWith('/') ? '' : '/'}${href}`;

        items.push({
            id: slug,
            slug,
            title: cleanTitle,
            original_title: rawTitle,
            url: fullUrl,
            poster_url: posterUrl,
            year,
            country_id: countryId ? parseInt(countryId, 10) : null,
            country,
            status,
            genre_ids: genreIds,
            genres
        });
    }

    if (foundFilterItems && items.length > 0) {
        return items;
    }

    // Strategy 2: Parse standard list-episode-item <li> cards (char-start-{char}.html pages)
    const mainUlMatch = html.match(/<ul[^>]*class=["'][^"']*list-episode-item[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i);
    const scopeHtml = mainUlMatch ? mainUlMatch[1] : html;

    const cardLiRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    for (const match of scopeHtml.matchAll(cardLiRegex)) {
        const liContent = match[1];
        if (!liContent.includes('/drama-detail/')) continue;

        const aMatch = liContent.match(/<a[^>]*href=["']([^"']*\/drama-detail\/[^"']+)["'][^>]*title=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/i) ||
                      liContent.match(/<a[^>]*href=["']([^"']*\/drama-detail\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!aMatch) continue;

        const href = aMatch[1].trim();
        const slug = href.replace(/^.*\/drama-detail\//, '').replace(/\/$/, '').trim();
        if (!slug || seenSlugs.has(slug)) continue;
        seenSlugs.add(slug);

        const titleText = cleanText(aMatch[2] || liContent.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] || aMatch[3]);
        const yearMatch = titleText.match(/\((\d{4})\)$/) || liContent.match(/<span class=["']year["'][^>]*>(\d{4})<\/span>/i);
        const year = yearMatch ? parseInt(yearMatch[1], 10) : null;
        const cleanTitle = titleText.replace(/\s*\(\d{4}\)$/, '').trim() || titleText;

        const imgMatch = liContent.match(/<img[^>]*data-original=["']([^"']+)["']/i) ||
                         liContent.match(/<img[^>]*src=["']([^"']+)["']/i);
        let posterUrl = imgMatch ? imgMatch[1].trim() : null;
        if (posterUrl && posterUrl.includes('background.jpg')) posterUrl = null;

        const fullUrl = href.startsWith('http') ? href : `${BASE_URL}${href.startsWith('/') ? '' : '/'}${href}`;

        items.push({
            id: slug,
            slug,
            title: cleanTitle,
            original_title: titleText,
            url: fullUrl,
            poster_url: posterUrl,
            year,
            country_id: null,
            country: null,
            status: null,
            genre_ids: [],
            genres: []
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

    // 0. Parse Schema.org JSON-LD structured metadata
    let jsonLdSeries = null;
    const jsonLdMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    for (const jm of jsonLdMatches) {
        try {
            const parsed = JSON.parse(jm[1]);
            if (Array.isArray(parsed)) {
                const found = parsed.find(item => item && (item['@type'] === 'TVSeries' || item['@type'] === 'Movie' || item['@type'] === 'VideoObject'));
                if (found) { jsonLdSeries = found; break; }
            } else if (parsed && (parsed['@type'] === 'TVSeries' || parsed['@type'] === 'Movie' || parsed['@type'] === 'VideoObject')) {
                jsonLdSeries = parsed;
                break;
            }
        } catch {}
    }

    // Title
    const titleMatch = html.match(/<div class=["']info["'][^>]*>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
                       html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = titleMatch ? cleanText(titleMatch[1]) : (cleanText(jsonLdSeries?.name) || '');

    // Poster URL
    const posterMatch = html.match(/<div class=["']thumb["'][^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["']/i) ||
                        html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
    const posterUrl = posterMatch ? posterMatch[1].trim() : (jsonLdSeries?.image || null);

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
    if (!synopsis && jsonLdSeries?.description) {
        synopsis = cleanText(jsonLdSeries.description);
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
    const country = extractMeta('Country') || jsonLdSeries?.countryOfOrigin?.name || null;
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
    if (genres.length === 0 && Array.isArray(jsonLdSeries?.genre)) {
        genres = jsonLdSeries.genre.map(g => cleanText(g)).filter(Boolean);
    }

    // Trailer URL (Priority: JSON-LD trailer.embedUrl -> DOM class="trailer" iframe -> YouTube embed)
    let trailerUrl = jsonLdSeries?.trailer?.embedUrl || null;

    if (!trailerUrl) {
        const trailerPos = html.toLowerCase().indexOf('class="trailer"');
        if (trailerPos !== -1) {
            const trailerSection = html.substring(trailerPos, trailerPos + 600);
            const ifrMatch = trailerSection.match(/<iframe[^>]*src=["']([^"']+)["']/i);
            if (ifrMatch) {
                trailerUrl = ifrMatch[1].trim();
            }
        }
    }

    if (!trailerUrl) {
        const anyYtMatch = html.match(/<iframe[^>]*src=["']((?:https?:)?\/\/(?:www\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/(?:embed\/)?[^"']+)["']/i);
        if (anyYtMatch) {
            trailerUrl = anyYtMatch[1].trim();
        }
    }

    if (trailerUrl && trailerUrl.startsWith('//')) {
        trailerUrl = `https:${trailerUrl}`;
    }

    // Cast, crew & rating from JSON-LD
    const actors = Array.isArray(jsonLdSeries?.actor)
        ? jsonLdSeries.actor.map(a => cleanText(a.name)).filter(Boolean)
        : [];
    const directors = Array.isArray(jsonLdSeries?.director)
        ? jsonLdSeries.director.map(d => cleanText(d.name)).filter(Boolean)
        : [];
    const rating = jsonLdSeries?.aggregateRating?.ratingValue
        ? parseFloat(jsonLdSeries.aggregateRating.ratingValue)
        : null;
    const ratingCount = jsonLdSeries?.aggregateRating?.ratingCount
        ? parseInt(jsonLdSeries.aggregateRating.ratingCount, 10)
        : null;
    const datePublished = jsonLdSeries?.datePublished || null;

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
        directors,
        actors,
        rating,
        rating_count: ratingCount,
        date_published: datePublished,
        episodes
    };
}
