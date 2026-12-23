// Quick PSA 9 / PSA 10 entry for the raw cards where grading could pay. The Hobby Card Index export
// only has a card's price as it is now, so these are typed in from the card's page or sold listings.

const PSA_CHECK_SHOWN = 15; // cards listed before "Show all"
const PSA_CHECK_DAYS = 90;

// Checked recently and no PSA 10 sales were found, so there's nothing to enter until it's due again.
function psaNoSales(c) {
  if (!c.psaNoSalesAt || priceTrusted(c, "psa10")) return false;
  return (Date.now() - new Date(c.psaNoSalesAt).getTime()) / 86400000 < PSA_CHECK_DAYS;
}

const GEMRATE_URL = "https://www.gemrate.com/universal-search";
const usesDefaultOdds = (card) => ["Default", "Your rate"].includes(gradingExpectationFor(card).source);
// A raw card that would make money as a PSA 10 but has no gem rate, so the grade call is using the
// default odds. Cards that lose money even as a 10 aren't worth looking up.
function needsGemRate(card, computed) {
  if (card.status !== "Raw" || card.grade || card.noGemRate || !usesDefaultOdds(card)) return false;
  if (!priceTrusted(card, "raw") || !priceTrusted(card, "psa10")) return false;
  if ((computed.psa10GGR ?? -1) >= 0) return true;
  const choices = bestGradingChoices(card, computed);
  return Boolean(choices && choices.options.some((o) => o.if10 >= 0));
}

// Enter the gem rate straight from the card, when it matters.
function GemRateBox({ card, computed, onUpdate }) {
  const [value, setValue] = useState("");
  if (!needsGemRate(card, computed)) return null;
  const rate = Number(value);
  const ok = value !== "" && rate >= 0 && rate <= 100;
  const save = () => ok && onUpdate({ ...card, setGemRate: value });
  return (
    <div style={{ fontSize: 12.5, color: "#C6CAD4", border: "1px solid #C9A22755", background: "#C9A2270f", borderRadius: 6, padding: "8px 10px", marginBottom: 10, lineHeight: 1.5 }}>
      <b style={{ color: "#C9A227" }}>Needs a gem rate.</b> This makes money as a PSA 10, but the call below assumes a {Math.round(gradingExpectationFor(card).p10 * 100)}% chance of one.
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
        <HciSearchLink card={card} href={GEMRATE_URL} site="GemRate" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px", textDecoration: "none" }}>Find on GemRate</HciSearchLink>
        <input type="number" min="0" max="100" step="0.1" aria-label="Gem rate percent" placeholder="e.g. 22.5" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} style={{ width: 90, padding: "5px 8px", fontSize: 12.5 }} />
        <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "5px 12px" }} disabled={!ok} onClick={save}>Save %</button>
        <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => onUpdate({ ...card, noGemRate: true })}>Can't find one</button>
      </div>
    </div>
  );
}

// Checked recently and its PSA 10 sold for less than grading needs. If it needs less now (you moved
// it to the vault, or the rule changed), it's worth asking again.
function psaTooLow(c, compute) {
  const b = c.psaBelow;
  if (!b || b.location !== c.location || priceTrusted(c, "psa10")) return false;
  if ((Date.now() - new Date(b.date).getTime()) / 86400000 >= PSA_CHECK_DAYS) return false;
  const now = psa10Needed(c, compute);
  return !now || (b.even ? now.skip : now.lowest) >= b.amount * 0.95;
}

function psaCheckNeeded(c, compute) {
  if (c.status !== "Raw" || c.grade || !priceTrusted(c, "raw")) return false;
  if (psaNoSales(c) || psaTooLow(c, compute)) return false;
  const info = priceInfoFor(c, "psa10");
  return !priceTrusted(c, "psa10") || daysSincePrice(info.date) >= PSA_CHECK_DAYS;
}

// The PSA 10 prices (A$) at which grading this raw card starts to pay. They come from the app's own
// grade call, so the two always agree. Null if no price would do.
//   even: a 10 covers what you paid, the grading and selling fees
//   from: worth the risk of a lower grade, so the call stops being NO
//   other: { even, from, grader } when another company makes it pay at a lower price
//   lowest: the smaller of from and other.from
//   skip: below this there's no point looking further. That's `lowest` with a gem rate, but only the
//         break-even price without one, because the default odds could be well off.
function psa10Needed(card, compute) {
  const raw = Number(card.rawAvg) || 0;
  if (!(raw > 0) || !priceTrusted(card, "raw")) return null;
  const today = new Date().toISOString().slice(0, 10);
  const base = { ...card, psa9Avg: priceTrusted(card, "psa9") ? card.psa9Avg : null, priceInfo: { ...(card.priceInfo || {}), psa10: { source: "you", date: today } } };
  const at = (ten) => { const c = { ...base, psa10Avg: ten }; return { c, r: compute(c) }; };
  // Steps up until `ok`, then back to the exact dollar.
  const first = (ok, start, max) => {
    let last = start - 1;
    for (let ten = start; ten <= max; ten = Math.ceil(ten * 1.06)) {
      if (ok(ten)) {
        for (let t = last + 1; t < ten; t++) if (ok(t)) return t;
        return ten;
      }
      last = ten;
    }
    return null;
  };
  const start = Math.max(Math.floor(raw) + 1, 10);
  const from = first((t) => ["YES", "HIGH RISK"].includes(at(t).r.gradeCall), start, 6000);
  const even = first((t) => (at(t).r.psa10GGR ?? -1) >= 0, start, 6000);
  const own = String(effectiveGradingService(card) || "").split(" ")[0];
  const bestOther = (t) => {
    const { c, r } = at(t);
    const choices = bestGradingChoices(c, r);
    return choices && choices.options.find((o) => o.grader !== own && o.gain >= GRADE_MIN_GAIN * o.total);
  };
  const otherFrom = first((t) => Boolean(bestOther(t)), start, from == null ? 6000 : from);
  const found = otherFrom != null && (from == null || otherFrom < from * 0.95) ? bestOther(otherFrom) : null;
  const otherEven = found && first((t) => {
    const { c, r } = at(t);
    const choices = bestGradingChoices(c, r);
    return Boolean(choices && choices.options.some((o) => o.grader === found.grader && o.if10 >= 0));
  }, start, otherFrom);
  const other = found ? { even: otherEven, from: otherFrom, grader: found.grader } : null;
  if (from == null && !other) return null;
  const lowest = other ? other.from : from;
  const evens = [even === start ? null : even, other && other.even].filter((v) => v != null);
  const guess = usesDefaultOdds(card) && !card.noGemRate;
  const skip = guess && evens.length ? Math.min(...evens) : lowest;
  // At the raw price itself it already breaks even, so there's nothing useful to show.
  return { even: even === start ? null : even, from, other, own, p10: gradingExpectationFor(card).p10, guess, lowest, skip, skipIsEven: skip !== lowest };
}
// One line per grading company, in the currency `money` formats:
// "PSA: breaks even at A$179 if it gets a 10. Worth the risk from A$375 (35% chance of a 10)."
function psaNeededLines(need, money) {
  if (!need) return [];
  const line = (name, even, from) => `${name}: ${even != null ? `breaks even at ${money(even)} if it gets a 10. ` : ""}${from != null ? `Worth the risk from ${money(from)} (${Math.round(need.p10 * 100)}% chance of a 10${need.guess ? ", a guess" : ""}).` : "Not worth the risk, because a 9 sells for too little."}`;
  return [line(need.own, need.even, need.from), need.other && line(need.other.grader, need.other.even, need.other.from)].filter(Boolean);
}

// Lower comes first: how many times its raw price a PSA 10 has to sell for, with rookies and
// numbered cards moved up because their PSA 10s tend to carry bigger premiums.
function psaCheckOrder(card, needed) {
  return needed == null ? Infinity : needed.lowest / Number(card.rawAvg) / (card.rookie ? 2 : 1) / (card.numbered ? 2 : 1);
}

function PsaQuickCheck({ cards, setCards, compute, onSelect }) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [source, setSource] = useState("hci");
  const [currency, setCurrency] = useState("AUD");
  const [values, setValues] = useState({});
  const [saved, setSaved] = useState([]); // ids saved since the panel was opened
  const needed = useMemo(
    () => cards.filter((c) => psaCheckNeeded(c, compute)).map((c) => ({ c, min: psa10Needed(c, compute) })).sort((a, b) => psaCheckOrder(a.c, a.min) - psaCheckOrder(b.c, b.min)),
    [cards, compute]
  );
  const list = showAll ? needed : needed.slice(0, PSA_CHECK_SHOWN);
  const results = saved.map((id) => cards.find((c) => c.id === id)).filter((c) => c && !needed.some((n) => n.c.id === c.id));
  if (!needed.length && !results.length) return null;

  const aud = (v) => (Number(v) > 0 ? (currency === "USD" ? convertUsdToAud(Number(v)) : Math.round(Number(v) * 100) / 100) : null);
  const set = (id, key, v) => setValues({ ...values, [id]: { ...(values[id] || {}), [key]: v } });
  function save(c) {
    const v = values[c.id] || {};
    const psa10 = aud(v.psa10);
    const psa9 = aud(v.psa9);
    if (psa10 == null && psa9 == null) return;
    if (psa10 == null) return noSales(c, psa9);
    // Only the PSA prices were checked, so the date on the raw price stays as it was.
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...cardWithCompValues(x, psa9 != null ? { psa9, psa10 } : { psa10 }, null, source), compsUpdatedAt: x.compsUpdatedAt, psaNoSalesAt: null, psaBelow: null } : x)));
    setSaved((s) => [c.id, ...s.filter((id) => id !== c.id)]);
    setValues({ ...values, [c.id]: undefined });
  }
  // No PSA 10 sales. Keeps a PSA 9 price if there was one, and asks again when the next check is due.
  function noSales(c, psa9) {
    const today = new Date().toISOString().slice(0, 10);
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...(psa9 != null ? cardWithCompValues(x, { psa9 }, null, source) : x), compsUpdatedAt: x.compsUpdatedAt, psaNoSalesAt: today } : x)));
    setSaved((s) => [c.id, ...s.filter((id) => id !== c.id)]);
    setValues({ ...values, [c.id]: undefined });
  }
  function tooLow(c, min) {
    const today = new Date().toISOString().slice(0, 10);
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, psaBelow: { date: today, amount: min.skip, even: min.skipIsEven, location: x.location }, psaNoSalesAt: null } : x)));
    setSaved((s) => [c.id, ...s.filter((id) => id !== c.id)]);
  }
  function checkAgain(c) {
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, psaNoSalesAt: null, psaBelow: null } : x)));
    setSaved((s) => s.filter((id) => id !== c.id));
  }
  const input = { width: 92, padding: "6px 8px", fontSize: 12.5 };
  const sign = currency === "USD" ? "US$" : "A$";
  const gain = (v) => `${v >= 0 ? "+" : "−"}${fmtMoney(Math.abs(v))}`;
  const inCurrency = (v) => `${sign}${Math.round(currency === "USD" ? v / currentUsdToAudRate() : v).toLocaleString()}`;

  return (
    <div style={{ marginTop: 12, border: "1px solid #2C303B", borderRadius: 10, padding: "12px 14px", background: "#191B22" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btnSecondary" aria-expanded={open} style={{ fontSize: 12.5, padding: "7px 14px" }} onClick={() => setOpen(!open)}>
          🏷️ PSA price check {open ? "▲" : "▼"}
        </button>
        <span style={{ fontSize: 12, color: needed.length ? "#C9A227" : "#8B90A0" }}>
          {needed.length ? `${needed.length} raw card${needed.length === 1 ? "" : "s"} not checked for grading, most likely first` : "All raw cards checked"}
        </span>
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12.5, color: "#8B90A0", lineHeight: 1.6, marginBottom: 8 }}>
            Each card shows two PSA 10 prices. <b>Breaks even</b> covers the card, grading and selling fees, but only if it gets a 10. <b>Worth the risk</b> also covers the times it gets a 9 or lower. Look at the PSA 10 price on the card's page. If it's too low, press the <b>Under</b> button. Otherwise type the price in and save it. If it needs a gem rate, the card gets marked in your list. There's no need to do them all: start at the top, and skip any you know won't get there.
            <div style={{ marginTop: 6 }}>The quickest way is to open the card from your own collection on Hobby Card Index. The link beside each card copies its name so you can search for it instead.</div>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 6 }}>
            <Field label="Prices from">
              <select value={source} onChange={(e) => setSource(e.target.value)} style={{ fontSize: 12.5, padding: "6px 8px" }}>
                <option value="hci">Hobby Card Index</option>
                <option value="you">Sold listings</option>
              </select>
            </Field>
            <Field label="Currency">
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} style={{ fontSize: 12.5, padding: "6px 8px" }}>
                <option value="AUD">A$</option>
                <option value="USD">US$</option>
              </select>
            </Field>
            {needed.length > PSA_CHECK_SHOWN && (
              <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "7px 10px" }} onClick={() => setShowAll(!showAll)}>{showAll ? `Show the first ${PSA_CHECK_SHOWN}` : `Show all ${needed.length}`}</button>
            )}
          </div>
          {results.map((c) => {
            if (psaNoSales(c) || psaTooLow(c, compute)) {
              return (
                <div key={c.id} role="status" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                  <span style={{ flex: "1 1 220px" }}>✓ <b>{c.player}</b> <span style={{ color: "#8B90A0" }}>{c.psaBelow ? `Not worth grading: a PSA 10 sells for less than ${fmtMoney(c.psaBelow.amount)}.` : "No PSA 10 sales, so no grade call."} It'll ask again in {PSA_CHECK_DAYS} days.</span></span>
                  <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => checkAgain(c)}>Undo</button>
                </div>
              );
            }
            const r = compute(c);
            return (
              <div key={c.id} role="status" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                <span style={{ flex: "1 1 220px" }}>✓ <b>{c.player}</b> <span style={{ color: "#8B90A0" }}>PSA 10 {fmtMoney(c.psa10Avg)}{r.psa10GGR != null && ` · if it gets a 10: ${gain(r.psa10GGR)}`}{r.psa9GGR != null && ` · a 9: ${gain(r.psa9GGR)}${r.psa9Estimate != null ? " (estimated)" : ""}`}</span></span>
                {r.gradeCall === "NO" && (() => {
                  const b = bestGradingChoices(c, r);
                  const o = b && b.options.find((x) => x.gain >= GRADE_MIN_GAIN * x.total);
                  return o ? <span style={{ color: "#C9A227" }}>{o.grader} could pay: about {fmtMoney(o.gain)} more than raw</span> : null;
                })()}
                <span>Grade it? <b style={{ color: r.gradeCall === "YES" ? "#6FB08D" : r.gradeCall === "HIGH RISK" ? "#C9A227" : "#C6CAD4" }}>{r.gradeCall}</b></span>
                <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => onSelect(c.id)}>Open card</button>
              </div>
            );
          })}
          {list.map(({ c, min }) => {
            const v = values[c.id] || {};
            const text = [c.player, c.card, c.cardNum].filter(Boolean).join(" ");
            const onKey = (e) => e.key === "Enter" && save(c);
            return (
              <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                <span style={{ flex: "1 1 240px", minWidth: 0 }}>
                  <b>{c.player}</b> <span style={{ color: "#8B90A0" }}>{c.card} {c.cardNum} · raw {fmtMoney(c.rawAvg)}</span>
                  <span style={{ display: "block", color: "#C9A227", marginTop: 2 }}>{min ? psaNeededLines(min, inCurrency).map((l) => <span key={l} style={{ display: "block" }}>{l}</span>) : (priceTrusted(c, "psa9") ? "Not worth grading: a PSA 9 sells for too little" : "Not worth grading at any likely price")}</span>
                </span>
                <HciSearchLink card={c} style={{ fontSize: 12, color: "#2FA89A" }}>Hobby Card Index</HciSearchLink>
                <a href={ebaySoldUrl(`${text} PSA 10`)} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#2FA89A" }}>eBay sold</a>
                <input type="number" min="0" step="0.01" aria-label={`PSA 9 price for ${c.player}`} placeholder={`PSA 9 ${sign}`} value={v.psa9 || ""} onChange={(e) => set(c.id, "psa9", e.target.value)} onKeyDown={onKey} style={input} />
                <input type="number" min="0" step="0.01" aria-label={`PSA 10 price for ${c.player}`} placeholder={`PSA 10 ${sign}`} value={v.psa10 || ""} onChange={(e) => set(c.id, "psa10", e.target.value)} onKeyDown={onKey} style={input} />
                <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "6px 12px" }} disabled={!(Number(v.psa10) > 0 || Number(v.psa9) > 0)} onClick={() => save(c)}>Save</button>
                {min != null && <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 10px" }} aria-label={`PSA 10 sells for less than that for ${c.player}`} onClick={() => tooLow(c, min)}>Under {inCurrency(min.skip)}</button>}
                <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 10px" }} aria-label={`No PSA sales for ${c.player}`} onClick={() => noSales(c, aud(v.psa9))}>No sales</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
