import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const CATALOG_DIR = path.join(DATA_DIR, 'catalog');
export const ENRICHED_DIR = path.join(DATA_DIR, 'enriched');
export const EPISODES_DIR = path.join(DATA_DIR, 'episodes');
export const CHECKPOINT_PATH = path.join(DATA_DIR, 'checkpoint.json');
export const COOKIE_JAR_PATH = path.join(DATA_DIR, 'cookies.txt');
export const CATALOG_FILE = path.join(CATALOG_DIR, 'asianc_catalog.json');

export const BASE_URL = 'https://asianc.id';
export const DRAMA_LIST_URL = `${BASE_URL}/drama-list`;

// All 27 character routes: # (other), A through Z
export const CATALOG_CHARS = [
    'other', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i',
    'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's',
    't', 'u', 'v', 'w', 'x', 'y', 'z'
];

export function getDramaListCharUrl(char) {
    const clean = String(char).toLowerCase().trim();
    const c = clean === '#' ? 'other' : clean;
    return `${BASE_URL}/drama-list/char-start-${c}.html`;
}

export const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'same-origin'
};

// Safe GitHub file partition size limit: 85 MB (GitHub hard limit is 100 MB)
export const MAX_PART_SIZE_BYTES = 85 * 1024 * 1024;

// Catalog partition size limit: 75 MB per catalog file
export const MAX_CATALOG_PART_BYTES = 75 * 1024 * 1024;

// Rate limiting & network timeouts
export const DEFAULT_DELAY_MS = 250;
export const TIMEOUT_MS = 25000;
export const MAX_RETRIES = 3;

// Cloudflare challenge cooldown: default 12 minutes (within 10-15m)
export const DEFAULT_COOLDOWN_MS = (process.env.CLOUDFLARE_COOLDOWN_MINS 
    ? parseFloat(process.env.CLOUDFLARE_COOLDOWN_MINS) 
    : 12) * 60 * 1000;

// AES-256-CBC Decryption keys for VidBasic HLS player stream sources
export const VIDBASIC_AES_KEY = '94588293375053432799222445521289';
export const VIDBASIC_AES_IV = '5259228356829423';

// Country ID lookup mapping
export const COUNTRY_MAP = {
    '1': 'Korean',
    '2': 'Japanese',
    '3': 'Taiwanese',
    '4': 'Hong Kong',
    '5': 'Chinese',
    '6': 'Thailand',
    '7': 'Indian',
    '8': 'American',
    '9': 'Other Asia'
};

// Status lookup mapping
export const STATUS_MAP = {
    'ongoing': 'Ongoing',
    'completed': 'Completed'
};

// Genre ID lookup mapping
export const GENRE_MAP = {
    '1': 'Accident', '2': 'Action', '3': 'Adventure', '4': 'Alien', '5': 'Amnesia',
    '6': 'Ancient legend', '7': 'Animals', '8': 'Animation', '9': 'Arthouse', '10': 'Artificial Intelligence',
    '11': 'Biography', '12': 'BL', '13': 'Black Magic', '14': 'Bodyguard', '15': 'Bromance',
    '16': 'Brotherhood', '17': 'Business', '18': 'Car Racing', '19': 'Chef', '20': 'Co-habitation',
    '21': 'Comedy', '22': 'Coming of Age', '23': 'Conspiracy', '24': 'Contract Relationship', '25': 'Cooking',
    '26': 'Corruption', '27': 'Crime', '28': 'Cross-Dressing', '29': 'Cybersecurity', '30': 'Dance',
    '31': 'Dark Humor', '32': 'Death', '33': 'Detective', '34': 'Disaster', '35': 'Divorce',
    '36': 'Documentary', '37': 'Drama', '38': 'Eco-Friendly', '39': 'Economics', '40': 'Enemies to Lovers',
    '41': 'Espionage', '42': 'Family', '43': 'Fantasy', '44': 'Fashion', '45': 'Female Centric',
    '46': 'Fighter', '47': 'First Love', '48': 'Food', '49': 'Found Family', '50': 'Friendship',
    '51': 'Gaming', '52': 'Ghost', '53': 'GL', '54': 'Government', '55': 'Hate to Love',
    '56': 'Healing', '57': 'Heist', '58': 'Historical', '59': 'Horror', '60': 'Hospital',
    '61': 'Hostage', '62': 'Human', '63': 'Idol', '64': 'Investigation', '65': 'Journalism',
    '66': 'Kidnapping', '67': 'Law', '68': 'Legal', '69': 'LGBTQ+', '70': 'Life',
    '71': 'Love Triangle', '72': 'Mafia', '73': 'Magic', '74': 'Manga', '75': 'Martial Arts',
    '76': 'Mature', '77': 'Medical', '78': 'Melodrama', '79': 'Military', '80': 'Miniseries',
    '81': 'Misunderstanding', '82': 'Monster', '83': 'Music', '84': 'Musical', '85': 'Mystery',
    '86': 'Mythology', '87': 'Neighbours', '88': 'Noir', '89': 'Office Romance', '90': 'Old Lovers Reunion',
    '91': 'Omnibus', '92': 'Online Gaming', '93': 'Paranormal', '94': 'Period Drama', '95': 'Phobia',
    '96': 'Pilot', '97': 'Police', '98': 'Political', '99': 'Possession', '100': 'Prison',
    '101': 'Producer', '102': 'Psychological', '103': 'Rebellion', '104': 'Reincarnation', '105': 'Relationship',
    '106': 'Rescue', '107': 'Revenge', '108': 'Rich Guy Poor Girl', '109': 'Robbery', '110': 'Robot',
    '111': 'Romance', '112': 'Romantic Comedy', '113': 'Royalty', '114': 'Runaway', '115': 'School',
    '116': 'School Bullying', '117': 'Sci-Fi', '118': 'Secret Agent', '119': 'Secret Identity', '120': 'Sismance',
    '121': 'Sitcom', '122': 'Space', '123': 'Special Power', '124': 'Sports', '125': 'Spy',
    '126': 'Stalker', '127': 'Steamy Romance', '128': 'Supernatural', '129': 'Survival', '130': 'Suspense',
    '131': 'Teacher', '132': 'Teens', '133': 'Thriller', '134': 'Time Travel', '135': 'Tragedy',
    '136': 'Triad', '137': 'Undercover', '138': 'Unrequited Love', '139': 'Urban Fantasy', '140': 'Vampire',
    '141': 'Virtual Reality', '142': 'War', '143': 'Web Series', '144': 'Werewolf', '145': 'Witch',
    '146': 'Workplace', '147': 'Wuxia', '148': 'Xianxia', '149': 'Youth', '150': 'Zombie'
};
