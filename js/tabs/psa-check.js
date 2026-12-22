// Quick PSA 9 / PSA 10 entry for the raw cards where grading could pay. The Hobby Card Index export
// only has a card's price as it is now, so these are typed in from the card's page or sold listings.

// A PSA 10 often sells for several times the raw price. This only decides which cards are worth a
// look, never whether to grade one.
const PSA_CHECK_MULTIPLE = 4;
const PSA_CHECK_DAYS = 90;

// Checked recently and no PSA 10 sales were found, so there's nothing to enter until it's due again.
function psaNoSales(c) {
  if (!c.psaNoSalesAt || priceTrusted(c, "psa10")) return false;
  return (Date.now() - new Date(c.psaNoSalesAt).getTime()) / 86400000 < PSA_CHECK_DAYS;
}

function psaCheckNeeded(c) {
  if (c.status !== "Raw" || c.grade || !priceTrusted(c, "raw")) return false;
  if (psaNoSales(c)) return false;
  const info = priceInfoFor(c, "psa10");
  return !priceTrusted(c, "psa10") || daysSincePrice(info.date) >= PSA_CHECK_DAYS;
}
// Would grading pay if it came back a 10 at that rough multiple?
function psaCheckWorthIt(c) {
  const raw = Number(c.rawAvg) || 0;
  const ten = raw * PSA_CHECK_MULTIPLE;
  const fee = gradingCost(effectiveGradingService(c) || "PSA via Australia", ten);
  return (ten - raw) * (1 - (c.feesPct || 0.137)) > fee;
}

function PsaQuickCheck({ cards, setCards, compute, onSelect }) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [source, setSource] = useState("hci");
  const [currency, setCurrency] = useState("AUD");
  const [values, setValues] = useState({});
  const [saved, setSaved] = useState([]); // ids saved since the panel was opened
  const needed = cards.filter(psaCheckNeeded).sort((a, b) => b.rawAvg - a.rawAvg);
  const short = needed.filter(psaCheckWorthIt);
  const list = showAll ? needed : short;
  const results = saved.map((id) => cards.find((c) => c.id === id)).filter(Boolean);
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
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...cardWithCompValues(x, psa9 != null ? { psa9, psa10 } : { psa10 }, null, source), compsUpdatedAt: x.compsUpdatedAt, psaNoSalesAt: null } : x)));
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
  function checkAgain(c) {
    setCards((prev) => prev.map((x) => (x.id === c.id ? { ...x, psaNoSalesAt: null } : x)));
    setSaved((s) => s.filter((id) => id !== c.id));
  }
  const input = { width: 92, padding: "6px 8px", fontSize: 12.5 };
  const sign = currency === "USD" ? "US$" : "A$";

  return (
    <div style={{ marginTop: 12, border: "1px solid #2C303B", borderRadius: 10, padding: "12px 14px", background: "#191B22" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btnSecondary" aria-expanded={open} style={{ fontSize: 12.5, padding: "7px 14px" }} onClick={() => setOpen(!open)}>
          🏷️ PSA price check {open ? "▲" : "▼"}
        </button>
        <span style={{ fontSize: 12, color: short.length ? "#C9A227" : "#8B90A0" }}>
          {short.length ? `${short.length} raw card${short.length === 1 ? "" : "s"} worth checking for grading` : "No raw cards worth checking right now"}
        </span>
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12.5, color: "#8B90A0", lineHeight: 1.6, marginBottom: 8 }}>
            Look up each card's PSA 9 and PSA 10 prices and type them in. PSA 9 can be left blank. If a card has no PSA 10 sales, press No sales. A card is listed if a PSA 10 at about {PSA_CHECK_MULTIPLE} times its raw price would cover the grading fee. The quickest way is to open the card from your own collection on Hobby Card Index. Its page shows both prices. The link beside each card copies its name so you can search for it instead.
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
            {needed.length > short.length && (
              <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "7px 10px" }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show only cards worth checking" : `Show all ${needed.length} raw cards`}</button>
            )}
          </div>
          {results.map((c) => {
            if (psaNoSales(c)) {
              return (
                <div key={c.id} role="status" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                  <span style={{ flex: "1 1 220px" }}>✓ <b>{c.player}</b> <span style={{ color: "#8B90A0" }}>No PSA 10 sales, so no grade call. It'll ask again in {PSA_CHECK_DAYS} days.</span></span>
                  <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => checkAgain(c)}>Undo</button>
                </div>
              );
            }
            const r = compute(c);
            return (
              <div key={c.id} role="status" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                <span style={{ flex: "1 1 220px" }}>✓ <b>{c.player}</b> <span style={{ color: "#8B90A0" }}>PSA 10 {fmtMoney(c.psa10Avg)}</span></span>
                <span>Grade it? <b style={{ color: r.gradeCall === "YES" ? "#6FB08D" : r.gradeCall === "HIGH RISK" ? "#C9A227" : "#C6CAD4" }}>{r.gradeCall}</b></span>
                <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 10px" }} onClick={() => onSelect(c.id)}>Open card</button>
              </div>
            );
          })}
          {list.map((c) => {
            const v = values[c.id] || {};
            const text = [c.player, c.card, c.cardNum].filter(Boolean).join(" ");
            const onKey = (e) => e.key === "Enter" && save(c);
            return (
              <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
                <span style={{ flex: "1 1 240px", minWidth: 0 }}>
                  <b>{c.player}</b> <span style={{ color: "#8B90A0" }}>{c.card} {c.cardNum} · raw {fmtMoney(c.rawAvg)}</span>
                </span>
                <HciSearchLink card={c} style={{ fontSize: 12, color: "#2FA89A" }}>Hobby Card Index</HciSearchLink>
                <a href={ebaySoldUrl(`${text} PSA 10`)} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#2FA89A" }}>eBay sold</a>
                <input type="number" min="0" step="0.01" aria-label={`PSA 9 price for ${c.player}`} placeholder={`PSA 9 ${sign}`} value={v.psa9 || ""} onChange={(e) => set(c.id, "psa9", e.target.value)} onKeyDown={onKey} style={input} />
                <input type="number" min="0" step="0.01" aria-label={`PSA 10 price for ${c.player}`} placeholder={`PSA 10 ${sign}`} value={v.psa10 || ""} onChange={(e) => set(c.id, "psa10", e.target.value)} onKeyDown={onKey} style={input} />
                <button type="button" className="btnPrimary" style={{ fontSize: 12, padding: "6px 12px" }} disabled={!(Number(v.psa10) > 0 || Number(v.psa9) > 0)} onClick={() => save(c)}>Save</button>
                <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "6px 10px" }} aria-label={`No PSA sales for ${c.player}`} onClick={() => noSales(c, aud(v.psa9))}>No sales</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
