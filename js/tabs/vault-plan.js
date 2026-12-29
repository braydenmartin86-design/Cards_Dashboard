// What to do with each card in the ShipMyCards vault, and whether a box home is worth it yet.
// ShipMyCards' rules (their FAQ and consignment page, read Dec 2026): partner consignment takes graded
// cards worth US$50+ only. Anything else can only go on their Trade Platform (few buyers), be graded
// there, or come home. The same rules drive Business Summary, Home, My Sales and the listing advice.

const CONSIGN_MIN_USD = 50;
// Rough share of the usual price you'd get selling in Australia: eBay buyers pay about 6% on top, and
// NFL, MLB and WNBA have fewer buyers here. Guesses, shown as such.
const HOME_SALE_SHARE = 0.94;
const HOME_SALE_SHARE_US_SPORT = 0.75;
const SMC_SHIP_FEE_USD = 3;
const SMC_INSURANCE_PCT = 0.015;
const EPACKET_MAX_USD = 400; // customs value limit for ePacket
const CUSTOMS_ENTRY_AUD = 1000; // declared value plus postage above this needs a formal entry
const SHIP_MAX_SHARE = 0.15; // postage should be under ~15% of what the box is worth
const SHIP_LEAD_DAYS = 35;
const VAULT_LISTING_DAYS = 30;
const VAULT_CHECK_PSA_FROM = 60; // raw value (A$) worth a PSA price check before it leaves the vault

const homeNet = (card, value) => value * (sellsBestInUS(card) ? HOME_SALE_SHARE_US_SPORT : HOME_SALE_SHARE);
const canConsign = (card, value) => Boolean(card.grade) && value != null && audToUsd(value) >= CONSIGN_MIN_USD;

// Why ShipMyCards' partners won't take a card, in a few words.
function consignBlock(card, value) {
  const usd = audToUsd(value);
  const low = usd < CONSIGN_MIN_USD ? `only about US$${Math.min(Math.round(usd), CONSIGN_MIN_USD - 1)}` : null;
  return [card.grade ? null : "raw", low].filter(Boolean).join(", ");
}

// Where one vault card should be sold: "consign" (from the US) or "home".
function vaultRoute(card, value) {
  if (!canConsign(card, value)) return { route: "home", gain: homeNet(card, value || 0), stuck: true };
  const us = value - pcSportscardsViaSmcFee(value);
  const home = homeNet(card, value);
  return home > us ? { route: "home", gain: home - us, stuck: false, us, home } : { route: "consign", us, home };
}

function vaultPlan(cards, postage) {
  const groups = { home: [], consign: [], grade: [], decide: [], keep: [], listed: [] };
  for (const c of cards) {
    if (c.location !== VAULT || !["Raw", "Graded", "Listed"].includes(c.status)) continue;
    const qty = Number(c.quantity) || 1;
    const each = currentMarketValue(c);
    const x = { c, value: each == null ? null : each * qty };
    if (c.manualHold) groups.keep.push(x);
    else if (c.status === "Listed" && (/^SMC → /.test(c.sellingMethod || "") || !c.dateListed || daysSincePrice(c.dateListed) < VAULT_LISTING_DAYS)) groups.listed.push(x);
    else if (each == null) groups.decide.push({ ...x, why: "No confirmed price, so it isn't counted yet." });
    else if (c.status === "Raw" && !c.grade && ["YES", "HIGH RISK"].includes(c.gradeCall)) groups.grade.push(x);
    else if (c.status === "Raw" && !c.grade && c.gradeCall === "NO DATA" && c.rawAvg >= VAULT_CHECK_PSA_FROM && !c.psaNoSalesAt && !c.psaBelow)
      groups.decide.push({ ...x, why: "Check its PSA 10 price first. If it's worth grading, do that from the vault." });
    else {
      const r = vaultRoute(c, each);
      groups[r.route].push({ ...x, ...r, gain: (r.gain || 0) * qty });
    }
  }
  for (const k of Object.keys(groups)) groups[k].sort((a, b) => (b.value || 0) - (a.value || 0));

  const boxValue = groups.home.reduce((s, x) => s + x.value, 0);
  const stuckValue = groups.home.filter((x) => x.stuck).reduce((s, x) => s + x.value, 0);
  const extra = groups.home.filter((x) => !x.stuck).reduce((s, x) => s + x.gain, 0);
  const cost = (Number(postage) || 0) + SMC_SHIP_FEE_USD * currentUsdToAudRate() + boxValue * SMC_INSURANCE_PCT;
  const ready = groups.home.length > 0 && cost <= stuckValue * SHIP_MAX_SHARE + extra;
  // Insurance grows with the box, so it's taken off the share each extra dollar contributes.
  const moreNeeded = ready ? 0 : Math.max(0, (cost - stuckValue * SHIP_MAX_SHARE - extra) / (SHIP_MAX_SHARE - SMC_INSURANCE_PCT));

  // The next sell window a box could still make.
  const windows = groups.home
    .map((x) => {
      const s = seasonalSellCheck(x.c.sport);
      if (!s || !s.nextSellMonth) return null;
      const now = new Date();
      const idx = SEASON_MONTHS.indexOf(s.nextSellMonth);
      const start = new Date(now.getFullYear() + (idx <= now.getMonth() ? 1 : 0), idx, 1);
      const by = new Date(start.getTime() - SHIP_LEAD_DAYS * 86400000);
      return by > now ? { sport: s.sportLabel, month: s.nextSellMonth, by } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.by - b.by);
  return { ...groups, count: Object.values(groups).reduce((s, g) => s + g.length, 0), boxValue, cost, ready, moreNeeded, window: windows[0] || null };
}

function VaultPlan({ cards, pokemonCards, postage, onPostage }) {
  const plan = useMemo(
    () => vaultPlan([...cards.map((c) => computeCard(c)), ...pokemonCards.map((c) => ({ ...computePokemonCard(c), sport: "Pokémon" }))], postage),
    [cards, pokemonCards, postage]
  );
  if (!plan.count) return null;
  const n = plan.home.length;
  const season = (c) => {
    const s = seasonalSellCheck(c.sport);
    return !s ? "" : s.isGoodTiming ? "good month to sell" : s.nextSellMonth ? `best from ${s.nextSellMonth}` : "";
  };
  const listedNote = (c) => (c.status === "Listed" ? " · still listed, so leave it up until you ask for the box" : "");
  const groups = [
    ["📦 Ship home", "#5C7A99", plan.home, (x) => `${x.stuck ? `can't be consigned: ${consignBlock(x.c, x.value / (Number(x.c.quantity) || 1))}` : `about ${fmtMoney(x.gain)} better sold here than consigned`}${listedNote(x.c)}`],
    ["🇺🇸 Consign from the US", "#4E8B6B", plan.consign, (x) => [`you'd get about ${fmtMoney(x.us)} after fees`, season(x.c)].filter(Boolean).join(" · ")],
    ["💎 Grade from the vault first", "#8B6FD6", plan.grade, (x) => (x.c.gradeCall === "YES" ? "worth grading" : "worth grading, but high risk")],
    ["🔎 Decide first", "#C9A227", plan.decide, (x) => x.why],
    ["🏷️ Already for sale there", "#8B90A0", plan.listed, () => "leave it"],
    ["✋ On hold", "#8B90A0", plan.keep, () => "storage is close to free"],
  ].filter((g) => g[2].length);
  const usd = audToUsd(plan.boxValue);

  return (
    <div style={{ border: "1px solid #2C303B", borderRadius: 10, padding: "14px 16px", background: "#191B22", marginBottom: 14 }}>
      <div className="oswald" style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>📦 Your ShipMyCards vault ({plan.count} cards)</div>
      <div style={{ border: `1px solid ${plan.ready ? "#4E8B6B" : "#C9A227"}66`, borderRadius: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.6, color: "#C6CAD4", marginBottom: 6 }}>
        <b style={{ color: plan.ready ? "#4E8B6B" : "#C9A227" }}>{plan.ready ? `Ship a box home now: ${n} card${n === 1 ? "" : "s"}` : n ? "Don't ship a box home yet" : "Nothing to ship home"}</b>
        {n > 0 && (
          <div>
            The {n} card{n === 1 ? "" : "s"} to bring home {n === 1 ? "is" : "are"} worth about {fmtMoney(plan.boxValue)}, and the box costs about {fmtMoney(plan.cost)}.
            {!plan.ready && ` Wait until you've added about ${fmtMoney(plan.moreNeeded)} more in cards to bring home.${plan.decide.length ? ` Sorting out the ${plan.decide.length} under "Decide first" could get you there.` : ""}`}
          </div>
        )}
        {n > 0 && plan.window && <div style={{ color: "#8B90A0" }}>For the {plan.window.sport} sell window ({plan.window.month}), a box needs to leave by about {plan.window.by.toLocaleDateString("en-AU", { day: "numeric", month: "short" })}.</div>}
        {usd > EPACKET_MAX_USD && <div style={{ color: "#C9A227" }}>Over US${EPACKET_MAX_USD}, so ePacket won't take it. Get an ePost or FedEx quote and put it below.</div>}
        {plan.boxValue + plan.cost > CUSTOMS_ENTRY_AUD && <div style={{ color: "#C9A227" }}>Over A$1,000 with postage, so it needs a formal customs entry and probably a broker. Get that price before you ship.</div>}
      </div>
      {groups.map(([title, color, list, note]) => (
        <div key={title} style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color }}>{title} ({list.length})</div>
          {list.some((x) => x.stuck) && <div style={{ fontSize: 11.5, color: "#8B90A0", margin: "2px 0 4px" }}>Consignment only takes graded cards worth US${CONSIGN_MIN_USD} or more. The others can go on the ShipMyCards Trade Platform while they wait for a box.</div>}
          {list.map((x) => (
            <div key={x.c.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "5px 0", borderTop: "1px solid #24272F", fontSize: 12.5 }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ color: "#EDEAE1" }}>{x.c.player}{x.c.grade ? ` ${x.c.grade}` : " raw"}</span>
                <span style={{ color: "#8B90A0" }}> · {note(x)}</span>
              </span>
              <span style={{ whiteSpace: "nowrap" }}>{x.value != null ? fmtMoney(x.value) : "—"}</span>
            </div>
          ))}
        </div>
      ))}
      <div style={{ marginTop: 12 }}>
        <Field label="Postage quote for a box home (A$)">
          <input type="number" min="0" step="1" value={postage} onChange={(e) => onPostage(e.target.value)} style={{ width: 110 }} />
        </Field>
      </div>
      <details style={{ fontSize: 11.5, color: "#8B90A0", lineHeight: 1.6, marginTop: 8 }}>
        <summary style={{ cursor: "pointer" }}>How this is worked out</summary>
        ShipMyCards only consigns graded cards worth US$50 or more. Those go wherever you'd keep more: consigned after about 14% + US$1, or sold here with no eBay fee. Prices here are assumed about 6% lower because the buyer pays eBay's protection fee, or 25% lower for NFL, MLB and WNBA, which have fewer buyers in Australia. Both are guesses.
        A box is worth it when postage, the US$3 handling fee and insurance come to under 15% of the cards that can't be consigned, plus what you gain on the others. A$40 postage is a guess until you enter a real quote. Customs can still check or charge for a box under A$1,000, and that isn't counted.
      </details>
    </div>
  );
}
