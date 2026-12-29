// Helps fill in ShipMyCards' grading form for a raw card in their vault: the Market / Insured value and
// the grading option, both in US$. PSA picks the level by what the card is worth once graded, so the
// value is the card's PSA 10 price and the option is the cheapest one that covers it.

const smcOptionLabel = (t) => `PSA ${t.tier} - $${t.priceUsd} (max $${t.maxUsd.toLocaleString()})`;

function CopyValue({ text, label }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btnSecondary" aria-label={`Copy ${label}`} style={{ fontSize: 12, padding: "5px 12px" }} onClick={() => copyToClipboard(text).then((ok) => { setCopied(ok); setTimeout(() => setCopied(false), 1500); })}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function SmcGradingForm({ card, onUpdate }) {
  const compute = card.sport === "Pokémon" ? computePokemonCard : computeCard;
  const trusted = priceTrusted(card, "psa10") && Number(card.psa10Avg) > 0;
  const start = trusted ? String(Math.round(audToUsd(card.psa10Avg))) : "";
  const [usd, setUsd] = useState(start);
  // Prices updated elsewhere on the card show up here too.
  useEffect(() => setUsd(start), [start]);
  if (card.location !== VAULT || card.status !== "Raw" || card.grade) return null;

  const value = Math.ceil(Number(usd));
  const ok = usd !== "" && value > 0;
  const tiers = GRADING_PRICE_LIST.filter((t) => t.company === "ShipMyCards").sort((a, b) => a.maxUsd - b.maxUsd);
  const tier = ok ? tiers.find((t) => value <= t.maxUsd) : null;
  const changed = usd !== start;
  const withPrice = (aud) => ({ ...cardWithCompValues(card, { psa10: aud }, null, "you"), compsUpdatedAt: card.compsUpdatedAt, psaNoSalesAt: null, psaBelow: null });
  const verdict = ok && priceTrusted(card, "raw") ? compute(changed ? withPrice(convertUsdToAud(value)) : card) : null;
  const call = verdict && verdict.gradeCall;
  const need = call === "NO" ? psa10Needed(card, compute) : null;
  const callText = {
    YES: "Worth grading at this price, if the card looks clean.",
    "HIGH RISK": "Worth it on average, but you'd be worse off than selling it raw if it misses a 10. Check the corners, edges, surface and centring first.",
    NO: `Not worth grading at this price. ${need ? `A PSA 10 would need to sell for about US$${Math.ceil(audToUsd(need.from))}.` : "Sell it raw instead."}`,
  }[call];
  const callColor = { YES: "#4E8B6B", "HIGH RISK": "#C9A227", NO: "#D9604A" }[call];
  const row = { display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid #24272F" };

  return (
    <>
      <SectionTitle>ShipMyCards grading form</SectionTitle>
      <div style={{ border: "1px solid #2C303B", borderRadius: 8, padding: "10px 12px", background: "#14161C", marginBottom: 16, fontSize: 12.5, color: "#C6CAD4", lineHeight: 1.5 }}>
        <Field label="What does a PSA 10 of this card sell for? (US$)">
          <input type="number" min="1" step="1" value={usd} placeholder="e.g. 350" onChange={(e) => setUsd(e.target.value)} style={{ width: 130, padding: "6px 9px", fontSize: 13 }} />
        </Field>
        {!ok && <div style={{ color: "#8B90A0", margin: "6px 0 2px" }}>Look up recent PSA 10 sales and type the usual price. It fills in the two boxes for you.</div>}
        {changed && ok && (
          <button type="button" className="btnSecondary" style={{ fontSize: 12, padding: "5px 12px", marginTop: 8 }} onClick={() => onUpdate(withPrice(convertUsdToAud(value)), { keepOpen: true })}>Save as its PSA 10 price ({fmtMoney(convertUsdToAud(value))})</button>
        )}
        {ok && (
          <div style={{ marginTop: 10 }}>
            <div style={row}>
              <span><span style={{ color: "#8B90A0" }}>Market / Insured value</span><br /><b style={{ fontSize: 15, color: "#EDEAE1" }}>{value}</b></span>
              <CopyValue text={String(value)} label="insured value" />
            </div>
            <div style={row}>
              {tier ? (
                <span><span style={{ color: "#8B90A0" }}>Option</span><br /><b style={{ fontSize: 15, color: "#EDEAE1" }}>{smcOptionLabel(tier)}</b><br /><span style={{ color: "#8B90A0" }}>About {fmtMoney(feeAud(tier))}, back in {tier.time}.</span></span>
              ) : (
                <span style={{ color: "#C9A227" }}>Over US$4,999, so it needs PSA's Walkthrough service. Ask ShipMyCards before you send it.</span>
              )}
            </div>
            {tier && value > tier.maxUsd * 0.85 && <div style={{ color: "#C9A227", marginBottom: 6 }}>Close to this option's US${tier.maxUsd.toLocaleString()} limit. If PSA values it higher once graded, they move it up a level and charge more.</div>}
            {callText && <div style={{ color: callColor, fontWeight: 600, borderTop: "1px solid #24272F", paddingTop: 8 }}>{callText}</div>}
            <div style={{ color: "#8B90A0", marginTop: 6 }}>Check that the Fee box on their form matches before you submit. Prices were last checked 29 Dec 2026.</div>
          </div>
        )}
      </div>
    </>
  );
}
