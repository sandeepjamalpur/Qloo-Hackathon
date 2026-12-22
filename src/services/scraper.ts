import * as cheerio from 'cheerio';
import type { CulturalItem } from '@/types';
import type { GetTransportOptionsInput, TransportOptions, UnifiedSearchCategory } from '@/types/schemas';

const USER_AGENT =
  'KALA-CulturalDiscovery/1.0 (https://github.com/sandeepjamalpur/Qloo-Hackathon; contact@kala.local)';
const FALLBACK_IMAGE = 'https://placehold.co/800x600.png';
const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | undefined {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T): T {
  if (memoryCache.size > 200) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

async function fetchWithTimeout(url: string, timeoutMs = 10000): Promise<Response> {
  return fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
}

async function fetchJson<T>(url: string, timeoutMs = 10000, retries = 1): Promise<T | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchWithTimeout(url, timeoutMs);
      if (res.ok) return (await res.json()) as T;
      if (res.status !== 429 && res.status < 500) return null;
    } catch {
      // Retry transient timeout/network error once
    }
    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return null;
}

async function fetchHtml(url: string, timeoutMs = 10000): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('html')) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function cleanText(raw: string): string {
  return raw
    .replace(/\[\d+\]/g, '')
    .replace(/\[citation needed\]/gi, '')
    .replace(/\[note \d+\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(text: string, maxLen = 360): string {
  const cleaned = cleanText(text);
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastPeriod = sliced.lastIndexOf('.');
  if (lastPeriod > maxLen * 0.55) {
    return sliced.slice(0, lastPeriod + 1);
  }
  const lastSpace = sliced.lastIndexOf(' ');
  return `${sliced.slice(0, lastSpace > 0 ? lastSpace : maxLen).trim()}…`;
}

function isBadImageUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    !url ||
    lower.endsWith('.svg') ||
    lower.endsWith('.svg.png') ||
    lower.includes('flag_of_') ||
    lower.includes('seal_of_') ||
    lower.includes('coat_of_arms') ||
    lower.includes('emblem_of_') ||
    lower.includes('emblem_') ||
    lower.includes('locator_map') ||
    lower.includes('maps.wikimedia.org') ||
    lower.includes('map_of_') ||
    lower.includes('distribution.png') ||
    lower.includes('location_map') ||
    lower.includes('icon') ||
    lower.includes('logo') ||
    lower.includes('commons-logo') ||
    lower.includes('wikimedia-button') ||
    lower.includes('wikimedia-logo') ||
    lower.includes('poweredby_mediawiki') ||
    lower.includes('ambox') ||
    lower.includes('padlock') ||
    lower.includes('disambig')
  );
}

interface WikiSearchPage {
  pageid: number;
  title: string;
  index?: number;
  description?: string;
  extract?: string;
  fullurl?: string;
  thumbnail?: { source: string; width: number; height: number };
}

interface WikiApiSearchResponse {
  query?: {
    pages?: Record<string, WikiSearchPage>;
  };
}

export interface ScrapedPageDetails {
  title: string;
  url: string;
  description: string;
  shortDesc: string;
  image?: string;
  region?: string;
  month?: string;
  diet?: 'veg' | 'non-veg';
  festivalType?: 'Religious' | 'Seasonal' | 'Cultural' | 'National';
  infobox: Record<string, string>;
  sections: Record<string, string>;
}

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Puducherry',
  'Chandigarh',
  'Lakshadweep',
  'Andaman and Nicobar Islands',
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const NON_VEG_KEYWORDS = /\b(chicken|mutton|lamb|goat|beef|pork|fish|prawn|shrimp|crab|seafood|egg|eggs|meat|keema|bacon|ham|duck|turkey|lobster)\b/i;

const MIN_RESULTS = 5;
const MAX_RESULTS = 12;

const STATE_ALIASES: Record<string, string[]> = {
  'Telangana': ['telangana', 'hyderabad', 'hyderabadi', 'warangal', 'deccan', 'nizam', 'telugu'],
  'Andhra Pradesh': ['andhra pradesh', 'andhra', 'telugu', 'vijayawada', 'visakhapatnam', 'guntur', 'tirupati', 'rayalaseema'],
  'Tamil Nadu': ['tamil nadu', 'tamil', 'chennai', 'madras', 'madurai', 'chettinad', 'thanjavur', 'coimbatore', 'kanchipuram'],
  'Karnataka': ['karnataka', 'kannada', 'bengaluru', 'bangalore', 'mysore', 'mysuru', 'udupi', 'mangalore', 'mangalorean', 'coorg'],
  'Kerala': ['kerala', 'malabar', 'malayali', 'kochi', 'cochin', 'travancore', 'thrissur', 'thiruvananthapuram', 'trivandrum'],
  'Maharashtra': ['maharashtra', 'maharashtrian', 'marathi', 'mumbai', 'bombay', 'pune', 'kolhapur', 'kolhapuri', 'konkan', 'nagpur'],
  'Gujarat': ['gujarat', 'gujarati', 'kathiawadi', 'ahmedabad', 'surat', 'vadodara', 'kutch'],
  'Punjab': ['punjab', 'punjabi', 'amritsar', 'amritsari', 'ludhiana', 'patiala'],
  'Rajasthan': ['rajasthan', 'rajasthani', 'jaipur', 'udaipur', 'jodhpur', 'jaisalmer', 'marwari', 'mewar'],
  'Uttar Pradesh': ['uttar pradesh', 'awadh', 'awadhi', 'lucknow', 'lucknowi', 'varanasi', 'banaras', 'banarasi', 'agra', 'mathura', 'mughlai'],
  'West Bengal': ['west bengal', 'bengal', 'bengali', 'kolkata', 'calcutta', 'darjeeling'],
  'Jammu and Kashmir': ['jammu and kashmir', 'kashmir', 'kashmiri', 'srinagar', 'jammu'],
  'Odisha': ['odisha', 'orissa', 'odia', 'oriya', 'puri', 'bhubaneswar', 'cuttack'],
  'Bihar': ['bihar', 'bihari', 'patna', 'bhojpuri', 'maithili'],
  'Assam': ['assam', 'assamese', 'guwahati'],
  'Goa': ['goa', 'goan', 'panaji'],
  'Delhi': ['delhi', 'old delhi', 'new delhi'],
};

function getStateTerms(place: string): string[] {
  return STATE_ALIASES[place] || [place.toLowerCase()];
}

function matchesStateText(place: string, text: string): boolean {
  const lower = text.toLowerCase();
  return getStateTerms(place).some((term) =>
    new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)
  );
}

function detectRegionFromText(text: string): string | undefined {
  let bestState: string | undefined;
  let bestIndex = Infinity;
  for (const state of INDIAN_STATES) {
    const match = new RegExp(`\\b${state}\\b`, 'i').exec(text);
    if (match && match.index < bestIndex) {
      bestIndex = match.index;
      bestState = state;
    }
  }
  if (bestState) return bestState;
  if (/\b(hyderabad|hyderabadi)\b/i.test(text)) return 'Telangana';
  if (/\b(mumbai|pune|maharashtrian)\b/i.test(text)) return 'Maharashtra';
  if (/\b(kolkata|bengali|calcutta)\b/i.test(text)) return 'West Bengal';
  if (/\b(chennai|madurai|tamil)\b/i.test(text)) return 'Tamil Nadu';
  if (/\b(jaipur|udaipur|jodhpur|rajasthani)\b/i.test(text)) return 'Rajasthan';
  if (/\b(bengaluru|bangalore|mysore|mysuru|kannada)\b/i.test(text)) return 'Karnataka';
  if (/\b(amritsar|ludhiana|punjabi)\b/i.test(text)) return 'Punjab';
  if (/\b(varanasi|agra|lucknow|ayodhya)\b/i.test(text)) return 'Uttar Pradesh';
  if (/\b(kochi|thiruvananthapuram|trivandrum|malayali)\b/i.test(text)) return 'Kerala';
  if (/\b(ahmedabad|surat|gujarati)\b/i.test(text)) return 'Gujarat';
  if (/\b(kashmir|kashmiri|srinagar)\b/i.test(text)) return 'Jammu and Kashmir';
  return undefined;
}

function detectMonthFromText(text: string): string | undefined {
  const found = MONTHS.filter((m) => new RegExp(`\\b${m}\\b`, 'i').test(text));
  if (found.length === 0) return undefined;
  return found.slice(0, 2).join('/');
}

function detectDiet(title: string, text: string): 'veg' | 'non-veg' {
  const combined = `${title} ${text}`;
  if (/\b(vegetarian|vegan|plant-based)\b/i.test(combined) && !NON_VEG_KEYWORDS.test(title)) {
    return 'veg';
  }
  if (NON_VEG_KEYWORDS.test(title) || NON_VEG_KEYWORDS.test(text.slice(0, 500))) {
    return 'non-veg';
  }
  return 'veg';
}

function detectFestivalType(text: string): 'Religious' | 'Seasonal' | 'Cultural' | 'National' {
  if (/\b(republic day|independence day|gandhi jayanti|national holiday|national festival)\b/i.test(text)) {
    return 'National';
  }
  if (/\b(harvest|spring|autumn|winter|monsoon|solstice|equinox|seasonal)\b/i.test(text)) {
    return 'Seasonal';
  }
  if (/\b(hindu|sikh|muslim|islamic|christian|jain|buddhist|deity|goddess|lord|temple|puja|eid|diwali|christmas)\b/i.test(text)) {
    return 'Religious';
  }
  return 'Cultural';
}

/**
 * Strict content-based category classifier.
 * Determines an article's true category solely from its own title, description,
 * lead sentence, and infobox — never from the user's search query.
 */
export function classifyItemCategory(
  title: string,
  description: string,
  shortDesc = '',
  infobox: Record<string, string> = {}
): string {
  const titleLower = title.toLowerCase();
  const shortLower = shortDesc.toLowerCase();
  const leadSentence = description.split(/(?<=[.!?])\s+/)[0]?.toLowerCase() || '';
  const leadChunk = description.slice(0, 320).toLowerCase();
  const infoboxKeys = Object.keys(infobox).map((k) => k.toLowerCase());

  const hasInfoboxKey = (keys: string[]) => keys.some((k) => infoboxKeys.some((ik) => ik.includes(k)));

  // 0. TOWNS / CITIES / TOURIST DESTINATIONS (must NOT be misclassified as 'Temple' when called "temple town", "holy city", etc.)
  const hasExplicitTempleTitle = /\b(temple|mandir|kovil|gurudwara|gurdwara|shrine|jyotirlinga|mahabodhi|lotus temple|harmandir sahib|golden temple|somnath temple|meenakshi temple)\b/.test(titleLower);
  const isSettlementOrDestination =
    /\b(tourist destination|city in|town in|village in|municipality in|district in|hill station|coastal town|beach town|temple town|temple city|pilgrimage town|holy city|pilgrimage city|port city|capital city|state in|union territory)\b/.test(shortLower) ||
    /\b(is a|is an)\s+(?:[a-z0-9,\-\s]{0,50})?(temple town|temple city|temple village|pilgrimage town|holy city|coastal town|beach town|hill station|tourist destination|municipality|town|city|village|district)\b/.test(leadSentence);
  if (isSettlementOrDestination && !hasExplicitTempleTitle) {
    return 'Place';
  }

  // 1. TEMPLE / SACRED SHRINE (strict signals — exclude trains, blasts, cars, festivals, boards, cities)
  const isNotTemple = /\b(mail|express|train|railway|station|blast|blasts|bombing|attack|shooting|riot|massacre|temple car|chariot|treasure|festival|festivals of|architecture of|trust|board|committee|corridor|controversy|dispute|case|verdict|film|movie|song|album|book|town|city|municipality|district|constituency)\b/.test(`${titleLower} ${shortLower}`);
  const templeInfobox = hasInfoboxKey(['deity', 'affiliation', 'gopuram']) &&
    /\b(temple|mandir|kovil|gurudwara|gurdwara|shrine|jyotirlinga|peeth|matha|stupa|pagoda|monastery)\b/.test(`${titleLower} ${shortLower} ${leadChunk}`);
  const templeTitle = /\b(temple|mandir|kovil|gurudwara|gurdwara|shrine|jyotirlinga|dham|mahakal|somnath|kashi vishwanath|meenakshi|tirumala venkateswara|tirupati balaji|padmanabhaswamy|vaishno devi|akshardham|jagannath puri|brihadeeswarar|ranganathaswamy|kailasanathar|kamakhya|kedarnath|badrinath|siddhivinayak|harmandir sahib|golden temple|subramaniya swamy|narasimhaswamy|swaminatha swamy|mahabodhi|lotus temple)\b/.test(titleLower);
  const templeLead = /\b(is a|is an|are a|refers to a)\s+(?:[a-z0-9,\-\s]{0,45})?(temple|mandir|kovil|gurudwara|gurdwara|shrine|jyotirlinga|pagoda|monastery|stupa)\b(?!\s*(?:town|city|village|district|municipality|complex town|state))/.test(leadSentence) ||
    /\b(hindu temple|sikh temple|jain temple|buddhist temple|sun temple|cave temple|rock-cut temple|pilgrimage shrine|sacred shrine)\b/.test(`${shortLower} ${leadSentence}`);
  if (!isNotTemple && (templeTitle || templeInfobox || templeLead)) {
    return 'Temple';
  }

  // 2. FESTIVAL / CELEBRATION (strict signals)
  const festivalInfobox = hasInfoboxKey(['observed by', 'observances', 'next time', 'celebrations', '2025 date', '2026 date', '2027 date']) &&
    /\b(festival|holiday|celebration|puja|pooja|utsav|utsavam|mela|jatra|carnival|fair|observance|feast|eid|diwali|holi|pongal|onam|bihu|navaratri|navratri|dussehra|dashain|ugadi|baisakhi|vaisakhi|makar sankranti|raksha bandhan|janmashtami|shivaratri|chhath|ram navami|ganesh chaturthi|durga puja|rath yatra|kumbh|pushkar|hornbill|lohri|gudi padwa|vishu|thrissur pooram|hemis)\b/.test(`${titleLower} ${shortLower} ${leadChunk}`);
  const festivalTitle = /\b(festival|puja|pooja|utsav|utsavam|mela|jatra|pooram|pongal|onam|diwali|deepavali|holi|bihu|navaratri|navratri|dussehra|vijayadashami|janmashtami|shivaratri|chhath|lohri|baisakhi|vaisakhi|ugadi|vishu|makar sankranti|raksha bandhan|ganesh chaturthi|eid|ramadan|guru nanak jayanti|gandhi jayanti|republic day|independence day|karva chauth|basant panchami|thaipusam|gudi padwa)\b/.test(titleLower);
  const festivalLead = /\b(is a|is an|are)\s+(?:[a-z0-9,\-\s]{0,50})?(festival|holiday|celebration|annual observance|cultural fair|religious observance|harvest festival|spring festival|festival of)\b/.test(`${shortLower}. ${leadSentence}`);
  if ((festivalTitle || festivalInfobox || festivalLead) && !/\b(temple|mandir|dish|curry|sweet|dessert|recipe|village|town|city|district|film|movie|song)\b/.test(`${titleLower} ${shortLower}`)) {
    return 'Festival';
  }

  // 3. FOOD / DISH / CULINARY (strict signals)
  const foodInfobox = hasInfoboxKey(['main ingredients', 'serving temperature', 'course', 'cookbook', 'calories', 'variations']);
  const foodTitle = /\b(biryani|dosa|idli|sambar|rasam|curry|masala|tikka|tandoori|korma|vindaloo|rogan josh|nihari|haleem|pulao|pulav|khichdi|dal|daal|makhani|chole|bhature|rajma|paneer|samosa|pakora|bhaji|vada|pav|chaat|pani puri|bhel puri|golgappa|dhokla|khandvi|thepla|fafda|jalebi|gulab jamun|rasgulla|rasmalai|laddu|ladoo|barfi|halwa|kheer|payasam|mysore pak|modak|peda|sandesh|naan|roti|paratha|chapati|kulcha|puri|appam|uttapam|pongal|poha|upma|thali|lassi|chai|kulfi|momos|thukpa|pakhala|litti|chokha|gatte|ker sangri|undhiyu|puttu|kadala|fish curry|butter chicken|chicken 65|kebab|kebabs|kofta|paya|falooda|bhajiya|sabzi|chutney|raita|pickle|achar|parotta|pitha|shrikhand|ghee|butter|paneer|yogurt|curd|lassi|chaas|buttermilk)\b/.test(titleLower);
  const foodLead = /\b(is a|is an|are)\s+(?:[a-z0-9,\-\s]{0,55})?(dish|food|curry|stew|soup|dessert|sweet|snack|flatbread|bread|dumpling|rice dish|street food|breakfast|meal|pastry|beverage|drink|fermented|confection|condiment|appetizer|side dish|fritter|crepe|pancake|porridge|pilaf|noodle|meat dish|vegetarian dish|clarified butter|dairy product|cooking fat|spice|ingredient)\b/.test(`${shortLower}. ${leadSentence}`);
  const foodDesc = /\b(indian dish|south indian dish|north indian dish|traditional dish|popular dish|indian sweet|indian dessert|indian snack|indian bread|indian street food|food item|type of curry|rice-based dish|lentil dish)\b/.test(`${shortLower} ${leadChunk}`);
  const isNotFood = /\b(temple|mandir|company|corporation|limited|ltd|restaurant chain|supermarket|film|movie|masala film|cinema|genre|song|album|a cappella|vocal group|music group|band|comedy|web series|tv series|youtube|podcast|novel|book|brothers)\b/.test(`${titleLower} ${shortLower}`);
  if ((foodInfobox || foodTitle || foodLead || foodDesc) && !isNotFood) {
    return 'Food';
  }

  // 4. MUSIC / DANCE / PERFORMING ARTS
  if (/\b(music|dance|raga|instrument|classical dance|folk dance|singing|ghazal|qawwali|sitar|tabla|bharatanatyam|kathak|kuchipudi|odissi|manipuri|mohiniyattam|yakshagana)\b/.test(`${titleLower} ${shortLower} ${leadSentence}`)) {
    return 'Music';
  }

  // 5. DRESS / TEXTILE / ATTIRE
  if (/\b(sari|saree|garment|clothing|attire|dress|kurta|lehenga|sherwani|dhoti|textile|handloom|shawl|fabric|salwar|dupatta)\b/.test(`${titleLower} ${shortLower} ${leadSentence}`)) {
    return 'Dress';
  }

  // 6. PLACE / LANDMARK / CITY / MONUMENT (exclude non-place meta/company/person/politics/office/media/cuisine/event/crime articles)
  const isNonPlace = /\b(chief minister|prime minister|deputy chief minister|governor of|president of|cabinet minister|minister of|politician|statesman|member of parliament|member of legislative assembly|constituency|legislative assembly|legislative council|vidhan sabha|vidhan parishad|lok sabha|rajya sabha|political party|government of|high court|supreme court|ministry of|department of|commission|municipality election|princely state|former state|was a state|reorganisation act|movement|metro|rapid transit|railway station|airport|nizam of|nizam|maharaja|king of|queen of|emperor|empress|sultan|dynasty|empire|monarch|ruler|cuisine|recipe|company|corporation|enterprise|ltd\.|limited|person|actor|actress|cricketer|singer|musician|author|writer|historian|poet|journalist|scientist|doctor|lawyer|judge|activist|leader|freedom fighter|biography|born \d{4}|served as|film|movie|television|tv series|web series|youtube|comedy show|reality show|talent show|talk show|podcast|video game|song|album|book|novel|university|college|school|hospital|emblem|flag|seal|coat of arms|architecture of|culture of|history of|cuisine of|religion in|tourism in|economy of|demographics of|politics of|geography of|military operation|armed conflict|battle of|massacre|riots|assassination|attack|attacks|terrorist|murder|rape|homicide|killing|crime|suicide|kidnapping|shooting|stabbing|crash|disaster|accident|earthquake|cyclone|pandemic|epidemic|covid|scandal|scam|election|treaty|agreement|incident|replicas|casino)\b|\bstate$/i.test(`${titleLower} ${shortLower} ${leadSentence}`);
  if (isNonPlace) {
    return 'Unknown';
  }

  // Require positive geographic / landmark / tourism evidence instead of blindly defaulting every article to 'Place'
  const isGenuinePlace = /\b(city|town|village|suburb|neighbourhood|neighborhood|district|indian state|state in india|union territory|tourist|destination|monument|memorial|fort|fortress|citadel|palace|mahal|haveli|castle|ruins|archaeological|heritage site|unesco|landmark|gate|gateway|tower|minar|minaret|bridge|lake|river|waterfall|falls|beach|island|bay|hill station|mountain|peak|hill|valley|plateau|desert|forest|cave|caves|ghat|ghats|park|national park|wildlife sanctuary|biosphere|reserve|garden|gardens|museum|art gallery|zoo|bazaar|market|chowk|square|observatory|mausoleum|tomb|stepwell|baori|baoli|cathedral|church|mosque|masjid|basilica|dargah|secretariat|dam|reservoir|backwaters|promenade)\b/.test(`${titleLower} ${shortLower} ${leadChunk}`);
  if (!isGenuinePlace) {
    return 'Unknown';
  }

  return 'Place';
}

export function detectCategory(
  title: string,
  description: string,
  contextHint?: { query?: string; place?: string; diet?: string }
): string {
  // Kept for backwards compatibility — delegates to strict content-based classifier.
  void contextHint;
  return classifyItemCategory(title, description);
}

function estimateNutrition(title: string, description: string, diet: 'veg' | 'non-veg') {
  const lower = `${title} ${description}`.toLowerCase();
  const isSweet = /\b(sweet|dessert|syrup|sugar|gulab|laddu|barfi|jalebi|halwa|kheer|rasgulla|mysore pak|payasam)\b/.test(lower);
  const isFried = /\b(fried|deep-fried|pakora|samosa|bhature|vada|puri|kachori|bhatura)\b/.test(lower);
  const isRice = /\b(biryani|pulao|rice|khichdi|pongal)\b/.test(lower);
  const isBread = /\b(dosa|roti|naan|paratha|idli|appam|uttapam|dhokla)\b/.test(lower);

  if (isSweet) {
    return { calories: 220, protein: '4g', carbs: '38g', fat: '7g', quantity: '2 pieces' };
  }
  if (isFried) {
    return { calories: 310, protein: '7g', carbs: '36g', fat: '15g', quantity: '1 plate' };
  }
  if (isRice) {
    return {
      calories: diet === 'non-veg' ? 460 : 370,
      protein: diet === 'non-veg' ? '24g' : '9g',
      carbs: '56g',
      fat: diet === 'non-veg' ? '16g' : '11g',
      quantity: '1 plate',
    };
  }
  if (isBread) {
    return { calories: 260, protein: '7g', carbs: '42g', fat: '7g', quantity: '1 serving' };
  }
  return {
    calories: diet === 'non-veg' ? 380 : 280,
    protein: diet === 'non-veg' ? '26g' : '11g',
    carbs: diet === 'non-veg' ? '14g' : '28g',
    fat: diet === 'non-veg' ? '22g' : '13g',
    quantity: '1 bowl',
  };
}

const FOREIGN_COUNTRIES_REGEX = /\b(bangladesh|sri lanka|nepal|pakistan|bhutan|afghanistan|china|chinese|japan|japanese|thailand|indonesia|malaysia|singapore|vietnam|myanmar|burma|tibet|united states|usa|united kingdom|england|scotland|canada|australia|france|germany|italy|spain|russia|turkey|iran|iraq|egypt|dubai|uae|saudi arabia|brazil|mexico|philippines|south korea|north korea|trincomalee|dhaka|karachi|lahore|kathmandu|colombo|gokarneshwor)\b/i;

function isIndianLocation(title: string, rawDesc: string, infobox: Record<string, string> = {}): boolean {
  const titleAndCountry = `${title} ${infobox['country'] || ''} ${infobox['sovereign state'] || ''}`;
  const countryField = (infobox['country'] || infobox['sovereign state'] || '').toLowerCase();
  // Explicit foreign country in infobox rejects immediately
  if (countryField && !countryField.includes('india') && FOREIGN_COUNTRIES_REGEX.test(countryField)) {
    return false;
  }
  // Explicit foreign country/city in title rejects immediately (e.g. "Gokarna, Bangladesh", "Trincomalee", "Gokarneshwor")
  if (FOREIGN_COUNTRIES_REGEX.test(title) && !/\bindia\b/i.test(title)) {
    return false;
  }
  const combined = `${titleAndCountry} ${infobox['state'] || ''} ${infobox['location'] || ''} ${infobox['region'] || ''} ${rawDesc}`;
  if (FOREIGN_COUNTRIES_REGEX.test(rawDesc.slice(0, 140)) && !/\b(india|indian)\b/i.test(combined)) {
    return false;
  }
  const hasIndianSignal =
    /\b(india|indian|hindu|sikh|jain|buddhist|andhra|arunachal|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|orissa|punjab|rajasthan|sikkim|tamil nadu|tamil|telangana|telugu|tripura|uttar pradesh|uttarakhand|west bengal|bengal|bengali|delhi|jammu|kashmir|ladakh|lakshadweep|puducherry|chandigarh|daman|diu|dadra|andaman|nicobar|mumbai|kolkata|chennai|bengaluru|bangalore|hyderabad|jaipur|varanasi|agra|madurai|kochi|amritsar|lucknow|pune|ahmedabad|surat|mysore|mysuru|udaipur|jodhpur|rishikesh|haridwar|hampi|gokarna|puri|ayodhya|pushkar|dwarka|somnath|tirupati|tirumala|shirdi|ujjain|khajuraho|goan|konkan|malabar|deccan)\b/i.test(combined);
  return hasIndianSignal;
}

function isDisambiguationOrMetaPage(page: WikiSearchPage): boolean {
  const title = page.title.toLowerCase();
  const desc = (page.description || '').toLowerCase();
  return (
    title.startsWith('list of ') ||
    title.startsWith('lists of ') ||
    title.startsWith('index of ') ||
    title.startsWith('outline of ') ||
    title.startsWith('category:') ||
    title.startsWith('emblem of ') ||
    title.startsWith('flag of ') ||
    title.startsWith('seal of ') ||
    title.startsWith('coat of arms') ||
    title.startsWith('architecture of ') ||
    title.startsWith('culture of ') ||
    title.startsWith('history of ') ||
    title.startsWith('cuisine of ') ||
    title.startsWith('tourism in ') ||
    title.startsWith('geography of ') ||
    title.startsWith('economy of ') ||
    title.startsWith('demographics of ') ||
    title.startsWith('politics of ') ||
    title.startsWith('religion in ') ||
    title.startsWith('transport in ') ||
    title.startsWith('education in ') ||
    title.startsWith('music of ') ||
    title.startsWith('cinema of ') ||
    title.includes('(disambiguation)') ||
    title.includes(' in film') ||
    title.includes(' (film)') ||
    title.includes(' (tv series)') ||
    title.includes(' (company)') ||
    desc.includes('topics referred to by the same term') ||
    desc.includes('wikimedia list article') ||
    desc.includes('indian state emblem') ||
    desc.includes('state symbol')
  );
}

async function searchWikipediaPages(query: string, limit = 10): Promise<WikiSearchPage[]> {
  const cacheKey = `wiki-search:${query.toLowerCase()}:${limit}`;
  const cached = getCached<WikiSearchPage[]>(cacheKey);
  if (cached) return cached;

  const url =
    'https://en.wikipedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: query,
      gsrlimit: String(Math.min(limit, 35)),
      gsrnamespace: '0',
      prop: 'pageimages|extracts|description|info',
      inprop: 'url',
      exintro: '1',
      explaintext: '1',
      exsentences: '4',
      piprop: 'thumbnail',
      pithumbsize: '800',
      format: 'json',
      origin: '*',
    }).toString();

  const data = await fetchJson<WikiApiSearchResponse>(url);
  const pages = Object.values(data?.query?.pages || {})
    .filter((p) => p && p.title && !isDisambiguationOrMetaPage(p))
    .sort((a, b) => (a.index ?? 999) - (b.index ?? 999));

  return setCached(cacheKey, pages);
}

export async function scrapeWikipediaPageHtml(title: string): Promise<ScrapedPageDetails | null> {
  const cacheKey = `wiki-html:${title.toLowerCase()}`;
  const cached = getCached<ScrapedPageDetails | null>(cacheKey);
  if (cached !== undefined) return cached;

  const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
  const html = await fetchHtml(pageUrl);
  if (!html) return setCached(cacheKey, null);

  const $ = cheerio.load(html);
  const infobox: Record<string, string> = {};

  $('.infobox tr').each((_, row) => {
    const label = cleanText($(row).find('th').first().text()).toLowerCase();
    const td = $(row).find('td').first().clone();
    td.find('br').replaceWith(', ');
    td.find('li').each((__, li) => {
      $(li).append(', ');
    });
    const val = cleanText(td.text()).replace(/,\s*,/g, ',').replace(/,\s*$/g, '').trim();
    if (label && val) {
      infobox[label] = val;
    }
  });

  const shortDesc = cleanText($('.shortdescription').first().text());

  // Extract full multi-paragraph lead text for richer overview
  const paragraphs: string[] = [];
  $('#mw-content-text .mw-parser-output > p').each((_, el) => {
    const text = cleanText($(el).text());
    if (text.length > 40 && paragraphs.length < 5) {
      paragraphs.push(text);
    }
  });

  const sections: Record<string, string> = {};
  $('#mw-content-text .mw-parser-output h2, #mw-content-text .mw-parser-output h3').each((_, heading) => {
    const headingText = cleanText($(heading).text().replace(/\[edit\]/gi, '')).toLowerCase();
    if (!headingText) return;
    const parts: string[] = [];
    let sibling = $(heading).parent().hasClass('mw-heading')
      ? $(heading).parent().next()
      : $(heading).next();
    let count = 0;
    while (sibling.length && count < 8) {
      if (
        sibling.is('h2, h3') ||
        sibling.hasClass('mw-heading2') ||
        sibling.hasClass('mw-heading3')
      ) {
        break;
      }
      if (sibling.is('p, ul, ol')) {
        if (sibling.is('ul, ol')) {
          sibling.find('li').each((__, li) => {
            const liText = cleanText($(li).text());
            if (liText.length > 2) parts.push(`• ${liText}`);
          });
        } else {
          const pText = cleanText(sibling.text());
          if (pText.length > 15) parts.push(pText);
        }
      }
      sibling = sibling.next();
      count++;
    }
    if (parts.length > 0) {
      sections[headingText] = parts.join('\n');
    }
  });

  let image = $('meta[property="og:image"]').attr('content');
  if (!image || isBadImageUrl(image)) {
    image = undefined;
    $('.infobox img').each((_, img) => {
      if (image) return;
      let src = $(img).attr('src') || '';
      if (src.startsWith('//')) src = `https:${src}`;
      const width = Number($(img).attr('width') || 0);
      if (src && width >= 120 && !isBadImageUrl(src)) {
        image = src;
      }
    });
  }

  const infoboxLocation =
    infobox['location'] ||
    infobox['address'] ||
    infobox['place of origin'] ||
    infobox['region or state'] ||
    infobox['region'] ||
    infobox['state'] ||
    infobox['origin'] ||
    infobox['observed by'] ||
    '';

  const infoboxDate =
    infobox['date'] ||
    infobox['2026 date'] ||
    infobox['2025 date'] ||
    infobox['celebrated'] ||
    infobox['observances'] ||
    '';

  const combinedText = `${paragraphs.join(' ')} ${Object.values(infobox).join(' ')}`;
  const region =
    detectRegionFromText(infoboxLocation) ||
    detectRegionFromText(paragraphs[0] || '') ||
    detectRegionFromText(combinedText);
  const month = detectMonthFromText(infoboxDate) || detectMonthFromText(paragraphs.join(' '));
  const ingredientsHint = `${infobox['main ingredients'] || ''} ${infobox['type'] || ''} ${paragraphs[0] || ''}`;
  const diet = detectDiet(title, ingredientsHint);
  const festivalType = detectFestivalType(combinedText);

  const result: ScrapedPageDetails = {
    title,
    url: pageUrl,
    description: paragraphs.join('\n\n'),
    shortDesc,
    image,
    region,
    month,
    diet,
    festivalType,
    infobox,
    sections,
  };

  return setCached(cacheKey, result);
}

export async function scrapeBestImageUrl(query: string): Promise<string> {
  const cacheKey = `img:${query.toLowerCase()}`;
  const cached = getCached<string>(cacheKey);
  if (cached) return cached;

  const wikiPages = await searchWikipediaPages(query, 3);
  for (const page of wikiPages) {
    const src = page.thumbnail?.source;
    if (src && !isBadImageUrl(src)) {
      return setCached(cacheKey, src);
    }
  }

  if (wikiPages[0]) {
    const details = await scrapeWikipediaPageHtml(wikiPages[0].title);
    if (details?.image && !isBadImageUrl(details.image)) {
      return setCached(cacheKey, details.image);
    }
  }

  const commonsUrl =
    'https://commons.wikimedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrsearch: `${query} India`,
      gsrlimit: '6',
      prop: 'imageinfo',
      iiprop: 'url|mime',
      iiurlwidth: '800',
      format: 'json',
      origin: '*',
    }).toString();

  interface CommonsResponse {
    query?: {
      pages?: Record<
        string,
        { title?: string; imageinfo?: Array<{ thumburl?: string; url?: string; mime?: string }> }
      >;
    };
  }

  const commonsData = await fetchJson<CommonsResponse>(commonsUrl);
  const commonsPages = Object.values(commonsData?.query?.pages || {});
  for (const p of commonsPages) {
    const info = p.imageinfo?.[0];
    const url = info?.thumburl || info?.url || '';
    const mime = info?.mime || '';
    if (
      url &&
      (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') &&
      !isBadImageUrl(url)
    ) {
      return setCached(cacheKey, url);
    }
  }

  return setCached(cacheKey, FALLBACK_IMAGE);
}

const GENERIC_TERMS = new Set([
  'food',
  'foods',
  'famous food',
  'indian food',
  'dishes',
  'dish',
  'street food',
  'temple',
  'temples',
  'famous temple',
  'famous temples',
  'festival',
  'festivals',
  'famous festival',
  'famous festivals',
  'place',
  'places',
  'famous place',
  'famous places',
  'monument',
  'monuments',
  'tourist place',
  'tourist places',
  'attraction',
  'attractions',
]);

function isGenericQuery(query: string): boolean {
  const lower = query.trim().toLowerCase();
  return !lower || GENERIC_TERMS.has(lower);
}

function buildSearchQuery(input: {
  query: string;
  place?: string;
  diet?: string;
  category?: UnifiedSearchCategory;
}): string {
  const q = input.query.trim();
  const generic = isGenericQuery(q);
  const place = input.place?.trim();
  const diet = input.diet?.trim().toLowerCase();
  const location = place || 'India';

  if (input.category === 'Temple') {
    if (generic) {
      return place ? `famous Hindu temple in ${place}` : 'famous Hindu temples in India';
    }
    return place ? `${q} ${place}` : q;
  }

  if (input.category === 'Festival') {
    if (generic) {
      return place ? `traditional festival celebrated in ${place} India` : 'major Hindu cultural festival India';
    }
    return place ? `${q} ${place}` : q;
  }

  if (input.category === 'Food') {
    if (generic) {
      const dietWord = diet === 'veg' ? 'vegetarian ' : diet === 'non-veg' ? 'chicken mutton biryani ' : '';
      return place ? `${dietWord}dish food ${place} India` : `${dietWord}traditional Indian dish food`;
    }
    const dietWord = diet === 'veg' ? ' vegetarian' : diet === 'non-veg' ? ' chicken OR mutton OR fish' : '';
    return `${q}${dietWord}${place ? ` ${place}` : ''}`;
  }

  if (input.category === 'Place') {
    if (generic) {
      return place
        ? `tourist attraction monument fort palace lake ${place} India`
        : 'famous tourist monument palace fort India';
    }
    return place ? `${q} ${place}` : q;
  }

  // Fallback when no explicit category is supplied
  if (generic) return `${q} ${location}`;
  return place ? `${q} ${place}` : q;
}

function buildFallbackQueries(input: {
  query: string;
  place?: string;
  diet?: string;
  category?: UnifiedSearchCategory;
}): string[] {
  const q = input.query.trim();
  const generic = isGenericQuery(q);
  const place = input.place?.trim();
  const diet = input.diet?.trim().toLowerCase();
  const aliases = place ? getStateTerms(place) : [];
  const primaryAlias = aliases[1] || place || 'India';
  const queries: string[] = [];

  if (input.category === 'Food') {
    const dietWord = diet === 'veg' ? 'vegetarian ' : diet === 'non-veg' ? 'chicken mutton fish meat ' : '';
    if (!generic && !place) {
      queries.push(`${q} varieties dishes India`);
      queries.push(`${q} ${dietWord}Indian dish`);
      queries.push(`popular ${dietWord}Indian dishes`);
    } else if (place) {
      queries.push(`${primaryAlias} ${dietWord}cuisine dish`);
      queries.push(`${place} ${dietWord}food dish`);
      queries.push(`South Indian ${dietWord}dish ${primaryAlias}`);
      queries.push(`${dietWord}curries sweets snacks ${place}`);
    } else {
      queries.push(`famous popular ${dietWord}Indian dishes cuisine`);
      queries.push(`${dietWord}Indian street food curry sweet`);
    }
  } else if (input.category === 'Temple') {
    if (!generic && !place) {
      queries.push(`famous Hindu temple India`);
      queries.push(`ancient mandir shrine India`);
    } else if (place) {
      queries.push(`Hindu temple ${place}`);
      queries.push(`mandir shrine ${primaryAlias}`);
    }
  } else if (input.category === 'Festival') {
    if (!generic && !place) {
      queries.push(`major Hindu festival India`);
      queries.push(`harvest cultural festival India`);
    } else if (place) {
      queries.push(`festival ${place}`);
      queries.push(`celebration puja utsavam ${primaryAlias}`);
    }
  } else if (input.category === 'Place') {
    if (!generic && !place) {
      queries.push(`famous tourist monuments palaces forts India`);
      queries.push(`UNESCO heritage site India`);
    } else if (place) {
      queries.push(`tourist places ${place}`);
      queries.push(`fort palace lake temple waterfall ${primaryAlias}`);
    }
  }

  return [...new Set(queries)];
}

async function fetchLivePopularityScores(titles: string[]): Promise<Map<string, number>> {
  const scores = new Map<string, number>();
  const unique = [...new Set(titles.filter(Boolean))];
  if (unique.length === 0) return scores;

  const missing: string[] = [];
  for (const t of unique) {
    const cached = getCached<number>(`pv:${t.toLowerCase()}`);
    if (cached !== undefined) {
      scores.set(t.toLowerCase(), cached);
    } else {
      missing.push(t);
    }
  }

  for (let i = 0; i < missing.length; i += 40) {
    const chunk = missing.slice(i, i + 40);
    const url =
      'https://en.wikipedia.org/w/api.php?' +
      new URLSearchParams({
        action: 'query',
        titles: chunk.join('|'),
        prop: 'pageviews',
        pvipdays: '14',
        redirects: '1',
        format: 'json',
        origin: '*',
      }).toString();

    interface PageviewsResp {
      query?: {
        pages?: Record<string, { title?: string; pageviews?: Record<string, number | null> }>;
      };
    }

    const data = await fetchJson<PageviewsResp>(url, 10000);
    for (const p of Object.values(data?.query?.pages || {})) {
      if (!p.title) continue;
      const total = Object.values(p.pageviews || {}).reduce<number>((sum, n) => sum + (n || 0), 0);
      setCached(`pv:${p.title.toLowerCase()}`, total);
      scores.set(p.title.toLowerCase(), total);
    }
  }

  return scores;
}

const GENERIC_FOOD_NOISE_REGEX = /^(varieties of |list of |gosht$|raita$|chutney$|pickle$|achar$|bread$|dessert$|crêpe$|crepe$|hors d'oeuvre$|staple food$|pilaf$|condiment$|spice$|curry$|cardamom$|ghee$|biscuit$|national dish$|buttermilk$|curd$|dahi \(curd\)$|foxtail millet$|falafel$|congee$|chhaang$|baking$|cafeteria$|bon appétit$|frybread$|turmeric$|cumin$|coriander$|clove$|cinnamon$|saffron$|ginger$|garlic$|onion$|potato$|tomato$|flour$|semolina$|lentil$|chickpea$|mustard$|fennel$|chili$|pepper$|coconut$|tamarind$|jaggery$|yogurt$|paneer$|butter$|oil$|cream$|milk$|egg$|meat$|chicken$|mutton$|lamb$|fish$|prawn$)|\bcooking$/i;

async function scrapeRegionalCuisinePages(place: string): Promise<WikiSearchPage[]> {
  const isAllIndia = !place || place.toLowerCase() === 'india';
  const candidates = isAllIndia
    ? ['Indian cuisine', 'North Indian cuisine', 'South Indian cuisine', 'Indian street food']
    : [`${place} cuisine`];
  if (!isAllIndia) {
    const aliases = getStateTerms(place);
    if (aliases[1]) candidates.push(`${aliases[1].charAt(0).toUpperCase() + aliases[1].slice(1)}i cuisine`);
    if (place === 'Telangana') candidates.push('Hyderabadi cuisine', 'Telugu cuisine');
    if (place === 'West Bengal') candidates.push('Bengali cuisine');
    if (place === 'Tamil Nadu') candidates.push('Tamil cuisine', 'Chettinad cuisine');
    if (place === 'Uttar Pradesh') candidates.push('Awadhi cuisine', 'Mughlai cuisine');
    if (place === 'Jammu and Kashmir') candidates.push('Kashmiri cuisine');
    if (place === 'Karnataka') candidates.push('Karnataka cuisine', 'Udupi cuisine');
    if (place === 'Punjab') candidates.push('Punjabi cuisine');
    if (place === 'Rajasthan') candidates.push('Rajasthani cuisine');
    if (place === 'Gujarat') candidates.push('Gujarati cuisine');
    if (place === 'Maharashtra') candidates.push('Maharashtrian cuisine');
    if (place === 'Kerala') candidates.push('Kerala cuisine');
    if (place === 'Goa') candidates.push('Goan cuisine');
    if (place === 'Andhra Pradesh') candidates.push('Andhra cuisine', 'Telugu cuisine');
    if (place === 'Bihar') candidates.push('Bihari cuisine');
    if (place === 'Odisha') candidates.push('Odia cuisine');
    if (place === 'Assam') candidates.push('Assamese cuisine');
  }

  const uniqueCandidates = [...new Set(candidates)];
  interface LinksResp {
    query?: { pages?: Record<string, { links?: Array<{ title: string }> }> };
  }
  const linksResponses = await Promise.all(
    uniqueCandidates.map((title) =>
      fetchJson<LinksResp>(
        'https://en.wikipedia.org/w/api.php?' +
          new URLSearchParams({
            action: 'query',
            titles: title,
            prop: 'links',
            plnamespace: '0',
            pllimit: '500',
            redirects: '1',
            format: 'json',
            origin: '*',
          }).toString(),
        12000
      )
    )
  );
  const nonFoodNavboxRegex = /\b(india|indian|cuisine|list of|district|state|city|river|language|people|history|culture|religion|temple|festival|telangana|hyderabad|andhra|vegetarian|non-vegetarian|breakfast|lunch|dinner|south india|north india|deccan|nizam|muslim|hindu|mughal|persian|bengal|punjab|gujarat|kerala|tamil|karnataka|maharashtra|odisha|film|movie|restaurant|bread|dessert|crêpe|crepe|hors d'oeuvre|appetizer|beverage|drink|snack|dish|food|curry|sauce|spice|rice|wheat|milk|sugar|oil|salt|water|tea|coffee|soup|salad|stew|conquest|sultanate|dynasty|empire|kingdom|battle|war|army|act,|regulation|sensex|banking|bank|economy|gdp|export|import|election|parliament|assembly|minister|president|governor|university|college|school|hospital|airport|railway|metro|highway|national|movement|independence|colonial|british|portuguese|french|huns|mughals)\b/i;
  const foodHintRegex = /\b(biryani|dosa|idli|sambar|rasam|curry|masala|tikka|tandoori|korma|rogan|nihari|haleem|pulao|pulav|khichdi|dal|daal|dalcha|chole|bhature|rajma|paneer|samosa|pakora|bhaji|vada|pav|chaat|puri|dhokla|khandvi|thepla|jalebi|gulab|rasgulla|rasmalai|laddu|barfi|halwa|kheer|phirni|firni|payasam|modak|peda|sandesh|naan|roti|paratha|parotta|chapati|kulcha|appam|uttapam|pongal|poha|upma|thali|lassi|chai|kulfi|falooda|faluda|kebab|kofta|paya|bhajiya|sabzi|chutney|raita|pitha|shrikhand|bagara|baingan|salan|double ka|qubani|khubani|sakinalu|sarva pindi|pesarattu|pulihora|marag|pathar|lukhmi|sheer|osmania|meetha|roast|fry|stew|bun|biscuit|sweet|rice|roti)\b/i;

  const titles = new Set<string>();
  for (const linksData of linksResponses) {
    for (const p of Object.values(linksData?.query?.pages || {})) {
      for (const l of p.links || []) {
        const linkTitle = l.title.trim();
        if (linkTitle && !nonFoodNavboxRegex.test(linkTitle)) {
          titles.add(linkTitle);
        }
      }
    }
  }

  // Prioritize culinary-looking titles first so navbox links never crowd out real dishes under the cap!
  const titleList = [...titles].sort((a, b) => {
    const aHit = foodHintRegex.test(a) ? 0 : 1;
    const bHit = foodHintRegex.test(b) ? 0 : 1;
    return aHit - bHit;
  });
  if (titleList.length === 0) return [];

  // Batch-fetch extracts, descriptions & thumbnails for up to 100 prioritized titles (20 per API call).
  const results: WikiSearchPage[] = [];
  for (let i = 0; i < Math.min(titleList.length, 100); i += 20) {
    const chunk = titleList.slice(i, i + 20);
    const infoUrl =
      'https://en.wikipedia.org/w/api.php?' +
      new URLSearchParams({
        action: 'query',
        titles: chunk.join('|'),
        prop: 'pageimages|extracts|description',
        exintro: '1',
        explaintext: '1',
        exsentences: '3',
        piprop: 'thumbnail',
        pithumbsize: '800',
        redirects: '1',
        format: 'json',
        origin: '*',
      }).toString();
    const infoData = await fetchJson<WikiApiSearchResponse>(infoUrl, 12000);
    for (const p of Object.values(infoData?.query?.pages || {})) {
      if (p && p.title && p.pageid && p.pageid > 0 && !isDisambiguationOrMetaPage(p)) {
        results.push(p);
      }
    }
  }
  return results;
}

export async function scrapeUnifiedSearch(input: {
  query: string;
  place?: string;
  diet?: string;
  category?: UnifiedSearchCategory;
}): Promise<CulturalItem[]> {
  const generic = isGenericQuery(input.query);
  const searchQuery = buildSearchQuery(input);
  const fetchLimit = 30;

  // For any non-generic specific query (even when a state filter is also selected!),
  // check the canonical match for the bare query first. If it clearly belongs to a
  // DIFFERENT category (e.g. searching "Biryani" with "Rajasthan" selected on /places),
  // return [] instead of returning unrelated articles from that state.
  if (input.category && !generic && input.query.trim().split(/\s+/).length <= 4) {
    const barePages = await searchWikipediaPages(input.query.trim(), 2);
    const topPage = barePages[0];
    if (topPage) {
      const topDetails = await scrapeWikipediaPageHtml(topPage.title);
      const topCat = classifyItemCategory(
        topPage.title,
        topDetails?.description || topPage.extract || '',
        topDetails?.shortDesc || topPage.description || '',
        topDetails?.infobox || {}
      );
      if (topCat !== input.category && topCat !== 'Unknown') {
        return [];
      }
    }
  }

  const requestedPlace = input.place?.trim();
  const seenTitles = new Set<string>();
  const addedTitles = new Set<string>();
  const valid: CulturalItem[] = [];

  const processCandidateBatch = async (pages: WikiSearchPage[]) => {
    const unseen = pages.filter((p) => {
      const key = p.title.toLowerCase();
      if (seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    });

    if (unseen.length === 0) return;

    const likelyPages = unseen.filter((page) => {
      if (!input.category) return true;
      const quickCat = classifyItemCategory(page.title, page.extract || '', page.description || '');
      if (quickCat === input.category) return true;
      if (input.category === 'Place') return quickCat === 'Place';
      return false;
    });

    const pagesToInspect =
      likelyPages.length > 0 ? likelyPages.slice(0, 20) : unseen.slice(0, 12);

    const enriched = await Promise.all(
      pagesToInspect.map(async (page, idx) => {
        const details = await scrapeWikipediaPageHtml(page.title);
        const rawDesc = details?.description || page.extract || page.description || '';
        const shortDesc = details?.shortDesc || page.description || '';
        const infobox = details?.infobox || {};
        const trueCategory = classifyItemCategory(page.title, rawDesc, shortDesc, infobox);

        // Strict category enforcement: NEVER return items from another category!
        if (input.category && trueCategory !== input.category) {
          return null;
        }
        if (trueCategory === 'Unknown') {
          return null;
        }

        // Strict India-only enforcement for Place, Temple, and Festival!
        if (trueCategory === 'Festival' || trueCategory === 'Temple' || trueCategory === 'Place') {
          if (!isIndianLocation(page.title, rawDesc, infobox)) {
            return null;
          }
        }

        const diet =
          trueCategory === 'Food' ? details?.diet || detectDiet(page.title, rawDesc) : undefined;

        // Strict diet filter for Food
        if (input.category === 'Food' && input.diet) {
          const wanted = input.diet.toLowerCase() as 'veg' | 'non-veg';
          if (diet !== wanted) return null;
        }

        // Compute verified region strictly from infobox location first, then lead sentence.
        const infoboxLoc =
          infobox['location'] ||
          infobox['address'] ||
          infobox['place of origin'] ||
          infobox['region or state'] ||
          infobox['region'] ||
          infobox['state'] ||
          infobox['origin'] ||
          '';
        const verifiedRegion =
          detectRegionFromText(infoboxLoc) ||
          detectRegionFromText(`${page.title} ${rawDesc}`) ||
          details?.region;

        // Strict state/place filter enforcement (including state city/cuisine aliases!)
        let state = verifiedRegion || requestedPlace || 'India';
        if (requestedPlace) {
          const isMultiRegionCategory = trueCategory === 'Food' || trueCategory === 'Festival';
          const titleAndInfobox = `${page.title} ${infoboxLoc}`;
          const locationText = `${titleAndInfobox} ${rawDesc}`;
          const aliasMatchTitleOrInfobox = matchesStateText(requestedPlace, titleAndInfobox);
          const aliasMatchLead = matchesStateText(requestedPlace, locationText);

          if (isMultiRegionCategory) {
            if (!aliasMatchLead) return null;
            state = requestedPlace;
          } else {
            if (!aliasMatchTitleOrInfobox && verifiedRegion !== requestedPlace) {
              return null;
            }
            const explicitInfoboxState = detectRegionFromText(infoboxLoc);
            if (explicitInfoboxState && explicitInfoboxState !== requestedPlace) {
              return null;
            }
            state = requestedPlace;
          }
        }

        let image = page.thumbnail?.source || '';
        if (!image || isBadImageUrl(image)) {
          image = details?.image && !isBadImageUrl(details.image) ? details.image : '';
        }
        if (!image) {
          image = await scrapeBestImageUrl(page.title);
        }

        const month =
          trueCategory === 'Festival'
            ? details?.month || detectMonthFromText(rawDesc) || 'Varies annually'
            : undefined;
        const festivalType =
          trueCategory === 'Festival'
            ? details?.festivalType || detectFestivalType(rawDesc)
            : undefined;
        const nutrition =
          trueCategory === 'Food' && diet ? estimateNutrition(page.title, rawDesc, diet) : undefined;

        const slug = page.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const item: CulturalItem = {
          id: `${trueCategory.toLowerCase()}-${slug}-${page.pageid}-${idx}`,
          name: page.title,
          category: trueCategory,
          description: truncateText(rawDesc || `Live information about ${page.title} in India.`),
          image: image || FALLBACK_IMAGE,
          reviews: [
            `${page.title} is widely appreciated for its rich heritage and significance in ${state}.`,
            'Live cultural listing sourced directly from Wikipedia.',
          ],
          state,
          type: festivalType,
          diet,
          month,
          reason: `Live web result for "${input.query}" in ${trueCategory} (${state}).`,
          ...(nutrition || {}),
        };
        return item;
      })
    );

    for (const item of enriched) {
      if (item && valid.length < MAX_RESULTS && !addedTitles.has(item.name.toLowerCase())) {
        addedTitles.add(item.name.toLowerCase());
        valid.push(item);
      }
    }
  };

  // Pass 1: primary query
  const primaryPages = await searchWikipediaPages(searchQuery, fetchLimit);
  await processCandidateBatch(primaryPages);

  // Pass 2+: expand with category/region fallback queries until we reach at least MIN_RESULTS (5)
  if (valid.length < MIN_RESULTS) {
    const fallbackQueries = buildFallbackQueries(input);
    for (const fq of fallbackQueries) {
      if (valid.length >= MAX_RESULTS || valid.length >= MIN_RESULTS) break;
      const morePages = await searchWikipediaPages(fq, fetchLimit);
      await processCandidateBatch(morePages);
    }
  }

  // Pass 3 (Food): always pull famous dishes directly from "<State> cuisine" / "Indian cuisine" Wikipedia pages
  // so generic & regional Food searches surface the genuinely MOST FAMOUS dishes ranked by live pageviews!
  if (input.category === 'Food' && (generic || valid.length < MIN_RESULTS)) {
    const cuisinePages = await scrapeRegionalCuisinePages(requestedPlace || 'India');
    const cuisineCandidates: CulturalItem[] = [];
    let idx = 0;
    for (const page of cuisinePages) {
      const key = page.title.toLowerCase();
      if (addedTitles.has(key)) continue;
      if (GENERIC_FOOD_NOISE_REGEX.test(page.title.trim())) continue;

      const rawDesc = page.extract || page.description || '';
      if (!rawDesc) continue;
      const trueCategory = classifyItemCategory(page.title, rawDesc, page.description || '');
      if (trueCategory !== 'Food') continue;

      const diet = detectDiet(page.title, rawDesc);
      if (input.diet && diet !== (input.diet.toLowerCase() as 'veg' | 'non-veg')) continue;

      let image = page.thumbnail?.source || '';
      if (!image || isBadImageUrl(image)) image = FALLBACK_IMAGE;

      const stateLabel = requestedPlace || detectRegionFromText(`${page.title} ${rawDesc}`) || 'India';
      addedTitles.add(key);
      const slug = page.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      cuisineCandidates.push({
        id: `food-${slug}-${page.pageid}-${idx++}`,
        name: page.title,
        category: 'Food',
        description: truncateText(rawDesc),
        image,
        reviews: [
          `${page.title} is one of the most popular dishes in ${requestedPlace || 'Indian'} cuisine.`,
          'Live cultural listing ranked by reader popularity on Wikipedia.',
        ],
        state: stateLabel,
        diet,
        reason: `Popular dish in ${requestedPlace || 'India'} (${diet}).`,
        ...estimateNutrition(page.title, rawDesc, diet),
      });
    }
    valid.push(...cuisineCandidates);
  }

  // Filter out meta/generic food noise titles when we have enough real dishes
  if (input.category === 'Food' && valid.length > MIN_RESULTS) {
    const cleaner = valid.filter((item) => !GENERIC_FOOD_NOISE_REGEX.test(item.name.trim()));
    if (cleaner.length >= MIN_RESULTS) {
      valid.length = 0;
      valid.push(...cleaner);
    }
  }

  // For Food searches, rank results by REAL live Wikipedia 14-day pageviews (most famous first!)
  // while keeping exact query matches pinned to the top for specific dish searches.
  if (input.category === 'Food' && valid.length > 1) {
    const popularity = await fetchLivePopularityScores(valid.map((v) => v.name));
    const qLower = input.query.trim().toLowerCase();
    valid.sort((a, b) => {
      if (!generic) {
        const aExact = a.name.toLowerCase() === qLower ? 0 : a.name.toLowerCase().includes(qLower) ? 1 : 2;
        const bExact = b.name.toLowerCase() === qLower ? 0 : b.name.toLowerCase().includes(qLower) ? 1 : 2;
        if (aExact !== bExact) return aExact - bExact;
      }
      const aViews = popularity.get(a.name.toLowerCase()) ?? 0;
      const bViews = popularity.get(b.name.toLowerCase()) ?? 0;
      return bViews - aViews;
    });
  } else if (!generic) {
    const qLower = input.query.trim().toLowerCase();
    valid.sort((a, b) => {
      const aExact = a.name.toLowerCase() === qLower ? 0 : a.name.toLowerCase().includes(qLower) ? 1 : 2;
      const bExact = b.name.toLowerCase() === qLower ? 0 : b.name.toLowerCase().includes(qLower) ? 1 : 2;
      return aExact - bExact;
    });
  }

  return valid.slice(0, MAX_RESULTS);
}

export async function scrapeCulturalRecommendations(prompt: string): Promise<CulturalItem[]> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) return [];

  const detectedPlace = detectRegionFromText(cleanPrompt);
  const baseQuery = /\bindia|indian\b/i.test(cleanPrompt) ? cleanPrompt : `${cleanPrompt} India`;
  const queryLower = cleanPrompt.toLowerCase();

  // Check if the prompt is clearly asking about a city/state so we can return a rich multi-category mix
  const isSinglePlaceQuery =
    cleanPrompt.split(/\s+/).length <= 3 &&
    !/\b(food|dish|biryani|dosa|curry|recipe|temple|mandir|festival|fest|puja|music|dance|dress|saree|sari)\b/i.test(cleanPrompt);

  const searchTasks: Array<Promise<WikiSearchPage[]>> = [searchWikipediaPages(baseQuery, 24)];
  const extraItems: CulturalItem[] = [];

  if (isSinglePlaceQuery) {
    const regionForExtras = detectedPlace || cleanPrompt;
    // Fetch a quick parallel mix of famous places, food, temples, and festivals for this place/region
    const [places, foods, temples, festivals] = await Promise.all([
      scrapeUnifiedSearch({ query: 'famous places', place: regionForExtras, category: 'Place' }).catch(() => []),
      scrapeUnifiedSearch({ query: 'famous food', place: regionForExtras, category: 'Food' }).catch(() => []),
      scrapeUnifiedSearch({ query: 'famous temples', place: regionForExtras, category: 'Temple' }).catch(() => []),
      scrapeUnifiedSearch({ query: 'famous festivals', place: regionForExtras, category: 'Festival' }).catch(() => []),
    ]);
    extraItems.push(
      ...places.slice(0, 4),
      ...foods.slice(0, 3),
      ...temples.slice(0, 3),
      ...festivals.slice(0, 3)
    );
  }

  const [pages] = await Promise.all(searchTasks);
  const seen = new Set<string>();
  const primaryItems = (
    await Promise.all(
      pages.map(async (page, idx): Promise<CulturalItem | null> => {
        const key = page.title.toLowerCase();
        if (seen.has(key)) return null;
        seen.add(key);

        const desc = page.extract || page.description || '';
        const category = classifyItemCategory(page.title, desc, page.description || '');
        if (category === 'Unknown') return null;
        if (category === 'Food' && GENERIC_FOOD_NOISE_REGEX.test(page.title.trim())) return null;
        if (
          (category === 'Place' || category === 'Temple' || category === 'Festival') &&
          !isIndianLocation(page.title, desc)
        ) {
          return null;
        }

        let image = page.thumbnail?.source || '';
        if (!image || isBadImageUrl(image)) {
          image = await scrapeBestImageUrl(page.title);
        }

        const state = detectRegionFromText(`${page.title} ${desc}`) || detectedPlace || 'India';
        const slug = page.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

        return {
          id: `live-${slug}-${page.pageid}-${idx}`,
          name: page.title,
          category,
          description: truncateText(desc || `Explore ${page.title}, a notable part of Indian culture.`),
          image: image || FALLBACK_IMAGE,
          reviews: [
            `${page.title} offers a memorable glimpse into ${state}'s cultural traditions.`,
            'Live cultural update sourced directly from the web.',
          ],
          state,
          reason: `Matches your search for "${cleanPrompt}" — ${page.description || `a notable ${category.toLowerCase()} in ${state}`}.`,
        } satisfies CulturalItem;
      })
    )
  ).filter((item): item is CulturalItem => item !== null);

  // Merge primary hits + multi-category extras, deduplicating by title
  const merged: CulturalItem[] = [];
  const added = new Set<string>();
  for (const item of [...primaryItems, ...extraItems]) {
    const key = item.name.toLowerCase();
    if (added.has(key)) continue;
    added.add(key);
    merged.push(item);
  }

  // Rank by exact/title match first, then live 14-day Wikipedia pageviews (most famous first!)
  if (merged.length > 1) {
    const popularity = await fetchLivePopularityScores(merged.map((m) => m.name));
    merged.sort((a, b) => {
      const aExact = a.name.toLowerCase() === queryLower ? 0 : a.name.toLowerCase().includes(queryLower) ? 1 : 2;
      const bExact = b.name.toLowerCase() === queryLower ? 0 : b.name.toLowerCase().includes(queryLower) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
      const aViews = popularity.get(a.name.toLowerCase()) ?? 0;
      const bViews = popularity.get(b.name.toLowerCase()) ?? 0;
      return bViews - aViews;
    });
  }

  // For place searches with extras available, ensure a balanced mix across categories up to 12 cards
  if (isSinglePlaceQuery && extraItems.length > 0) {
    const picked: CulturalItem[] = [];
    const byCat = new Map<string, CulturalItem[]>();
    for (const item of merged) {
      const list = byCat.get(item.category) || [];
      list.push(item);
      byCat.set(item.category, list);
    }
    const maxPerCat = 3;
    for (const catOrder of ['Place', 'Food', 'Temple', 'Festival', 'Music', 'Dress']) {
      const list = byCat.get(catOrder) || [];
      picked.push(...list.slice(0, maxPerCat));
    }
    for (const item of merged) {
      if (picked.length >= 12) break;
      if (!picked.some((p) => p.name.toLowerCase() === item.name.toLowerCase())) {
        picked.push(item);
      }
    }
    return picked.slice(0, 12);
  }

  return merged.slice(0, 12);
}

export async function scrapeRecipe(dishName: string, state?: string): Promise<string> {
  const cleanDish = dishName.replace(/\(.*?\)/g, '').trim();

  interface MealDbResponse {
    meals: Array<{
      strMeal: string;
      strArea?: string;
      strCategory?: string;
      strInstructions?: string;
      [key: string]: string | undefined;
    }> | null;
  }

  const mealData = await fetchJson<MealDbResponse>(
    `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(cleanDish)}`
  );
  const meal = mealData?.meals?.[0];
  if (meal && meal.strInstructions) {
    const ingredients: string[] = [];
    for (let i = 1; i <= 20; i++) {
      const ing = meal[`strIngredient${i}`]?.trim();
      const measure = meal[`strMeasure${i}`]?.trim();
      if (ing) {
        ingredients.push(`• ${measure ? `${measure} ` : ''}${ing}`);
      }
    }
    return [
      `${meal.strMeal}${meal.strArea ? ` (${meal.strArea})` : ''}`,
      '',
      'Ingredients:',
      ...ingredients,
      '',
      'Instructions:',
      cleanText(meal.strInstructions),
      '',
      'Source: TheMealDB (live web lookup)',
    ].join('\n');
  }

  const wikiBookUrl = `https://en.wikibooks.org/wiki/Cookbook:${encodeURIComponent(
    cleanDish.replace(/\s+/g, '_')
  )}`;
  const cookbookHtml = await fetchHtml(wikiBookUrl);
  if (cookbookHtml) {
    const $ = cheerio.load(cookbookHtml);
    const sections: string[] = [];
    $('#mw-content-text .mw-parser-output h2').each((_, heading) => {
      const title = cleanText($(heading).text().replace(/\[edit\]/gi, ''));
      if (!/(ingredients|procedure|instructions|method|preparation|directions)/i.test(title)) return;
      const lines: string[] = [`${title}:`];
      let sib = $(heading).parent().hasClass('mw-heading')
        ? $(heading).parent().next()
        : $(heading).next();
      while (sib.length && !sib.is('h2') && !sib.hasClass('mw-heading2')) {
        if (sib.is('ul, ol')) {
          sib.find('li').each((__, li) => {
            const t = cleanText($(li).text());
            if (t) lines.push(`• ${t}`);
          });
        } else if (sib.is('p')) {
          const t = cleanText(sib.text());
          if (t) lines.push(t);
        }
        sib = sib.next();
      }
      if (lines.length > 1) sections.push(lines.join('\n'));
    });

    if (sections.length > 0) {
      return `${cleanDish} Recipe\n\n${sections.join('\n\n')}\n\nSource: ${wikiBookUrl}`;
    }
  }

  const wikiPages = await searchWikipediaPages(`${cleanDish} Indian dish`, 2);
  if (wikiPages[0]) {
    const details = await scrapeWikipediaPageHtml(wikiPages[0].title);
    if (details) {
      const parts: string[] = [`${details.title}${state ? ` (${state})` : ''}`, ''];
      if (details.infobox['main ingredients']) {
        parts.push(`Main Ingredients: ${details.infobox['main ingredients']}`);
        parts.push('');
      }
      if (details.description) {
        parts.push('Overview:');
        parts.push(truncateText(details.description, 450));
        parts.push('');
      }
      const prepEntry = Object.entries(details.sections).find(([key]) =>
        /(preparation|ingredients|recipe|cooking|method|making|production)/i.test(key)
      );
      if (prepEntry) {
        parts.push(`${prepEntry[0].charAt(0).toUpperCase() + prepEntry[0].slice(1)}:`);
        parts.push(truncateText(prepEntry[1], 1000));
        parts.push('');
      }
      parts.push(`Source: ${details.url}`);
      return parts.join('\n');
    }
  }

  return `Could not find a live recipe for "${dishName}" right now. Try searching for the dish on Wikipedia or Wikibooks Cookbook.`;
}

export async function scrapeFoodAnswer(question: string, fallbackContext = ''): Promise<string> {
  const cleanedQ = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(
      /\b(what|is|are|in|a|an|the|of|for|about|tell|me|how|to|make|recipe|ingredients|origin|from|does|have|indian|food|dish|please|can|you|describe|explain)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const searchTerm = cleanedQ || question.trim();
  const wikiPages = await searchWikipediaPages(`${searchTerm} Indian food`, 3);
  if (wikiPages[0]) {
    const details = await scrapeWikipediaPageHtml(wikiPages[0].title);
    const intro = details?.description || wikiPages[0].extract || '';
    const ingredients = details?.infobox['main ingredients'];
    const origin = details?.region || details?.infobox['place of origin'];

    const lines: string[] = [];
    if (intro) lines.push(truncateText(intro, 420));
    if (ingredients) lines.push(`Main ingredients: ${ingredients}.`);
    if (origin) lines.push(`Region/Origin: ${origin}.`);
    if (details?.url) lines.push(`Source: ${details.url}`);
    if (lines.length > 0) return lines.join(' ');
  }

  if (fallbackContext && cleanedQ) {
    const chunks = fallbackContext.split('\n\n');
    const hit = chunks.find((c) => c.toLowerCase().includes(cleanedQ));
    if (hit) return hit;
  }

  return `I couldn't find live information for "${question}". Try asking about a specific dish like Biryani, Masala Dosa, Samosa, or Dhokla.`;
}

const POSITIVE_WORDS = [
  'amazing',
  'awesome',
  'beautiful',
  'best',
  'breathtaking',
  'captivating',
  'classic',
  'delicious',
  'delightful',
  'divine',
  'energetic',
  'excellent',
  'famous',
  'favorite',
  'flavorful',
  'fragrant',
  'grand',
  'great',
  'historic',
  'iconic',
  'incredible',
  'inspiring',
  'lively',
  'loved',
  'magical',
  'magnificent',
  'memorable',
  'mesmerizing',
  'must-try',
  'must-have',
  'perfect',
  'popular',
  'powerful',
  'recommended',
  'rich',
  'sacred',
  'satisfying',
  'serene',
  'stunning',
  'tender',
  'traditional',
  'unforgettable',
  'vibrant',
  'wonderful',
  'worthy',
];

const NEGATIVE_WORDS = [
  'bad',
  'boring',
  'busy',
  'chaotic',
  'crowded',
  'difficult',
  'disappointing',
  'expensive',
  'heavy',
  'hot',
  'long wait',
  'loud',
  'messy',
  'not for everyone',
  'overpriced',
  'poor',
  'rich for me',
  'ruins',
  'slow',
  'spicy',
  'tourist trap',
  'uncomfortable',
  'worse',
  'worst',
];

export async function scrapeAndSummarizeItem(input: {
  name: string;
  description: string;
  reviews: string[];
}): Promise<{
  summary: string;
  positiveThemes: string[];
  negativeThemes: string[];
  sentimentScore: number;
}> {
  let liveSummary = '';
  const wikiPages = await searchWikipediaPages(`${input.name} India`, 2);
  if (wikiPages[0]) {
    const details = await scrapeWikipediaPageHtml(wikiPages[0].title);
    const liveDesc =
      details?.description && details.description.length > 60
        ? details.description
        : wikiPages[0].extract || '';
    if (liveDesc) {
      liveSummary = truncateText(liveDesc, 420);
      const extras: string[] = [];
      if (details?.region) extras.push(`Region: ${details.region}`);
      if (details?.month) extras.push(`Typical timing: ${details.month}`);
      if (details?.infobox['main ingredients']) {
        extras.push(`Key ingredients: ${details.infobox['main ingredients']}`);
      }
      if (extras.length > 0) {
        liveSummary = `${liveSummary} (${extras.join(' · ')})`;
      }
    }
  }

  const allText = [input.description, ...input.reviews].join(' ').toLowerCase();
  const matchedPos = POSITIVE_WORDS.filter((w) => allText.includes(w));
  const matchedNeg = NEGATIVE_WORDS.filter((w) => allText.includes(w));

  const posCount = matchedPos.length;
  const negCount = matchedNeg.length;
  const rawScore = 68 + posCount * 5 - negCount * 8;
  const sentimentScore = Math.max(25, Math.min(96, rawScore));

  const toTitleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const positiveThemes =
    matchedPos.length > 0
      ? matchedPos.slice(0, 3).map(toTitleCase)
      : ['Cultural heritage', 'Authentic experience'];
  const negativeThemes =
    matchedNeg.length > 0 ? matchedNeg.slice(0, 3).map(toTitleCase) : [];

  return {
    summary: liveSummary || truncateText(input.description, 420),
    positiveThemes,
    negativeThemes,
    sentimentScore,
  };
}

export interface PlaceFullGuide {
  name: string;
  state: string;
  overview: string;
  sourceUrl?: string;
  highlights: Array<{ label: string; value: string }>;
  sections: Array<{ title: string; content: string }>;
  foods: Array<{ name: string; diet?: string; description: string; image: string }>;
  festivals: Array<{ name: string; month?: string; type?: string; description: string; image: string }>;
  temples: Array<{ name: string; description: string; image: string }>;
  attractions: Array<{ name: string; description: string; image: string }>;
  transport: {
    airport: string;
    railway: string;
    highway: string;
  };
  timings?: {
    text: string;
    foundLive: boolean;
    searchUrl: string;
  };
  officialUrl?: string;
  mapsUrl: string;
}

export async function scrapePlaceFullGuide(
  placeName: string,
  stateHint?: string
): Promise<PlaceFullGuide> {
  const cleanName = placeName.trim();
  const cacheKey = `overview-v3:${cleanName.toLowerCase()}:${(stateHint || '').toLowerCase()}`;
  const cached = getCached<PlaceFullGuide>(cacheKey);
  if (cached) return cached;

  // 1. Fetch Wikipedia API extract + live HTML infobox & full sections for this EXACT place
  const wikiHits = await searchWikipediaPages(`${cleanName} India`, 3);
  const topHit = wikiHits[0];
  const canonicalTitle = topHit?.title || cleanName;
  const details = await scrapeWikipediaPageHtml(canonicalTitle);

  const overviewSource =
    details?.description && details.description.length > 80
      ? details.description
      : topHit?.extract || topHit?.description || `Explore ${cleanName}, India.`;
  const overview = overviewSource.length > 1800 ? truncateText(overviewSource, 1800) : overviewSource;

  const detectedState =
    details?.region ||
    detectRegionFromText(`${canonicalTitle} ${topHit?.extract || ''}`) ||
    (stateHint && stateHint !== 'India' ? stateHint : 'India');

  const infobox = details?.infobox || {};
  const highlights: Array<{ label: string; value: string }> = [];
  const highlightFields: Array<[string, string]> = [
    ['deity', 'Deity'],
    ['affiliation', 'Religion / Affiliation'],
    ['state', 'State'],
    ['district', 'District'],
    ['location', 'Location'],
    ['region', 'Region'],
    ['tehsil', 'Tehsil / Taluk'],
    ['architectural style', 'Architecture'],
    ['architecture', 'Architecture'],
    ['creator', 'Built By'],
    ['founder', 'Founder'],
    ['established', 'Established'],
    ['date built', 'Built'],
    ['built', 'Built'],
    ['year completed', 'Completed'],
    ['festivals', 'Major Festivals'],
    ['gopuram', 'Gopuram'],
    ['elevation', 'Elevation'],
    ['population', 'Population'],
    ['official', 'Official Language'],
    ['languages', 'Languages'],
    ['time zone', 'Time Zone'],
    ['best time', 'Best Time'],
    ['unesco', 'Heritage'],
    ['area', 'Area'],
  ];
  for (const [key, label] of highlightFields) {
    const found = Object.entries(infobox).find(([k]) => k.includes(key));
    if (found && found[1] && found[1].length < 140 && !highlights.some((h) => h.label === label)) {
      highlights.push({ label, value: found[1] });
    }
  }
  if (!highlights.some((h) => h.label === 'State') && detectedState !== 'India') {
    highlights.unshift({ label: 'State', value: detectedState });
  }

  // Extract opening / closing / darshan timings when published in the live article or infobox
  const timingInfoboxEntry = Object.entries(infobox).find(([k]) =>
    /(timing|hours|open|darshan|schedule|visiting)/i.test(k)
  );
  const timingSectionText = Object.entries(details?.sections || {})
    .filter(([k]) => /(timing|timings|darshan|hours|opening|schedule|visiting|puja|pooja|worship|ritual|aarti|arti)/i.test(k))
    .map(([, v]) => v)
    .join('\n');
  const timingSentences = `${details?.description || ''}\n${timingSectionText}`
    .split(/(?<=[.!?;\n])\s+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 15 &&
        s.length < 280 &&
        /(\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)\b|\bopen(?:s|ing)?\b|\bclos(?:es|ing)\b|\b24 hours\b|\bdarshan\b|\baarti\b)/i.test(s)
    );
  const rawTimingText = timingInfoboxEntry?.[1] || timingSentences.slice(0, 4).join(' ');
  const timings = {
    text: rawTimingText
      ? truncateText(rawTimingText, 420)
      : 'Exact daily opening and closing hours are not listed on the live Wikipedia page. Check official temple timings before visiting (hours often vary on festivals and special pooja days).',
    foundLive: Boolean(rawTimingText),
    searchUrl: `https://www.google.com/search?q=${encodeURIComponent(`${canonicalTitle} opening closing timings darshan`)}`,
  };

  // Extract official website URL if present in infobox
  const websiteRaw = Object.entries(infobox).find(([k]) => k.includes('website'))?.[1] || '';
  const websiteDomainMatch = websiteRaw.match(/(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\S*/i);
  const officialUrl = websiteDomainMatch
    ? websiteDomainMatch[0].startsWith('http')
      ? websiteDomainMatch[0]
      : `https://${websiteDomainMatch[0]}`
    : undefined;

  // Keep every informative section directly from THIS place's page (skip references/see also/notes/external links)
  const skipSectionRegex = /^(see also|references|notes|external links|further reading|bibliography|sources|citations|gallery|footnotes)$/i;
  const sections: Array<{ title: string; content: string }> = [];
  for (const [secTitle, secBody] of Object.entries(details?.sections || {})) {
    if (skipSectionRegex.test(secTitle.trim())) continue;
    if (secBody.length > 25 && sections.length < 12) {
      const formattedTitle = secTitle
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      sections.push({
        title: formattedTitle,
        content: secBody.length > 1000 ? truncateText(secBody, 1000) : secBody,
      });
    }
  }

  const transportText = Object.entries(details?.sections || {})
    .filter(([k]) => /(transport|access|reach|connectivity|air|rail|road)/i.test(k))
    .map(([, v]) => v)
    .join(' ');
  const airportMatch = transportText.match(/([A-Z][A-Za-z\s]+Airport)/);
  const railMatch = transportText.match(/([A-Z][A-Za-z\s]+(?:Junction|Railway Station|Central))/);
  const nhMatch = transportText.match(/(NH\s?\d+[A-Z]?)/);

  const guide: PlaceFullGuide = {
    name: canonicalTitle,
    state: detectedState,
    overview,
    sourceUrl: details?.url || topHit?.fullurl,
    highlights: highlights.slice(0, 10),
    sections,
    foods: [],
    festivals: [],
    temples: [],
    attractions: [],
    transport: {
      airport: airportMatch ? airportMatch[1].trim().slice(0, 56) : '',
      railway: railMatch ? railMatch[1].trim().slice(0, 56) : '',
      highway: nhMatch ? `${nhMatch[1]} Highway` : '',
    },
    timings,
    officialUrl,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${canonicalTitle}, India`)}`,
  };

  return setCached(cacheKey, guide);
}

export async function scrapeTransportInfo(
  input: GetTransportOptionsInput
): Promise<TransportOptions> {
  const dest = input.destination.trim();
  const wikiPages = await searchWikipediaPages(`${dest} India`, 2);

  let airportName = `${dest} Nearest Airport`;
  let railwayName = `${dest} Railway Station`;
  let highwayInfo = `NH / State Highway to ${dest}`;

  if (wikiPages[0]) {
    const details = await scrapeWikipediaPageHtml(wikiPages[0].title);
    if (details) {
      const transportText = Object.entries(details.sections)
        .filter(([k]) => /(transport|access|reach|connectivity|air|rail|road)/i.test(k))
        .map(([, v]) => v)
        .join(' ');

      const airportMatch = transportText.match(/([A-Z][A-Za-z\s]+Airport)/);
      if (airportMatch) airportName = airportMatch[1].trim().slice(0, 48);

      const railMatch = transportText.match(/([A-Z][A-Za-z\s]+(?:Junction|Railway Station|Central))/);
      if (railMatch) railwayName = railMatch[1].trim().slice(0, 48);

      const nhMatch = transportText.match(/(NH\s?\d+[A-Z]?)/);
      if (nhMatch) highwayInfo = `${nhMatch[1]} Highway`;
    }
  }

  const encodedDest = encodeURIComponent(dest);
  return {
    trains: [
      {
        operator: 'Indian Railways (Live Fares)',
        vehicleNumber: railwayName,
        from: 'Major City',
        to: dest,
        departureTime: 'Check IRCTC',
        arrivalTime: 'Live Schedule',
        duration: 'Varies',
        stops: 0,
        fare: 'See IRCTC',
        status: 'On Time',
        bookingLink: 'https://www.irctc.co.in/nget/train-search',
      },
    ],
    buses: [
      {
        operator: 'State & Private Buses',
        vehicleNumber: highwayInfo,
        from: 'Major City',
        to: dest,
        departureTime: 'Check RedBus',
        arrivalTime: 'Live Schedule',
        duration: 'Varies',
        stops: 0,
        fare: 'See RedBus',
        status: 'On Time',
        busType: 'Sleeper',
        bookingLink: `https://www.redbus.in/search?toCityName=${encodedDest}`,
      },
    ],
    flights: [
      {
        operator: 'Airlines via Google Flights',
        vehicleNumber: airportName,
        from: 'Origin Airport',
        to: dest,
        departureTime: 'Check Live',
        arrivalTime: 'Live Schedule',
        duration: 'Varies',
        stops: 0,
        fare: 'See Flights',
        status: 'On Time',
        bookingLink: `https://www.google.com/travel/flights?q=Flights+to+${encodedDest}`,
      },
    ],
  };
}
