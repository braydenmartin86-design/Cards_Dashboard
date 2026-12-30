// "Do this next" on Home: the few decisions worth making now, biggest money first. It only ranks the
// app's own calls (listing check-up, sell / grade decisions, price ages), so it can't disagree with them.

const NEXT_STEPS_KEY = "cardflip_ev_next_steps_v1"; // { stepId: date it was put aside }
const NEXT_STEPS_SHOWN = 5;
const NEXT_STEPS_HIDE_DAYS = 14;
const NEXT_MIN_PROFIT = 5; // smaller wins are better sold in a lot than one at a time
const NEXT_CHECK_PSA_FROM = 30; // raw price (A$) from which it's worth checking PSA prices before selling raw
const NEXT_SMALL_PROFIT = 15; // below this, sells share one step
const LOT_CARD_MAX = 5;
const LOT_MIN_CARDS = 5;
const PRICES_OLD_DAYS = 35;
const PRICES_REMIND_DAYS = 28;
const NEXT_DUES_KEY = "cardflip_ev_next_steps_due_v1"; // { stepId: "YYYY-MM-DD", or "" when its own date was removed }
const NEXT_SEEN_KEY = "cardflip_ev_next_steps_seen_v1"; // { stepId: the day a "List by" step first showed up }
const LIST_WITHIN_DAYS = 7; // time to list a card once the app says to
const LIST_BATCH_WITHIN_DAYS = 14; // lots and groups of small cards take longer
const TARGET_SOON_DAYS = 3; // a target like that only jumps the queue this close
const NEXT_DUE_SOON_DAYS = 7; // from here a dated step goes ahead of the ranking
const NEXT_WINDOW_DAYS = 14; // how far ahead the end of a hold shows up
const SELL_BY_BUFFER_DAYS = 7; // list this long before a selling window closes

// ----- Due dates. Local calendar days, so nothing shifts by a day around midnight. -----
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayPlus = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDay(new Date(y, m - 1, d + n));
};
function daysUntil(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const now = new Date();
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
function dueLabel(iso, listing) {
  const n = daysUntil(iso);
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d).toLocaleDateString("en-AU", { day: "numeric", month: "short", ...(y !== new Date().getFullYear() && Math.abs(n) > 90 ? { year: "numeric" } : {}) });
  if (n < 0) return `Overdue: ${listing ? "list by" : "was due"} ${date}`;
  return `${listing ? "List by" : "Due"} ${date}${n === 0 ? " (today)" : n === 1 ? " (tomorrow)" : n <= 14 ? ` (${n} days)` : ""}`;
}

// The day to have a card listed by: a week before its sport's current selling window closes.
function sellWindowCloses(sport) {
  const now = new Date();
  if (seasonActionForMonth(sport, now.getMonth()) !== "SELL") return null;
  let months = 1;
  while (months < 12 && seasonActionForMonth(sport, (now.getMonth() + months) % 12) === "SELL") months++;
  if (months === 12) return null;
  const end = isoDay(new Date(now.getFullYear(), now.getMonth() + months, 0));
  const by = dayPlus(end, -SELL_BY_BUFFER_DAYS);
  return daysUntil(by) < 0 ? end : by;
}
// "Baseball / MLB sells best Mar–May", for the current window or the next one.
function sellSeasonText(sport) {
  const row = SEASON_ROWS.find((r) => r.key === sport);
  if (!row) return "";
  const now = new Date().getMonth();
  const sells = (i) => seasonActionForMonth(sport, ((i % 12) + 12) % 12) === "SELL";
  let first = 0;
  while (first < 12 && !sells(now + first)) first++;
  if (first === 12) return "";
  while (first <= 0 && first > -11 && sells(now + first - 1)) first--;
  let last = first;
  while (last < first + 11 && sells(now + last + 1)) last++;
  const name = (i) => SEASON_MONTHS[(((now + i) % 12) + 12) % 12];
  return `${row.sport} sells best ${first === last ? `in ${name(first)}` : `${name(first)}–${name(last)}`}.`;
}

// The first day of its next selling window.
function sellWindowOpens(sport) {
  const season = seasonalSellCheck(sport);
  if (!season || season.isGoodTiming || !season.nextSellMonth) return null;
  const now = new Date();
  const idx = SEASON_MONTHS.indexOf(season.nextSellMonth);
  return isoDay(new Date(now.getFullYear() + (idx <= now.getMonth() ? 1 : 0), idx, 1));
}

const cardName = (c) => [c.player, c.card].filter(Boolean).join(" ");
const profitText = (n) => (n >= 0 ? `about ${fmtMoney(n)} profit` : `a ${fmtMoney(-n)} loss`);

function nextSteps(cards, pokemonCards, postage) {
  const all = [...cards.map((c) => ({ raw: c, c: computeCard(c), compute: computeCard })), ...pokemonCards.map((c) => ({ raw: c, c: computePokemonCard(c), compute: computePokemonCard }))];
  const steps = [];
  const add = (s) => steps.push(s);

  // Listings: the check-up's own advice. `worth` is what you'd keep, so a $2 card never leads.
  // The ones without a market price (mostly lots) all need the same quick refresh, so they share a step.
  const due = listingsNeedingAction(all.map((x) => x.c));
  const own = (k) => k.hasComps && !k.noCost;
  const rest = due.filter((k) => !own(k));
  for (const k of rest.length > 1 ? due.filter(own) : due) {
    const price = k.suggested != null ? k.suggested : k.price;
    const keep = price != null ? price - (estimateSellingFee(k.card.sellingMethod, price) ?? price * sellingFeePct(k.card)) : 0;
    const profit = k.noCost ? null : keep - k.card.totalCost;
    add({
      id: `listing:${k.card.id}`,
      icon: "🏷️",
      title: `${k.suggested != null ? "Lower the price on" : k.stage === "stop" ? "Decide on" : "Refresh the listing for"} ${cardName(k.card)}`,
      why: `${k.text}${k.suggested != null && profit != null ? ` At that price it's ${profitText(profit)}.` : ""}`,
      worth: Math.max(0, profit != null ? profit : keep),
      tab: "sales",
    });
  }

  if (rest.length > 1) {
    add({
      id: "listings",
      icon: "🏷️",
      title: `Refresh ${rest.length} listings that haven't sold`,
      why: `${fmtMoney(rest.reduce((s, k) => s + (k.price || 0), 0))} worth of listings. Open the Listing check-up on My Sales, take the suggested price for each, and relist the old ones on eBay with Sell similar.`,
      worth: rest.reduce((s, k) => s + (k.price || 0), 0) * 0.25,
      tab: "sales",
    });
  }

  const small = [];
  for (const { raw, c, compute } of all) {
    const tab = c.sport === "Pokémon" ? "pokemon" : "portfolio";
    const vault = c.location === "ShipMyCards Vault" && c.grade && vaultRoute(c, ownGradeValue(c)).route === "consign" ? " Consign it from the vault, don't ship it home." : "";
    // A hold you set yourself, at or near its review date.
    if ((c.manualHold || c.holdReviewDue) && c.holdUntil && daysUntil(c.holdUntil) <= NEXT_WINDOW_DAYS) {
      add({
        id: `hold:${c.id}`,
        icon: "📌",
        title: `Review your hold on ${cardName(c)}${c.grade ? ` (${c.grade})` : ""}`,
        why: `${c.holdNote ? `Your note: "${c.holdNote}". ` : ""}Open the card to keep holding it or go back to the app's advice.`,
        worth: Math.max(0, currentMarketValue(c) || 0) * 0.1,
        tab,
        due: c.holdUntil,
      });
      continue;
    }
    if (c.sellDecision === "Grade First" && c.gradeCall === "YES") {
      add({ id: `grade:${c.id}`, icon: "🔍", title: `Grade ${cardName(c)}`, why: "The grade call is YES. Check the corners, edges and centring under a light first.", worth: Math.max(0, Number(c.gradedEV) || 0), tab });
      continue;
    }
    const listing = recommendedListing(c);
    if (!listing) continue;
    const value = c.sellDecision === "Sell Raw First" ? c.rawAvg : ownGradeValue(c);
    const profit = value * (1 - sellingFeePct(c)) - c.totalCost;
    if (!(profit >= NEXT_MIN_PROFIT)) continue;
    // A pricier raw card with no PSA price yet: grading might beat selling it raw, so look first.
    if (c.sellDecision === "Sell Raw First" && c.rawAvg >= NEXT_CHECK_PSA_FROM && psaCheckNeeded(raw, compute)) {
      const need = psa10Needed(raw, compute);
      if (need) {
        add({
          id: `psa:${c.id}`,
          icon: "🔎",
          title: `Check PSA 10 sales for ${cardName(c)} before selling it raw`,
          why: `Raw it's ${profitText(profit)}. Grading is worth the risk if a PSA 10 sells for ${fmtMoney(need.from)} or more. If it's less, sell it raw.`,
          worth: profit,
          tab,
        });
        continue;
      }
    }
    const wait = sellOrWait(c, listing);
    if (wait && wait.verdict === "wait") {
      const opens = sellWindowOpens(c.sport);
      if (opens && profit >= NEXT_SMALL_PROFIT) {
        add({
          id: `sell:${c.id}`,
          icon: "💰",
          title: `Get ${cardName(c)}${c.grade ? ` (${c.grade})` : ""} ready to list`,
          why: `Its selling window is close, so have photos and a price of about ${fmtMoney(value * 1.1)} ready. At today's ${fmtMoney(value)} value it's ${profitText(profit)}.${vault}`,
          worth: profit,
          tab,
          listing: true,
          dueWhy: sellSeasonText(c.sport),
          due: opens,
        });
      }
      continue;
    }
    if (profit < NEXT_SMALL_PROFIT) {
      small.push({ c, profit });
      continue;
    }
    const price = wait && wait.verdict === "listHigh" ? value * 1.1 : listing.listPrice;
    add({
      id: `sell:${c.id}`,
      icon: "💰",
      title: `List ${cardName(c)}${c.grade ? ` (${c.grade})` : ""}`,
      why: `List it around ${fmtMoney(price)} with offers on. Sold at its ${fmtMoney(value)} value, that's ${profitText(profit)}${c.location === "ShipMyCards Vault" ? "" : " before postage"}.${listing.lowConfidence ? " The price is a weak one, so check recent sales first." : ""}${vault}`,
      worth: profit,
      tab,
      listing: true,
      // In season the window sets the date. Out of season there's no deadline, so it gets a week,
      // and never later than the day the window opens.
      due: sellWindowCloses(c.sport),
      within: LIST_WITHIN_DAYS,
      latest: sellWindowOpens(c.sport),
      dueWhy: [sellSeasonText(c.sport), wait && wait.verdict === "listHigh" ? "Listed a bit high now, it's already up when buyers come back." : wait && !wait.season.isGoodTiming ? "Waiting for that isn't worth it on this card." : ""].filter(Boolean).join(" "),
    });
  }

  if (small.length) {
    small.sort((a, b) => b.profit - a.profit);
    const names = small.map((x) => x.c.player);
    const total = small.reduce((s, x) => s + x.profit, 0);
    add({
      id: "small",
      icon: "💰",
      title: small.length === 1 ? `List ${cardName(small[0].c)}` : `List your ${small.length} smaller wins`,
      why: `${names.slice(0, 6).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}. ${profitText(total).replace(/^a/, "A")} ${small.length === 1 ? "" : "between them "}before postage. Charge postage on top, or it eats the profit.`,
      listing: true,
      within: LIST_BATCH_WITHIN_DAYS,
      batch: true, // shows its date but never jumps ahead of a valuable card
      worth: total * 0.5,
      tab: small.every((x) => x.c.sport === "Pokémon") ? "pokemon" : "portfolio",
    });
  }

  const box = vaultPlan(all.map((x) => x.c), postage);
  if (box.ready) {
    add({
      id: "ship",
      icon: "📦",
      title: `Ship ${box.home.length} card${box.home.length === 1 ? "" : "s"} home from ShipMyCards`,
      why: `They're worth about ${fmtMoney(box.boxValue)} and the box costs about ${fmtMoney(box.cost)}. Business Summary lists which ones. Get a real postage quote first.`,
      worth: box.boxValue * 0.15,
      tab: "taxsummary",
      due: box.window ? isoDay(box.window.by) : null,
    });
  }

  // Cheap raw cards at home, by sport.
  const groups = {};
  for (const { c } of all) {
    if (c.status !== "Raw" || c.grade || c.location === "ShipMyCards Vault" || c.manualHold) continue;
    if (!priceTrusted(c, "raw") || !(c.rawAvg < LOT_CARD_MAX)) continue;
    const g = (groups[c.sport || "Other"] = groups[c.sport || "Other"] || { n: 0, value: 0 });
    const qty = Number(c.quantity) || 1;
    g.n += qty;
    g.value += c.rawAvg * qty;
  }
  for (const [sport, g] of Object.entries(groups)) {
    if (g.n < LOT_MIN_CARDS) continue;
    add({
      id: `lot:${sport}`,
      icon: "📦",
      title: `Sell your cheap ${sport} cards as lots`,
      why: `${g.n} raw cards worth under ${fmtMoney(LOT_CARD_MAX)} each, ${fmtMoney(g.value)} in total. Group them by team or player instead of listing them one by one. Expect less than the full total.`,
      listing: true,
      dueWhy: sellSeasonText(sport),
      within: LIST_BATCH_WITHIN_DAYS,
      batch: true, // shows its date but never jumps ahead of a valuable card
      worth: g.value * 0.5,
      tab: sport === "Pokémon" ? "pokemon" : "portfolio",
    });
  }

  // Everything above leans on prices, so old ones come first.
  const importDates = all
    .filter((x) => ["Raw", "Graded", "Listed"].includes(x.c.status))
    .map((x) => x.raw.priceInfo && Object.values(x.raw.priceInfo).filter((i) => i && i.source === "hci" && i.date).map((i) => String(i.date).slice(0, 10)))
    .flat()
    .filter((d) => /^\d{4}-\d\d-\d\d$/.test(d || ""))
    .sort();
  const lastImport = importDates.length ? importDates[importDates.length - 1] : null;
  const newest = lastImport ? Math.max(0, -daysUntil(lastImport)) : null;
  if (newest == null || newest >= PRICES_REMIND_DAYS) {
    add({
      id: "import",
      icon: "⬇️",
      title: "Import your Hobby Card Index prices",
      why: newest == null ? "Nothing has been imported yet, so there's little to base decisions on." : `Your last import is ${newest} days old. The rest of this list uses those prices.`,
      // It leads only once prices are actually old.
      worth: newest == null || newest >= PRICES_OLD_DAYS ? Infinity : 0,
      tab: "portfolio",
      due: lastImport ? dayPlus(lastImport, PRICES_OLD_DAYS) : null,
    });
  }
  return steps.sort((a, b) => b.worth - a.worth);
}

function NextSteps({ cards, pokemonCards, setTab }) {
  const [aside, setAside] = useState({});
  const [dues, setDues] = useState({});
  const [seen, setSeen] = useState(null); // null until loaded
  const [editing, setEditing] = useState(null); // { id, date } of the step whose date is being changed
  const [showAll, setShowAll] = useState(false);
  const [postage, setPostage] = useState(PLANNER_DEFAULTS.shipHomeCost);
  useEffect(() => {
    storageGet(NEXT_STEPS_KEY).then((s) => s && typeof s === "object" && setAside(s));
    storageGet(NEXT_DUES_KEY).then((s) => s && typeof s === "object" && setDues(s));
    storageGet(NEXT_SEEN_KEY).then((s) => setSeen(s && typeof s === "object" ? s : {}));
    storageGet(BUDGET_STORAGE_KEY).then((b) => b && b.planner && b.planner.shipHomeCost != null && setPostage(b.planner.shipHomeCost));
  }, []);
  const ranked = useMemo(() => nextSteps(cards, pokemonCards, postage), [cards, pokemonCards, postage]);
  // "List by" counts from the day the step first showed up, so the date stays put. Steps that are gone
  // are forgotten, so a card that comes back starts fresh.
  useEffect(() => {
    if (!seen || !ranked.length) return;
    const ids = ranked.filter((s) => s.within).map((s) => s.id);
    const next = Object.fromEntries(ids.map((id) => [id, seen[id] || isoDay(new Date())]));
    if (ids.length === Object.keys(seen).length && ids.every((id) => seen[id])) return;
    setSeen(next);
    storageSet(NEXT_SEEN_KEY, next);
  }, [ranked, seen]);
  function appDue(s) {
    if (s.due || !s.within) return s.due || null;
    const by = dayPlus((seen && seen[s.id]) || isoDay(new Date()), s.within);
    return s.latest && s.latest < by ? s.latest : by;
  }

  // Your own date beats the app's. Anything overdue or due this week comes first, soonest at the top;
  // the rest stay in money order.
  const steps = useMemo(() => {
    const dated = ranked.map((s) => ({ ...s, due: dues[s.id] !== undefined ? dues[s.id] || null : appDue(s), target: dues[s.id] === undefined && !s.due && Boolean(s.within) }));
    const soon = (s) => Boolean(s.due) && !(s.target && s.batch) && daysUntil(s.due) <= (s.target ? TARGET_SOON_DAYS : NEXT_DUE_SOON_DAYS);
    return [...dated.filter(soon).sort((a, b) => a.due.localeCompare(b.due)), ...dated.filter((s) => !soon(s))];
  }, [ranked, dues, seen]);
  const isAside = (s) => aside[s.id] && (Date.now() - new Date(aside[s.id]).getTime()) / 86400000 < NEXT_STEPS_HIDE_DAYS;
  const open = steps.filter((s) => !isAside(s));
  const hidden = steps.length - open.length;

  function save(next) {
    setAside(next);
    storageSet(NEXT_STEPS_KEY, next);
  }
  function setDue(id, date) {
    // Dates for steps that are gone (card sold, say) are dropped, so the list never grows.
    const live = new Set(ranked.map((s) => s.id));
    const next = { ...Object.fromEntries(Object.entries(dues).filter(([k]) => live.has(k))), [id]: date };
    setDues(next);
    storageSet(NEXT_DUES_KEY, next);
  }
  function putAside(id) {
    // Its "List by" time starts again when it comes back.
    if (seen && seen[id]) {
      const again = { ...seen, [id]: dayPlus(isoDay(new Date()), NEXT_STEPS_HIDE_DAYS) };
      setSeen(again);
      storageSet(NEXT_SEEN_KEY, again);
    }
    if (dues[id]) {
      const { [id]: _done, ...left } = dues;
      setDues(left);
      storageSet(NEXT_DUES_KEY, left);
    }
    // Old entries are dropped here, so the list never grows.
    const kept = Object.fromEntries(Object.entries(aside).filter(([, d]) => (Date.now() - new Date(d).getTime()) / 86400000 < NEXT_STEPS_HIDE_DAYS));
    save({ ...kept, [id]: new Date().toISOString() });
  }

  return (
    <div style={{ border: "1px solid #C9A22755", background: "#C9A2270F", borderRadius: 10, padding: "14px 16px", marginBottom: 16 }}>
      <div className="oswald" style={{ fontSize: 16, fontWeight: 600, color: "#C9A227" }}>✅ Do this next</div>
      {open.length === 0 && <div style={{ fontSize: 13, color: "#8B90A0", marginTop: 6 }}>Nothing needs a decision right now.</div>}
      {open.slice(0, showAll ? open.length : NEXT_STEPS_SHOWN).map((s, i) => (
        <div key={s.id} style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start", padding: "10px 0", borderTop: i ? "1px solid #2C303B" : "none" }}>
          <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: "#EDEAE1" }}>{i + 1}. {s.icon} {s.title}</div>
            <div style={{ fontSize: 12.5, color: "#A7ADBB", lineHeight: 1.55, marginTop: 2 }}>{s.why}</div>
            {s.due && !(editing && editing.id === s.id) && (
              <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4, color: daysUntil(s.due) < 0 ? "#E38A73" : daysUntil(s.due) <= NEXT_DUE_SOON_DAYS ? "#DCB539" : "#8B90A0" }}>📅 {dueLabel(s.due, s.listing)}{s.dueWhy && <span style={{ color: "#8B90A0", fontWeight: 400 }}> · {s.dueWhy}</span>}</div>
            )}
            {editing && editing.id === s.id && (
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                <input type="date" aria-label={`Due date for ${s.title}`} value={editing.date} onChange={(e) => setEditing({ id: s.id, date: e.target.value })} style={{ width: 150, fontSize: 12.5, padding: "5px 8px" }} />
                <button type="button" className="btnPrimary" disabled={!/^20\d\d-/.test(editing.date)} style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => { setDue(s.id, editing.date); setEditing(null); }}>Save</button>
                {s.due && <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => { setDue(s.id, ""); setEditing(null); }}>Remove date</button>}
                <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => setEditing(null)}>Cancel</button>
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => setTab(s.tab)}>Open</button>
            {!(editing && editing.id === s.id) && <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => setEditing({ id: s.id, date: s.due || "" })}>{s.due ? "Change date" : "Add date"}</button>}
            <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} title={`Hides it for ${NEXT_STEPS_HIDE_DAYS} days`} onClick={() => putAside(s.id)}>Done / not now</button>
          </div>
        </div>
      ))}
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 4 }}>
        {open.length > NEXT_STEPS_SHOWN && (
          <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${open.length}`}</button>
        )}
        {hidden > 0 && (
          <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => save({})}>Bring back {hidden} hidden</button>
        )}
      </div>
    </div>
  );
}
