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

function applyHciPrice(card, match, plan, date) {
  return { ...cardWithCompValues(card, { [plan.slot]: plan.aud }, null, "hci", date), hciKey: match.row.key, hciCard: { number: match.row.number || "", set: match.row.set || "", parallel: match.row.parallel || "" } };
}

function HciImport({ cards, pokemonCards, setCards, setPokemonCards }) {
  const [file, setFile] = useState(null); // { name, date, rows }
  const [error, setError] = useState(null);
  const [ticks, setTicks] = useState({});
  const [picked, setPicked] = useState({}); // row index -> card id chosen by hand
  const [done, setDone] = useState(null);
  const [filter, setFilter] = useState("review");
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
    const base = matchHciRows(file.rows.filter((r) => !picked[r.index]), items.filter((i) => !chosen.has(i.id)), rate);
    const byIndex = new Map(base.matches.map((m) => [m.row.index, m]));
    const lines = file.rows.map((row) => {
      const m = picked[row.index] ? { row, item: items.find((i) => i.id === picked[row.index]) || null, score: 0, sure: true, byHand: true } : byIndex.get(row.index);
      return { ...m, plan: hciPlan(m, rate) };
    });
    return { lines, unused: base.unusedItems };
  }, [file, picked, items, rate]);

  const isTicked = (l) => ticks[l.row.index] ?? l.plan.ticked;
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
    const chosen = result.lines.filter((l) => canImport(l) && isTicked(l));
    const patch = (src) => new Map(chosen.filter((l) => l.item.src === src).map((l) => [l.item.id, l]));
    const sports = patch("cards");
    const pkmn = patch("pokemon");
    const before = { cards: cards.filter((c) => sports.has(c.id)), pokemon: pokemonCards.filter((c) => pkmn.has(c.id)) };
    const run = (map) => (prev) => prev.map((c) => (map.has(c.id) ? applyHciPrice(c, map.get(c.id), map.get(c.id).plan, file.date) : c));
    if (sports.size) setCards(run(sports));
    if (pkmn.size) setPokemonCards(run(pkmn));
    setDone({ count: chosen.length, before });
    setFile(null);
  }

  function undo() {
    const back = (list) => (prev) => prev.map((c) => list.find((b) => b.id === c.id) || c);
    setCards(back(done.before.cards));
    setPokemonCards(back(done.before.pokemon));
    setDone(null);
  }

  const box = { marginTop: 16, border: "1px solid #2C303B", borderRadius: 10, padding: "12px 14px", background: "#191B22" };
  const ready = result ? result.lines.filter((l) => canImport(l) && isTicked(l)) : [];
  const review = result ? result.lines.filter((l) => l.plan.status !== "ok" || l.plan.note) : [];
  const shown = result ? (filter === "review" ? review : result.lines) : [];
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
          Updated {done.count} price{done.count === 1 ? "" : "s"}.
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
            <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
              <button type="button" className="btnPrimary" style={{ fontSize: 13, padding: "8px 14px" }} disabled={!ready.length} onClick={save}>Update {ready.length} price{ready.length === 1 ? "" : "s"}</button>
              <button type="button" className="btnSecondary" style={{ fontSize: 13, padding: "8px 14px" }} onClick={() => setFile(null)}>Cancel</button>
            </span>
          </div>

          <div style={{ maxHeight: 460, overflowY: "auto", borderTop: "1px solid #24272F" }}>
            {!shown.length && <div style={{ fontSize: 12.5, color: "#8B90A0", padding: "10px 0" }}>Nothing needs a second look.</div>}
            {shown.map((l) => {
              const { row, item, plan } = l;
              const pickable = !item || l.byHand || plan.note === "Check this is the same card";
              const change = plan.old && plan.aud != null ? (plan.aud - plan.old) / plan.old : null;
              return (
                <div key={row.index} style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap", padding: "9px 0", borderBottom: "1px solid #24272F", fontSize: 12.5 }}>
                  <input type="checkbox" aria-label={`Update ${row.player}`} disabled={!canImport(l)} checked={Boolean(canImport(l) && isTicked(l))} onChange={(e) => setTicks({ ...ticks, [row.index]: e.target.checked })} style={{ width: 16, height: 16, margin: "2px 0 0", flexShrink: 0 }} />
                  <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: "#EDEAE1" }}>
                      {row.player} <span style={{ fontWeight: 400, color: "#8B90A0" }}>{[row.year, row.set.replace(/^(basketball|football|baseball) cards \d{4} /i, ""), row.parallel, row.number && `#${row.number}`, row.grade !== "raw" && row.grade.toUpperCase()].filter(Boolean).join(" · ")}</span>
                    </div>
                    {item && <div style={{ color: "#8B90A0" }}>Your card: {cardLabel(item.card)}</div>}
                    {plan.note && <div style={{ color: plan.status === "ok" ? "#8B90A0" : "#D9A55B" }}>{plan.note}</div>}
                    {pickable && (
                      <select aria-label={`Card for ${row.player}`} value={item ? item.id : ""} onChange={(e) => { setPicked({ ...picked, [row.index]: e.target.value || undefined }); setTicks({ ...ticks, [row.index]: undefined }); }} style={{ marginTop: 5, fontSize: 12, padding: "5px 8px", maxWidth: 420 }}>
                        <option value="">Not one of my cards</option>
                        {(item ? [item] : []).concat(result.unused).map((i) => <option key={i.id} value={i.id}>{cardLabel(i.card)}</option>)}
                      </select>
                    )}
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
          {result.unused.length > 0 && (
            <div style={{ fontSize: 12, color: "#8B90A0", marginTop: 8, lineHeight: 1.6 }}>
              In CardFlip EV but not in this export: {result.unused.map((i) => i.card.player).join(", ")}.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
