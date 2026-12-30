// Supabase client, Gemini calls, and matching for pasted sold listings.

// Supabase URL and anon key are set once, in index.html.
let supabaseClient = null;
try {
  if (window.supabase) {
    supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  }
} catch (e) {
  console.warn("Supabase init fallback:", e);
}

// 1. Helper function for AI Content Generation
async function generateContentIdeasFromPortfolio(cards, currentIdeasCount = 4) {
  const sellNowCards = cards.filter(c => ["Sell PSA 10", "Sell PSA 9", "Sell Raw First"].includes(c.sellDecision));
  const topProfits = [...cards].sort((a, b) => (b.expectedListProfit || 0) - (a.expectedListProfit || 0)).slice(0, 5);
  
  const prompt = `
Generate ${currentIdeasCount} short, high-engagement social media content ideas for a sports card trader based on this portfolio data:
- Cards ready to sell now: ${sellNowCards.map(c => `${c.player} (${c.sport})`).join(", ") || "Various"}
- High profit cards: ${topProfits.map(c => `${c.player} (Est Profit:$${c.expectedListProfit})`).join(", ")}

Return ONLY a valid JSON array of objects with keys: "id" (unique string), "title", "angle", "suggestedCard".
`;

  try {
    const response = await callGeminiAi(prompt);
    const cleanJson = response.replace(/```json|```/g, "").trim();
    return JSON.parse(cleanJson);
  } catch (err) {
    console.error("Failed to generate ideas:", err);
    return null;
  }
}

// ===== Dual-Engine API Configuration =====
const SUPABASE_URL = window.SUPABASE_URL;
const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY;
// ===== USD → AUD exchange rate =====
// Some prices (Hobby Card Index, Pokémon, US eBay) are in US$. The live rate is fetched once a day (no API key needed) and
// cached in this browser; until it arrives — or if both sources are down — the last cached
// rate is used, and failing that the fixed fallback.
const USD_TO_AUD_FALLBACK = 1.44;
const EXCHANGE_RATE_CACHE_KEY = "cardflip_ev_usd_aud_v1";
const EXCHANGE_RATE_SOURCES = [
  { name: "European Central Bank (Frankfurter)", url: "https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD", read: (j) => j.rates && j.rates.AUD, date: (j) => j.date },
  { name: "open.er-api.com", url: "https://open.er-api.com/v6/latest/USD", read: (j) => j.rates && j.rates.AUD, date: (j) => j.time_last_update_unix && new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10) },
];

let exchangeRate = (() => {
  try {
    const cached = JSON.parse(localStorage.getItem(EXCHANGE_RATE_CACHE_KEY) || "null");
    if (cached && cached.rate > 1 && cached.rate < 2.5) return { ...cached, status: "cached" };
  } catch (e) {}
  return { rate: USD_TO_AUD_FALLBACK, date: null, source: "fixed fallback", status: "fallback" };
})();
const exchangeRateListeners = new Set();

function currentUsdToAudRate() {
  return exchangeRate.rate;
}

function onExchangeRateChange(listener) {
  exchangeRateListeners.add(listener);
  return () => exchangeRateListeners.delete(listener);
}

async function loadLiveExchangeRate() {
  const today = new Date().toISOString().slice(0, 10);
  if (exchangeRate.status === "cached" && exchangeRate.fetchedOn === today) {
    exchangeRate = { ...exchangeRate, status: "live" };
    exchangeRateListeners.forEach((l) => l(exchangeRate));
    return;
  }
  for (const source of EXCHANGE_RATE_SOURCES) {
    try {
      const res = await fetch(source.url);
      if (!res.ok) continue;
      const json = await res.json();
      const rate = Number(source.read(json));
      if (!(rate > 1 && rate < 2.5)) continue;
      exchangeRate = { rate, date: source.date(json) || today, source: source.name, fetchedOn: today, status: "live" };
      try {
        localStorage.setItem(EXCHANGE_RATE_CACHE_KEY, JSON.stringify(exchangeRate));
      } catch (e) {}
      exchangeRateListeners.forEach((l) => l(exchangeRate));
      return;
    } catch (e) {
      console.warn(`Exchange rate from ${source.name} unavailable:`, e.message || e);
    }
  }
}
loadLiveExchangeRate();

// Central Currency Converter
function convertUsdToAud(usdAmount) {
  if (usdAmount == null || isNaN(usdAmount)) return null;
  return Math.round(Number(usdAmount) * currentUsdToAudRate() * 100) / 100;
}

// Reliable Client-Side Image Compression (Keeps payloads under 300KB to prevent Supabase 413 errors)
function compressImageForApi(base64Image, maxDimension = 900, quality = 0.65) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      const src = base64Image.includes(",") ? base64Image : `data:image/jpeg;base64,${base64Image}`;

      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");

        // Fill background white in case image has transparency
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const compressedDataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve(compressedDataUrl);
      };

      img.onerror = (err) => {
        console.warn("Compression image load failed, using raw fallback:", err);
        resolve(base64Image);
      };

      img.src = src;
    } catch (e) {
      console.warn("Canvas compression exception, using raw fallback:", e);
      resolve(base64Image);
    }
  });
}

// Convert Base64 data string to a binary Blob
async function identifyCardsFromPhoto(base64Image, mediaType = "image/jpeg", fallbackPrompt = "") {
  try {
    const compressedForGemini = await compressImageForApi(base64Image, 1000, 0.70);
    const cleanGeminiBase64 = compressedForGemini.includes(",") ? compressedForGemini.split(",")[1] : compressedForGemini;

    const rawGeminiText = await callGeminiAi(fallbackPrompt || LOT_SCANNER_PROMPT, cleanGeminiBase64, mediaType);
    let parsedGemini = [];

    try {
      const cleanJson = String(rawGeminiText).replaceAll("```json", "").replaceAll("```", "").trim();
      parsedGemini = JSON.parse(cleanJson);
    } catch (e) {
      console.error("Gemini primary parsing error:", e);
    }

    const cardsArray = Array.isArray(parsedGemini) ? parsedGemini : [parsedGemini];

    // Ensure valid cards were extracted
    const validCards = cardsArray.filter(c => c && (c.player_name || c.player || c.title));
    if (validCards.length > 0) {
      return { 
        source: "Gemini AI", 
        cards: validCards.map(c => ({
          player_name: c.player_name || c.player || c.title || "Unknown Card",
          printed_name: c.printed_name || null,
          sport: c.sport || "NBA",
          year: c.year || "",
          set_name: c.set_name || c.set || "",
          card_number: c.card_number || c.cardNumber || "",
          parallel_or_variant: c.parallel_or_variant || c.parallel || "Base",
          is_graded: Boolean(c.is_graded || c.grade),
          grade: c.grade || null,
          grading_company: c.grading_company || (c.grade ? String(c.grade).split(" ")[0] : null),
          ebay_search_query: c.ebay_search_query || `${c.player_name || c.player || ''} ${c.set_name || c.set || ''}`,
          estimated_value_aud: c.estimated_value_aud || convertUsdToAud(c.estimated_value || c.price),
          value_confidence: "High"
        }))
      };
    }
    throw new Error("Gemini returned no valid card details.");
  } catch (geminiErr) {
    console.error("Gemini couldn't identify the card photo:", geminiErr);
    throw new Error("The card photo couldn't be read. Wait 10 seconds and try again, or use a sharper, closer photo.");
  }
}

// ===== eBay listing lookup =====
// A pasted eBay link → the listing's details, via the `ebay-item` Supabase function (eBay's
// official Browse API).
async function fetchEbayListing(url) {
  const anonKey = window.SUPABASE_ANON_KEY;
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/ebay-item`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  } catch (e) {
    // A function that doesn't exist yet fails the browser's CORS check, which surfaces as a
    // bare network error.
    throw new Error("Couldn't reach the eBay lookup. If you haven't deployed the ebay-item function in Supabase yet, do that first; otherwise check your connection.");
  }
  let data = null;
  try {
    data = await response.json();
  } catch (e) {}
  if (response.status === 404 && !(data && data.error)) {
    throw new Error("The eBay lookup isn't set up yet — deploy the ebay-item function in Supabase.");
  }
  if (!response.ok || !data || data.error) throw new Error((data && data.error) || `eBay lookup failed (status ${response.status}).`);
  return data;
}

// ===== Pokémon prices (PokemonPriceTracker) =====
// Raw market price (TCGplayer), eBay graded averages (PSA 9 / PSA 10…) and PSA gem rates for
// Pokémon cards, via the `pokemon-prices` Supabase function. The free plan has 100 credits a
// day (1 per card returned, +1 for eBay data), so: search the card's set for its name (no eBay
// data), pick the exact card by number, then fetch just that card with eBay data. The card's ID
// is remembered so later checks skip the search. Answers are reused for 7 days.
const PPT_CACHE_KEY = "cardflip_ev_ppt_cache_v1";
const PPT_CACHE_DAYS = 7;
let pptCreditsLeft = null;

async function pptGet(path, query, maxAgeDays = PPT_CACHE_DAYS) {
  const key = `${path}?${Object.keys(query).sort().map((k) => `${k}=${query[k]}`).join("&")}`;
  let cache = {};
  try {
    cache = JSON.parse(localStorage.getItem(PPT_CACHE_KEY) || "{}");
  } catch (e) {}
  const hit = cache[key];
  if (hit && (Date.now() - hit.t) / 86400000 < maxAgeDays) return { ...hit.data, _fromCache: true };

  const anonKey = window.SUPABASE_ANON_KEY;
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/functions/v1/pokemon-prices`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ path, query }),
    });
  } catch (e) {
    throw new Error("Couldn't reach the Pokémon price lookup. If you haven't deployed the pokemon-prices function in Supabase yet, do that first.");
  }
  let data = null;
  try {
    data = await response.json();
  } catch (e) {}
  if (data && data._meta && data._meta.dailyRemaining != null) pptCreditsLeft = Number(data._meta.dailyRemaining);
  if (!response.ok || !data || (data.error && !data.data)) {
    const msg = (data && (data.error || data.message)) || `status ${response.status}`;
    if (response.status === 429 || /limit|credits/i.test(String(msg))) throw new Error("PokemonPriceTracker's 100 free daily credits are used up — try again tomorrow.");
    throw new Error(`PokemonPriceTracker: ${msg}`);
  }
  cache[key] = { t: Date.now(), data };
  const entries = Object.entries(cache).sort((a, b) => b[1].t - a[1].t).slice(0, 40);
  try {
    localStorage.setItem(PPT_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch (e) {}
  return data;
}

// The list of cards in a reply, whatever it's wrapped in.
function pptCards(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.data)) return data.data;
  if (data.data && typeof data.data === "object") return [data.data];
  if (Array.isArray(data.cards)) return data.cards;
  if (Array.isArray(data.results)) return data.results;
  return [];
}

function pptNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// A grade's current price from the card's eBay data (ebay.salesByGrade.psa10 etc.). Prefers the
// recent price — PokemonPriceTracker's 7-day "smart market price", then the 7-day median — over
// the all-time average, which can be months out of date.
function pptGradeStats(card, grade) {
  const wanted = normalizeCardText(grade).replace(/ /g, ""); // "psa10"
  const byGrade = (card.ebay && card.ebay.salesByGrade) || null;
  if (byGrade) {
    const key = Object.keys(byGrade).find((k) => normalizeCardText(k).replace(/ /g, "") === wanted);
    const g = key ? byGrade[key] : null;
    if (!g) return null;
    const smart = g.smartMarketPrice || {};
    const recent = pptNum(smart.price) ?? pptNum(g.marketPriceMedian7Day) ?? pptNum(g.marketPrice7Day);
    const avg = recent ?? pptNum(g.medianPrice) ?? pptNum(g.averagePrice);
    if (!avg) return null;
    return {
      avg,
      count: g.count ?? null,
      recent: recent != null,
      confidence: recent != null ? smart.confidence || null : "low",
      trend: g.marketTrend || null,
      lastSale: g.lastSaleDate || null,
    };
  }
  return pptGradeStatsLoose(card, grade);
}

// Fallback for other reply shapes: e.g. ebay.psa10.avg or gradedPrices.psa10.
function pptGradeStatsLoose(card, grade) {
  const wanted = normalizeCardText(grade).replace(/ /g, ""); // "psa10"
  let found = null;
  (function walk(obj, depth) {
    if (!obj || typeof obj !== "object" || depth > 5 || found) return;
    for (const [k, v] of Object.entries(obj)) {
      if (found) return;
      if (normalizeCardText(k).replace(/ /g, "") === wanted) {
        if (typeof v === "number" || typeof v === "string") found = { avg: pptNum(v), count: null };
        else if (v && typeof v === "object") {
          const avg = pptNum(v.avg ?? v.average ?? v.averagePrice ?? v.avgPrice ?? v.median ?? v.medianPrice ?? v.price ?? v.market);
          found = { avg, count: v.count ?? v.salesCount ?? v.sales ?? null };
        }
      } else if (v && typeof v === "object") walk(v, depth + 1);
    }
  })(card.ebay || card.gradedPrices || card.graded || card, 0);
  return found && found.avg ? found : null;
}

function pptCardInfo(c) {
  const prices = c.prices || {};
  const tcg = c.tcgplayer || prices.tcgplayer || {};
  return {
    id: c.tcgPlayerId ?? c.tcgplayerId ?? c.id ?? null,
    // Names come back as "Charizard ex - 223/197".
    name: String(c.name || c.cardName || "").replace(/\s+-\s+[\w/]+$/, ""),
    number: String(c.number ?? c.cardNumber ?? c.card_number ?? ""),
    set: (c.set && (c.set.name || c.set)) || c.setName || c.set_name || "",
    rawUsd: pptNum(prices.market ?? tcg.market ?? prices.mid ?? tcg.mid ?? c.marketPrice),
    psa9: pptGradeStats(c, "PSA 9"),
    psa10: pptGradeStats(c, "PSA 10"),
  };
}

// details: { player_name, set_name, card_number, year, parallel_or_variant, pptId? }
async function fetchPokemonPrices(details) {
  const language = /japanese|\bjp\b/i.test(`${details.set_name} ${details.parallel_or_variant}`) ? "japanese" : "english";
  let id = details.pptId || null;
  let searched = null;
  if (!id) {
    const query = { search: details.player_name, limit: 10, language };
    if (details.set_name) query.set = details.set_name;
    let data = await pptGet("/cards", query);
    let list = pptCards(data).map(pptCardInfo);
    if (!list.length && details.set_name) {
      // The set name may be worded differently; retry on the name alone.
      data = await pptGet("/cards", { search: `${details.player_name} ${details.set_name}`, limit: 10, language });
      list = pptCards(data).map(pptCardInfo);
    }
    const number = cardNumberKey(details.card_number);
    const match = number ? list.find((c) => cardNumberKey(c.number) === number) : list.length === 1 ? list[0] : null;
    if (!match) {
      return {
        matched: false,
        candidates: list.slice(0, 6),
        reason: !list.length ? "PokemonPriceTracker found no cards for that name and set." : number ? `None of the ${list.length} cards found has number ${details.card_number}.` : "Add the card # so the right card can be picked.",
      };
    }
    id = match.id;
    searched = match;
  }
  const full = pptCards(await pptGet("/cards", { tcgPlayerId: id, includeEbay: true, language }))[0];
  if (!full) throw new Error("PokemonPriceTracker returned no data for that card.");
  const info = pptCardInfo(full);
  // (Gem rates / population need PokemonPriceTracker's Business plan, so they aren't fetched.)
  const grade = (g) => (g ? { aud: convertUsdToAud(g.avg), count: g.count, recent: g.recent, confidence: g.confidence, trend: g.trend, lastSale: g.lastSale } : null);
  return {
    matched: true,
    id,
    name: info.name || (searched && searched.name),
    number: info.number || (searched && searched.number),
    set: info.set || (searched && searched.set),
    rawAud: info.rawUsd != null ? convertUsdToAud(info.rawUsd) : null,
    psa9: grade(info.psa9),
    psa10: grade(info.psa10),
    creditsLeft: pptCreditsLeft,
  };
}

function normalizeCardText(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// The grade Gemini read off the slab, e.g. "PSA 10" -> { company: "PSA", value: "10" }.
function wantedGrade(card) {
  if (card.is_graded && card.grade) {
    const parts = String(card.grade).trim().split(/\s+/);
    const value = parts[parts.length - 1];
    const company = card.grading_company || (parts.length > 1 ? parts[0] : null);
    return { company, value };
  }
  return null;
}

// Market value from sold listings: average of the 5 most recent (or of however many exist).
const COMPS_TO_AVERAGE = 5;
function summarizeSales(sales, label, pricedAs, count = COMPS_TO_AVERAGE) {
  const used = sales.slice(0, count);
  const priceUsd = Math.round((used.reduce((s, r) => s + Number(r.price), 0) / used.length) * 100) / 100;
  const lastDate = new Date(used[0].date).toLocaleDateString();
  return {
    success: true,
    priceUsd,
    priceAud: convertUsdToAud(priceUsd),
    source: used.length === 1 ? `${label} · last sale ${lastDate}` : `${label} · avg of last ${used.length} sales`,
    confidence: "Sold comps",
    pricedAs,
    sales: used.map((r) => ({ date: r.date, priceUsd: Number(r.price), title: r.title, url: r.url })),
  };
}

// Sellers often list many copies of one card at once. The listings don't say who sold what, so
// sales on the same day with near-identical titles are treated as one seller's batch, and only
// the first is counted.
function onePerSellerPerDay(sales) {
  const kept = [];
  for (const sale of sales) {
    const day = String(sale.date).slice(0, 10);
    const tokens = new Set(normalizeCardText(sale.title).split(" ").filter(Boolean));
    const sameBatch = kept.some((k) => {
      if (k.day !== day) return false;
      const shared = [...tokens].filter((t) => k.tokens.has(t)).length;
      return shared / (tokens.size + k.tokens.size - shared) >= 0.8;
    });
    if (!sameBatch) kept.push({ day, tokens, sale });
  }
  return kept.map((k) => k.sale);
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const AUTO_WORDS = /\b(auto|autos|autograph|autographs|autographed|au|signature|signatures|sig|signed|rpa)\b/;
const RELIC_WORDS = /\b(patch|patches|relic|relics|jersey|jerseys|jumbo|memorabilia|materials|swatch|swatches|game worn|player worn|rpa)\b/;
const JUNK_WORDS = /\b(lot|lots|bundle|reprint|reprints|rp|custom|facsimile|proxy)\b/;
const PARALLEL_WORDS = /\b(silver|gold|red|blue|green|orange|purple|pink|black|white|bronze|teal|aqua|yellow|holo|refractor|shimmer|wave|mojo|cracked ice|ice|disco|hyper|neon|pulsar|scope|velocity|tie dye|camo|sparkle|lazer|laser|foil|rainbow|xfractor|sapphire|ruby|emerald|variation|variations|ssp|short print|case hit)\b/;
// Product lines sold under the same brand as their parent set (e.g. "Topps Chrome Update" vs
// "Topps Chrome"). A listing naming one that the card's set doesn't is a different card.
const SUB_PRODUCT_WORDS = ["update", "sapphire", "cosmic", "black", "cactus jack", "draft picks", "platinum", "overtime", "logofractor"];
// Words that describe a card's general finish or rarity rather than naming a specific parallel,
// so they don't count as "extra" when matching a parallel.
const GENERIC_FINISH_WORDS = new Set(["refractor", "holo", "foil", "prizm", "variation", "variations", "ssp", "short print", "case hit"]);
const TEAM_COLOUR_NAMES =/\b(red sox|red wings|white sox|blue jays|blue jackets|green bay|golden state|black hawks)\b/g;
const SET_FILLER_WORDS =new Set(["panini", "nba", "nfl", "mlb", "basketball", "football", "baseball", "soccer", "trading", "card", "cards", "pokemon", "tcg", "english", "auto", "autograph", "rookie"]);
// Pokémon rarity words: sellers abbreviate them ("SIR", "Alt Art") or leave them out, so they
// don't count towards matching the set — the card number does that job.
const POKEMON_RARITY_WORDS = new Set(["special", "illustration", "rare", "alternate", "alt", "art", "full", "secret", "ultra", "hyper", "holo", "promo", "double", "sir", "ir"]);
const FOREIGN_LANGUAGE_WORDS = /\b(japanese|japan|jp|jpn|chinese|korean|kor|german|french|italian|spanish|portuguese|thai|indonesian)\b/;

function isPokemonCard(card) {
  return /pok[eé]mon/i.test(String(card.sport || ""));
}

// "#223/197" -> "223", "032" -> "32", "#FP-GWI" -> "fp gwi". Pokémon numbers carry the set size
// after the slash, which sellers often leave off.
function cardNumberKey(s) {
  const n = normalizeCardText(String(s || "").replace(/^\s*#/, "").replace(/\s*\/\s*\d+\s*$/, ""));
  return /^\d+$/.test(n) ? String(Number(n)) : n;
}

// What to match listings against, from the details Gemini read off the card.
function cardProfile(card) {
  // Gemini sometimes describes base cards as "Rookie Card Base" — that isn't a parallel name.
  const variant = normalizeCardText(card.parallel_or_variant)
    .replace(/\b(rookie card|rookie|rc|base card|base|card|parallel|variant)\b/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const describing = normalizeCardText([card.set_name, card.parallel_or_variant].join(" "));
  const printRun = (String(card.parallel_or_variant || "").match(/\/\s*(\d{1,4})\b/) || [])[1] || "";
  const pokemon = isPokemonCard(card);
  return {
    pokemon,
    printRun,
    describing,
    grade: wantedGrade(card),
    variant,
    // A serial-numbered card with no parallel name still isn't a base card.
    isBase: !variant && !printRun,
    variantTokens: variant.split(" ").filter((t) => t.length > 2),
    nameTokens: normalizeCardText(card.player_name).split(" ").filter((t) => t.length > 1),
    setTokens: normalizeCardText(card.set_name)
      .split(" ")
      .filter((t) => t.length > 2 && !/^\d+$/.test(t) && !SET_FILLER_WORDS.has(t) && !(pokemon && POKEMON_RARITY_WORDS.has(t))),
    number: cardNumberKey(card.card_number),
    year: String(card.year || "").slice(0, 4),
    isAuto: AUTO_WORDS.test(describing),
    isRelic: RELIC_WORDS.test(describing),
  };
}

function listingCardNumber(r) {
  const m = String(r.title || "").match(/#\s*([A-Za-z0-9-]+)/);
  if (m) return cardNumberKey(m[1]);
  return r.matched_card && r.matched_card.number ? cardNumberKey(r.matched_card.number) : "";
}

// Keep only sold listings that clearly are this card — same player, year, set, card number,
// parallel, grade, and auto/relic status.
// The names a grading company goes by in listing titles , lowercased.
const GRADER_ALIASES = {
  bgs: ["bgs", "beckett"],
  beckett: ["bgs", "beckett"],
  cgc: ["cgc", "csg"],
  csg: ["cgc", "csg"],
};
function graderNames(company) {
  const key = normalizeCardText(company);
  return GRADER_ALIASES[key] || [key];
}

function filterSoldListings(card, results, q) {
  const p = cardProfile(card);
  // Sellers name some graders more than one way ("Beckett 9.5" is a BGS 9.5).
  // The value can't run on into a decimal, so a BGS 9 search doesn't take BGS 9.5 sales.
  const companyNames = p.grade && p.grade.company ? graderNames(p.grade.company) : [];
  const gradeInTitle = p.grade
    ? new RegExp(`\\b${companyNames.length ? `(?:${companyNames.map(escapeRegExp).join("|")})\\s*(?:gem\\s*(?:mint|mt)\\s*)?` : ""}${escapeRegExp(p.grade.value)}(?![.\\d])`, "i")
    : null;
  const mostOf = (tokens, hay) => tokens.filter((t) => hay.includes(t)).length >= Math.ceil((tokens.length * 2) / 3);

  // Why listings were rejected, so a "no sales" result can say whether the paste had nothing
  // or the filter ruled everything out.
  const rejected = {};
  const reject = (reason) => {
    rejected[reason] = (rejected[reason] || 0) + 1;
    return false;
  };

  // Same player, year and set — the pool used to work out the card number when it's unknown.
  const sameCardFamily = results.filter((r) => {
    if (!r || !(Number(r.price) > 0) || !r.date || r.listing_type === "fixed") return reject("not a completed sale");
    const title = normalizeCardText(r.title);
    if (!p.nameTokens.length || !p.nameTokens.every((t) => title.includes(t))) return reject("a different player");
    const set = (r.matched_card && r.matched_card.set) || {};
    if (p.pokemon) {
      // Pokémon titles often skip the year, so only a different year rules a listing out.
      const years = title.match(/\b(199\d|20[0-3]\d)\b/g) || [];
      if (p.year && years.length && !years.includes(p.year)) return reject("a different year");
      if (FOREIGN_LANGUAGE_WORDS.test(title) && !FOREIGN_LANGUAGE_WORDS.test(p.describing)) return reject("a different language");
    } else if (p.year && !title.includes(p.year) && !String(set.year || "").includes(p.year)) return reject("a different year");
    if (p.setTokens.length && !mostOf(p.setTokens, `${title} ${normalizeCardText(set.release)} ${normalizeCardText(set.name)}`)) return reject("a different set");
    return true;
  });

  // Gemini can't see the number on the front of a raw card. Inserts and autographs from the
  // same set have their own numbers, so lock onto the number most of this card's sales share.
  let number = p.number;
  if (!number) {
    const counts = {};
    for (const r of sameCardFamily) {
      const n = listingCardNumber(r);
      if (n) counts[n] = (counts[n] || 0) + 1;
    }
    number = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || "";
  }

  const sales = sameCardFamily.filter((r) => {
    const rawTitle = r.title || "";
    const title = normalizeCardText(rawTitle);
    if (JUNK_WORDS.test(title)) return reject("a lot or reprint");
    if (AUTO_WORDS.test(title) !== p.isAuto) return reject(p.isAuto ? "not autographed" : "an autograph");
    if (RELIC_WORDS.test(title) !== p.isRelic) return reject(p.isRelic ? "not a patch/relic" : "a patch/relic");

    // Inserts and multi-player cards from the same set often skip the "#"; if the listing gives
    // no number, the card's number still has to appear in the title.
    const n = listingCardNumber(r);
    if (number && n && n !== number) return reject("a different card number");
    // Only when the number was read off the card; a number worked out from sales is a guess.
    if (p.number && !n && !` ${title} `.replace(/ 0+(\d)/g, " $1").includes(` ${p.number} `)) return reject("no card number to confirm");

    const slabGrade = r.grade && r.grade.grade_value;
    const looksSlabbed =
      slabGrade || /\b(psa|bgs|sgc|cgc|beckett|tag)\s*\d/i.test(rawTitle) || /\b(graded|slabbed|black label|black 10|pristine 10|gem mint 10)\b/i.test(rawTitle);
    if (!p.grade) {
      if (looksSlabbed) return reject("graded (yours is raw)");
    } else if (slabGrade) {
      if (String(r.grade.grade_value) !== p.grade.value) return reject("a different grade");
      // Matches "BGS", "Beckett" or "Beckett Grading Services".
      const slabCompany = normalizeCardText(r.grade.company_name).split(" ");
      if (p.grade.company && !companyNames.some((n) => slabCompany.includes(n))) return reject("a different grading company");
    } else if (!gradeInTitle.test(rawTitle)) {
      return reject(looksSlabbed ? "a different grade" : `raw or not ${p.grade.company || ""} ${p.grade.value}`.replace(/\s+/g, " "));
    }

    // A sub-product line (e.g. "Update", "Sapphire") the card's own set name doesn't include.
    const subProduct = !p.pokemon && SUB_PRODUCT_WORDS.find((w) => new RegExp(`\\b${w}\\b`).test(title) && !p.describing.includes(w));
    if (subProduct) return reject(`a different product line ("${subProduct}")`);

    // Team names and the card's own set/player words are removed first, so a "Red Sox" base
    // card or a "Gold Standard" set isn't mistaken for a coloured parallel.
    const ownWords = new Set([...p.setTokens, ...p.nameTokens, ...p.variantTokens]);
    const otherWords = title.replace(TEAM_COLOUR_NAMES, " ").split(" ").filter((t) => !ownWords.has(t)).join(" ");

    if (p.pokemon) {
      // Pokémon "/197" is the set size, not a print run, and holo/full-art words describe the
      // card itself — the number already pins it down. Only a reverse holo is a different version.
      const reverse = /\breverse\b/.test(title) && !p.describing.includes("reverse");
      if (reverse) return reject("a reverse holo");
      if (!p.isBase && !mostOf(p.variantTokens, title)) return reject(`not the "${p.variant}" version`);
    } else if (p.isBase) {
      // Base cards aren't serial-numbered ("/99" titles are parallels), and unnumbered parallels
      // like Silver Prizm show up as colour/finish words.
      if (r.parallel_name || /\/\s*\d{1,4}\b/.test(rawTitle) || PARALLEL_WORDS.test(otherWords)) {
        return reject("a parallel (yours is base)");
      }
    } else {
      if (!mostOf(p.variantTokens, `${normalizeCardText(r.parallel_name)} ${title}`)) {
        return reject(`not the "${p.variant}" parallel`);
      }
      // Extra finish words mean a different parallel ("Gold Wave" isn't "Gold").
      const extra = (otherWords.match(new RegExp(PARALLEL_WORDS.source, "g")) || []).filter((w) => !GENERIC_FINISH_WORDS.has(w));
      if (extra.length) return reject(`a different parallel ("${extra[0]}")`);
      const listingRun = (rawTitle.match(/\/\s*(\d{1,4})\b/) || [])[1];
      if (p.printRun && listingRun && listingRun !== p.printRun) return reject("a different print run");
    }
    return true;
  }).sort((a, b) => new Date(b.date) - new Date(a.date));

  const unique = onePerSellerPerDay(sales);
  return { q, sales: unique, diag: { total: results.length, rejected } };
}

// Plain-English explanation of a search that found no usable sales.
function describeNoSales(searches) {
  const best = searches.reduce((a, b) => (b.diag.total > a.diag.total ? b : a), searches[0]);
  if (!best || best.diag.total === 0) {
    return "No sales could be read from your paste.";
  }
  const reasons = Object.entries(best.diag.rejected)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => `${count} ${reason}`)
    .join(", ");
  return `Your paste had ${best.diag.total} sale${best.diag.total === 1 ? "" : "s"}, but none matched this card (${reasons}).`;
}

// Gemini's rough guess at a scanned card's value. There are no sold listings behind it, so it's
// always labelled as an AI estimate and never drives a sell or grade call.
async function estimatePriceWithAi(card) {
  if (!card.player_name || card.player_name === "Unknown Player") {
    return { success: false, error: "This card hasn't been identified yet. Rescan the photo first." };
  }
  const prompt = `Estimate the realistic market value in AUD for this card: ${card.year || ""} ${card.set_name || ""} ${card.player_name || ""} ${card.parallel_or_variant || ""} ${card.grade ? "Grade: " + card.grade : "Raw"}. Return ONLY a JSON object: {"estimated_value_aud": 120.00}`;
  let text;
  try {
    text = String(await callGeminiAi(prompt)).replace(/```json|```/g, "").trim();
  } catch (e) {
    return { success: false, error: `Gemini isn't available right now (${e.message || e}).` };
  }
  let value = null;
  try {
    value = Number(JSON.parse(text).estimated_value_aud);
  } catch (e) {
    const m = text.match(/\d+(\.\d+)?/);
    if (m) value = Number(m[0]);
  }
  if (!(value > 0)) return { success: false, error: "Gemini couldn't give an estimate." };
  return { success: true, priceAud: value, source: "Gemini estimate · no sold listings", confidence: "AI estimate", note: "Check eBay sold listings before you rely on this." };
}

// ===== Comps from pasted sold listings =====
// The last 3 matching sales for each grade tier of one card.
// `details`: { player_name, year, set_name, card_number, parallel_or_variant }
// `tiers`:   [{ key: "raw" | "psa9" | "psa10", grade: null | "PSA 9" | "SGC 10" | ... }]
const COMPS_PER_TIER = 3;

function mostCommon(values) {
  const counts = {};
  for (const v of values) if (v) counts[v] = (counts[v] || 0) + 1;
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || null;
}

function compTierCard(details, grade) {
  return {
    ...details,
    is_graded: Boolean(grade),
    grade: grade || null,
    grading_company: grade ? String(grade).split(/\s+/)[0] : null,
  };
}

// Comps from sales you pasted (e.g. an eBay sold search page), run through the same matching
// matching rules below. `sales`: [{ title, price (US$), date }].
function compsFromPastedSales(details, tiers, sales) {
  const perTier = tiers.map((t) => ({ tier: t, search: filterSoldListings(compTierCard(details, t.grade), sales, "your pasted sales") }));
  return summarizeTierComps(details, perTier, "Pasted sales");
}

// Reads sold listings out of text copied from a sold-results page (eBay sold search with
// Ctrl+A / Ctrl+C, 130 Point, CardHedger…) using Gemini. Returns
// [{ title, price (US$), date, listing_type, url: null }] ready for the comp matching, plus
// how many rows were skipped for an unknown currency.
const PASTED_SALES_PROMPT = `The text below was copied from a web page of SOLD trading card listings (an eBay sold search, 130 Point, CardHedger or similar). Extract every individual sold listing.

Rules:
- Only completed sales with a sold price. Ignore active listings, ads, "Shop on eBay" placeholders, navigation, filters and recommendations.
- On eBay, stop at the heading "Results matching fewer words" — listings after it are not good matches.
- "price" is the final sold price of the item as a number (no shipping). For "Best offer accepted" use the price shown. If a price range is shown, skip that row.
- "currency": "AUD" for AU $ / A$, "USD" for US $ / $ on US sites / "USD", otherwise the ISO code.
- "date": the sold date as YYYY-MM-DD. If the year is missing, use ${new Date().getFullYear()} (or the previous year if that date would be in the future).
- "title": the listing title exactly as shown.

Return ONLY a JSON array, no markdown: [{"title":"","price":0,"currency":"AUD","date":"YYYY-MM-DD"}]`;

async function readSoldListingsFromText(text) {
  const clipped = String(text || "").slice(0, 60000);
  const raw = await callGeminiAi(`${PASTED_SALES_PROMPT}\n\nCopied page text:\n${clipped}`);
  const cleaned = String(raw).replace(/```json|```/g, "").trim();
  const rows = JSON.parse(cleaned.slice(cleaned.indexOf("["), cleaned.lastIndexOf("]") + 1));
  const rate = currentUsdToAudRate();
  let skipped = 0;
  const sales = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const price = Number(r.price);
    const date = /^\d{4}-\d{2}-\d{2}/.test(String(r.date || "")) ? String(r.date).slice(0, 10) : null;
    if (!(price > 0) || !r.title || !date) continue;
    const currency = String(r.currency || "").toUpperCase();
    // The comp matching works in US$, so AUD is converted at the live rate.
    const usd = currency === "USD" ? price : currency === "AUD" ? price / rate : null;
    if (usd == null) {
      skipped += 1;
      continue;
    }
    sales.push({ title: String(r.title), price: Math.round(usd * 100) / 100, date: `${date}T12:00:00Z`, listing_type: "auction", url: null });
  }
  return { sales, skipped };
}

function summarizeTierComps(details, perTier, sourceLabel) {
  const numberKnown = Boolean(cardProfile(details).number);
  return perTier.map(({ tier, search }) => {
    const sales = search.sales;
    const used = sales.slice(0, COMPS_PER_TIER);
    const catalogIds = [...new Set(used.map((r) => r.matched_card && r.matched_card.card_id).filter(Boolean))];
    // "High confidence" = safe to write into the card automatically: the card number is known
    // (so every accepted sale had to show it), at least 2 sales from different sellers, and
    // no sign they're different catalogue cards.
    const reasons = [];
    if (!numberKnown) reasons.push("no card number to match on");
    if (used.length < 2) reasons.push(used.length === 0 ? "no matching sales" : "only 1 matching sale");
    if (catalogIds.length > 1) reasons.push("sales matched to different catalogue cards");
    const summary = used.length ? summarizeSales(sales, sourceLabel, null, COMPS_PER_TIER) : null;
    return {
      key: tier.key,
      grade: tier.grade,
      priceUsd: summary ? summary.priceUsd : null,
      priceAud: summary ? summary.priceAud : null,
      sales: summary ? summary.sales : [],
      highConfidence: reasons.length === 0,
      reasons,
      note: used.length ? null : describeNoSales([search]),
      cardId: mostCommon(sales.map((r) => r.matched_card && r.matched_card.card_id)),
      parallelId: mostCommon(sales.map((r) => r.parallel_id)),
      gradeId: mostCommon(sales.map((r) => r.grade && r.grade.grade_id)),
    };
  });
}

// eBay's sold-listings search, which shows what cards actually sold for.
function ebaySoldUrl(text) {
  return `https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(String(text || "").replace(/\s+/g, " ").trim())}&LH_Sold=1&LH_Complete=1`;
}

// Card Hedge's free price guide search (Raw / PSA 9 / PSA 10 prices per parallel, from eBay,
// Fanatics, Heritage and Goldin sales). Grades and eBay "-word" exclusions are left out because
// its results already show every grade.
function cardHedgerUrl(text) {
  const q = String(text || "")
    .replace(/\s-\w+/g, " ")
    .replace(/\b(PSA|BGS|SGC|CGC|TAG)\s*\d+(\.5)?\b/gi, " ")
    .replace(/#/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return `https://ai.cardhedger.com/price-guide?query=${encodeURIComponent(q)}&queryTags=${encodeURIComponent(JSON.stringify([q]))}`;
}

// Universal AI Call Proxy with exponential backoff retries & safe string parsing
const GEMINI_TIMEOUT_MS = 60000;

async function callGeminiAi(promptText, imageBase64 = null, mimeType = "image/jpeg", retries = 2, delay = 3000) {
  if (!supabaseClient) {
    throw new Error("Supabase client is not initialized.");
  }

  let cleanBase64 = imageBase64;
  if (cleanBase64 && cleanBase64.includes(",")) {
    cleanBase64 = cleanBase64.split(",")[1];
  }
  // Photos are converted to JPEG on the way in, so go by the data rather than the original file type.
  if (cleanBase64 && cleanBase64.startsWith("/9j/")) mimeType = "image/jpeg";
  else if (cleanBase64 && cleanBase64.startsWith("iVBORw0KGgo")) mimeType = "image/png";

  for (let i = 0; i < retries; i++) {
    try {
      // A request that never answers would otherwise leave the app spinning forever.
      const { data, error } = await Promise.race([
        supabaseClient.functions.invoke("analyze-card", {
          body: {
            prompt: promptText,
            imageBase64: cleanBase64,
            mimeType: mimeType
          }
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Gemini took too long to answer.")), GEMINI_TIMEOUT_MS)),
      ]);

      if (error) throw error;
      if (data && data.error) throw new Error(data.error);

      const output = typeof data === "string" ? data : data?.text || data?.result || JSON.stringify(data);
      if (!output || output === "{}") throw new Error("Empty response payload from Gemini Edge Function.");

      return output;
    } catch (err) {
      console.warn(`Supabase AI Function attempt ${i + 1} failed:`, err.message || err);
      
      if (i === retries - 1) throw err;
      
      await new Promise((resolve) => setTimeout(resolve, delay * Math.pow(2, i)));
    }
  }
}
