// Import prices from a Hobby Card Index collection export (CSV). Every match is shown before
// anything is saved, and prices you checked yourself are left alone unless you tick them.
// The export's prices are in US$ whatever currency the site is showing.

const HCI_HELD = ["Raw", "Graded", "Listed", "At Grading"];
// Matches scoring at least this much are ticked for you; anything lower has to be ticked by hand.
const HCI_SURE = 60;

// CSV text -> [{ header: value }]. Handles quoted fields, commas, line breaks and a BOM.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((v) => v !== "")) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
}

function parseHciExport(text) {
  const rows = parseCsv(text);
  if (!rows.length || !("Player" in rows[0]) || !("Current Value" in rows[0]) || !("Grade" in rows[0])) {
    throw new Error("That doesn't look like a Hobby Card Index collection export. In Hobby Card Index, export your collection as a CSV and choose that file.");
  }
  return rows.map((r, i) => {
    const name = r["Card Name"] || "";
    const number = r["Card #"] || (name.match(/#\s*([A-Za-z0-9/-]+)/) || [])[1] || "";
    const value = r["Current Value"] === "" ? null : Number(r["Current Value"]);
    return {
      index: i,
      // The site's own card ID never changes, so it's what a confirmed match is remembered by.
      key: `${r["Card ID"] || [name, r.Player, r.Year, r.Brand].join("|")}|${hciGrade(r.Grade)}`.toLowerCase(),
      player: r.Player || name,
      year: (r.Year || "").slice(0, 4),
      cardId: r["Card ID"] || "",
      name: name || [r.Year, r.Brand, r.Set, r.Player].filter(Boolean).join(" "),
      marked: /price check/i.test([r.Tags, r.Notes, r.Folder, r.Collection, r.Binder, r.Portfolio, r["Folder Name"], r["Collection Name"]].filter(Boolean).join(" ")),
      brand: r.Brand || "",
      category: r.Category || "",
      printRun: Number((String(r["Serial #"] || "").match(/(\d+)\s*$/) || [])[1]) || null,
      set: r.Set || name,
      number: number.replace(/^#/, ""),
      parallel: r.Parallel || (name.match(/\[([^\]]+)\]/) || [])[1] || "",
      grade: hciGrade(r.Grade),
      costUsd: r["Purchase Price"] === "" ? null : Number(r["Purchase Price"]),
      valueUsd: Number.isFinite(value) && value > 0 ? value : null,
      quantity: Number(r.Quantity) || 1,
    };
  });
}

// ===== PSA price checks =====
// The export only prices a card at the grade it's listed as. To get PSA 9 and PSA 10 prices for a
// raw card, it's listed there again at those grades (cost 0). Those extra rows are recognised here,
// and their prices go onto the raw card instead of being added as new cards.
const PSA_CHECK_NOTE = "PSA price check";
const PSA_CHECK_TRIAL = 5; // cards in the first test file
const PSA_CHECK_SLOTS = { "psa 8": "psa8", "psa 9": "psa9", "psa 10": "psa10" };
// The grades a raw card needs an entry for: PSA 8 only on older cards.
const psaCheckGrades = (withPsa8) => Object.keys(PSA_CHECK_SLOTS).filter((g) => g !== "psa 8" || withPsa8);

// Unmarked rows count too when they cost nothing, share a Card ID with a raw row and aren't a slab
// you have in the app (`items`), in case Hobby Card Index drops the note.
function splitPsaChecks(rows, items, rate) {
  const inFile = new Set(rows.filter((r) => r.grade === "raw" && r.cardId).map((r) => r.cardId.toLowerCase()));
  // Raw cards an earlier import linked, so a folder exported by itself works too.
  const inApp = new Set(items.map((i) => String(i.card.hciKey || "")).filter((k) => k.endsWith("|raw")).map((k) => k.slice(0, -4)));
  const rawIds = { has: (id) => Boolean(id) && (inFile.has(id.toLowerCase()) || inApp.has(id.toLowerCase())) };
  const isCheck = (r) =>
    Boolean(PSA_CHECK_SLOTS[r.grade]) &&
    (r.marked || (!(r.costUsd > 0) && rawIds.has(r.cardId) && !items.some((i) => (hciScore(r, i, rate) || 0) >= HCI_SURE)));
  const checks = rows.filter(isCheck);
  // Stand-in raw rows for cards that only have PSA entries in this file.
  const standIns = [];
  checks.forEach((r) => {
    const id = r.cardId.toLowerCase();
    if (!inFile.has(id) && inApp.has(id) && !standIns.some((s) => s.cardId === r.cardId)) standIns.push({ ...r, grade: "raw", key: `${id}|raw`, valueUsd: null, costUsd: null, pricesOnly: true });
  });
  return {
    main: [...rows.filter((r) => !checks.includes(r)), ...standIns],
    checks: checks.filter((r) => rawIds.has(r.cardId)),
    // Linked to a different card than the raw one, so its price can't be trusted for it.
    lost: checks.filter((r) => !rawIds.has(r.cardId)),
  };
}

// CSV for Hobby Card Index's import: each raw row again as a PSA 9 and a PSA 10 (and a PSA 8 if it has `withPsa8`). `have` holds
// "cardId|grade" for the entries that are already there.
function psaCheckCsv(rows, have) {
  const category = (r) => ({ NBA: "Basketball", WNBA: "Basketball", NFL: "Football", MLB: "Baseball", "Pokémon": "Pokemon", MMA: "MMA", Soccer: "Soccer", WWE: "Wrestling" }[hciSport(r.category)] || r.category);
  const cell = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
  const head = ["Card Name", "Player", "Year", "Brand", "Set", "Card Number", "Parallel", "Numbered To", "Grade", "Category", "Purchase Price", "Quantity", "Notes"];
  const name = (r) => (r.name.includes(r.year) && r.name.includes(r.number) ? r.name : [hciCardText(r), r.player, r.number && `#${r.number}`].filter(Boolean).join(" "));
  const lines = rows.flatMap((r) => psaCheckGrades(r.withPsa8).filter((g) => !have.has(`${r.cardId}|${g}`)).map((g) =>
    [name(r), r.player, r.year, r.brand, r.set, r.number, r.parallel, r.printRun || "", g.toUpperCase(), category(r), "0.00", 1, PSA_CHECK_NOTE]));
  return [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
}
function downloadCsv(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Opens Hobby Card Index with the card's name copied, ready to paste into its search. The Card ID in
// the export isn't a page address (it opens a different card), so there's no direct link.
function HciSearchLink({ card, className, style, children, href = "https://hobbycardindex.com/", site = "Hobby Card Index" }) {
  const [copied, setCopied] = useState(false);
  const h = card.hciCard || {};
  const number = h.number || String(card.cardNum || "").replace(/^#/, "");
  const text = [card.player, h.set || card.card, h.parallel && !/^base$/i.test(h.parallel) ? h.parallel : "", number].filter(Boolean).join(" ").replace(/\s+/g, " ");
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={`Copies "${text}" and opens ${site}`} className={className} style={style} onClick={() => { copyToClipboard(text).then((ok) => setCopied(ok !== false)); }}>
      {copied ? "Name copied, paste it there" : children}
    </a>
  );
}

function hciGrade(g) {
  const s = String(g || "").trim().toLowerCase();
  return !s || s === "raw" || s === "ungraded" ? "raw" : s;
}
// "#032/198" -> "32/198", "CON-08" -> "con8", so the two sites' styles compare equal.
function hciNumber(n) {
  return String(n || "").toLowerCase().replace(/^#/, "").replace(/[^a-z0-9/]/g, "-").replace(/(^|[^0-9])0+(?=\d)/g, "$1").replace(/-/g, "");
}
function hciWords(s) {
  return normalizeCardText(String(s || "").replace(/['’]/g, "")).split(" ").filter((w) => w && !["jr", "sr", "ii", "iii", "the", "and", "panini", "cards", "card", "base"].includes(w));
}
// Same word, allowing a shortened first name or one or two wrong letters ("Holmegren", "Brinks").
function hciSameWord(a, b) {
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (s.length >= 3 && l.startsWith(s)) return true;
  if (s.length < 5 || l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  let j = 0;
  while (j < s.length - i && s[s.length - 1 - j] === l[l.length - 1 - j]) j++;
  return Math.max(s.length, l.length) - i - j <= 1;
}
function hciSameName(a, b) {
  const x = hciWords(a);
  const y = hciWords(b);
  if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (s.length === 1 && l.length > 1) return false;
  return s.every((w) => l.some((v) => hciSameWord(w, v)));
}

// How well one export row fits one of your cards (null = can't be the same card).
function hciCardNumber(c) {
  return hciNumber(c.cardNum || (c.compSearch && c.compSearch.card_number) || (String(c.card || "").match(/#\s*([A-Za-z0-9-]+)/) || [])[1] || "");
}
// How well a card's details line up with the Hobby Card Index card its price came from: "exact",
// "partial" or "loose". Null for cards imported before those details were saved.
function hciMatchQuality(card) {
  const h = card.hciCard;
  if (!h) return null;
  const a = hciNumber(h.number);
  const b = hciCardNumber(card);
  if (a && b && a !== b) return "loose";
  const mine = hciWords(card.card);
  const theirs = [...new Set(hciWords(`${h.set} ${h.parallel}`))].filter((w) => !/^\d+$/.test(w));
  const share = theirs.length ? theirs.filter((w) => mine.some((v) => hciSameWord(w, v))).length / theirs.length : 1;
  if (a && b) return share >= 0.6 ? "exact" : "partial";
  return share >= 0.6 ? "partial" : "loose";
}

function hciScore(row, item, rate) {
  const c = item.card;
  if (hciGrade(c.grade) !== row.grade) return null;
  if (c.hciKey && c.hciKey === row.key) return 500;
  if (!hciSameName(row.player, c.player)) return null;
  let score = 0;
  const a = hciNumber(row.number);
  const b = hciCardNumber(c);
  if (a && b) score += a === b ? 50 : -35;
  const year = (String(c.card || "").match(/\b(?:19|20)\d{2}\b/) || [])[0];
  if (row.year && year) score += row.year === year ? 15 : Math.abs(Number(row.year) - Number(year)) === 1 ? 0 : -25;
  const mine = hciWords(c.card);
  const theirs = [...new Set(hciWords(`${row.set} ${row.parallel}`))].filter((w) => !/^\d+$/.test(w));
  const shared = theirs.filter((w) => mine.some((v) => hciSameWord(w, v))).length;
  if (theirs.length) score += Math.round((shared / theirs.length) * 20);
  if (row.costUsd != null && row.costUsd > 0) {
    const cost = item.cost / (Number(c.quantity) || 1);
    const aud = row.costUsd * rate;
    if (Math.min(Math.abs(aud - cost), Math.abs(aud - item.cost)) <= Math.max(0.3, aud * 0.02)) score += 15;
  }
  return score;
}

// Pairs each row with at most one card, best matches first.
// `items`: [{ id, src, card, cost }]. Returns { matches: [{ row, item, score, sure }], unusedItems }.
function matchHciRows(rows, items, rate) {
  const pairs = [];
  for (const row of rows) for (const item of items) {
    const score = hciScore(row, item, rate);
    if (score != null && score > 0) pairs.push({ row, item, score });
  }
  pairs.sort((p, q) => q.score - p.score);
  const byRow = new Map();
  const taken = new Set();
  for (const p of pairs) {
    if (byRow.has(p.row.index) || taken.has(p.item.id)) continue;
    const rivals = pairs.filter((q) => q !== p && ((q.row === p.row && !taken.has(q.item.id)) || (q.item === p.item && !byRow.has(q.row.index))));
    const lead = rivals.length ? p.score - Math.max(...rivals.map((q) => q.score)) : Infinity;
    byRow.set(p.row.index, { ...p, sure: p.score >= HCI_SURE && lead >= 10 });
    taken.add(p.item.id);
  }
  return {
    matches: rows.map((row) => byRow.get(row.index) || { row, item: null, score: 0, sure: false }),
    unusedItems: items.filter((i) => !taken.has(i.id)),
  };
}

// What importing one match would do: { slot, aud, old, status, note, ticked }.
function hciPlan(match, rate) {
  const { row, item, sure } = match;
  if (!item) return { status: "unmatched", ticked: false, note: "Choose the card it belongs to" };
  const c = item.card;
  const slot = ownPriceSlot(c);
  const old = c[PRICE_SLOT_FIELDS[slot]];
  if (row.valueUsd == null) return { status: "noprice", slot, old, ticked: false, note: old != null && priceTrusted(c, slot) ? "No price in the export. Your saved price stays." : "No price in the export" };
  const aud = Math.round(row.valueUsd * rate * 100) / 100;
  const plan = { slot, aud, old };
  if (priceIsYours(c, slot)) return { ...plan, status: "yours", ticked: false, note: `You checked this yourself on ${shortPriceDate(priceInfoFor(c, slot).date)}` };
  // The site's export has listed the raw price for slabs from other graders (seen on BGS and SGC).
  if (c.grade && !/^psa\b/i.test(c.grade) && (old == null || aud < old * 0.6)) {
    return { ...plan, status: "check", ticked: false, note: `The export can show the raw price for ${c.grade.split(" ")[0]} slabs. Compare it with the card's page.` };
  }
  if (c.grade && old != null && aud < old * 0.4) return { ...plan, status: "check", ticked: false, note: "Far below your saved price. Is this the raw price?" };
  if (!sure) return { ...plan, status: "check", ticked: false, note: "Check this is the same card" };
  if (old != null && Math.abs(aud - old) > 15 && (aud > old * 2 || aud < old * 0.5)) {
    return { ...plan, status: "ok", ticked: true, note: priceTrusted(c, slot) ? "Big change since last time" : "Very different from your old price" };
  }
  return { ...plan, status: "ok", ticked: true, note: "" };
}

function hciCardInfo(row) {
  return { number: row.number || "", set: row.set || "", parallel: row.parallel || "" };
}
function applyHciPrice(card, match, plan, date) {
  return { ...cardWithCompValues(card, { [plan.slot]: plan.aud }, null, "hci", date), hciKey: match.row.key, hciCard: hciCardInfo(match.row) };
}

// "Basketball Cards 2023 Panini Select" -> "Panini Select".
function hciSetName(row) {
  return String(row.set || "").replace(/^(basketball|football|baseball|hockey|soccer|ufc|mma|wnba) cards (\d{4}\s+)?/i, "").replace(/\s+/g, " ").trim();
}
// Card text the way the app writes it: "2023 Panini Spectra Infrared Interstellar".
// Keeps the season you wrote ("2019-20") when it starts in the same year.
function hciCardText(row, current) {
  const season = (String(current || "").match(/\b(?:19|20)\d{2}[-–/]\d{2,4}\b/) || [])[0];
  const year = season && season.startsWith(row.year) ? season : row.year;
  const set = hciSetName(row);
  const known = hciWords(set);
  const version = /^base$/i.test(row.parallel) || (row.parallel && hciWords(row.parallel).every((w) => known.includes(w))) ? "" : row.parallel;
  const brand = row.brand && !normalizeCardText(set).includes(normalizeCardText(row.brand)) ? row.brand : "";
  return [set.startsWith(row.year) ? "" : year, brand, set, version].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}
// The name to give a card that's already in the app. The print run has its own field, and an
// autograph Hobby Card Index doesn't mention in the name is kept.
function hciNameFor(row, card) {
  let text = hciCardText(row, card.card);
  if (card.numbered && card.outOf) text = text.replace(/\s*\/\s*\d+\s*$/, "");
  if (/\bauto(graph)?s?\b/i.test(card.card || "") && !/auto|signature|\bink\b/i.test(text)) text += " Auto";
  return text;
}

// Where a card's details differ from Hobby Card Index: [{ field, from, to, ticked }]. Filling in
// something that's missing is ticked, and so is the Hobby Card Index name. A different year or number
// may mean it's the wrong card, so those aren't, and neither is the name when they disagree.
function hciDetailFixes(row, card, sure) {
  const fixes = [];
  const text = String(card.card || "").trim();
  const year = (text.match(/\b(?:19|20)\d{2}\b/) || [])[0];
  if (row.year && text && year !== row.year) fixes.push({ field: "year", label: "Year", from: year || "", to: row.year, ticked: Boolean(sure && !year) });
  // Only real spelling differences: "Cameron Brinks", not "Jaren Jackson Jr" without the full stop.
  const letters = (s) => normalizeCardText(String(s || "").replace(/['’]/g, "").replace(/-/g, " ")).split(" ").filter(Boolean).sort().join(" ");
  if (row.player && letters(row.player) !== letters(card.player)) fixes.push({ field: "player", label: "Player", from: card.player, to: row.player, ticked: Boolean(sure) });
  // A number only the saved comp search knows still counts as missing from the card itself.
  const number = card.cardNum || /#\s*[A-Za-z0-9]/.test(text) ? hciCardNumber(card) : "";
  if (row.number && hciNumber(row.number) !== number) fixes.push({ field: "number", label: "Card number", from: number ? card.cardNum || (text.match(/#\s*[A-Za-z0-9-]+/) || [])[0] || "" : "", to: `#${row.number}`, ticked: Boolean(sure && !number) });
  const name = hciNameFor(row, card);
  const clash = (year && row.year && year !== row.year) || (number && row.number && hciNumber(row.number) !== number);
  if (name && name !== text) fixes.unshift({ field: "name", label: "Name", from: text, to: name, ticked: Boolean(sure && !clash) });
  return fixes;
}

function applyHciDetails(card, row, fixes) {
  const out = { ...card, hciCard: hciCardInfo(row) };
  const search = card.compSearch ? { ...card.compSearch } : null;
  const has = (f) => fixes.some((x) => x.field === f);
  if (has("name")) {
    out.card = hciNameFor(row, card);
    // The number may only have been in the old name.
    if (!out.cardNum && row.number) out.cardNum = `#${row.number}`;
    if (search) Object.assign(search, { year: row.year || search.year, set_name: hciSetName(row), parallel_or_variant: row.parallel || "Base" });
  }
  if (has("player")) {
    out.player = row.player;
    if (search) search.player_name = row.player;
  }
  if (has("year")) {
    const text = String(out.card || "");
    out.card = /\b(?:19|20)\d{2}\b/.test(text) ? text.replace(/\b(?:19|20)\d{2}(?:[-–/]\d{2,4})?\b/, row.year) : `${row.year} ${text}`.trim();
    if (search) search.year = row.year;
  }
  if (has("number")) {
    out.cardNum = `#${row.number}`;
    out.card = String(out.card || "").replace(/\s*#\s*[A-Za-z0-9-]+/, "").trim();
    if (search) search.card_number = row.number;
  }
  if (search) out.compSearch = search;
  return out;
}

function hciSport(category) {
  const c = String(category || "").toLowerCase();
  if (/pok/.test(c)) return "Pokémon";
  if (/wnba/.test(c)) return "WNBA";
  if (/basketball/.test(c)) return "NBA";
  if (/baseball/.test(c)) return "MLB";
  if (/soccer/.test(c)) return "Soccer";
  if (/football/.test(c)) return "NFL";
  if (/ufc|mma/.test(c)) return "MMA";
  if (/wwe|wrestling/.test(c)) return "WWE";
  return "Other";
}

// A new app card from an export row. The cost in Hobby Card Index is one figure, so it all goes in
// Paid and no holding fee is added on top.
function hciNewCard(row, extra, plan, date) {
  const grade = row.grade === "raw" ? null : row.grade.toUpperCase();
  const card = {
    id: crypto.randomUUID(),
    player: row.player,
    card: hciCardText(row),
    cardNum: row.number ? `#${row.number}` : "",
    sport: hciSport(row.category),
    location: extra.location || "In Hand",
    rookie: false,
    numbered: Boolean(row.printRun),
    outOf: row.printRun,
    quantity: row.quantity || 1,
    shipMyCards: "No",
    status: grade ? "Graded" : "Raw",
    grade,
    paid: Number(extra.paid) || 0,
    shipping: 0,
    feesPct: 0.137,
    gradingService: grade ? "Bought Graded" : "PSA via Australia",
    psa10Prob: 0.35,
    psa9Prob: 0.45,
    actualSellPrice: null,
    datePurchased: extra.date || null,
    hciKey: row.key,
    hciCard: hciCardInfo(row),
  };
  return plan.aud != null ? applyHciPrice(card, { row }, plan, date) : card;
}

function HciImport({ cards, pokemonCards, setCards, setPokemonCards }) {
  const [file, setFile] = useState(null); // { name, date, rows }
  const [error, setError] = useState(null);
  const [ticks, setTicks] = useState({});
  const [picked, setPicked] = useState({}); // row index -> card id chosen by hand
  const [done, setDone] = useState(null);
  const [filter, setFilter] = useState("review");
  const [fixTicks, setFixTicks] = useState({}); // "row:field" -> true/false
  const [extras, setExtras] = useState({}); // row index -> { paid, date, location } for new cards
  const rate = currentUsdToAudRate();

  const items = useMemo(
    () => [
      ...cards.filter((c) => HCI_HELD.includes(c.status) && c.player).map((c) => ({ id: c.id, src: "cards", card: c, cost: computeCard(c).totalCost || 0 })),
      ...pokemonCards.filter((c) => HCI_HELD.includes(c.status) && c.player).map((c) => ({ id: c.id, src: "pokemon", card: c, cost: computePokemonCard(c).totalCost || 0 })),
    ],
    [cards, pokemonCards]
  );

  const result = useMemo(() => {
    if (!file) return null;
    const chosen = new Set(Object.values(picked).filter(Boolean));
    const { main, checks, lost } = splitPsaChecks(file.rows, items, rate);
    const base = matchHciRows(main.filter((r) => !picked[r.index]), items.filter((i) => !chosen.has(i.id)), rate);
    const byIndex = new Map(base.matches.map((m) => [m.row.index, m]));
    const sold = [...cards, ...pokemonCards].filter((c) => c.status === "Sold" && c.player).map((c) => ({ card: c, cost: Number(c.paid) || 0 }));
    // A row that isn't in the app is added as a new card, unless it might be one you've sold or one
    // that just didn't match (a card of the same player in the app has no row of its own).
    // A PSA 9 or 10 of a card you have raw, or one that cost nothing, may only be there for its price.
    const rawIds = new Set(main.filter((r) => r.grade === "raw" && r.cardId).map((r) => r.cardId));
    const maybeCheck = (row) => Boolean(PSA_CHECK_SLOTS[row.grade]) && (rawIds.has(row.cardId) || !(row.costUsd > 0));
    const isNewRow = (row) => {
      if (maybeCheck(row)) return false;
      const m = byIndex.get(row.index);
      return Boolean(m && !m.item && row.player && !sold.some((s) => (hciScore(row, s, rate) || 0) >= HCI_SURE) && !base.unusedItems.some((i) => hciSameName(row.player, i.card.player)));
    };
    const lines = main.map((row) => {
      const auto = !picked[row.index] && isNewRow(row);
      if (auto || picked[row.index] === "__new" || picked[row.index] === "__none") {
        const isNew = auto || picked[row.index] === "__new";
        const aud = row.valueUsd == null ? null : Math.round(row.valueUsd * rate * 100) / 100;
        return { row, item: null, isNew, fixes: [], psa: [], plan: { status: isNew ? "new" : "unmatched", slot: row.grade === "raw" ? "raw" : valueSlotForGrade(row.grade), aud, ticked: false, note: isNew ? "New card, will be added" : "Left out" } };
      }
      const m = picked[row.index] ? { row, item: items.find((i) => i.id === picked[row.index]) || null, score: 0, sure: true, byHand: true } : byIndex.get(row.index);
      const plan = hciPlan(m, rate);
      if (row.pricesOnly && m.item) plan.note = "";
      if (!m.item) {
        const was = sold.find((s) => (hciScore(row, s, rate) || 0) >= HCI_SURE);
        plan.note = was ? "Looks like a card you've already sold" : maybeCheck(row) ? "Own this slab? Add it as a new card. If it's only there for its price, set its cost to $0 in Hobby Card Index and link it to the same card as your raw one." : "Not in CardFlip EV yet. Add it, or choose the card it belongs to.";
      }
      const psa = m.item && row.grade === "raw" && row.cardId ? checks.filter((r) => r.cardId === row.cardId && (r.grade !== "psa 8" || usesPsa8(m.item.card))).map((r) => {
        const slot = PSA_CHECK_SLOTS[r.grade];
        const yours = priceIsYours(m.item.card, slot);
        return { slot, field: slot, label: r.grade.toUpperCase(), aud: r.valueUsd == null ? null : Math.round(r.valueUsd * rate * 100) / 100, old: m.item.card[PRICE_SLOT_FIELDS[slot]], yours, ticked: Boolean(m.sure && !yours) };
      }) : [];
      return { ...m, plan, psa, fixes: m.item && !row.pricesOnly ? hciDetailFixes(row, m.item.card, m.sure) : [] };
    });
    // Raw cards missing a PSA 9 or PSA 10 entry, the likeliest to be worth grading first.
    const have = new Set(checks.map((r) => `${r.cardId}|${r.grade}`));
    const missing = lines
      .filter((l) => l.item && l.sure && !l.row.pricesOnly && l.item.card.status === "Raw" && l.row.grade === "raw" && l.row.cardId && psaCheckGrades(usesPsa8(l.item.card)).some((g) => !have.has(`${l.row.cardId}|${g}`)))
      .map((l) => {
        const c = l.plan.aud != null ? applyHciPrice(l.item.card, l, l.plan, file.date) : l.item.card;
        return { row: { ...l.row, withPsa8: usesPsa8(l.item.card) }, order: psaCheckOrder(c, psa10Needed(c, l.item.src === "pokemon" ? computePokemonCard : computeCard)) };
      })
      .sort((a, b) => a.order - b.order)
      .map((x) => x.row);
    return { lines, unused: base.unusedItems, lost, missing, have, checkCount: checks.length };
  }, [file, picked, items, rate, cards, pokemonCards]);

  const isTicked = (l) => ticks[l.row.index] ?? l.plan.ticked;
  const isFixed = (l, f) => fixTicks[`${l.row.index}:${f.field}`] ?? f.ticked;
  const fixesFor = (l) => l.fixes.filter((f) => isFixed(l, f));
  const psaFor = (l) => l.psa.filter((p) => p.aud != null && isFixed(l, p));
  const extraFor = (l) => ({ paid: l.row.costUsd != null ? String(Math.round(l.row.costUsd * rate * 100) / 100) : "", date: "", location: "In Hand", ...(extras[l.row.index] || {}) });
  const canImport = (l) => l.item && l.plan.aud != null;

  function read(f) {
    if (!f) return;
    setError(null);
    setDone(null);
    const reader = new FileReader();
    reader.onerror = () => setError("Couldn't read that file. Try exporting it again.");
    reader.onload = (e) => {
      try {
        const today = new Date().toISOString().slice(0, 10);
        const named = (f.name.match(/20\d{2}-\d{2}-\d{2}/) || [])[0];
        setTicks({});
        setPicked({});
        setFixTicks({});
        setExtras({});
        setFilter("review");
        setFile({ name: f.name, date: named && named <= today ? named : today, rows: parseHciExport(e.target.result) });
      } catch (err) {
        setFile(null);
        setError(err.message || String(err));
      }
    };
    reader.readAsText(f);
  }

  function save() {
    const priced = new Set(result.lines.filter((l) => canImport(l) && isTicked(l)));
    const chosen = result.lines.filter((l) => l.item && (priced.has(l) || fixesFor(l).length || psaFor(l).length));
    const patch = (src) => new Map(chosen.filter((l) => l.item.src === src).map((l) => [l.item.id, l]));
    const sports = patch("cards");
    const pkmn = patch("pokemon");
    const before = { cards: cards.filter((c) => sports.has(c.id)), pokemon: pokemonCards.filter((c) => pkmn.has(c.id)) };
    const change = (c, l) => {
      const fixes = fixesFor(l);
      const next = fixes.length ? applyHciDetails(c, l.row, fixes) : c;
      const out = priced.has(l) ? applyHciPrice(next, l, l.plan, file.date) : next;
      const psa = psaFor(l);
      if (!psa.length) return out;
      // The PSA prices don't change when the card's own price was last checked.
      return { ...cardWithCompValues(out, Object.fromEntries(psa.map((p) => [p.slot, p.aud])), null, "hci", file.date), compsUpdatedAt: out.compsUpdatedAt };
    };
    const added = result.lines.filter((l) => l.isNew).map((l) => hciNewCard(l.row, extraFor(l), l.plan, file.date));
    const isPkmn = (c) => c.sport === "Pokémon";
    const run = (map, extra) => (prev) => [...extra, ...prev.map((c) => (map.has(c.id) ? change(c, map.get(c.id)) : c))];
    if (sports.size || added.some((c) => !isPkmn(c))) setCards(run(sports, added.filter((c) => !isPkmn(c))));
    if (pkmn.size || added.some(isPkmn)) setPokemonCards(run(pkmn, added.filter(isPkmn)));
    setDone({ text: summary(priced.size + chosen.reduce((n, l) => n + psaFor(l).length, 0), chosen.reduce((n, l) => n + fixesFor(l).length, 0), added.length), before, addedIds: added.map((c) => c.id) });
    setFile(null);
  }

  function undo() {
    const back = (list) => (prev) => prev.filter((c) => !done.addedIds.includes(c.id)).map((c) => list.find((b) => b.id === c.id) || c);
    setCards(back(done.before.cards));
    setPokemonCards(back(done.before.pokemon));
    setDone(null);
  }

  // "86 prices, 12 details and 1 new card"
  function summary(prices, details, news) {
    const n = (k, one) => (k ? `${k} ${one}${k === 1 ? "" : "s"}` : null);
    const parts = [n(prices, "price"), n(details, "detail"), n(news, "new card")].filter(Boolean);
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] || "nothing";
  }

  const box = { marginTop: 16, border: "1px solid #2C303B", borderRadius: 10, padding: "12px 14px", background: "#191B22" };
  const ready = result ? result.lines.filter((l) => canImport(l) && isTicked(l)) : [];
  const review = result ? result.lines.filter((l) => !l.row.pricesOnly && (l.plan.status !== "ok" || l.plan.note)) : [];
  const withFixes = result ? result.lines.filter((l) => l.fixes.length) : [];
  const newCount = result ? result.lines.filter((l) => l.isNew).length : 0;
  const fixCount = withFixes.reduce((n, l) => n + fixesFor(l).length, 0);
  const shown = result ? (filter === "review" ? review : filter === "details" ? withFixes : result.lines) : [];
  const psaCount = result ? result.lines.reduce((n, l) => n + psaFor(l).length, 0) : 0;
  const setFixes = (on) => setFixTicks(Object.fromEntries(withFixes.flatMap((l) => l.fixes.map((f) => [`${l.row.index}:${f.field}`, on]))));
  const cardLabel = (c) => [c.player, c.card, c.cardNum, c.grade].filter(Boolean).join(" · ");

  return (
    <div style={box}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <label className="btnPrimary" style={{ fontSize: 13, padding: "8px 14px", margin: 0, cursor: "pointer", color: "#14161C" }}>
          Import Hobby Card Index prices
          <input type="file" accept=".csv,text/csv" aria-label="Hobby Card Index export file" style={{ position: "absolute", width: 1, height: 1, padding: 0, opacity: 0 }} onChange={(e) => { read(e.target.files && e.target.files[0]); e.target.value = ""; }} />
        </label>
        <span style={{ fontSize: 12, color: "#8B90A0", flex: 1, minWidth: 220 }}>
          Choose your collection export (CSV). You'll see every match before anything is saved.
        </span>
      </div>
      {error && <div role="alert" style={{ fontSize: 12.5, color: "#E0765F", marginTop: 8 }}>{error}</div>}
      {done && (
        <div role="status" style={{ fontSize: 12.5, color: "#6FB08D", marginTop: 8, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          Saved {done.text}.
          <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "4px 10px" }} onClick={undo}>Undo</button>
        </div>
      )}

      {result && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, color: "#EDEAE1", lineHeight: 1.6 }}>
            <b>{result.lines.filter((l) => l.item).length} of {result.lines.length}</b> cards matched. <b>{ready.length}</b> ready to update, converted at US$1 = A${rate.toFixed(4)} and dated {shortPriceDate(file.date)}.
          </div>
          <div style={{ display: "flex", gap: 8, margin: "10px 0", flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className={`filterBtn${filter === "review" ? " active" : ""}`} aria-pressed={filter === "review"} style={{ fontSize: 12, padding: "6px 12px", borderColor: filter === "review" ? "#C9A227" : undefined }} onClick={() => setFilter("review")}>Worth a look ({review.length})</button>
            <button type="button" className={`filterBtn${filter === "all" ? " active" : ""}`} aria-pressed={filter === "all"} style={{ fontSize: 12, padding: "6px 12px", borderColor: filter === "all" ? "#C9A227" : undefined }} onClick={() => setFilter("all")}>All ({result.lines.length})</button>
            {withFixes.length > 0 && <button type="button" className={`filterBtn${filter === "details" ? " active" : ""}`} aria-pressed={filter === "details"} style={{ fontSize: 12, padding: "6px 12px", borderColor: filter === "details" ? "#C9A227" : undefined }} onClick={() => setFilter("details")}>Card details ({withFixes.length})</button>}
            <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
              <button type="button" className="btnPrimary" style={{ fontSize: 13, padding: "8px 14px" }} disabled={!ready.length && !psaCount && !fixCount && !newCount} onClick={save}>Save {summary(ready.length + psaCount, fixCount, newCount)}</button>
              <button type="button" className="btnSecondary" style={{ fontSize: 13, padding: "8px 14px" }} onClick={() => setFile(null)}>Cancel</button>
            </span>
          </div>

          {filter === "details" && (
            <div style={{ fontSize: 12.5, color: "#8B90A0", marginBottom: 10, lineHeight: 1.6 }}>
              Your details on the left, Hobby Card Index on the right. Its names are ticked, and so is anything you were missing. Different years and numbers aren't, so check those against the card itself.{" "}
              <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "3px 9px" }} onClick={() => setFixes(false)}>Untick all details</button>
            </div>
          )}
          <div style={{ maxHeight: 460, overflowY: "auto", borderTop: "1px solid #24272F" }}>
            {!shown.length && <div style={{ fontSize: 12.5, color: "#8B90A0", padding: "10px 0" }}>Nothing needs a second look.</div>}
            {shown.map((l) => {
              const { row, item, plan } = l;
              const pickable = !item || l.isNew || l.byHand || plan.note === "Check this is the same card";
              const change = plan.old && plan.aud != null ? (plan.aud - plan.old) / plan.old : null;
              return (
                <div key={row.index} style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap", padding: "9px 0", borderBottom: "1px solid #24272F", fontSize: 12.5 }}>
                  <input type="checkbox" aria-label={`Update ${row.player}`} disabled={!canImport(l)} checked={Boolean(l.isNew || (canImport(l) && isTicked(l)))} onChange={(e) => setTicks({ ...ticks, [row.index]: e.target.checked })} style={{ width: 16, height: 16, margin: "2px 0 0", flexShrink: 0 }} />
                  <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: "#EDEAE1" }}>
                      {row.player} <span style={{ fontWeight: 400, color: "#8B90A0" }}>{[row.year, row.set.replace(/^(basketball|football|baseball) cards \d{4} /i, ""), row.parallel, row.number && `#${row.number}`, row.grade !== "raw" && row.grade.toUpperCase()].filter(Boolean).join(" · ")}</span>
                    </div>
                    {item && <div style={{ color: "#8B90A0" }}>Your card: {cardLabel(item.card)}</div>}
                    {plan.note && <div style={{ color: plan.status === "ok" ? "#8B90A0" : "#D9A55B" }}>{plan.note}</div>}
                    {l.psa.map((p) => (
                      <label key={p.slot} style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "4px 0 0", color: "#C6CAD4", cursor: p.aud != null ? "pointer" : "default" }}>
                        <input type="checkbox" disabled={p.aud == null} checked={p.aud != null && isFixed(l, p)} onChange={(e) => setFixTicks({ ...fixTicks, [`${row.index}:${p.slot}`]: e.target.checked })} style={{ width: 16, height: 16, margin: "1px 0 0", flexShrink: 0 }} />
                        <span>{p.label}: {p.aud != null ? <>{p.old > 0 && <span style={{ color: "#8B90A0" }}>{fmtMoney(p.old)} → </span>}<b>{fmtMoney(p.aud)}</b></> : "no price in the export"}{p.yours && p.aud != null ? <span style={{ color: "#D9A55B" }}> · you checked yours yourself</span> : null}</span>
                      </label>
                    ))}
                    {pickable && (
                      <select aria-label={`Card for ${row.player}`} value={item ? item.id : l.isNew ? "__new" : picked[row.index] || ""} onChange={(e) => { setPicked({ ...picked, [row.index]: e.target.value || undefined }); setTicks({ ...ticks, [row.index]: undefined }); setFixTicks(Object.fromEntries(Object.entries(fixTicks).filter(([k]) => !k.startsWith(`${row.index}:`)))); }} style={{ marginTop: 5, fontSize: 12, padding: "5px 8px", maxWidth: 420 }}>
                        {!item && <option value="">Choose…</option>}
                        <option value="__new">+ Add as a new card</option>
                        <option value="__none">Leave it out</option>
                        {(item ? [item] : []).concat(result.unused).map((i) => <option key={i.id} value={i.id}>{cardLabel(i.card)}</option>)}
                      </select>
                    )}
                    {l.isNew && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                        <Field label="Cost each (A$)"><input type="number" min="0" step="0.01" value={extraFor(l).paid} onChange={(e) => setExtras({ ...extras, [row.index]: { ...extraFor(l), paid: e.target.value } })} style={{ width: 100, fontSize: 12.5, padding: "5px 8px" }} /></Field>
                        <Field label="Date bought"><input type="date" value={extraFor(l).date} onChange={(e) => setExtras({ ...extras, [row.index]: { ...extraFor(l), date: e.target.value } })} style={{ fontSize: 12.5, padding: "5px 8px" }} /></Field>
                        <Field label="Location">
                          <select value={extraFor(l).location} onChange={(e) => setExtras({ ...extras, [row.index]: { ...extraFor(l), location: e.target.value } })} style={{ fontSize: 12.5, padding: "5px 8px" }}>
                            {Object.keys(LOCATION_STYLE).map((o) => <option key={o}>{o}</option>)}
                          </select>
                        </Field>
                      </div>
                    )}
                    {filter === "details" && l.fixes.map((f) => (
                      <label key={f.field} style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "6px 0 0", color: "#C6CAD4", fontSize: 12.5, cursor: "pointer" }}>
                        <input type="checkbox" checked={isFixed(l, f)} onChange={(e) => setFixTicks({ ...fixTicks, [`${row.index}:${f.field}`]: e.target.checked })} style={{ width: 16, height: 16, margin: "1px 0 0", flexShrink: 0 }} />
                        <span>{f.label}: <span style={{ color: "#8B90A0" }}>{f.from || "missing"}</span> → <b>{f.to}</b></span>
                      </label>
                    ))}
                  </div>
                  <div className="mono" style={{ textAlign: "right", whiteSpace: "nowrap", marginLeft: "auto" }}>
                    <span style={{ color: "#8B90A0" }}>{plan.old != null ? fmtMoney(plan.old) : "—"} → </span>
                    <b style={{ color: "#EDEAE1" }}>{plan.aud != null ? fmtMoney(plan.aud) : "—"}</b>
                    {change != null && Math.abs(change) >= 0.01 && <div style={{ fontSize: 11.5, color: change >= 0 ? "#6FB08D" : "#E0765F" }}>{change > 0 ? "+" : "−"}{Math.abs(Math.round(change * 100))}%</div>}
                  </div>
                </div>
              );
            })}
          </div>
          {result.missing.length > 0 && (
            <div style={{ fontSize: 12.5, color: "#C6CAD4", marginTop: 10, padding: "10px 12px", border: "1px solid #2C303B", borderRadius: 8, lineHeight: 1.6 }}>
              <b>Get PSA 9 and 10 prices automatically.</b> {result.missing.length} raw card{result.missing.length === 1 ? " has" : "s have"} no PSA entries in this export. Download a file, import it into Hobby Card Index, and your next export will include their prices. It adds each card again as a PSA 9 and PSA 10 at $0 cost, so your collection total there will read too high.
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {result.checkCount === 0 && result.missing.length > PSA_CHECK_TRIAL && (
                  <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 10px" }} onClick={() => downloadCsv("hci-psa-prices-test.csv", psaCheckCsv(result.missing.slice(0, PSA_CHECK_TRIAL), result.have))}>Test with {PSA_CHECK_TRIAL} cards first</button>
                )}
                <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 10px" }} onClick={() => downloadCsv("hci-psa-prices.csv", psaCheckCsv(result.missing, result.have))}>{result.missing.length === 1 ? "Download for 1 card" : `Download for all ${result.missing.length}`}</button>
              </div>
            </div>
          )}
          {result.lost.length > 0 && (
            <div style={{ fontSize: 12.5, color: "#D9A55B", marginTop: 8, lineHeight: 1.6 }}>
              These PSA price checks are linked to a different card than your raw one, so they were skipped: {result.lost.map((r) => `${r.player} ${r.grade.toUpperCase()}`).join(", ")}. Fix the card they're linked to in Hobby Card Index.
            </div>
          )}
          {result.unused.length > 0 && result.lines.some((l) => !l.row.pricesOnly) && (
            <div style={{ fontSize: 12, color: "#8B90A0", marginTop: 8, lineHeight: 1.6 }}>
              In CardFlip EV but not in this export: {result.unused.map((i) => i.card.player).join(", ")}.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
