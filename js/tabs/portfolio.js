// Portfolio + Pokémon tabs (same components, different data).

function StatBar({ totals }) {
  return (
    <div style={{ marginTop: 26, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 1, background: "#2C303B", border: "1px solid #2C303B", borderRadius: 12, overflow: "hidden" }}>
      <Stat label="Active cards" value={totals.count} />
      <Stat label="Invested" value={fmtMoney(totals.invested)} />
      <Stat
        label="Potential raw profit"
        value={`${totals.potentialRaw >= 0 ? "+" : ""}${fmtMoney(totals.potentialRaw)}`}
        color={totals.potentialRaw >= 0 ? "#4E8B6B" : "#B4472E"}
      />
      <Stat label="Realised profit" value={`${totals.realised >= 0 ? "+" : ""}${fmtMoney(totals.realised)}`} color={totals.realised >= 0 ? "#4E8B6B" : "#B4472E"} />
      <Stat label="Overall ROI" value={fmtPct(totals.overallROI)} color={totals.overallROI >= 0 ? "#4E8B6B" : "#B4472E"} />
      <Stat label="Needs action" value={totals.actionable} color="#C9A227" />
    </div>
  );
}

function Stat({ label, value, color }) {
  return (
    <div style={{ background: "#191B22", padding: "14px 18px" }}>
      <div style={{ fontSize: 11, color: "#8B90A0", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
      <div className="oswald" style={{ fontSize: 21, fontWeight: 600, color: color || "#EDEAE1" }}>{value}</div>
    </div>
  );
}

const FILTERS = [
  { key: "all", label: "All" },
  { key: "action", label: "Needs action" },
  { key: "Raw", label: "Raw" },
  { key: "Graded", label: "Graded" },
];

// Marks you can filter by. Each works together with the filters above it.
const MARK_FILTERS = [
  { key: "old", label: "Old prices, not used", test: hasOldPrice },
  { key: "gem", label: "Gem rate entered", test: (c) => c.status === "Raw" && hasGemRate(c) },
  { key: "nogem", label: "No gem rate", test: (c) => c.status === "Raw" && !hasGemRate(c) },
];
// Any price shown on the card that the app isn't using: raw, PSA 9 and PSA 10 for a raw card, just
// its own grade for a slab.
function hasOldPrice(c) {
  const slots = c.grade ? [ownPriceSlot(c)] : ["raw", ...(usesPsa8(c) ? ["psa8"] : []), "psa9", "psa10"];
  return slots.some((s) => s && Number(c[PRICE_SLOT_FIELDS[s]]) > 0 && !priceTrusted(c, s));
}
function hasGemRate(c) {
  return c.setGemRate != null && c.setGemRate !== "" && !Number.isNaN(Number(c.setGemRate));
}

// ===== Search =====
// Every word has to match somewhere on the card — player, set, year, number, parallel, grade,
// sport, status or where it is — so "purdy prizm 10" finds the Purdy Prizm PSA 10. Accents are
// ignored (pokemon = Pokémon).
const searchFold = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function cardMatchesSearch(c, query) {
  const words = searchFold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = searchFold([c.player, c.card, c.cardNum && `#${String(c.cardNum).replace(/^#/, "")}`, c.cardNum, c.year, c.set, c.parallel, c.grade, c.sport, c.status, c.location, c.sellingMethod, c.notes].filter(Boolean).join(" "));
  return words.every((w) => hay.includes(w));
}

function CardSearchBar({ value, onChange, placeholder, resultCount, elsewhere, onOpenSales, onOpenGrading }) {
  const searching = value.trim().length > 0;
  const linkBtn = { background: "none", border: "none", color: "#2FA89A", cursor: "pointer", padding: 0, fontSize: 12, textDecoration: "underline" };
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ position: "relative" }}>
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onChange("")}
          placeholder={placeholder}
          aria-label="Search your cards"
          style={{ width: "100%", paddingLeft: 34, boxSizing: "border-box" }}
        />
        <span style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "#6B7180", fontSize: 14, pointerEvents: "none" }}>🔍</span>
      </div>
      {searching && (
        <div style={{ fontSize: 12, color: "#8B90A0", marginTop: 6, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <span>
            {resultCount} card{resultCount === 1 ? "" : "s"} here{resultCount === 0 ? " — check the filters below if you expected some" : ""}
          </span>
          {elsewhere && elsewhere.atGrading > 0 && (
            <button type="button" style={linkBtn} onClick={onOpenGrading}>
              {elsewhere.atGrading} at grading
            </button>
          )}
          {elsewhere && elsewhere.listed + elsewhere.sold > 0 && (
            <button type="button" style={linkBtn} onClick={onOpenSales}>
              {[elsewhere.listed ? `${elsewhere.listed} listed` : null, elsewhere.sold ? `${elsewhere.sold} sold` : null].filter(Boolean).join(", ")} — see My Sales
            </button>
          )}
          <button type="button" style={{ ...linkBtn, color: "#6B7180", marginLeft: "auto" }} onClick={() => onChange("")}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

const DECISION_FILTERS = ["Sell Raw First", "Grade First", "Sell PSA 9", "Sell PSA 10", "Check Comps", "Hold"];
// "Sell PSA 9/10" cover every grader's slabs (an SGC 10 sells under "Sell PSA 10"), so name them plainly.
const DECISION_FILTER_LABELS = { "Sell PSA 9": "Sell slab (9 or lower)", "Sell PSA 10": "Sell slab (10)", "Check Comps": "Update Comps" };

function FilterRow({ statusFilter, setStatusFilter, decisionFilter, setDecisionFilter, sportFilter, setSportFilter, locationFilter, setLocationFilter, markFilter, setMarkFilter, setSortKey, enriched }) {
  const sports = useMemo(() => {
    const set = new Set(enriched.map((c) => c.sport).filter(Boolean));
    return ["all", ...Array.from(set).sort()];
  }, [enriched]);

  function handleStatusClick(key) {
    setStatusFilter(key);
    if (key === "all") {
      setSortKey(null);
      setMarkFilter(null);
    }
  }
  const held = enriched.filter((c) => c.status === "Raw" || c.status === "Graded");

  return (
    <div style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {FILTERS.map((f) => (
          <button key={f.key} className={`filterBtn ${statusFilter === f.key ? "active" : ""}`} onClick={() => handleStatusClick(f.key)}>
            {f.label}
          </button>
        ))}
        {MARK_FILTERS.map((f) => {
          const n = held.filter(f.test).length;
          return n || markFilter === f.key ? (
            <button key={f.key} aria-pressed={markFilter === f.key} className={`filterBtn ${markFilter === f.key ? "active" : ""}`} onClick={() => setMarkFilter(markFilter === f.key ? null : f.key)}>
              {f.label} ({n})
            </button>
          ) : null;
        })}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <div>
          <label style={{ display: "block", marginBottom: 4 }}>Decision</label>
          <select value={decisionFilter} onChange={(e) => setDecisionFilter(e.target.value)} style={{ width: "auto", minWidth: 170 }}>
            <option value="all">Any decision</option>
            {DECISION_FILTERS.map((d) => <option key={d} value={d}>{DECISION_FILTER_LABELS[d] || d}</option>)}
          </select>
        </div>
        {sports.length > 2 && (
          <div>
            <label style={{ display: "block", marginBottom: 4 }}>Sport</label>
            <select value={sportFilter} onChange={(e) => setSportFilter(e.target.value)} style={{ width: "auto", minWidth: 140 }}>
              <option value="all">All sports</option>
              {sports.filter((s) => s !== "all").map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={{ display: "block", marginBottom: 4 }}>Location</label>
          <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} style={{ width: "auto", minWidth: 160 }}>
            <option value="all">All locations</option>
            <option value="not-in-hand">Not in hand</option>
            {LOCATION_OPTIONS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
      </div>
    </div>
  );
}

// Within a tied priority tier, group by decision type before breaking ties on cost —
// otherwise decision types interleave by dollar amount instead of clustering together.
const DECISION_SORT_ORDER = {
  "Sell PSA 10": 0,
  "Sell PSA 9": 1,
  "Sell Raw First": 2,
  "Grade First": 3,
  "Check Comps": 3.5,
  Hold: 4,
  Listed: 5,
  Sold: 6,
  "": 7,
};

const COLUMNS = [
  { key: "player", label: null, width: "2fr" },
  { key: "status", label: "Status", width: "90px" },
  { key: "totalCost", label: "Cost", width: "90px" },
  { key: "rawGGR", label: "Raw GGR", width: "90px" },
  { key: "gradedEV", label: "Graded EV", width: "90px" },
  { key: "expectedListProfit", label: "Exp. Sell Profit", width: "110px" },
  { key: "sellDecision", label: "Decision", width: "130px", sortable: true },
  { key: "timing", label: "Timing", width: "110px", sortable: false }, // <-- ADD THIS LINE
];
// Helper to render compact Seasonal Timing for Sell decisions
// Renders dynamic Seasonal Timing for Sell decisions (powered by your calendar)
// Single Seasonal Timing declaration (Sells)
function renderSeasonalTiming(card) {
  const decision = card.sellDecision || card.decision || "";
  const isSellDecision = ["Sell PSA 10", "Sell PSA 9", "Sell Raw First"].includes(decision);
  
  if (!isSellDecision || !card.sport || typeof seasonalSellCheck !== "function") return null;

  // Sell now / wait / list high, from the sell window and what waiting is worth.
  const call = sellOrWait(card, recommendedListing(card));
  if (!call) return null;
  const st = SELL_OR_WAIT_STYLE[call.verdict];
  return (
    <span
      style={{
        fontSize: 10,
        fontWeight: 600,
        padding: "2px 6px",
        borderRadius: 4,
        textTransform: "uppercase",
        letterSpacing: "0.3px",
        background: st.bg,
        color: st.color,
        border: `1px solid ${st.border}`,
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
      }}
      title={call.text}
    >
      {st.icon} {call.label}
    </span>
  );
}

// Single Grade Timing declaration (Grading)
function renderGradeTiming(card) {
  const decision = card.sellDecision || card.decision || "";
  const isGradeDecision = ["Grade First", "Grade PSA", "Grade BGS", "Consider Grading"].includes(decision);

  if (!isGradeDecision || !card.sport || typeof seasonalSellCheck !== "function") return null;

  const check = seasonalSellCheck(card.sport);

  if (check && check.currentAction === "GRADE") {
    return (
      <span
        style={{
          fontSize: 10,
          fontWeight: 600,
          padding: "2px 6px",
          borderRadius: 4,
          textTransform: "uppercase",
          letterSpacing: "0.3px",
          background: "#3A2E1E",
          color: "#C9A227",
          border: "1px solid #59462E",
          whiteSpace: "nowrap",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
        }}
        title={`Grade Timing (${card.sport}): ${check.monthName} is an ideal grading window`}
      >
        💎 {check.monthName} Grade
      </span>
    );
  }

  return null;
}
function CardTable({ cards, onSelect, playerLabel, sortKey, sortDir, onSort }) {
  const gridCols = COLUMNS.map((c) => c.width).join(" ") + " 32px";

  const sorted = useMemo(() => {
    if (!sortKey) return cards;
    const dir = sortDir === "asc" ? 1 : -1;

    return [...cards].sort((a, b) => {
      if (sortKey === "sellPriority" || sortKey === "priority" || sortKey === "sellDecision") {
        const prioA = a.sellPriority ?? 99;
        const prioB = b.sellPriority ?? 99;
        if (prioA !== prioB) return (prioA - prioB) * dir;

        const decA = DECISION_SORT_ORDER[a.sellDecision] ?? 99;
        const decB = DECISION_SORT_ORDER[b.sellDecision] ?? 99;
        if (decA !== decB) return (decA - decB) * dir;
      }

      let av = a[sortKey];
      let bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string") return av.localeCompare(bv) * dir;
      return (av - bv) * dir;
    });
  }, [cards, sortKey, sortDir]);

  return (
    <div style={{ marginTop: 18, border: "1px solid #2C303B", borderRadius: 10, overflow: "hidden" }}>
      <div style={{ display: "grid", gridTemplateColumns: gridCols, padding: "10px 14px", background: "#1D2028", fontSize: 11, color: "#8B90A0", textTransform: "uppercase", letterSpacing: "0.04em" }}>
        {COLUMNS.map((c) => (
          <div
            key={c.key}
            onClick={() => onSort(c.key)}
            style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 3, userSelect: "none" }}
          >
            {c.key === "player" ? playerLabel || "Card" : c.label}
            {sortKey === c.key && <span style={{ color: "#C9A227" }}>{sortDir === "asc" ? "▲" : "▼"}</span>}
          </div>
        ))}
        <div />
      </div>
      {sorted.length === 0 ? (
        <div style={{ padding: "3rem 0", textAlign: "center", color: "#5C6270" }}>No cards match this filter.</div>
      ) : (
        sorted.map((c) => <CardRow key={c.id} card={c} onClick={() => onSelect(c.id)} gridCols={gridCols} />)
      )}
    </div>
  );
}

// Box styles for the comps-age tag, matching the Timing column's boxes (green = "Good Timing",
// gold = "Grade" month), plus red for stale and grey for never updated.
const COMPS_AGE_STYLE = {
  fresh: { background: "#1E3A2B", color: "#4E8B6B", border: "1px solid #2E5940" },
  aging: { background: "#3A2E1E", color: "#C9A227", border: "1px solid #59462E" },
  stale: { background: "#3A201B", color: "#B4472E", border: "1px solid #5E3027" },
  never: { background: "#22252D", color: "#8B90A0", border: "1px solid #333844" },
};

// Tag on each card row: where its price came from and when. Green under 2 weeks, gold 2 weeks to a
// month, red over a month or when the source isn't known (those prices don't drive any calls).
function PriceSourceTag({ card }) {
  if (!["Raw", "Graded", "Listed", "At Grading"].includes(card.status)) return null;
  const slot = ownPriceSlot(card);
  const hasPrice = slot && card[PRICE_SLOT_FIELDS[slot]] != null;
  const info = hasPrice ? priceInfoFor(card, slot) : null;
  const known = info && PRICE_SOURCES[info.source];
  const days = info ? daysSincePrice(info.date) : null;
  const style = !hasPrice ? COMPS_AGE_STYLE.never : !known || info.source === "ai" ? COMPS_AGE_STYLE.stale : days < 14 ? COMPS_AGE_STYLE.fresh : days < STALE_COMPS_DAYS ? COMPS_AGE_STYLE.aging : COMPS_AGE_STYLE.stale;
  const text = !hasPrice ? "No price" : !known ? "Unconfirmed price" : `${known.short} · ${shortPriceDate(info.date)}`;
  const title = !hasPrice ? "No market value saved for this card" : !known ? "This price was saved before the app tracked sources, so it may be from CardSight. It isn't used for sell or grade calls." : `${known.label}, ${info.date}`;
  return (
    <span
      title={title}
      style={{ ...style, fontSize: 10.5, fontWeight: 600, padding: "1px 6px", borderRadius: 4, whiteSpace: "nowrap", display: "inline-block", marginLeft: 8, verticalAlign: "middle" }}
    >
      {text}
    </span>
  );
}
function daysSincePrice(date) {
  return Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 86400000));
}
function shortPriceDate(date) {
  const d = new Date(`${date}T12:00:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "2-digit" }) });
}
// "Hobby Card Index · 22 Dec" under a value in the card's detail view.
function PriceSourceLine({ card, slot, estimated = false }) {
  const base = { fontSize: 11, marginTop: 4, lineHeight: 1.4 };
  if (estimated) return <div style={{ ...base, color: "#C9A227" }}>Estimated by the app</div>;
  if (card[PRICE_SLOT_FIELDS[slot]] == null) return null;
  const info = priceInfoFor(card, slot);
  const known = info && PRICE_SOURCES[info.source];
  if (!known) return <div style={{ ...base, color: "#D9822B" }}>Old price, not used</div>;
  return <div style={{ ...base, color: info.source === "ai" ? "#D9822B" : "#8B90A0" }}>{known.label} · {shortPriceDate(info.date)}</div>;
}

// Shown when the price for the card as it is now has no known source, so no call is made from it.
function UnconfirmedPrice({ card, onUpdate }) {
  const slot = ownPriceSlot(card);
  if (!slot || card[PRICE_SLOT_FIELDS[slot]] == null || priceTrusted(card, slot) || compsGradeMismatch(card)) return null;
  if (!["Raw", "Graded", "Listed"].includes(card.status)) return null;
  return (
    <div style={{ fontSize: 12, color: "#D9822B", border: "1px solid #D9822B55", background: "#D9822B0f", borderRadius: 6, padding: "8px 10px", marginBottom: 12, lineHeight: 1.5 }}>
      ⚠️ This is an old price with no source, so it gets no sell call. {card.grade && !/^psa/i.test(card.grade) ? `Use Update Comps below with ${card.grade} sales. The Hobby Card Index export can show the raw price for this slab.` : "The Hobby Card Index import on My Cards replaces it, or use Update Comps below."}
      <div style={{ marginTop: 6 }}>
        <ConfirmPriceButton card={card} slot={slot} onUpdate={onUpdate} />
      </div>
    </div>
  );
}
function ConfirmPriceButton({ card, slot, onUpdate }) {
  const today = new Date().toISOString().slice(0, 10);
  const own = slot === ownPriceSlot(card);
  return (
    <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => onUpdate({ ...card, priceInfo: stampPriceInfo(card, [slot], "you", today), ...(own ? { compsUpdatedAt: today } : {}), ...(own && card.grade ? { compsGrade: card.grade } : {}) })}>
      ✓ I've checked: {gradeSlotLabel(card, slot)} is {fmtMoney(card[PRICE_SLOT_FIELDS[slot]])}
    </button>
  );
}

const CONFIDENCE_COLORS = { High: "#4E8B6B", Medium: "#C9A227", Low: "#B4472E" };
// Slider showing how far to trust the card's price. The app sets it; "Why?" lists what moved it.
function PriceConfidence({ card }) {
  const [open, setOpen] = useState(false);
  const c = priceConfidence(card);
  if (!c) return null;
  const color = CONFIDENCE_COLORS[c.level];
  return (
    <div style={{ background: "#14161C", border: "1px solid #24272F", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12.5, color: "#C6CAD4" }}>Price confidence</span>
        <span style={{ fontSize: 13, fontWeight: 700, color }}>{c.level} · {c.score}/100</span>
      </div>
      <div role="meter" aria-label="Price confidence" aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.score} style={{ position: "relative", height: 16, margin: "8px 8px 6px" }}>
        <div style={{ position: "absolute", top: 5, left: -8, right: -8, height: 6, borderRadius: 3, background: `linear-gradient(90deg, #B4472E 0 ${CONFIDENCE_MEDIUM}%, #C9A227 ${CONFIDENCE_MEDIUM}% ${CONFIDENCE_HIGH}%, #4E8B6B ${CONFIDENCE_HIGH}%)`, opacity: 0.45 }} />
        <div style={{ position: "absolute", top: 0, left: `${c.score}%`, width: 16, height: 16, marginLeft: -8, borderRadius: "50%", background: color, border: "2px solid #EDEAE1", boxSizing: "border-box" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, fontSize: 12, color: "#8B90A0", lineHeight: 1.5 }}>
        <span>{c.tip || "Good enough to price from."}</span>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ background: "none", border: "none", color: "#C6CAD4", fontSize: 12, padding: "2px 4px", cursor: "pointer", textDecoration: "underline", flexShrink: 0 }}>{open ? "Hide" : "Why?"}</button>
      </div>
      {open && (
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #24272F", fontSize: 12, color: "#C6CAD4", lineHeight: 1.6 }}>
          {c.reasons.map((r, i) => (
            <div key={i} style={{ display: "flex", gap: 10 }}>
              <span className="mono" style={{ width: 30, flexShrink: 0, textAlign: "right", color: r.points > 0 ? "#6FB08D" : r.points < 0 ? "#D9705A" : "#8B90A0" }}>{r.points > 0 ? `+${r.points}` : r.points}</span>
              <span>{r.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// What the card is worth now, what it cost and what selling would make. Only the price that applies
// to it: raw for a raw card, its own grade for a slab.
function CardValuePanel({ card, computed, onUpdate }) {
  const slot = ownPriceSlot(card);
  const value = slot ? card[PRICE_SLOT_FIELDS[slot]] : null;
  const label = card.grade || "Raw";
  const trusted = slot && priceTrusted(card, slot) && !compsGradeMismatch(card);
  const profit = trusted ? { raw: computed.rawGGR, psa9: computed.psa9GGR, psa10: computed.psa10GGR }[slot] : null;
  const ship = (Number(card.shipping) || 0) + (Number(computed.holdingCost ?? card.holdingCost) || 0);
  const grading = Math.round(((computed.totalCost || 0) - (Number(card.paid) || 0) - ship) * 100) / 100;
  const history = slot ? card[`${slot}History`] : null;
  // Raw cards also show PSA 9 and PSA 10 when there are prices for them. Slabs only their own grade.
  const psa = card.grade ? [] : [...(usesPsa8(card) ? ["psa8"] : []), "psa9", "psa10"].filter((s) => Number(card[PRICE_SLOT_FIELDS[s]]) > 0);
  return (
    <>
      {psa.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: psa.length > 2 ? "1fr 1fr" : `repeat(${psa.length + 1}, 1fr)`, gap: 8, alignItems: "start", marginBottom: 8 }}>
          {["raw", ...psa].map((s) => (
            <div key={s}>
              <MiniStat emphasis label={`${gradeSlotLabel(card, s)} value`} value={card[PRICE_SLOT_FIELDS[s]] != null ? fmtMoney(card[PRICE_SLOT_FIELDS[s]]) : "—"} color={card[PRICE_SLOT_FIELDS[s]] != null && !priceTrusted(card, s) ? "#8B90A0" : undefined} />
              <PriceSourceLine card={card} slot={s} />
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: psa.length ? "1fr 1fr" : "1fr 1fr 1fr", gap: 8, alignItems: "start" }}>
        {!psa.length && <div>
          <MiniStat label={`${label} value`} value={value != null ? fmtMoney(value) : "—"} emphasis />
          {slot && <PriceSourceLine card={card} slot={slot} />}
        </div>}
        <MiniStat emphasis label="Total cost" value={`${computed.gradingCostEstimated ? "≈ " : ""}${fmtMoney(computed.totalCost)}`} />
        <MiniStat emphasis label={psa.length ? "Profit if sold raw" : "Profit if sold"} value={profit != null ? fmtMoney(profit) : "—"} color={profit == null ? "#8B90A0" : profit >= 0 ? "#4E8B6B" : "#B4472E"} />
      </div>
      <div style={{ fontSize: 11.5, color: "#8B90A0", margin: "8px 0 12px", lineHeight: 1.5 }}>
        Cost: {fmtMoney(card.paid)} paid{ship > 0 ? ` + ${fmtMoney(ship)} shipping and holding` : ""}{grading > 0.01 ? ` + ${computed.gradingCostEstimated ? "about " : ""}${fmtMoney(grading)} grading` : ""}.{profit != null ? " Profit is after selling fees." : ""}
      </div>
      <PriceConfidence key={card.id} card={card} />
      <UnconfirmedPrice card={card} onUpdate={onUpdate} />
      <GradingCostBox card={card} computed={computed} onUpdate={onUpdate} />
      {compsGradeMismatch(card) && value != null && (
        <div style={{ fontSize: 12, color: "#D9822B", border: "1px solid #D9822B55", background: "#D9822B0f", borderRadius: 6, padding: "8px 10px", marginBottom: 12, lineHeight: 1.5 }}>
          ⚠️ {fmtMoney(value)} may be another grade's price, so there's no sell call. Use Update Comps to get {card.grade} sales, or confirm it.
          <div style={{ marginTop: 6 }}><ConfirmPriceButton card={card} slot={slot} onUpdate={onUpdate} /></div>
        </div>
      )}
      {value == null && ["Raw", "Graded", "Listed"].includes(card.status) && (
        <div style={{ fontSize: 12, color: "#D9822B", border: "1px solid #D9822B55", background: "#D9822B0f", borderRadius: 6, padding: "8px 10px", marginBottom: 12, lineHeight: 1.5 }}>
          ⚠️ No {label === "Raw" ? "raw" : label} price saved, so there's no sell call. Use Update Comps below{card.grade ? ` with ${card.grade} sales only` : ""}.
        </div>
      )}
      {(history || []).length > 1 && (
        <div style={{ marginBottom: 12 }}>
          <TrendSparkline history={history} color={slot === "raw" ? "#5C7A99" : slot === "psa9" ? "#8B6FD6" : "#C9A227"} />
        </div>
      )}
    </>
  );
}

// Raw cards only: what grading could do. Without prices you can trust it says so in one box.
// Says what chances an older card is being given, and why.
function OlderOddsNote({ card }) {
  if (!olderRates(card)) return null;
  const o = gradeOddsFor(card);
  const pc = (n) => `${Math.round(n * 100)}%`;
  const chances = `${pc(o.p10)} for a 10 and ${pc(o.p9)} for a 9`;
  const year = cardYear(card);
  const text =
    o.source === "Set gem rate" ? null
    : o.source === "Grade Check photo"
      ? o.limited ? `The photo check gave ${pc(o.photo.p10)} for a 10 and ${pc(o.photo.p9)} for a 9. That's generous for ${year ? `a ${year} card` : "an older card"}, so the sums use ${chances}.` : null
      : `The older a card is, the harder it is to grade well. ${year ? `For ${year}, this` : "This"} guesses ${chances}. Add its gem rate for better odds.`;
  return text ? <div style={{ fontSize: 11.5, color: "#C9A227", marginBottom: 10, lineHeight: 1.5 }}>{text}</div> : null;
}

// Turns the PSA 8 price on or off for one card, whatever year it's from.
function Psa8Toggle({ card, onChange }) {
  const on = usesPsa8(card);
  const auto = card.psa8 !== "on" && card.psa8 !== "off";
  return (
    <div style={{ fontSize: 11.5, color: "#8B90A0", marginBottom: 10, lineHeight: 1.5 }}>
      <label style={{ display: "inline-flex", gap: 7, alignItems: "center", cursor: "pointer", fontSize: 12, color: "#C6CAD4", margin: 0 }}>
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? "on" : "off")} style={{ width: 15, height: 15, margin: 0 }} />
        Include PSA 8 prices
      </label>
      {on && auto ? ` On because it's from ${cardYear(card)}.` : ""}
    </div>
  );
}

function GradingOutlook({ card, computed, onUpdate }) {
  if (card.status !== "Raw" || card.grade) return null;
  const psa8Toggle = <Psa8Toggle card={card} onChange={(psa8) => onUpdate({ ...card, psa8 }, { keepOpen: true })} />;
  if (computed.gradeCall === "NO DATA") {
    const old = [...(usesPsa8(card) ? ["psa8"] : []), "psa9", "psa10"].filter((s) => Number(card[PRICE_SLOT_FIELDS[s]]) > 0 && !priceTrusted(card, s));
    const min10 = psa10Needed(card, card.sport === "Pokémon" ? computePokemonCard : computeCard);
    const missing = [!priceTrusted(card, "raw") && "raw", !priceTrusted(card, "psa10") && "PSA 10"].filter(Boolean).join(" and a ");
    return (
      <>
        <SectionTitle>Is it worth grading?</SectionTitle>
        <div style={{ border: "1px solid #2C303B", borderRadius: 8, padding: "10px 12px", background: "#14161C", marginBottom: 16, fontSize: 12.5, color: "#C6CAD4", lineHeight: 1.5 }}>
          {psaTooLow(card, card.sport === "Pokémon" ? computePokemonCard : computeCard) ? (
            <><b>Not worth grading.</b> A PSA 10 sold for less than the {fmtMoney(card.psaBelow.amount)} it needs when you checked on {shortPriceDate(card.psaBelow.date)}.</>
          ) : (
            <>
              <b>{psaNoSales(card) ? `No PSA 10 sales found when you checked on ${shortPriceDate(card.psaNoSalesAt)}.` : "Not enough data yet."}</b> It needs a {missing} price.
              {psaNeededLines(min10, (v) => fmtMoney(v).replace(/\.00$/, "")).map((l) => <span key={l} style={{ display: "block", color: "#C9A227" }}>{l}</span>)} Add prices with PSA price check on My Cards, or with Update Comps.
            </>
          )}
          {old.length > 0 && (
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: "pointer", color: "#8B90A0" }}>Checked an old PSA price above? Confirm it</summary>
              <div style={{ marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap" }}>
                {old.map((s) => <ConfirmPriceButton key={s} card={card} slot={s} onUpdate={onUpdate} />)}
              </div>
            </details>
          )}
        </div>
        {psa8Toggle}
      </>
    );
  }
  const est = computed.psa9Estimate != null;
  return (
    <>
      <SectionTitle>Is it worth grading?</SectionTitle>
      <GemRateBox key={card.id} card={card} computed={computed} onUpdate={onUpdate} />
      {psa8Toggle}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
        {computed.psa8GGR != null && <MiniStat label="Profit as a PSA 8" value={fmtMoney(computed.psa8GGR)} color={computed.psa8GGR >= 0 ? "#4E8B6B" : "#B4472E"} />}
        <MiniStat label={est ? "Profit as a PSA 9 (guess)" : "Profit as a PSA 9"} value={computed.psa9GGR != null ? fmtMoney(computed.psa9GGR) : "—"} color={computed.psa9GGR >= 0 ? "#4E8B6B" : "#B4472E"} />
        <MiniStat label="Profit as a PSA 10" value={computed.psa10GGR != null ? fmtMoney(computed.psa10GGR) : "—"} color={computed.psa10GGR >= 0 ? "#4E8B6B" : "#B4472E"} />
        <MiniStat label="Average result" value={computed.gradedEV != null ? fmtMoney(computed.gradedEV) : "—"} color={computed.gradedEV >= 0 ? "#4E8B6B" : "#B4472E"} />
        <MiniStat label="Grade it?" value={computed.gradeCall} color={computed.gradeCall === "YES" ? "#4E8B6B" : computed.gradeCall === "HIGH RISK" ? "#C9A227" : "#8B90A0"} />
      </div>
      {est && <div style={{ fontSize: 11.5, color: "#C9A227", marginBottom: 10, lineHeight: 1.5 }}>The PSA 9 price is a guess of {fmtMoney(computed.psa9Estimate)}: about 35% of the PSA 10 price. Add real PSA 9 sales with Update Comps to replace it.</div>}
      <OlderOddsNote card={card} />
      <GradingChoicesPanel card={card} computed={computed} onUpdate={onUpdate} />
    </>
  );
}

// Grading fees you paid. Until you enter one, a card you had graded uses today's price list.
function GradingCostBox({ card, computed, onUpdate }) {
  const [value, setValue] = useState("");
  useEffect(() => setValue(""), [card.id]);
  if (!computed.gradingCostEstimated) return null;
  const missing = card.status === "Listed" || card.status === "Sold";
  const n = Number(value);
  const save = () => n > 0 && onUpdate({ ...card, gradingCostPaid: n, gradingCostAuto: false });
  return (
    <div style={{ fontSize: 12, color: "#D9822B", border: "1px solid #D9822B55", background: "#D9822B0f", borderRadius: 6, padding: "8px 10px", marginBottom: 12, lineHeight: 1.5 }}>
      {missing
        ? "⚠️ No grading cost is recorded, so the total cost leaves it out and the profit is too high."
        : `⚠️ The grading cost is an estimate from today's price list, so this total will move with the exchange rate.`}{" "}
      What did you actually pay to grade it{card.gradingService ? ` (${card.gradingService})` : ""}?
      <div style={{ marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input type="number" min="0" step="0.01" aria-label="Grading cost paid in Australian dollars" placeholder="A$ paid" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} style={{ width: 110, padding: "5px 8px", fontSize: 12.5 }} />
        <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "6px 12px" }} disabled={!(n > 0)} onClick={save}>Save cost</button>
        <span style={{ color: "#8B90A0" }}>Card, shipping and holding are already counted.</span>
      </div>
    </div>
  );
}

// Above the table: what still needs your attention before the calls can be trusted.
function PriceHealthNotice({ cards, onSelect }) {
  const held = cards.filter((c) => c.status === "Raw" || c.status === "Graded");
  const unpriced = held.filter((c) => { const s = ownPriceSlot(c); return !s || !priceTrusted(c, s); });
  const fees = cards.filter((c) => c.gradingCostEstimated);
  if (!unpriced.length && !fees.length) return null;
  const names = (list) => list.slice(0, 12).map((c) => (
    <button key={c.id} type="button" className="btnSecondary" style={{ fontSize: 12, padding: "4px 9px" }} onClick={() => onSelect(c.id)}>
      {c.player}{c.grade ? ` ${c.grade}` : ""}
    </button>
  ));
  const block = { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 6 };
  return (
    <div style={{ marginTop: 12, border: "1px solid #D9822B55", borderRadius: 10, padding: "12px 14px", background: "#191B22", fontSize: 12.5, color: "#C6CAD4", lineHeight: 1.5 }}>
      {unpriced.length > 0 && (
        <div>
          <b style={{ color: "#D9822B" }}>{unpriced.length} card{unpriced.length === 1 ? " has" : "s have"} no confirmed price</b>, so {unpriced.length === 1 ? "it gets" : "they get"} no sell or grade call.
          <div style={block}>{names(unpriced)}{unpriced.length > 12 && <span style={{ color: "#8B90A0" }}>and {unpriced.length - 12} more</span>}</div>
        </div>
      )}
      {fees.length > 0 && (
        <div style={{ marginTop: unpriced.length ? 10 : 0 }}>
          <b style={{ color: "#D9822B" }}>{fees.length} graded card{fees.length === 1 ? "" : "s"} with an unconfirmed grading cost.</b> Open {fees.length === 1 ? "it" : "each one"} and enter what you paid.
          <div style={block}>{names(fees)}</div>
        </div>
      )}
    </div>
  );
}

function CardRow({ card, onClick, gridCols }) {
  // 1. Force live evaluation through engine based on sport
  const computed = card.sport === "Pokémon" ? computePokemonCard(card) : computeCard(card);
  const decision = computed.sellDecision;
  const style = SELL_DECISION_STYLE[decision] || SELL_DECISION_STYLE[""];

  const isTopAction = computed.sellPriority === 1;
  const isRawSell = decision === "Sell Raw First";
  const isGradeAction = computed.sellPriority >= 3 && computed.sellPriority <= 5 && decision === "Grade First";
  
  // 2. High Risk Check
  const isHighRisk = decision === "Grade First" && computed.gradeCall === "HIGH RISK";

  return (
    <div
      onClick={onClick}
      className="cardRow"
      style={{
        display: "grid",
        gridTemplateColumns: gridCols,
        padding: "12px 14px",
        borderTop: "1px solid #24272F",
        borderLeft: isTopAction ? `4px solid ${style.color}` : isRawSell ? `3px solid ${style.color}80` : isGradeAction ? `4px solid ${style.color}` : "4px solid transparent",
        background: isTopAction ? `${style.color}14` : isRawSell ? `${style.color}08` : "transparent",
        cursor: "pointer",
        alignItems: "center",
        fontSize: 13,
      }}
    >
      <div>
        <div style={{ fontWeight: 600 }}>
          {card.player}
          {card.rookie && (
            <span className="mono" style={{ fontSize: 9.5, color: "#C9A227", border: "1px solid #C9A22755", borderRadius: 4, padding: "1px 5px", marginLeft: 6 }}>RC</span>
          )}
          {card.sport && <span className="mono" style={{ fontSize: 10, color: "#6B7180", marginLeft: 8 }}>{SPORT_EMOJI[card.sport] || "🎴"} {card.sport}</span>}
        </div>
        <div style={{ fontSize: 12, color: "#6B7180" }}>
          {card.card}{card.cardNum ? ` ${card.cardNum}` : ""}
          {card.numbered && card.outOf ? ` /${card.outOf}` : ""}
          {card.location && card.location !== "In Hand" && (
            <span className="mono" style={{ fontSize: 10, color: (LOCATION_STYLE[card.location] || {}).color || "#8B90A0", marginLeft: 8 }}>
              📍 {card.location}
            </span>
          )}
          <PriceSourceTag card={card} />
          {needsGemRate(card, computed) && <span title="Makes money as a PSA 10, but has no gem rate saved" style={{ background: "#C9A22722", color: "#C9A227", fontSize: 10.5, fontWeight: 600, padding: "1px 6px", borderRadius: 4, whiteSpace: "nowrap", display: "inline-block", marginLeft: 8, verticalAlign: "middle" }}>Needs gem rate</span>}
        </div>
      </div>
      <div style={{ color: "#A7ADBB" }}>{card.status}{card.grade ? ` · ${card.grade}` : ""}</div>
      <div title={computed.gradingCostEstimated ? "Grading cost not confirmed" : undefined}>{computed.gradingCostEstimated ? "≈ " : ""}{fmtMoney(computed.totalCost)}</div>
      <div style={{ color: computed.rawGGR >= 0 ? "#4E8B6B" : "#B4472E" }}>{computed.rawGGR != null ? fmtMoney(computed.rawGGR) : "—"}</div>
      <div style={{ color: computed.gradedEV >= 0 ? "#4E8B6B" : "#B4472E" }}>{computed.gradedEV != null ? fmtMoney(computed.gradedEV) : "—"}</div>
      <div style={{ color: card.expectedListProfit >= 0 ? "#4E8B6B" : card.expectedListProfit != null ? "#B4472E" : "#5C6270", fontWeight: card.expectedListProfit != null ? 600 : 400 }}>
        {card.expectedListProfit != null ? fmtMoney(card.expectedListProfit) : "—"}
      </div>

      {/* Decision Badge + High Risk Warning */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span
          className="mono"
          style={{
            fontSize: isTopAction ? 11.5 : 10.5,
            fontWeight: isTopAction ? 700 : 500,
            padding: isTopAction ? "4px 11px" : "3px 9px",
            borderRadius: 999,
            background: isTopAction ? style.color : `${style.color}22`,
            color: isTopAction ? "#14161C" : style.color,
          }}
        >
          {isTopAction ? "⚡ " : ""}{sellDecisionLabel(card, decision)}
        </span>

        {isHighRisk && (
          <span
            title="High Risk: PSA 10 profit is positive, but a PSA 9 or lower results in a loss."
            style={{ fontSize: 13, cursor: "help" }}
          >
            ⚠️
          </span>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center" }}>
        {renderSeasonalTiming(card)}
        {renderGradeTiming(card)}
      </div>

      <div style={{ color: "#5C6270", display: "flex", justifyContent: "flex-end" }}>
        <ChevronRight size={16} />
      </div>
    </div>
  );
}
function AddCardModal({ onClose, onSave, playerLabel }) {
  const [form, setForm] = useState({
    player: "",
    card: "",
    cardNum: "",
    sport: /pok[eé]mon/i.test(playerLabel || "") ? "Pokémon" : "NFL",
    location: "In Hand",
    rookie: false,
    numbered: false,
    outOf: "",
    quantity: 1,
    shipMyCards: "No",
    status: "Raw",
    grade: null,
    paid: "",
    shipping: "",
    feesPct: 0.137,
    rawSale1: "",
    rawSale2: "",
    psa9Sale1: "",
    psa9Sale2: "",
    psa10Sale1: "",
    psa10Sale2: "",
    gradingService: "PSA via Australia",
    setGemRate: "",
    psa10Prob: 0.35,
    psa9Prob: 0.45,
    actualSellPrice: "",
  });

  function submit(e) {
    e.preventDefault();
    if (!form.player) return;
    const today = new Date().toISOString().slice(0, 10);
    const rawAvg = avgOfSales(form.rawSale1, form.rawSale2);
    const psa9Avg = avgOfSales(form.psa9Sale1, form.psa9Sale2);
    const psa10Avg = avgOfSales(form.psa10Sale1, form.psa10Sale2);
    const priced = [["raw", rawAvg], ["psa9", psa9Avg], ["psa10", psa10Avg]].filter(([, v]) => v != null).map(([k]) => k);
    onSave({
      ...form,
      ...(priced.length ? { priceInfo: stampPriceInfo(null, priced, "you", today), compsUpdatedAt: today, compsGrade: form.grade || undefined } : {}),
      paid: Number(form.paid) || 0,
      shipping: Number(form.shipping) || 0,
      rawAvg,
      psa9Avg,
      psa10Avg,
      rawHistory: rawAvg != null ? [{ date: today, value: rawAvg, source: "you" }] : [],
      psa9History: psa9Avg != null ? [{ date: today, value: psa9Avg, source: "you" }] : [],
      psa10History: psa10Avg != null ? [{ date: today, value: psa10Avg, source: "you" }] : [],
      outOf: form.numbered && form.outOf !== "" ? Number(form.outOf) : null,
      quantity: Number(form.quantity) || 1,
      actualSellPrice: form.actualSellPrice === "" ? null : Number(form.actualSellPrice),
      datePurchased: today,
    });
  }

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modalBox" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title="Add a card" onClose={onClose} />
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 10 }}>
            <Field label={playerLabel || "Player"}>
              <input value={form.player} onChange={(e) => setForm({ ...form, player: e.target.value })} required />
            </Field>
            <Field label="Sport">
              <select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value })}>
                {SPORT_OPTIONS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: 10 }}>
            <Field label="Card / set">
              <input value={form.card} onChange={(e) => setForm({ ...form, card: e.target.value })} />
            </Field>
            <Field label="Card #">
              <input value={form.cardNum} onChange={(e) => setForm({ ...form, cardNum: e.target.value })} />
            </Field>
          </div>
          <Field label="Location">
            <select value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}>
              {LOCATION_OPTIONS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </Field>
          <RookieNumberedFields form={form} setForm={setForm} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Field label="Status">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Grade (if graded)">
              <select value={form.grade || ""} onChange={(e) => setForm({ ...form, grade: e.target.value || null })}>
                <option value="">—</option>
                {GRADE_OPTIONS.map((g) => <option key={g}>{g}</option>)}
              </select>
            </Field>
            <Field label="ShipMyCards?">
              <select value={form.shipMyCards} onChange={(e) => setForm({ ...form, shipMyCards: e.target.value })}>
                <option>No</option>
                <option>Yes</option>
              </select>
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 90px", gap: 10 }}>
            <Field label="Paid (AUD)">
              <input type="number" step="0.01" value={form.paid} onChange={(e) => setForm({ ...form, paid: e.target.value })} required />
            </Field>
            <Field label="Shipping">
              <input type="number" step="0.01" value={form.shipping} onChange={(e) => setForm({ ...form, shipping: e.target.value })} />
            </Field>
            <Field label="Fees %">
              <input type="number" step="0.001" value={form.feesPct} onChange={(e) => setForm({ ...form, feesPct: Number(e.target.value) })} />
            </Field>
            <Field label="Qty">
              <input type="number" min="1" step="1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
          </div>
          <div style={{ fontSize: 12, color: "#6B7180", marginTop: 2 }}>Most recent sale price(s) — 2nd sale optional, leave both blank for N/A</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <TierPriceInput
              label="Raw"
              sale1={form.rawSale1}
              sale2={form.rawSale2}
              onChange1={(v) => setForm({ ...form, rawSale1: v })}
              onChange2={(v) => setForm({ ...form, rawSale2: v })}
            />
            <TierPriceInput
              label="PSA 9"
              sale1={form.psa9Sale1}
              sale2={form.psa9Sale2}
              onChange1={(v) => setForm({ ...form, psa9Sale1: v })}
              onChange2={(v) => setForm({ ...form, psa9Sale2: v })}
            />
            <TierPriceInput
              label="PSA 10"
              sale1={form.psa10Sale1}
              sale2={form.psa10Sale2}
              onChange1={(v) => setForm({ ...form, psa10Sale1: v })}
              onChange2={(v) => setForm({ ...form, psa10Sale2: v })}
            />
          </div>
          <Field label="Grading service (if you'd grade it)">
            <select value={form.gradingService} onChange={(e) => setForm({ ...form, gradingService: e.target.value })}>
              {GRADING_SERVICE_OPTIONS.map((g) => <option key={g}>{g}</option>)}
            </select>
          </Field>
          {form.gradingService === "PSA via Australia" && (
            <div style={{ fontSize: 11, color: "#6B7180", marginTop: -6 }}>
              Priced by declared value — currently from A$110 all in (PSA's cheaper tiers are suspended), plus postage. Cards not produced in the USA (Japanese Pokémon, One Piece, Lorcana, Yu-Gi-Oh, Dragon Ball, etc.) route via PSA Hong Kong and add 1-2 months. Each card's window shows the best company to use.
            </div>
          )}
          <Field label="Set gem rate % (optional — from GemRate)">
            <input type="number" step="0.1" min="0" max="100" placeholder="e.g. 22.5" value={form.setGemRate} onChange={(e) => setForm({ ...form, setGemRate: e.target.value })} />
          </Field>
          <div style={{ fontSize: 11, color: "#6B7180", marginTop: -6, display: "flex", alignItems: "center", gap: 8 }}>
            <a href="https://www.gemrate.com/universal-search" target="_blank" rel="noreferrer" style={{ color: "#5C7A99" }}>Search GemRate ↗</a>
            <span>What % of this set's submissions actually come back PSA 10 — a real base rate, better than a guess, especially before you've run a photo check.</span>
          </div>
          <button className="btnPrimary" type="submit" style={{ justifyContent: "center", marginTop: 6 }}>
            Add to portfolio
          </button>
        </form>
      </div>
    </div>
  );
}

const SPORT_EMOJI = {
  NFL: "🏈",
  NBA: "🏀",
  WNBA: "🏀",
  MLB: "⚾",
  AFL: "🏉",
  Soccer: "⚽",
  MMA: "🥊",
  WWE: "🤼",
  "Pokémon": "🧬",
  Other: "🎴",
};

function SearchCopyBlock({ card }) {
  const [copyState, setCopyState] = useState("idle"); // idle | copied | failed
  const searchText = [card.player, card.card, card.cardNum].filter(Boolean).join(" ").trim();

  async function copy() {
    const ok = await copyToClipboard(searchText);
    setCopyState(ok ? "copied" : "failed");
    setTimeout(() => setCopyState("idle"), 2000);
  }

  const point130Url = `https://130point.com/sales/?search=${encodeURIComponent(searchText)}`;
  const ebayUrl = `https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(searchText)}&LH_Sold=1&LH_Complete=1`;

  return (
    <div style={{ border: "1px solid #2C303B", borderRadius: 8, padding: "10px 12px", marginBottom: 16, background: "#14161C" }}>
      <div
        className="mono"
        onClick={selectAllText}
        title="Click to select the text if Copy doesn't work"
        style={{ fontSize: 12, color: "#C9A227", wordBreak: "break-word", marginBottom: 8, cursor: "text", userSelect: "all" }}
      >
        {searchText}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btnSecondary" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, padding: "6px 12px" }} onClick={copy}>
          {copyState === "copied" ? <Check size={13} /> : <Copy size={13} />} {copyState === "copied" ? "Copied" : "Copy"}
        </button>
        <HciSearchLink card={card} className="btnSecondary" style={{ display: "flex", alignItems: "center", fontSize: 12, padding: "6px 12px", textDecoration: "none" }}>
          Hobby Card Index
        </HciSearchLink>
        <a href={point130Url} target="_blank" rel="noreferrer" className="btnSecondary" style={{ display: "flex", alignItems: "center", fontSize: 12, padding: "6px 12px", textDecoration: "none" }}>
          Search 130 Point
        </a>
        <a href={ebayUrl} target="_blank" rel="noreferrer" className="btnSecondary" style={{ display: "flex", alignItems: "center", fontSize: 12, padding: "6px 12px", textDecoration: "none" }}>
          Search eBay sold
        </a>
        <a href={cardHedgerUrl(searchText)} target="_blank" rel="noreferrer" className="btnSecondary" style={{ display: "flex", alignItems: "center", fontSize: 12, padding: "6px 12px", textDecoration: "none" }}>
          CardHedger
        </a>
        {copyState === "failed" && (
          <span style={{ fontSize: 11, color: "#B4472E" }}>Couldn't auto-copy — click the text above to select it, then Ctrl/Cmd+C</span>
        )}
      </div>
    </div>
  );
}

// ===== Updating prices by hand =====

// Starting point for the comp search, split out of the card's free-text "Card / set" field
// (e.g. "2024 Prizm Silver" -> year 2024, set Prizm, parallel Silver). Once corrected and
// saved, the card's own `compSearch` is used instead.
function compSearchDefaults(card) {
  const player_name = card.player || card.name || "";
  if (card.compSearch) return { ...card.compSearch, player_name: card.compSearch.player_name || player_name };
  const text = String(card.card || "");
  const yearMatch = text.match(/\b(19|20)\d{2}(?:[-/]\d{2,4})?\b/);
  const rest = (yearMatch ? text.replace(yearMatch[0], " ") : text).replace(/\s+/g, " ").trim();
  const words = rest.split(" ");
  const firstParallelWord = words.findIndex((w) => PARALLEL_WORDS.test(normalizeCardText(w)));
  let set_name = rest;
  let parallel = "Base";
  if (firstParallelWord > 0) {
    set_name = words.slice(0, firstParallelWord).join(" ");
    parallel = words.slice(firstParallelWord).join(" ");
  }
  if (card.numbered && card.outOf && !/\/\s*\d/.test(parallel)) {
    parallel = `${parallel === "Base" ? "" : parallel} /${card.outOf}`.trim();
  }
  return { player_name, year: yearMatch ? yearMatch[0] : "", set_name, parallel_or_variant: parallel, card_number: card.cardNum || "" };
}

// Which market-value column a grade feeds (same grade groups the formula engine uses).
function tierKeyForGrade(grade) {
  const g = String(grade || "").toLowerCase();
  return valueSlotForGrade(g);
}

// eBay sold / 130point search text for one tier, to check prices yourself.
// Raw searches exclude slabbed copies.
function tierSearchText(details, grade) {
  const parallel = /^base$/i.test(String(details.parallel_or_variant || "").trim()) ? "" : details.parallel_or_variant;
  // eBay needs every word to match, so leave out ones sellers often skip ("RC", "#", a Pokémon set size).
  const number = String(details.card_number || "").replace(/^\s*#/, "").replace(/\s*\/\s*\d+\s*$/, "").trim();
  const setName = String(details.set_name || "").replace(/\b(rc|rookie cards?|rookie)\b/gi, " ");
  const parts = [details.year, setName, details.player_name, parallel, number];
  const text = parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return grade ? `${text} ${grade}` : `${text} -psa -bgs -sgc -cgc`;
}

function TierSearchLinks({ details, grade }) {
  const text = tierSearchText(details, grade);
  const linkStyle = { color: "#2FA89A", fontSize: 11, marginRight: 10 };
  return (
    <div style={{ fontSize: 11, marginTop: 4 }}>
      <span style={{ color: "#6B7180", marginRight: 6 }}>Check manually:</span>
      <a href={`https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(text)}&LH_Sold=1&LH_Complete=1`} target="_blank" rel="noreferrer" style={linkStyle}>
        eBay sold ↗
      </a>
      <a href={`https://130point.com/sales/?search=${encodeURIComponent(text.replace(/ -\w+/g, ""))}`} target="_blank" rel="noreferrer" style={linkStyle}>
        130 Point ↗
      </a>
      <a href={cardHedgerUrl(text)} target="_blank" rel="noreferrer" style={linkStyle}>
        CardHedger ↗
      </a>
    </div>
  );
}

const TIER_FIELDS = {
  raw: { avg: "rawAvg", history: "rawHistory", label: "Raw" },
  psa8: { avg: "psa8Avg", history: "psa8History", label: "PSA 8" },
  psa9: { avg: "psa9Avg", history: "psa9History", label: "PSA 9" },
  psa10: { avg: "psa10Avg", history: "psa10History", label: "PSA 10" },
};

const MANUAL_CURRENCY_KEY = "cardflip_ev_manual_comp_currency";

// Grade tiers to look up: graded cards only their own grade; raw cards Raw, PSA 9 and PSA 10.
// Older raw cards get PSA 8 as well (see usesPsa8).
function compTiersFor(grade, withPsa8) {
  return grade
    ? [{ key: tierKeyForGrade(grade) || "own", grade }]
    : [{ key: "raw", grade: null }, ...(withPsa8 ? [{ key: "psa8", grade: "PSA 8" }] : []), { key: "psa9", grade: "PSA 9" }, { key: "psa10", grade: "PSA 10" }];
}

// Comp values found for a card, written into its market-value columns plus price history.
// `values`: { raw?: aud, psa9?: aud, psa10?: aud }. `source`: a PRICE_SOURCES key, or one per slot
// ({ raw: "you", psa9: "pasted" }). `date`: when the price is from (default today).
// `evidence`: the sales behind each value, { raw: { count, low, high } }, for the confidence score.
function cardWithCompValues(card, values, details, source, date, evidence) {
  const today = date || new Date().toISOString().slice(0, 10);
  const slots = Object.keys(values).filter((k) => TIER_FIELDS[k] && values[k] != null);
  const patch = { compsUpdatedAt: today };
  for (const slot of slots) {
    patch.priceInfo = stampPriceInfo({ priceInfo: patch.priceInfo || card.priceInfo }, [slot], typeof source === "string" ? source : source[slot], today);
    if (evidence && evidence[slot]) patch.priceInfo[slot].sales = evidence[slot];
  }
  if (details) patch.compSearch = details;
  // Graded cards: remember which grade these comps are for, so old values for another grade
  // (e.g. PSA 9 prices on what came back a BGS 9.5) can be flagged.
  const ownSlot = card.grade ? tierKeyForGrade(card.grade) : null;
  if (ownSlot && values[ownSlot] != null) patch.compsGrade = card.grade;
  for (const [key, value] of Object.entries(values)) {
    const f = TIER_FIELDS[key];
    if (!f || value == null) continue;
    patch[f.avg] = value;
    // A value set before history was kept (e.g. typed in when the card was added) becomes the
    // first point, so the first comps update can show how far the price moved.
    let history = card[f.history] || [];
    if (!history.length && card[f.avg] != null && card[f.avg] !== value) {
      history = [{ date: card.compsUpdatedAt || card.datePurchased || today, value: card[f.avg] }];
    }
    patch[f.history] = appendHistoryIfChanged(history, value, today, patch.priceInfo && patch.priceInfo[key] ? patch.priceInfo[key].source : undefined);
  }
  return { ...card, ...patch, id: card.id };
}

// Days since a card's comps were last updated (null if never).
function compsAgeDays(card) {
  if (!card.compsUpdatedAt) return null;
  return Math.max(0, Math.round((Date.now() - new Date(card.compsUpdatedAt).getTime()) / 86400000));
}
const STALE_COMPS_DAYS = 30;

// Update a card's prices from sold listings: paste a sold-results page (Gemini reads it and only
// sales of this exact card count), or type in up to 3 sold prices. Shared by My Cards, Pokémon, the
// Buy Evaluator and Grade Check — `onApply({ values, details, sources })` decides where the
// chosen values go; `sources` says how each one was found.
// `card` needs player, card ("Card / set" text), cardNum, sport and optionally compSearch.
function CompFinder({ card, grade, onApply, title = "🔄 Update Comps", applyNoun = "value", defaultOpen = false, updatedAt, headerExtra }) {
  const [open, setOpen] = useState(defaultOpen);
  const [details, setDetails] = useState(() => compSearchDefaults(card));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null);
  const [applied, setApplied] = useState(false);
  // Per tier: { use, ticked: [bool per sale], manual: ["", "", ""] }. High-confidence tiers start
  // ticked; the rest can be ticked after checking the listings, or given values typed in by hand.
  const [choices, setChoices] = useState({});

  // Fresh search fields whenever a different card is shown.
  const identity = [card.id, card.player, card.card, card.cardNum].join("|");
  useEffect(() => {
    setDetails(compSearchDefaults(card));
    setChoices({});
    setFound(null);
    setApplied(false);
    setPasteText("");
    setPasteInfo(null);
    setSource(null);
  }, [identity]);

  const withPsa8 = !grade && usesPsa8(card);
  const tiers = compTiersFor(grade, withPsa8);
  const [source, setSource] = useState(null); // "pasted" | "manual"
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteInfo, setPasteInfo] = useState(null);
  // Currency the hand-typed prices are in. CardHedger and US eBay / 130 Point show US$.
  const [manualCurrency, setManualCurrency] = useState(() => {
    try {
      return localStorage.getItem(MANUAL_CURRENCY_KEY) === "USD" ? "USD" : "AUD";
    } catch (e) {
      return "AUD";
    }
  });

  function changeManualCurrency(value) {
    setManualCurrency(value);
    setApplied(false);
    try {
      localStorage.setItem(MANUAL_CURRENCY_KEY, value);
    } catch (e) {}
  }

  // Shows the price boxes for each grade without searching anything — for typing in prices
  // you've looked up yourself.
  function enterByHand() {
    setError(null);
    setApplied(false);
    setPasteInfo(null);
    setSource("manual");
    showResults(tiers.map((t) => ({ key: t.key, grade: t.grade, sales: [], highConfidence: false, reasons: [], note: null, manualOnly: true })));
  }

  function showResults(results) {
    setFound(results);
    setChoices(Object.fromEntries(results.map((r) => [r.key, { use: r.highConfidence, ticked: r.sales.map(() => true), manual: ["", "", ""] }])));
  }

  // Sales copied from an eBay sold search (or 130 Point / CardHedger) — read by Gemini, then
  // matched so only sales of this exact card count.
  async function readPasted() {
    if (!pasteText.trim()) return;
    setLoading(true);
    setError(null);
    setFound(null);
    setApplied(false);
    setPasteInfo(null);
    try {
      const { sales, skipped } = await readSoldListingsFromText(pasteText);
      if (!sales.length) throw new Error("Couldn't find any sold listings in that text. On the sold results page press Ctrl+A, then Ctrl+C, and paste the lot here.");
      showResults(compsFromPastedSales({ ...details, sport: card.sport }, tiers, sales));
      setSource("pasted");
      setPasteInfo({ count: sales.length, skipped });
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  // The value a tier would apply: typed-in sales win (averaged over however many are filled in,
  // converted from US$ when that's what you typed), otherwise the average of ticked sales.
  function tierValue(r) {
    const c = choices[r.key] || {};
    const manual = (c.manual || []).map(Number).filter((n) => n > 0);
    if (manual.length) {
      const avg = Math.round((manual.reduce((s, n) => s + n, 0) / manual.length) * 100) / 100;
      return { aud: manualCurrency === "USD" ? convertUsdToAud(avg) : avg, usd: manualCurrency === "USD" ? avg : null, manual: true, count: manual.length, prices: manual.map((n) => (manualCurrency === "USD" ? convertUsdToAud(n) : n)) };
    }
    const picked = r.sales.filter((_, i) => (c.ticked || [])[i]);
    if (!picked.length) return null;
    const usd = picked.reduce((s, x) => s + x.priceUsd, 0) / picked.length;
    return { aud: convertUsdToAud(Math.round(usd * 100) / 100), manual: false, count: picked.length, prices: picked.map((x) => convertUsdToAud(x.priceUsd)) };
  }

  function updateChoice(key, patch) {
    setApplied(false);
    setChoices((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), ...patch } }));
  }

  const applicable = (found || []).filter((r) => TIER_FIELDS[r.key] && (choices[r.key] || {}).use && tierValue(r));

  function apply() {
    const values = Object.fromEntries(applicable.map((r) => [r.key, tierValue(r).aud]));
    const sources = Object.fromEntries(applicable.map((r) => [r.key, tierValue(r).manual ? "you" : "pasted"]));
    const evidence = Object.fromEntries(applicable.map((r) => {
      const { prices } = tierValue(r);
      return [r.key, { count: prices.length, low: Math.min(...prices), high: Math.max(...prices) }];
    }));
    onApply({ values, details, sources, evidence });
    setApplied(true);
  }

  return (
    <div style={{ border: "1px solid #2C303B", borderRadius: 8, padding: "10px 12px", marginBottom: 16, background: "#14161C" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 12px", borderColor: "#2FA89A66", color: "#2FA89A" }} onClick={() => setOpen((v) => !v)}>
          {title} {open ? "▲" : "▼"}
        </button>
        {headerExtra}
        {updatedAt && <span style={{ fontSize: 11, color: "#6B7180", marginLeft: "auto" }}>Last updated {updatedAt}</span>}
      </div>

      {open && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, marginBottom: 8 }}>
            {[
              ["player_name", "Player / name"],
              ["year", "Year"],
              ["set_name", "Set (e.g. Prizm)"],
              ["parallel_or_variant", "Parallel (Base if none)"],
              ["card_number", "Card #"],
            ].map(([field, label]) => (
              <div key={field}>
                <label style={{ fontSize: 10.5 }}>{label}</label>
                <input
                  value={details[field] ?? ""}
                  onChange={(e) => setDetails({ ...details, [field]: e.target.value })}
                  onKeyDown={(e) => {
                    // Inside the Buy Evaluator's form, Enter would otherwise submit the whole form.
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  style={{ padding: "5px 8px", fontSize: 12.5 }}
                />
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: "#6B7180", marginBottom: 8, lineHeight: 1.5 }}>
            Uses the last {COMPS_PER_TIER} sales for {grade ? grade : withPsa8 ? "Raw, PSA 8, PSA 9 and PSA 10" : "Raw, PSA 9 and PSA 10"}. Paste a sold-listings page and confident matches are ticked for you (that needs the card #, from the back of the card), or type in sold prices yourself.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 12px" }} onClick={() => setShowPaste((v) => !v)}>
              📋 Paste sold listings {showPaste ? "▲" : "▼"}
            </button>
            <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 12px" }} onClick={enterByHand} disabled={loading}>
              ✍️ Enter prices by hand
            </button>
          </div>
          {showPaste && (
            <div style={{ marginTop: 8, border: "1px solid #2C303B", borderRadius: 6, padding: "8px 10px" }}>
              <div style={{ fontSize: 11, color: "#8B90A0", marginBottom: 6, lineHeight: 1.5 }}>
                Open the{" "}
                <a href={ebaySoldUrl(tierSearchText(details, grade))} target="_blank" rel="noreferrer" style={{ color: "#2FA89A" }}>
                  eBay sold search ↗
                </a>{" "}
                (or 130 Point / CardHedger / the card's recent sales in Market Movers), press <b>Ctrl+A</b> then <b>Ctrl+C</b>, and paste the whole page here. Gemini reads the sales and the same matching rules pick out this exact card.
              </div>
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={4}
                placeholder="Paste the copied sold-results page…"
                style={{ background: "#0F1015", border: "1px solid #333844", color: "#EDEAE1", borderRadius: 6, padding: "8px 10px", fontSize: 12.5, fontFamily: "'Inter', sans-serif", width: "100%", resize: "vertical", marginBottom: 6 }}
              />
              <button type="button" className="btnPrimary" style={{ fontSize: 12.5, padding: "6px 12px" }} onClick={readPasted} disabled={loading || !pasteText.trim()}>
                {loading ? "Reading sales…" : "Read sales"}
              </button>
            </div>
          )}
          {/pok[eé]mon/i.test(card.sport || "") && <PokemonPricesPanel details={details} onApply={onApply} grade={grade} />}
          {error && <div style={{ fontSize: 12, color: "#B4472E", marginTop: 8 }}>{error}</div>}
          {found && source === "pasted" && pasteInfo && (
            <div style={{ fontSize: 11, color: "#8B90A0", marginTop: 8 }}>
              Read {pasteInfo.count} sold listing{pasteInfo.count === 1 ? "" : "s"} from your paste (prices in A$ converted at the live rate for matching){pasteInfo.skipped ? ` · ${pasteInfo.skipped} skipped (other currency)` : ""}.
            </div>
          )}
          {found && (
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              {found.map((r) => {
                const c = choices[r.key] || {};
                const value = tierValue(r);
                const canApply = Boolean(TIER_FIELDS[r.key]);
                return (
                  <div key={r.key + (r.grade || "")} style={{ border: `1px solid ${c.use && value ? "#4E8B6B55" : "#2C303B"}`, borderRadius: 6, padding: "8px 10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <label style={{ fontWeight: 600, fontSize: 12.5, color: "#EDEAE1", display: "flex", alignItems: "center", gap: 6, margin: 0, cursor: canApply ? "pointer" : "default" }}>
                        {canApply && <input type="checkbox" checked={Boolean(c.use)} onChange={(e) => updateChoice(r.key, { use: e.target.checked })} style={{ width: "auto", margin: 0 }} />}
                        {r.grade || "Raw"}
                      </label>
                      <span style={{ fontWeight: 700, color: "#C9A227" }}>{value ? fmtMoney(value.aud) : "—"}</span>
                    </div>
                    <div style={{ fontSize: 11, color: r.highConfidence ? "#4E8B6B" : "#C9A227", margin: "2px 0 4px" }}>
                      {r.manualOnly
                        ? "✍️ Your prices"
                        : r.highConfidence
                        ? `✓ High confidence`
                        : `⚠️ Low confidence — ${r.reasons.join(", ")}. Check the listings before using it.`}
                      {value && (value.manual ? ` · avg of your ${value.count} sale${value.count === 1 ? "" : "s"}` : ` · avg of ${value.count} ticked sale${value.count === 1 ? "" : "s"}`)}
                      {!canApply && " · this grade has no market-value column"}
                    </div>
                    {r.sales.map((s, i) => (
                      <div key={i} style={{ fontSize: 11, color: "#8B90A0", lineHeight: 1.6, display: "flex", gap: 6, alignItems: "baseline" }}>
                        <input
                          type="checkbox"
                          checked={Boolean((c.ticked || [])[i])}
                          onChange={(e) => {
                            const ticked = [...(c.ticked || r.sales.map(() => true))];
                            ticked[i] = e.target.checked;
                            updateChoice(r.key, { ticked });
                          }}
                          title="Count this sale in the average"
                          style={{ width: "auto", margin: 0, flexShrink: 0 }}
                        />
                        <span>
                          {new Date(s.date).toLocaleDateString()} · A${convertUsdToAud(s.priceUsd).toFixed(2)}
                          {s.title && <span style={{ color: "#6B7180" }}> · {s.title.length > 70 ? s.title.slice(0, 70) + "…" : s.title}</span>}
                          {s.url && (
                            <a href={s.url} target="_blank" rel="noreferrer" style={{ color: "#2FA89A", marginLeft: 6 }}>
                              listing
                            </a>
                          )}
                          {s.title && (
                            <a href={ebaySoldUrl(s.title)} target="_blank" rel="noreferrer" title="eBay sold search for this title (shows the sold price)" style={{ color: "#2FA89A", marginLeft: 6 }}>
                              eBay sold
                            </a>
                          )}
                        </span>
                      </div>
                    ))}
                    {r.note && <div style={{ fontSize: 11, color: "#6B7180" }}>{r.note}</div>}
                    {(!r.highConfidence || r.manualOnly) && <TierSearchLinks details={details} grade={r.grade} />}
                    {canApply && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: 11, color: "#8B90A0", flexWrap: "wrap" }}>
                        <span>{r.manualOnly ? "Last 3 sold prices" : "Or enter the last 3 sold prices yourself"} in</span>
                        <select
                          value={manualCurrency}
                          onChange={(e) => changeManualCurrency(e.target.value)}
                          title="CardHedger and US eBay / 130 Point show US$ — pick US$ and it's converted at the live rate"
                          style={{ width: "auto", padding: "3px 6px", fontSize: 11.5 }}
                        >
                          <option value="AUD">A$</option>
                          <option value="USD">US$</option>
                        </select>
                        {[0, 1, 2].map((i) => (
                          <input
                            key={i}
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder={i === 0 ? "Latest" : i === 1 ? "2nd" : "3rd"}
                            value={(c.manual || [])[i] || ""}
                            onChange={(e) => {
                              const manual = [...(c.manual || ["", "", ""])];
                              manual[i] = e.target.value;
                              updateChoice(r.key, { manual, use: manual.some((v) => Number(v) > 0) ? true : c.use });
                            }}
                            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                            style={{ width: 80, padding: "4px 7px", fontSize: 12 }}
                          />
                        ))}
                        {value && value.manual && value.usd != null && (
                          <span style={{ color: "#C9A227" }}>
                            avg US${value.usd.toFixed(2)} = {fmtMoney(value.aud)} at {currentUsdToAudRate().toFixed(4)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <button type="button" className="btnPrimary" style={{ fontSize: 12.5, padding: "7px 14px" }} onClick={apply} disabled={applicable.length === 0 || applied}>
                  {applied ? "Applied ✓" : `Apply ${applicable.length} ${applyNoun}${applicable.length === 1 ? "" : "s"}`}
                </button>
                {applicable.length === 0 && <span style={{ fontSize: 11, color: "#6B7180" }}>Tick a grade to use its sales, or type in prices from eBay sold.</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// PokemonPriceTracker prices for a Pokémon card inside CompFinder: TCGplayer market (raw) and
// recent eBay PSA 9 / PSA 10 prices. Tick what to use and apply.
function PokemonPricesPanel({ details, onApply, grade = null }) {
  // PokemonPriceTracker only tracks PSA grades. A slabbed card can only take the price for its
  // own grade, and only if that grade is PSA — PSA 9 prices are not BGS 9.5 prices.
  const ownSlot = grade ? tierKeyForGrade(grade) : null;
  const psaSlab = Boolean(grade && /^psa\b/i.test(grade));
  const canUse = (key) => !grade || (psaSlab && key === ownSlot);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [use, setUse] = useState({});
  const [applied, setApplied] = useState(false);

  async function load(pptId) {
    setLoading(true);
    setError(null);
    setApplied(false);
    try {
      const r = await fetchPokemonPrices({ ...details, pptId: pptId || details.pptId });
      setResult(r);
      // Low-confidence graded prices (few recent sales) start unticked.
      if (r.matched) setUse({ raw: canUse("raw") && r.rawAud != null, psa9: canUse("psa9") && Boolean(r.psa9 && r.psa9.confidence !== "low"), psa10: canUse("psa10") && Boolean(r.psa10 && r.psa10.confidence !== "low") });
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  function apply() {
    const values = {};
    if (use.raw && result.rawAud != null) values.raw = result.rawAud;
    if (use.psa9 && result.psa9) values.psa9 = result.psa9.aud;
    if (use.psa10 && result.psa10) values.psa10 = result.psa10.aud;
    onApply({ values, details: { ...details, pptId: result.id }, sources: Object.fromEntries(Object.keys(values).map((k) => [k, "ppt"])) });
    setApplied(true);
  }

  const gradeText = (g) => {
    if (!g) return null;
    const trendIcon = g.trend === "up" ? " ↗" : g.trend === "down" ? " ↘" : "";
    const basis = g.recent ? `last 7 days${g.confidence ? `, ${g.confidence} confidence` : ""}` : "all-time average — no recent sales";
    return `${fmtMoney(g.aud)}${trendIcon} · ${basis}${g.count ? ` · ${g.count.toLocaleString()} sales tracked` : ""}`;
  };
  const rows = result && result.matched
    ? [
        ["raw", "Raw (TCGplayer market)", result.rawAud != null ? fmtMoney(result.rawAud) : null],
        ["psa9", "PSA 9 (eBay)", gradeText(result.psa9)],
        ["psa10", "PSA 10 (eBay)", gradeText(result.psa10)],
      ]
    : [];
  const anyTicked = rows.some(([k, , v]) => v && canUse(k) && use[k]);

  return (
    <div style={{ marginTop: 10, border: "1px solid #8B6FD655", borderRadius: 6, padding: "8px 10px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 12px", borderColor: "#8B6FD666", color: "#8B6FD6" }} onClick={() => load()} disabled={loading || !details.player_name}>
          {loading ? "Loading Pokémon prices…" : "🧬 Get Pokémon prices (PokemonPriceTracker)"}
        </button>
        <span style={{ fontSize: 11, color: "#6B7180" }}>
          {result && result.creditsLeft != null ? `${result.creditsLeft} PokemonPriceTracker credits left today` : "Uses ~2–12 of 100 free daily credits"}
        </span>
      </div>
      {error && <div style={{ fontSize: 12, color: "#B4472E", marginTop: 6 }}>{error}</div>}
      {result && !result.matched && (
        <div style={{ fontSize: 11.5, color: "#C9A227", marginTop: 6, lineHeight: 1.6 }}>
          {result.reason}
          {result.candidates.length > 0 && (
            <div style={{ color: "#8B90A0" }}>
              Pick the right one:
              {result.candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => load(c.id)}
                  style={{ background: "transparent", border: "1px solid #333844", borderRadius: 999, color: "#EDEAE1", fontSize: 11, padding: "2px 8px", margin: "3px 4px 0 0", cursor: "pointer" }}
                >
                  {c.name} #{c.number} · {c.set}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {result && result.matched && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 11.5, color: "#A7ADBB", marginBottom: 4 }}>
            Matched: <b>{result.name}</b> #{result.number} · {result.set}
          </div>
          {grade && !psaSlab && (
            <div style={{ fontSize: 11.5, color: "#C9A227", marginBottom: 4, lineHeight: 1.5 }}>
              PokemonPriceTracker only tracks PSA grades, so these can't be used for your {grade} — shown for reference only. Paste {grade} sold listings or enter {grade} sales by hand.
            </div>
          )}
          {grade && psaSlab && (
            <div style={{ fontSize: 11, color: "#6B7180", marginBottom: 4 }}>Only the {grade} price can be applied to this slab.</div>
          )}
          {rows.map(([key, label, value]) => (
            <label key={key} style={{ display: "flex", alignItems: "center", gap: 6, margin: "2px 0", fontSize: 12, color: value ? "#EDEAE1" : "#5C6270", cursor: value ? "pointer" : "default" }}>
              <input type="checkbox" disabled={!value || !canUse(key)} checked={Boolean(value && canUse(key) && use[key])} onChange={(e) => setUse((u) => ({ ...u, [key]: e.target.checked }))} style={{ width: "auto", margin: 0 }} />
              <span style={{ minWidth: 150 }}>{label}</span>
              <span style={{ fontWeight: 600, color: value ? "#C9A227" : "#5C6270" }}>{value || "no data"}</span>
            </label>
          ))}
          <div style={{ fontSize: 10.5, color: "#6B7180", margin: "4px 0 6px" }}>
            Converted from US$ at the live rate. Raw is TCGplayer's market price for a near-mint copy; graded prices are PokemonPriceTracker's weighted price from the last 7 days of eBay sales (↗/↘ = trend).
          </div>
          <button type="button" className="btnPrimary" style={{ fontSize: 12.5, padding: "6px 12px" }} onClick={apply} disabled={!anyTicked || applied}>
            {applied ? "Applied ✓" : "Apply ticked prices"}
          </button>
        </div>
      )}
    </div>
  );
}

// How far a price trend moved from start to end (null if there are too few points).
function trendChangePct(points) {
  if (!points || points.length < 2) return null;
  // Average the first and last 3 weeks so one odd week doesn't swing it.
  const n = Math.min(3, Math.floor(points.length / 2));
  const avg = (arr) => arr.reduce((s, p) => s + p.value, 0) / arr.length;
  const start = avg(points.slice(0, n));
  const end = avg(points.slice(-n));
  return start > 0 ? (end - start) / start : null;
}

// The card's page in Market Movers (it has no public API, so you find the card there once and
// paste its link). Until then: copy a search for the card to paste into Market Movers.
function MarketMoversLink({ card, grade, onSave }) {
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(card.mmUrl || "");
  const [copied, setCopied] = useState(false);
  const style = { fontSize: 12, padding: "6px 12px", textDecoration: "none", display: "inline-flex", alignItems: "center", borderColor: "#8B6FD666", color: "#B9A3F0" };

  function copySearch() {
    const text = tierSearchText(compSearchDefaults(card), grade).replace(/ -\w+/g, "");
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  function save() {
    const clean = url.trim();
    if (clean && !/^https?:\/\//i.test(clean)) return;
    onSave(clean);
    setEditing(false);
  }

  if (card.mmUrl && !editing) {
    return (
      <span style={{ display: "inline-flex", gap: 4 }}>
        <a href={card.mmUrl} target="_blank" rel="noreferrer" className="btnSecondary" style={style}>📊 Market Movers ↗</a>
        <button type="button" className="btnSecondary" style={{ ...style, padding: "6px 8px" }} title="Change the Market Movers link" onClick={() => { setUrl(card.mmUrl); setEditing(true); }}>✎</button>
      </span>
    );
  }
  if (!editing) {
    return <button type="button" className="btnSecondary" style={style} onClick={() => setEditing(true)}>📊 Link Market Movers</button>;
  }
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", alignItems: "center", flexBasis: "100%" }}>
      <button type="button" className="btnSecondary" style={style} onClick={copySearch} title="Copy a search for this card, then paste it into Market Movers">{copied ? "Copied ✓" : "1. Copy search"}</button>
      <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} placeholder="2. Paste the card's Market Movers link" style={{ flex: 1, minWidth: 200, padding: "5px 8px", fontSize: 12.5 }} />
      <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "6px 12px" }} onClick={save} disabled={Boolean(url.trim()) && !/^https?:\/\//i.test(url.trim())}>Save</button>
      <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 10px" }} onClick={() => setEditing(false)}>Cancel</button>
    </span>
  );
}

function CompUpdater({ card, onUpdate }) {
  return (
    <CompFinder
      card={card}
      grade={card.grade || null}
      updatedAt={card.compsUpdatedAt}
      headerExtra={<MarketMoversLink key={card.id} card={card} grade={card.grade || null} onSave={(mmUrl) => onUpdate({ ...card, mmUrl })} />}
      onApply={({ values, details, sources, evidence }) => onUpdate(cardWithCompValues(card, values, details, sources, null, evidence))}
    />
  );
}

// ===== Listing helper =====
// eBay title (built from the card's details, max 80 characters), item specifics, an AI-written
// description, and the price to list at — for any card you're about to sell.

const EBAY_TITLE_MAX = 80;
const LISTING_TITLE_STYLE_KEY = "cardflip_ev_listing_title_style";

// The card's details as listing parts. Uses the saved comp search (most exact) or splits the
// card text the same way Update Comps does.
function listingParts(card) {
  const d = compSearchDefaults(card);
  const isPokemon = /pok[eé]mon/i.test(card.sport || "");
  const parallel = /^base$/i.test(String(d.parallel_or_variant || "").trim()) ? "" : String(d.parallel_or_variant || "").replace(/\s*\/\s*\d+\s*$/, "");
  const number = String(d.card_number || card.cardNum || "").replace(/^#/, "").trim();
  const printRun = card.numbered && card.outOf ? `/${card.outOf}` : (String(d.parallel_or_variant || "").match(/\/\s*\d+/) || [""])[0].replace(/\s/g, "");
  const grade = card.status === "Graded" || card.grade ? card.grade || "" : "";
  return { d, isPokemon, parallel, number, printRun, grade, setName: String(d.set_name || "").trim(), year: String(d.year || "").trim() };
}

// The emoji a "pop" title starts with: 🔥 rookies, 💎 gem mint / numbered, ⭐ everything else.
function titleEmoji(card) {
  const g = String(card.grade || "").toLowerCase();
  if (card.rookie) return "🔥";
  if (PSA10_GRADES.includes(g) || (card.numbered && card.outOf)) return "💎";
  return "⭐";
}

// The grade, card # and print run always make it in — buyers search on those. If the title is
// too long, sport words are dropped from the set name first, then the parallel name is shortened.
// Extras (RC, sport, Raw) are added only while they fit in eBay's 80 characters.
// style "pop" (your usual style): leading emoji and the player's name in capitals.
function buildEbayTitle(card, style = "pop") {
  if (style === "pop") {
    const emoji = titleEmoji(card);
    const inner = buildEbayTitle({ ...card, player: String(card.player || "").toUpperCase() }, "plain");
    // The emoji counts towards eBay's 80 characters, so make room for it.
    const room = EBAY_TITLE_MAX - emoji.length - 1;
    const fitted = inner.length > room ? inner.slice(0, room).replace(/\s+\S*$/, "") : inner;
    return `${emoji} ${fitted}`;
  }
  const p = listingParts(card);
  const join = (parts) => parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const number = p.number ? (p.isPokemon ? p.number : `#${p.number}`) : "";
  let setName = p.setName;
  let parallelWords = p.parallel.split(" ").filter(Boolean);
  const build = () => join([p.year, setName, card.player, parallelWords.join(" "), number, p.printRun, p.grade]);
  let title = build();
  if (title.length > EBAY_TITLE_MAX) {
    setName = setName.replace(/\b(basketball|football|baseball|soccer|hockey|trading cards?)\b/gi, " ").replace(/\s+/g, " ").trim();
    title = build();
  }
  while (title.length > EBAY_TITLE_MAX && parallelWords.length > 1) {
    parallelWords = parallelWords.slice(0, -1);
    title = build();
  }
  if (title.length > EBAY_TITLE_MAX) title = title.slice(0, EBAY_TITLE_MAX).replace(/\s+\S*$/, "");
  const extras = [card.rookie ? "RC Rookie" : "", p.isPokemon ? "Pokemon" : card.sport && card.sport !== "Other" ? card.sport : "", !p.grade && !p.isPokemon ? "Raw" : ""];
  for (const extra of extras.filter(Boolean)) {
    if (`${title} ${extra}`.length <= EBAY_TITLE_MAX) title = `${title} ${extra}`;
  }
  return title;
}

function buildItemSpecifics(card) {
  const p = listingParts(card);
  const graded = Boolean(p.grade);
  const [grader, gradeValue] = graded ? p.grade.split(/\s+/) : [];
  const rows = p.isPokemon
    ? [["Game", "Pokémon TCG"], ["Card Name", card.player], ["Set", p.setName], ["Card Number", p.number], ["Year Manufactured", p.year]]
    : [["Sport", card.sport], ["Player/Athlete", card.player], ["Set", [p.year, p.setName].filter(Boolean).join(" ")], ["Season", p.year], ["Card Number", p.number], ["Parallel/Variety", p.parallel || "Base"]];
  rows.push(["Print Run", p.printRun.replace("/", "")], ["Features", card.rookie ? "Rookie" : ""], ["Graded", graded ? "Yes" : "No"], ["Professional Grader", grader || ""], ["Grade", gradeValue || ""]);
  return rows.filter(([, v]) => v);
}

// The price to list at and the lowest to accept, from the card's own grade and comps.
function listingPrices(card, computed) {
  const listing = recommendedListing(computed);
  if (listing) return { listPrice: listing.listPrice, floor: listing.floor, label: listing.label, autoAccept: listing.autoAccept, autoDecline: listing.autoDecline };
  const g = String(card.grade || "").toLowerCase();
  const graded = card.status === "Graded" || Boolean(card.grade);
  // Slabs only price from comps for their own grade (an SGC 10 never lists off PSA 10 prices).
  const value = graded ? (g ? ownGradeValue(card) : null) : card.rawAvg;
  if (value == null) return null;
  const floor = graded ? (valueSlotForGrade(g) === "psa10" ? computed.psa10BE : computed.psa9BE) : computed.rawBE;
  return { listPrice: value * (graded ? GRADED_LIST_MARKUP : RAW_LIST_MARKUP), floor, label: graded ? card.grade : "Raw", ...bestOfferSettings(value, floor) };
}

// The top of the description, in the seller's own style (see their Bulls lot listing). The
// shipping and closing sections are added by the app word for word, so they never vary.
const LISTING_DESCRIPTION_PROMPT = `Write the top part of an eBay listing description for ONE trading card, in exactly this style (plain text, no markdown, emojis as shown):

🔥 [SHORT HEADLINE IN CAPITALS, e.g. "BROCK PURDY 2022 PRIZM ROOKIE CARD #353 PSA 10"] 🔥

Up for sale is [one or two enthusiastic but honest sentences about the card — player, set, why collectors want it (rookie, parallel, numbered, graded)].

📦 CARD DETAILS:
• Player: ...
• Set: ...
• Card #: ...
• Parallel / Variation: ... (say "Base" if none)
• Rookie Card (RC) — only if it is one
• Serial numbered /N — only if it is
• Grade: [grader + grade] — or "Condition: Raw — see photos for condition" for raw cards

Rules: never claim a raw card is mint, gem or gradeable; if condition notes are given, add one bullet "• Condition notes: ..." summarising them honestly. Do NOT write any shipping, payment or closing text — that is added separately. Output only the text.
Card details:`;

const LISTING_SHIPPING_TEXT = {
  raw: `📬 SHIPPING & HANDLING:
• The card is carefully sleeved and toploadered, then securely packed between sturdy cardboard inside a padded bubble mailer to prevent any damage during transit.
• Dispatch Time: Orders are processed and handed off for shipping within 3 business days of cleared payment.
• Tracked shipping via standard courier/postal service. Tracking number provided upon dispatch!`,
  graded: `📬 SHIPPING & HANDLING:
• The slab is sleeved and bubble-wrapped, then securely packed between sturdy cardboard inside a padded bubble mailer to prevent any damage during transit.
• Dispatch Time: Orders are processed and handed off for shipping within 3 business days of cleared payment.
• Tracked shipping via standard courier/postal service. Tracking number provided upon dispatch!`,
};

function listingClosingText(card) {
  const isPokemon = /pok[eé]mon/i.test(card.sport || "");
  const kind = isPokemon ? "Pokémon singles and graded cards" : `${card.sport && card.sport !== "Other" ? `${card.sport} ` : ""}singles, team lots, and rookie cards`;
  return `Check out my other listings for more ${kind}. Feel free to send a reasonable offer!`;
}

// Says plainly that the prices shown are US dollars, and the rate used to convert them.
function UsdPriceNote() {
  return (
    <div style={{ fontSize: 11.5, color: "#C9A227", border: "1px solid #C9A22755", background: "#C9A2270f", borderRadius: 6, padding: "6px 9px", marginBottom: 8, lineHeight: 1.5 }}>
      💵 This card is in the ShipMyCards vault, so prices are shown in <b>US dollars</b> — ShipMyCards and its consignors price in USD. Converted at today's rate, US$1 = A${currentUsdToAudRate().toFixed(4)}.
    </div>
  );
}

// eBay's Best Offer settings for a listing: auto-accept at market value, auto-decline under
// break-even. eBay needs both below the list price, so they're dropped when the price is too low.
function BestOfferSettings({ listPrice, autoAccept, autoDecline, usd = false }) {
  if (!(listPrice > 0) || autoDecline == null) return null;
  const money = usd ? fmtUsd : fmtMoney;
  const box = { border: "1px solid #2C303B", borderRadius: 8, padding: "8px 10px", marginTop: 10, background: "#14161C", fontSize: 11.5, color: "#8B90A0", lineHeight: 1.6 };
  if (autoDecline >= listPrice) {
    return <div style={{ ...box, color: "#C9A227" }}>⚠️ This price is at or under break-even ({money(autoDecline)}), so there's no room for offers — list it without taking offers.</div>;
  }
  const showAccept = autoAccept != null && autoAccept < listPrice && autoAccept > autoDecline;
  return (
    <div style={box}>
      <div style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 4 }}>{usd ? "Offer limits (US$)" : "eBay Best Offer settings"}</div>
      {showAccept && (
        <div>
          {usd ? "Accept" : "Auto-accept"} offers of <b style={{ color: "#4E8B6B" }}>{money(autoAccept)}</b> or more — market value, so it sells straight away.
        </div>
      )}
      <div>
        {usd ? "Decline" : "Auto-decline"} offers under <b style={{ color: "#B4472E" }}>{money(autoDecline)}</b> — your break-even after fees.
      </div>
      {showAccept && <div style={{ color: "#6B7180", marginTop: 2 }}>Anything in between, decide yourself.</div>}
    </div>
  );
}

function ListingHelper({ card, computed, onUpdate }) {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(null);
  const [titleStyle, setTitleStyle] = useState(() => {
    try {
      return localStorage.getItem(LISTING_TITLE_STYLE_KEY) || "pop";
    } catch (e) {
      return "pop";
    }
  });
  const [title, setTitle] = useState(() => buildEbayTitle(card, titleStyle));
  // Vault cards sell through ShipMyCards in US$, so the helper works in US$ for them.
  const usd = sellsInUsd(card);
  const audPrices = listingPrices(card, computed);
  const prices = usd ? listingInUsd(audPrices) : audPrices;
  const money = usd ? fmtUsd : fmtMoney;
  const [price, setPrice] = useState(prices ? prices.listPrice.toFixed(2) : "");

  function changeTitleStyle(style) {
    setTitleStyle(style);
    setTitle(buildEbayTitle(card, style));
    try {
      localStorage.setItem(LISTING_TITLE_STYLE_KEY, style);
    } catch (e) {}
  }

  useEffect(() => {
    setTitle(buildEbayTitle(card, titleStyle));
    setDescription("");
    setPrice(prices ? prices.listPrice.toFixed(2) : "");
  }, [card.id]);

  const specifics = buildItemSpecifics(card);

  async function copy(key, text) {
    const ok = await copyToClipboard(text);
    setCopied(ok ? key : null);
    setTimeout(() => setCopied(null), 1800);
  }

  async function writeDescription() {
    setWriting(true);
    setError(null);
    try {
      const a = card.gradeAnalysis;
      const condition = a ? `Condition notes from a photo check: centering ${a.centering}; corners ${a.corners}; edges ${a.edges}; surface ${a.surface}.` : "No condition notes.";
      const details = [`Title: ${title}`, ...specifics.map(([k, v]) => `${k}: ${v}`), condition].join("\n");
      const text = await callGeminiAi(`${LISTING_DESCRIPTION_PROMPT}\n${details}`);
      const top = String(text).replace(/```/g, "").trim();
      const graded = card.status === "Graded" || Boolean(card.grade);
      setDescription([top, LISTING_SHIPPING_TEXT[graded ? "graded" : "raw"], listingClosingText(card)].join("\n\n"));
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setWriting(false);
    }
  }

  function markListed() {
    // A new listing starts its own price-cut history for the Listing check-up on Home.
    // My Sales and the profit maths work in A$, so a US$ price is stored converted, with the US$ kept too.
    const entered = Number(price) || null;
    const listedPrice = entered && usd ? Math.round(entered * currentUsdToAudRate() * 100) / 100 : entered;
    onUpdate({ ...card, status: "Listed", listedPrice, listedPriceUsd: usd ? entered : null, listingTitle: title, dateListed: new Date().toISOString().slice(0, 10), listingActions: [], lastListingActionAt: null });
  }

  const copyBtn = (key, text) => (
    <button type="button" className="btnSecondary" style={{ fontSize: 11, padding: "3px 9px" }} onClick={() => copy(key, text)} disabled={!text}>
      {copied === key ? "Copied ✓" : "Copy"}
    </button>
  );

  return (
    <div style={{ border: "1px solid #2C303B", borderRadius: 8, padding: "10px 12px", marginBottom: 16, background: "#14161C" }}>
      <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 12px", borderColor: "#4E8B6B66", color: "#4E8B6B" }} onClick={() => setOpen((v) => !v)}>
        🏷️ Create eBay listing {open ? "▲" : "▼"}
      </button>
      {open && (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <label style={{ margin: 0 }}>Title ({title.length}/{EBAY_TITLE_MAX})</label>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {[["pop", "🔥 Pop"], ["plain", "Plain"]].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`filterBtn ${titleStyle === key ? "active" : ""}`}
                    style={{ fontSize: 11, padding: "3px 9px" }}
                    onClick={() => changeTitleStyle(key)}
                  >
                    {label}
                  </button>
                ))}
                {copyBtn("title", title)}
              </div>
            </div>
            <input value={title} maxLength={EBAY_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} style={{ fontSize: 13 }} />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <label style={{ margin: 0 }}>Item specifics</label>
              {copyBtn("specifics", specifics.map(([k, v]) => `${k}: ${v}`).join("\n"))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px", fontSize: 12 }}>
              {specifics.map(([k, v]) => (
                <React.Fragment key={k}>
                  <span style={{ color: "#6B7180" }}>{k}</span>
                  <span>{v}</span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4, gap: 8 }}>
              <label style={{ margin: 0 }}>Description</label>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btnSecondary" style={{ fontSize: 11, padding: "3px 9px" }} onClick={writeDescription} disabled={writing}>
                  {writing ? "Writing…" : description ? "Rewrite" : "✨ Write with AI"}
                </button>
                {copyBtn("description", description)}
              </div>
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={5}
              placeholder={card.gradeAnalysis ? "Uses your Grade Check condition notes." : "Tip: run a Grade Check on the card first and the description will include its condition notes."}
              style={{ background: "#0F1015", border: "1px solid #333844", color: "#EDEAE1", borderRadius: 6, padding: "8px 10px", fontSize: 12.5, fontFamily: "'Inter', sans-serif", width: "100%", resize: "vertical" }}
            />
            {error && <div style={{ fontSize: 11.5, color: "#B4472E" }}>{error}</div>}
          </div>

          {usd && <UsdPriceNote />}
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
            <Field label={`List price${usd ? " in US$" : ""}${prices ? ` (${prices.label})` : ""}`}>
              <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} style={{ width: 130 }} />
            </Field>
            <div style={{ fontSize: 11.5, color: "#8B90A0", lineHeight: 1.5, flex: 1, minWidth: 180 }}>
              {prices ? (
                <>
                  Suggested {money(prices.listPrice)}. Break-even after fees is <b style={{ color: "#B4472E" }}>{money(prices.floor)}</b>.
                  {usd && Number(price) > 0 && <> That's A{fmtMoney(Number(price) * currentUsdToAudRate())}.</>}
                  {Number(price) > 0 && Number(price) < prices.floor && <span style={{ color: "#B4472E" }}> ⚠️ That price is below break-even.</span>}
                </>
              ) : (
                "No market value yet — use 🔄 Update Comps first for a suggested price."
              )}
            </div>
          </div>

          {prices && Number(price) > 0 && <BestOfferSettings listPrice={Number(price)} autoAccept={prices.autoAccept} autoDecline={prices.autoDecline} usd={usd} />}

          {card.status !== "Listed" && (
            <div>
              <button type="button" className="btnPrimary" style={{ fontSize: 12.5, padding: "7px 14px" }} onClick={markListed} disabled={!(Number(price) > 0)}>
                Mark as listed at {Number(price) > 0 ? money(Number(price)) : "…"}
              </button>
              <div style={{ fontSize: 10.5, color: "#6B7180", marginTop: 4 }}>Moves the card to My Sales as Listed, with this title and price.</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ===== Monthly price check (then vs now) =====
// Once a month: open each card in Market Movers (set it to AUD), type today's value, and see how
// far it moved since last time. Each value goes into the card's price history, so Home's price
// moves and the Content tab's ideas pick it up.
const MM_CHECK_KEY = "cardflip_ev_mm_check_open";

function ownTierKey(c) {
  return c.grade ? tierKeyForGrade(c.grade) : "raw";
}
// The last two values in a card's history for the grade it's held in.
function thenVsNow(c) {
  const key = ownTierKey(c);
  if (!key) return null;
  const pts = comparableHistory(c[TIER_FIELDS[key].history]);
  if (pts.length < 2) return null;
  const then = pts[pts.length - 2];
  const now = pts[pts.length - 1];
  return { card: c, key, then, now, change: (now.value - then.value) / then.value };
}

function MonthlyPriceCheck({ cards, setCards }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(MM_CHECK_KEY) === "1";
    } catch (e) {
      return false;
    }
  });
  const [values, setValues] = useState({});
  const today = new Date().toISOString().slice(0, 10);

  const held = cards.filter((c) => (c.status === "Raw" || c.status === "Graded") && ownTierKey(c));
  const lastChecked = (c) => [c.compsUpdatedAt, c.compsCheckedAt].filter(Boolean).sort().pop();
  const due = held
    .filter((c) => {
      const d = lastChecked(c);
      const slot = ownPriceSlot(c);
      return !d || !slot || !priceTrusted(c, slot) || (Date.now() - new Date(d).getTime()) / 86400000 >= STALE_COMPS_DAYS;
    })
    .sort((a, b) => Boolean(b.mmUrl) - Boolean(a.mmUrl) || (Number(b[TIER_FIELDS[ownTierKey(b)].avg]) || 0) - (Number(a[TIER_FIELDS[ownTierKey(a)].avg]) || 0));
  // Cards checked in the last 35 days that have something to compare against.
  const recent = held
    .map(thenVsNow)
    .filter((m) => m && (Date.now() - new Date(m.now.date).getTime()) / 86400000 <= 35)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const totalThen = recent.reduce((s, m) => s + m.then.value * (Number(m.card.quantity) || 1), 0);
  const totalNow = recent.reduce((s, m) => s + m.now.value * (Number(m.card.quantity) || 1), 0);

  function toggle() {
    setOpen((v) => {
      try {
        localStorage.setItem(MM_CHECK_KEY, v ? "0" : "1");
      } catch (e) {}
      return !v;
    });
  }
  function save(c, value) {
    if (!(value > 0)) return;
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...cardWithCompValues(x, { [ownTierKey(x)]: value }, null, "you"), compsCheckedAt: today } : x)));
    setValues((v) => ({ ...v, [c.id]: "" }));
  }
  const pct = (n) => `${n >= 0 ? "+" : ""}${Math.round(n * 100)}%`;
  const label = (c) => [c.player, c.card].filter(Boolean).join(" · ");

  if (!held.length) return null;
  return (
    <div style={{ marginTop: 12, border: `1px solid ${due.length ? "#8B6FD655" : "#2C303B"}`, borderRadius: 10, padding: "12px 14px", background: "#191B22" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btnSecondary" style={{ fontSize: 12.5, padding: "7px 14px", borderColor: "#8B6FD666", color: "#B9A3F0" }} onClick={toggle}>
          📊 Monthly price check {open ? "▲" : "▼"}
        </button>
        <span style={{ fontSize: 12, color: due.length ? "#C9A227" : "#4E8B6B" }}>{due.length ? `${due.length} card${due.length === 1 ? "" : "s"} due` : "All checked this month ✓"}</span>
        {recent.length > 0 && (
          <span style={{ fontSize: 12, color: "#8B90A0", marginLeft: "auto" }}>
            This month: {fmtMoney(totalThen)} → <b style={{ color: totalNow >= totalThen ? "#4E8B6B" : "#B4472E" }}>{fmtMoney(totalNow)}</b> ({pct(totalThen ? (totalNow - totalThen) / totalThen : 0)}) across {recent.length} card{recent.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {open && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 11.5, color: "#6B7180", marginBottom: 8, lineHeight: 1.6 }}>
            These cards have no price from your last Hobby Card Index import. Look up what each one sold for, type it in A$ for the grade you hold, and press Enter. Same price as before? Type it anyway — it marks the card checked.
          </div>
          {due.map((c) => {
            const key = ownTierKey(c);
            const was = Number(c[TIER_FIELDS[key].avg]) || null;
            const v = values[c.id] ?? "";
            const n = Number(v);
            return (
              <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "7px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                <span style={{ flex: 1, minWidth: 180 }}>
                  <b>{label(c)}</b> <span style={{ color: "#6B7180" }}>· {c.grade || "Raw"} · was {was ? fmtMoney(was) : "—"}{lastChecked(c) ? ` on ${lastChecked(c)}` : ""}</span>
                </span>
                <MarketMoversLink key={c.id} card={c} grade={c.grade || null} onSave={(mmUrl) => setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, mmUrl } : x)))} />
                <input type="number" min="0" step="0.01" placeholder="Now A$" value={v} onChange={(e) => setValues({ ...values, [c.id]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && save(c, n)} style={{ width: 90, padding: "5px 8px", fontSize: 12.5 }} />
                {n > 0 && was ? <span style={{ fontSize: 11.5, color: n >= was ? "#4E8B6B" : "#B4472E", minWidth: 40 }}>{pct((n - was) / was)}</span> : null}
                <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "5px 12px" }} disabled={!(n > 0)} onClick={() => save(c, n)}>Save</button>
              </div>
            );
          })}

          {recent.length > 0 && (
            <>
              <div className="oswald" style={{ fontSize: 13.5, fontWeight: 600, margin: "14px 0 4px" }}>Then vs now</div>
              {recent.slice(0, 10).map((m) => (
                <div key={m.card.id} style={{ display: "flex", gap: 8, fontSize: 12.5, padding: "4px 0", borderTop: "1px solid #24272F", flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 180 }}>{label(m.card)} <span style={{ color: "#6B7180" }}>· {m.card.grade || "Raw"}</span></span>
                  <span className="mono" style={{ color: "#8B90A0" }}>{fmtMoney(m.then.value)} ({m.then.date}) → {fmtMoney(m.now.value)}</span>
                  <span style={{ fontWeight: 600, color: m.change >= 0 ? "#4E8B6B" : "#B4472E", minWidth: 44, textAlign: "right" }}>{pct(m.change)}</span>
                </div>
              ))}
              <div style={{ fontSize: 11, color: "#6B7180", marginTop: 6 }}>Big moves show up as video ideas in Content Creation.</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ===== Your own hold =====
// For cards you want to keep regardless of the maths (a player you believe in): the decision shows
// "📌 Holding" until a review date, with what My Cards would otherwise say alongside.
function addMonthsIso(months) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function HoldControl({ card, computed, onUpdate }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(card.holdNote || "");
  const [until, setUntil] = useState(card.holdUntil || addMonthsIso(3));
  const model = sellDecisionLabel({ ...card, manualHold: false }, computed.modelDecision);
  const box = (color) => ({ border: `1px solid ${color}55`, background: `${color}0f`, borderRadius: 8, padding: "8px 12px", marginBottom: 12, fontSize: 12.5, lineHeight: 1.5 });
  const btn = { fontSize: 11.5, padding: "3px 10px" };

  if (computed.manualHold) {
    return (
      <div style={box("#5C7A99")}>
        <b style={{ color: "#9DB4CC" }}>📌 You're holding this</b>
        {card.holdNote ? ` — "${card.holdNote}"` : ""}. Review on <b>{card.holdUntil || "no date set"}</b>.
        <div style={{ color: "#8B90A0", fontSize: 11.5, marginTop: 2 }}>The maths alone would say: {model}. Prices and comps still update while you hold.</div>
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <button type="button" className="btnSecondary" style={btn} onClick={() => onUpdate({ ...card, holdUntil: addMonthsIso(3) })}>Hold 3 more months</button>
          <button type="button" className="btnSecondary" style={btn} onClick={() => onUpdate({ ...card, holdManual: false })}>Stop holding</button>
        </div>
      </div>
    );
  }
  if (computed.holdReviewDue) {
    return (
      <div style={box("#C9A227")}>
        <b style={{ color: "#C9A227" }}>📌 Time to review your hold</b> ({card.holdUntil}){card.holdNote ? ` — "${card.holdNote}"` : ""}. My Cards now says: <b>{model}</b>.
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <button type="button" className="btnSecondary" style={btn} onClick={() => onUpdate({ ...card, holdUntil: addMonthsIso(3) })}>Keep holding 3 months</button>
          <button type="button" className="btnSecondary" style={btn} onClick={() => onUpdate({ ...card, holdManual: false })}>Stop holding</button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 12 }}>
      {!open ? (
        <button type="button" className="btnSecondary" style={btn} onClick={() => setOpen(true)} title="Keep this card no matter what the maths says">
          📌 Hold this card
        </button>
      ) : (
        <div style={box("#5C7A99")}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>📌 Hold this card</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <Field label="Why (optional)">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Believe in him long term" style={{ minWidth: 220 }} />
            </Field>
            <Field label="Review on">
              <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
            </Field>
            <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "6px 12px", marginBottom: 2 }} onClick={() => onUpdate({ ...card, holdManual: true, holdNote: note.trim(), holdUntil: until })}>Hold it</button>
            <button type="button" className="btnSecondary" style={{ ...btn, marginBottom: 2 }} onClick={() => setOpen(false)}>Cancel</button>
          </div>
          <div style={{ fontSize: 11, color: "#8B90A0", marginTop: 6 }}>
            The card shows "📌 Holding" instead of "{model}" until the review date, then it asks whether to keep holding. A good review point is just before the sport's next sell window.
          </div>
        </div>
      )}
    </div>
  );
}

// ===== Best way to grade (from Australia) =====
// Every company/tier that covers this card's value, ranked by expected profit over selling raw,
// with the verdict up top — including "not worth grading" when nothing clears the bar.
const GRADING_WORTH_MIN = 10;
function GradingChoicesPanel({ card, computed, onUpdate }) {
  const [showAll, setShowAll] = useState(false);
  const isPkmn = card.sport === "Pokémon" || computed.sport === "Pokémon";
  const res = bestGradingChoices({ ...card, sport: isPkmn ? "Pokémon" : card.sport }, computed);
  if (!res) return null;
  const { options, sellRaw } = res;
  const best = options[0];
  const worth = best && best.gain >= GRADE_MIN_GAIN * best.total;
  const label = (o) => `${o.company} · ${o.grader} ${o.tier}`;
  const shown = showAll ? options : options.slice(0, 4);
  const box = { border: `1px solid ${worth ? "#8B6FD655" : "#2C303B"}`, borderRadius: 8, padding: "10px 12px", background: worth ? "#8B6FD60d" : "#14161C", marginBottom: 16 };

  return (
    <div style={box}>
      <div style={{ fontSize: 11, color: "#8B90A0", textTransform: "uppercase", marginBottom: 4 }}>Best way to grade it ({card.location === "ShipMyCards Vault" ? "from the ShipMyCards vault" : "from Australia"})</div>
      {!best ? (
        <div style={{ fontSize: 12.5, color: "#8B90A0" }}>{card.location === "ShipMyCards Vault" ? "Over US$4,999 needs PSA's Walkthrough service. Ask ShipMyCards first." : "No Australian service in the price list covers this card's value."}</div>
      ) : worth ? (
        <div style={{ fontSize: 13, color: "#EDEAE1", lineHeight: 1.5 }}>
          <b style={{ color: "#B9A3F0" }}>💎 {label(best)}</b> — {fmtMoney(best.total)} all in, back in {best.time}. Expected about <b style={{ color: "#4E8B6B" }}>+{fmtMoney(best.gain)}</b> more than selling raw now ({fmtMoney(sellRaw)}).
          {effectiveGradingService(card) !== best.service && (
            <button type="button" className="btnSecondary" style={{ fontSize: 11, padding: "3px 9px", marginLeft: 8 }} onClick={() => onUpdate({ ...card, gradingService: best.service })}>
              Use {best.grader} for this card
            </button>
          )}
          <div style={{ fontSize: 12, marginTop: 4, display: "flex", gap: 12, flexWrap: "wrap" }}>
            {[["a 10", best.if10], ["a 9", best.if9], ["lower", best.ifLower]].map(([k, v]) => (
              <span key={k} style={{ color: v >= 0 ? "#4E8B6B" : "#B4472E" }}>If {k}: {v >= 0 ? "+" : ""}{fmtMoney(v)}</span>
            ))}
            <span style={{ color: "#6B7180" }}>(profit on the card, vs {fmtMoney(sellRaw)} selling raw)</span>
          </div>
          {best.if9 < 0 && (
            <div style={{ fontSize: 11.5, color: "#C9A227", marginTop: 4 }}>
              ⚠️ It only pays off if it gets a 10 — a 9 loses {fmtMoney(-best.if9)}. Grade it only if you're confident in the corners, centering and surface (a Grade Check photo helps).
            </div>
          )}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: "#C9A227", lineHeight: 1.5 }}>
          <b>Not worth grading.</b> Selling raw keeps about {fmtMoney(sellRaw)}; the best option ({label(best)}, {fmtMoney(best.total)} all in) only changes that by {best.gain >= 0 ? "+" : ""}{fmtMoney(best.gain)} after the fee and the risk of a lower grade.
        </div>
      )}

      {options.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {shown.map((o, i) => (
            <div key={`${o.company}-${o.grader}-${o.tier}`} style={{ display: "flex", gap: 8, fontSize: 12, padding: "4px 0", borderTop: "1px solid #24272F", flexWrap: "wrap", alignItems: "baseline" }}>
              <span style={{ flex: 1, minWidth: 170, color: i === 0 ? "#EDEAE1" : "#A7ADBB" }}>
                {label(o)}
                {o.grader !== "PSA" && <span style={{ color: "#6B7180", fontSize: 11 }}> · resells ~{Math.round(o.factor * 100)}% of PSA</span>}
              </span>
              <span className="mono" style={{ color: "#8B90A0" }} title={`${fmtMoney(o.price)} fee + ${fmtMoney(postageFor(o.company).out)} there${o.returnIncluded ? " (return included)" : ` + ${fmtMoney(postageFor(o.company).back)} back`} — ${(GRADING_POSTAGE[o.company] || {}).note || ""}`}>
                {fmtMoney(o.total)}
              </span>
              <span style={{ color: "#6B7180", minWidth: 110 }}>{o.time}</span>
              <span style={{ fontWeight: 600, minWidth: 60, textAlign: "right", color: o.gain >= GRADING_WORTH_MIN ? "#4E8B6B" : o.gain >= 0 ? "#C9A227" : "#B4472E" }}>
                {o.gain >= 0 ? "+" : ""}{fmtMoney(o.gain)}
              </span>
            </div>
          ))}
          {options.length > 4 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} style={{ background: "none", border: "none", color: "#2FA89A", cursor: "pointer", fontSize: 11.5, padding: "4px 0" }}>
              {showAll ? "Show fewer" : `Show all ${options.length} options`}
            </button>
          )}
        </div>
      )}
      <div style={{ fontSize: 10.5, color: "#6B7180", marginTop: 6, lineHeight: 1.5 }}>
        +/− = expected profit compared with selling raw now. Uses {res.source === "Default" ? "default" : res.source.toLowerCase()} chances ({Math.round(res.p10 * 100)}% a 10, {Math.round(res.p9 * 100)}% a 9); below a 9 it's treated as worth about raw. All in = fee + that company's postage from Clyde North (Slabd A$10 Sendle pickup, others ~A$13) + return postage where it isn't included (Cherry A$20, TCG ~A$19, Slabd/Slabbys ~A$15 guessed; The Hobby includes it). Dropping off at The Hobby or Cherry saves the postage out. Cards in the ShipMyCards vault are graded there instead (no postage, the slab goes back into the vault). Hover a price for the breakdown. Non-PSA resale % are rough guides. TCG Grading is Pokémon only.
      </div>
    </div>
  );
}

function DetailModal({ card, onClose, onUpdate, onDelete, playerLabel = "Player" }) {
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState(card);

  useEffect(() => setForm(card), [card.id]);

  const isPkmn = card.sport === "Pokémon" || playerLabel.includes("Pokémon");
  const computed = isPkmn ? computePokemonCard(card) : computeCard(card);

  function startEdit() {
    setForm({ ...card });
    setEdit(true);
  }

  // Market values (Raw / PSA 9 / PSA 10) aren't edited here — Update Comps sets them — so the
  // card's current values and price history are kept as they are.
  function save() {
    onUpdate({
      ...card,
      ...form,
      id: card.id,
      paid: Number(form.paid) || 0,
      shipping: Number(form.shipping) || 0,
      rawAvg: card.rawAvg ?? null,
      psa8Avg: card.psa8Avg ?? null,
      psa9Avg: card.psa9Avg ?? null,
      psa10Avg: card.psa10Avg ?? null,
      rawHistory: card.rawHistory,
      psa8History: card.psa8History,
      psa9History: card.psa9History,
      psa10History: card.psa10History,
      compsUpdatedAt: card.compsUpdatedAt,
      priceInfo: card.priceInfo,
      ...(String(form.setGemRate ?? "") !== String(card.setGemRate ?? "") ? { setGemRateAt: new Date().toISOString().slice(0, 10), noGemRate: null } : {}),
      outOf: form.numbered && form.outOf !== "" && form.outOf != null ? Number(form.outOf) : null,
      quantity: Number(form.quantity) || 1,
      actualSellPrice: form.actualSellPrice === "" || form.actualSellPrice == null ? null : Number(form.actualSellPrice),
    });
    setEdit(false);
  }

  const style = SELL_DECISION_STYLE[computed.sellDecision] || SELL_DECISION_STYLE[""];
  const listing = recommendedListing(computed);
  const sellMethod = listing ? suggestedSellingMethod(computed, listing) : null;
  const timingCheck = listing ? seasonalSellCheck(isPkmn ? "Pokémon" : card.sport) : null;

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modalBox" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 }}>
          <div>
            <div style={{ fontSize: 12, color: "#8B90A0" }}>
              {card.sport && <span style={{ marginRight: 6 }}>{SPORT_EMOJI[card.sport] || "🎴"}</span>}
              {card.card} {card.cardNum}
              {card.numbered && card.outOf ? ` /${card.outOf}` : ""}
            </div>
            <h2 className="oswald" style={{ margin: "2px 0 0", fontSize: 21 }}>
              {card.player || card.name || "Unnamed Card"}
              {card.rookie && (
                <span className="mono" style={{ fontSize: 11, color: "#C9A227", border: "1px solid #C9A22755", borderRadius: 4, padding: "1px 6px", marginLeft: 8, verticalAlign: "middle" }}>
                  RC
                </span>
              )}
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", color: "#8B90A0", fontSize: 20, lineHeight: 1, padding: "6px 8px", margin: "-4px -6px 0 0", cursor: "pointer" }}>✕</button>
        </div>

        {!edit ? (
          <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0 12px" }}>
          <span className="mono" style={{ display: "inline-block", fontSize: 11, padding: "3px 10px", borderRadius: 999, background: `${style.color}22`, color: style.color }}>
            {sellDecisionLabel(card, computed.sellDecision)} · priority {computed.sellPriority}
          </span>
          {card.location && (
            <span className="mono" style={{ display: "inline-block", fontSize: 11, padding: "3px 10px", borderRadius: 999, background: `${(LOCATION_STYLE[card.location] || {}).color || "#8B90A0"}22`, color: (LOCATION_STYLE[card.location] || {}).color || "#8B90A0" }}>
              📍 {card.location}
            </span>
          )}
        </div>

        {(card.status === "Raw" || card.status === "Graded") && <HoldControl card={card} computed={computed} onUpdate={onUpdate} />}

        {card.location && card.location !== "In Hand" && ["Sell Raw First", "Sell PSA 9", "Sell PSA 10"].includes(computed.sellDecision) && (
          <div style={{ fontSize: 12, color: "#C9A227", marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
            ⚠️ Time to sell, but this card isn't in hand — list it through {card.location} instead of shipping it yourself.
          </div>
        )}

        <CardValuePanel card={card} computed={computed} onUpdate={onUpdate} />

        {listing && (() => {
          const usd = sellsInUsd(card);
          const shown = usd ? listingInUsd(listing) : listing;
          const money = usd ? fmtUsd : fmtMoney;
          return (
          <div style={{ border: "1px solid #4E8B6B55", borderRadius: 8, padding: "12px 14px", marginBottom: 16, background: "#4E8B6B0f" }}>
            <div style={{ fontSize: 11, color: "#8B90A0", textTransform: "uppercase", marginBottom: 8 }}>
              Recommended listing ({listing.label}){usd ? " — in US dollars" : ""}
            </div>
            {usd && <UsdPriceNote />}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <MiniStat label={usd ? "List at (US$)" : "List at"} value={money(shown.listPrice)} color="#4E8B6B" emphasis />
              <MiniStat label={usd ? "Don't go below (US$)" : "Don't go below"} value={money(shown.floor)} color="#B4472E" />
            </div>
            {usd && (
              <div style={{ fontSize: 11, color: "#6B7180", marginTop: 6 }}>
                In Australian dollars: list at A{fmtMoney(listing.listPrice)}, don't go below A{fmtMoney(listing.floor)}.
              </div>
            )}
            <div style={{ fontSize: 11, color: "#6B7180", marginTop: 8 }}>
              {listing.markupPct}% above the {listing.label === "Raw" ? "raw" : listing.label} average — just enough room for offers, since buyers check sold prices too.{" "}
              The floor is your break-even; anything below that and you're paying to sell.
            </div>
            <BestOfferSettings listPrice={shown.listPrice} autoAccept={shown.autoAccept} autoDecline={shown.autoDecline} usd={usd} />
            {listing.lowConfidence && (
              <div style={{ fontSize: 11, color: "#C9A227", marginTop: 6 }}>
                ⚠️ Price confidence is low, so check the latest sold listings before you list it.
              </div>
            )}
            {sellMethod && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #4E8B6B33" }}>
                <div style={{ fontSize: 11, color: "#8B90A0", textTransform: "uppercase", marginBottom: 4 }}>Suggested method</div>
                <div className="oswald" style={{ fontSize: 14.5, fontWeight: 600, color: "#4E8B6B", marginBottom: 4 }}>{sellMethod.method}</div>
                <details style={{ fontSize: 11.5, color: "#8B90A0", lineHeight: 1.6 }}><summary style={{ cursor: "pointer" }}>Why this method</summary>{sellMethod.why}</details>
              </div>
            )}
            {timingCheck && (() => {
              const call = sellOrWait({ ...computed, sport: isPkmn ? "Pokémon" : card.sport }, listing);
              const st = call ? SELL_OR_WAIT_STYLE[call.verdict] : null;
              return (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #4E8B6B33" }}>
                  <div style={{ fontSize: 11, color: "#8B90A0", textTransform: "uppercase", marginBottom: 4 }}>Sell now or wait? ({timingCheck.sportLabel})</div>
                  {call ? (
                    <>
                      <div style={{ fontSize: 13.5, color: st.color, fontWeight: 700 }}>{st.icon} {call.label}</div>
                      <div style={{ fontSize: 12, color: "#C6CAD4", marginTop: 3, lineHeight: 1.5 }}>{call.text}</div>
                    </>
                  ) : (
                    <div style={{ fontSize: 12.5, color: "#8B90A0" }}>{timingCheck.monthName} is a {timingCheck.currentAction || "quiet"} month for {timingCheck.sportLabel}.</div>
                  )}
                  <details style={{ fontSize: 11.5, color: "#8B90A0", marginTop: 4, lineHeight: 1.5 }}><summary style={{ cursor: "pointer" }}>More on timing</summary>
                    The profit maths says sell either way — this is only about timing. In-season prices often run about 10–20% higher (a rough guide), so waiting only pays when the window is close and the card's worth enough. {timingCheck.note}
                  </details>
                </div>
              );
            })()}
          </div>
          );
        })()}

        {card.status === "At Grading" && (
          <div style={{ border: "1px solid #C9A22755", borderRadius: 8, padding: "12px 14px", marginBottom: 16, background: "#C9A2270f" }}>
            <div style={{ fontSize: 11, color: "#C9A227", textTransform: "uppercase", marginBottom: 8, fontWeight: 700 }}>🏷️ At grading</div>
            <div style={{ fontSize: 12.5, color: "#C6CAD4", lineHeight: 1.7 }}>
              Sent {card.gradingSentDate} via {card.gradingService}. Grading cost of <b>{fmtMoney(card.gradingCostPaid)}</b> is already added to this card's total cost{card.gradingCostAuto ? " (estimated, so enter the real fee below)" : ""}.
              {card.gradingTurnaroundDays && ` Estimated ${card.gradingDaysElapsed}/${card.gradingTurnaroundDays} days elapsed.`}
              {" "}Full progress tracking is in the Grading Tracker tab.
            </div>
          </div>
        )}

        <GradingOutlook card={card} computed={computed} onUpdate={onUpdate} />
        <SmcGradingForm key={`smc-${card.id}`} card={card} onUpdate={onUpdate} />

        <SearchCopyBlock card={card} />
        {/* Cards added on the Pokémon tab can still carry the form's default sport, which would
            switch off the Pokémon price lookup and matching rules. */}
        <CompUpdater card={isPkmn && !/pok[eé]mon/i.test(card.sport || "") ? { ...card, sport: "Pokémon" } : card} onUpdate={onUpdate} />
        {["Raw", "Graded", "Listed"].includes(card.status) && (
          <ListingHelper card={isPkmn && !/pok[eé]mon/i.test(card.sport || "") ? { ...card, sport: "Pokémon" } : card} computed={computed} onUpdate={onUpdate} />
        )}

            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <button className="btnSecondary" onClick={startEdit}>Edit details</button>
              <button
                onClick={() => onDelete(card.id)}
                style={{ background: "transparent", border: "1px solid #4a2a24", color: "#B4472E", borderRadius: 8, padding: "9px 14px", fontSize: 13, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
              >
                <Trash2 size={14} /> Remove
              </button>
            </div>
          </>
        ) : (
          <div style={{ marginTop: 14 }}><EditForm form={form} setForm={setForm} onSave={save} onCancel={() => { setForm(card); setEdit(false); }} playerLabel={playerLabel} /></div>
        )}
      </div>
    </div>
  );
}

function EditForm({ form, setForm, onSave, onCancel, playerLabel }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 90px", gap: 10 }}>
        <Field label={playerLabel || "Player"}>
          <input value={form.player} onChange={(e) => setForm({ ...form, player: e.target.value })} />
        </Field>
        <Field label="Card #">
          <input value={form.cardNum || ""} onChange={(e) => setForm({ ...form, cardNum: e.target.value })} />
        </Field>
      </div>
      <Field label="Card / set">
        <input value={form.card || ""} onChange={(e) => setForm({ ...form, card: e.target.value })} />
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="Sport">
          <select value={form.sport || "Other"} onChange={(e) => setForm({ ...form, sport: e.target.value })}>
            {SPORT_OPTIONS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Location">
          <select value={form.location || "In Hand"} onChange={(e) => setForm({ ...form, location: e.target.value })}>
            {LOCATION_OPTIONS.map((l) => <option key={l}>{l}</option>)}
          </select>
        </Field>
      </div>
      <RookieNumberedFields form={form} setForm={setForm} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="Status">
          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            {STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Grade (if graded)">
          <select value={form.grade || ""} onChange={(e) => setForm({ ...form, grade: e.target.value || null })}>
            <option value="">—</option>
            {GRADE_OPTIONS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </Field>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 90px", gap: 10 }}>
        <Field label="Paid"><input type="number" step="0.01" value={form.paid} onChange={(e) => setForm({ ...form, paid: e.target.value })} /></Field>
        <Field label="Date bought"><input type="date" value={String(form.datePurchased || "").slice(0, 10)} onChange={(e) => setForm({ ...form, datePurchased: e.target.value || null })} /></Field>
        <Field label="Shipping"><input type="number" step="0.01" value={form.shipping} onChange={(e) => setForm({ ...form, shipping: e.target.value })} /></Field>
        <Field label="Qty"><input type="number" min="1" step="1" value={form.quantity ?? 1} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
      </div>
      <div style={{ fontSize: 11.5, color: "#6B7180" }}>
        Raw / PSA 9 / PSA 10 market values are set with <b style={{ color: "#2FA89A" }}>🔄 Update Comps</b> on the card.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="Grading service">
          <select value={form.gradingService || "PSA via Australia"} onChange={(e) => setForm({ ...form, gradingService: e.target.value })}>
            {GRADING_SERVICE_OPTIONS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Set gem rate % (from GemRate)">
          <input type="number" step="0.1" min="0" max="100" placeholder="e.g. 22.5" value={form.setGemRate ?? ""} onChange={(e) => setForm({ ...form, setGemRate: e.target.value })} />
        </Field>
      </div>
      <div style={{ fontSize: 11, color: "#6B7180", marginTop: -6 }}>
        <a href="https://www.gemrate.com/universal-search" target="_blank" rel="noreferrer" style={{ color: "#5C7A99" }}>Search GemRate ↗</a> — real population-report data on what % of this set's submissions actually come back PSA 10. Used as the base rate for Graded EV whenever there's no photo check saved.
      </div>
      <Field label="Actual sell price (if sold)">
        <input type="number" step="0.01" value={form.actualSellPrice ?? ""} onChange={(e) => setForm({ ...form, actualSellPrice: e.target.value })} />
      </Field>
      <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
        <button className="btnPrimary" onClick={onSave}>Save changes</button>
        <button className="btnSecondary" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
