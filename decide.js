// Decision engine shared by every project page. Each project describes one decision in DECISIONS; everything else is computed.
// A decision has choices (the first is always "do nothing different"), uncertain inputs with a source, and rules.
// Every choice is tried against the same 2,000 possible futures, so the choices are compared fairly.
"use strict";
const FUTURES = 2000, EDGE = 1.2816;            // EDGE: 8 in 10 results fall between the low and high value of an input
const share = (x) => (100 * x).toFixed(Math.abs(x) < 0.1 ? 1 : 0) + "%";
const times = (x) => x.toFixed(1) + "×";
const cents = (x) => "$" + x.toFixed(2);
const average = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const signed = (x) => (Math.round(x) > 0 ? "+" : "") + money(x);

/* ---------- random numbers that stay the same between refreshes ---------- */
const randomCache = {};
function normals(key) {
  if (randomCache[key]) return randomCache[key];
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const next = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const z = Array.from({ length: FUTURES }, () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()));
  return (randomCache[key] = { z, order: z.map((_, i) => i).sort((a, b) => z[a] - z[b]) });
}
const valueAt = (d, z) => Math.min(d.max ?? Infinity, Math.max(d.min ?? 0, d.mid + (z * (z < 0 ? d.mid - d.low : d.high - d.mid)) / EDGE));

/* ---------- the eleven decisions ---------- */
// input: [key, label, low, usual, high, format, source, strength 1-3, extra]
const input = (key, label, low, mid, high, fmt, source, strength, extra = {}) => ({ key, label, low, mid, high, fmt, source, strength, ...extra });
const spread = (p, n) => 1.2816 * Math.sqrt(Math.max(p * (1 - p), 0.002) / Math.max(n, 1));
const curve = (c, change, roi, bend) => (roi * SPEND[c].base * (1 - Math.exp(-bend * (1 + change)))) / (1 - Math.exp(-bend));

const DECISIONS = {
  spend() {
    const names = Object.keys(SPEND), best = bestSpend(), yours = { ...S.spend };
    const text = (s) => names.filter((c) => Math.round(s[c])).map((c) => `${c} ${s[c] > 0 ? "+" : ""}${s[c].toFixed(0)}%`).join(", ");
    const sales = (d, s) => names.reduce((a, c) => a + curve(c, s[c] / 100, d[c], d.bend) - curve(c, 0, d[c], d.bend), 0);
    const spent = (s) => names.reduce((a, c) => a + (SPEND[c].base * s[c]) / 100, 0);
    const profit = (d, s, setup) => 13 * (sales(d, s) * d.margin * d.repeat - spent(s)) - setup;
    const half = Object.fromEntries(names.map((c) => [c, best[c] / 2])), cut = { search: -30, social: 0, video: 0 };
    const choice = (key, name, s, setup, more) => ({ key, name, cost: setup, value: (d) => profit(d, s, setup), run: () => (S.spend = { ...s }), ...more });
    const own = names.some((c) => Math.abs(yours[c] - best[c]) > 1.5) && names.some((c) => Math.round(yours[c]));
    return {
      module: "Marketing Spend Optimizer", question: "Where should next quarter's media budget go?", owner: "Head of Marketing", due: "Before the next booking, in 9 days", weeks: 13, period: "over 13 weeks",
      goal: "Most profit from the same budget, without losing sales",
      inputs: [
        input("search", "Sales per $1, search", 1.2, 1.44, 1.7, cents, "Holdout test, 8 weeks", 3),
        input("social", "Sales per $1, social", 1.5, 2.9, 3.5, cents, "Reported by the ad platform", 1),
        input("video", "Sales per $1, video", 1.2, 1.9, 2.5, cents, "Marketing mix model", 2),
        input("bend", "How fast returns fade", 0.6, 1, 1.7, times, "Marketing mix model", 2, { min: 0.2 }),
        input("margin", "Profit in each $1 of sales", 0.42, 0.45, 0.48, share, "Finance, last quarter", 3),
        input("repeat", "Value of later orders", 1.1, 1.4, 1.8, times, "Past customer orders", 2, { min: 1 })],
      choices: [{ key: "keep", name: "Keep today's budget", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        choice("full", `Shift it: ${text(best)}`, best, 1200, { days: 28, undo: "Within a week" }),
        choice("half", `Half the shift: ${text(half)}`, half, 800, { days: 42, undo: "Within a week" }),
        ...(own ? [choice("own", `Your sliders: ${text(yours)}`, yours, 1200, { days: 28, undo: "Within a week", breaks: spent(yours) > 50 ? "Goes over the budget" : sales({ search: 1.44, social: 2.9, video: 1.9, bend: 1 }, yours) < -50 ? "Sales would fall" : "" })] : []),
        choice("cut", "Cut search 30% and keep the money", cut, 300, { days: 28, undo: "Within a week", breaks: "Sales would fall" })],
      tests: { social: ["Switch social off in a few regions for 4 weeks", 900, 28], video: ["Switch video off in a few regions for 4 weeks", 1500, 28], bend: ["Try three spending levels", 2500, 42] },
      scenarios: [["Rivals bid up search prices", { search: -1.8 }], ["Social results were overstated", { social: -1.8 }], ["Returns fade faster than thought", { bend: 1.8 }], ["Holiday demand is strong", { search: 1.3, social: 1.3, video: 1.3 }]],
      map: [["Search budget", "Social budget", "Video budget"], ["Visits from each channel", "Orders, with fading returns"], "Profit after media cost", ["Rival bids", "Season", "Ad platform changes"]],
      rules: ["No channel moves more than 30%", "The total budget does not grow", "Weekly media sales do not fall"],
      side: ["Search also catches people who saw a video ad, so part of its credit is shared.", "The social team needs new ads ready before the shift."],
      watch: ["Weekly sales by channel", "Cost of winning a new customer"],
    };
  },
  media: (pick) => MEDIA.decision(pick),
  retention() {
    const p = plan(), list = p.filter((x) => x.a), size = Math.floor(S.cap * p.length);
    const remind = [...S.customers].sort((a, b) => b.worth[1] - b.worth[0] - (a.worth[1] - a.worth[0])).slice(0, size).map((c) => ({ c, a: 1 }));
    const top = [...list].sort((a, b) => b.gain - a.gain).slice(0, Math.ceil(p.length * 0.2)), all = S.customers.map((c) => ({ c, a: 2 }));
    const build = (rows) => rows.reduce((t, { c, a }) => {
      if (a === 1) t.r += (c.p[1] - c.p[0]) * c.value; else { t.d += (c.p[2] - c.p[0]) * c.value; t.free += c.p[0] * c.value; }
      t.n++; return t;
    }, { r: 0, d: 0, free: 0, n: 0 });
    const choice = (key, name, rows, more) => {
      const t = build(rows);
      return { key, name, cost: t.n * 0.5, days: 14, undo: "Not once sent", ...more,
        value: (d) => t.r * d.remind * d.margin + t.d * d.offer * (d.margin - 0.15) - t.free * 0.15 - t.n * (0.5 + d.leave * d.worth) };
    };
    return {
      module: "Customer Retention Engine", question: "Who should we contact this week, and with what?", owner: "Customer Marketing Manager", due: "The list closes on Thursday", weeks: 4, period: "for this campaign",
      goal: "Most extra profit, without wearing customers out",
      inputs: [input("remind", "Lift from a reminder, against forecast", 0.4, 1, 1.4, times, "Test groups, last 3 campaigns", 3),
        input("offer", "Lift from a discount, against forecast", 0.3, 0.9, 1.4, times, "One campaign, no test group", 1),
        input("leave", "Unsubscribe after a message", 0.002, 0.005, 0.012, share, "Email platform", 2),
        input("worth", "Yearly profit lost per unsubscribe", 25, 45, 80, money, "Past customer orders", 2),
        input("margin", "Profit in each $1 of sales", 0.42, 0.45, 0.48, share, "Finance, last quarter", 3)],
      choices: [{ key: "keep", name: "Contact nobody", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        choice("plan", `Best action for each: ${num(list.length)} people`, list), choice("top", `Only the strongest cases: ${num(top.length)} people`, top),
        choice("remind", `Reminders only: ${num(remind.length)} people`, remind), choice("all", `Discount for everyone: ${num(all.length)} people`, all, { breaks: "Over the contact limit" })],
      tests: { offer: ["Hold back 10% of the list and compare", 60, 14], remind: ["Hold back 10% of the list and compare", 60, 14] },
      scenarios: [["Discounts work half as well", { offer: -1.6 }], ["More people unsubscribe", { leave: 2 }], ["Reminders get lost in busy inboxes", { remind: -1.6 }], ["A strong season", { remind: 1.3, offer: 1.3 }]],
      map: [["Who is contacted", "Reminder or discount"], ["Orders that would not have happened", "Discount given to people buying anyway"], "Extra profit", ["Season", "Rival offers", "Inbox filters"]],
      rules: [`Contact at most ${pct(S.cap)} of customers`, "One message per person per week", "Opted-out customers are never included"],
      side: ["Repeated discounts teach customers to wait for the next one.", "Customer care should expect more questions for two days."],
      watch: ["Orders in the held-back group", "Unsubscribes per message"],
    };
  },
  voice(pickKey) {
    const stats = topicStats().sort((a, b) => b.now - b.usual - (a.now - a.usual)), t = stats.find((x) => x.topic === pickKey) || stats[0];
    const weekly = Math.max(t.now, 1) * 6, noise = 1.28 / Math.sqrt(Math.max(t.now, 2)), stop = ["quality", "sizing"].includes(t.topic);
    const people = (d) => 4 * d.count, harm = (d) => d.leave * d.worth + d.refund;
    const clear = () => { if (t.topic === "quality") { delete S.flags.defect; S.alerts = S.alerts.filter((a) => a.page !== "voice"); } };
    const contact = (d, n) => n * d.leave * d.worth * d.saved - n * 4;
    return {
      module: "Customer Feedback: Voice of Customer", question: `What should we do about ${t.topic} complaints?`, subjects: stats.map((x) => [x.topic, `${x.topic}${x.rising ? " (rising)" : ""}`]), subject: t.topic,
      owner: `Head of ${t.owner}`, due: t.rising ? "Today: complaints are rising" : "At the weekly review", weeks: 4, period: "over 4 weeks",
      goal: "Keep customers and stop the cause, for less than the harm it does",
      inputs: [input("count", "Unhappy customers a week", weekly * Math.max(0.3, 1 - noise), weekly, weekly * (1 + noise), num, `${t.now} recent messages; about 1 in 6 people write in`, 2),
        input("leave", "Share who never buy again", 0.15, 0.35, 0.5, share, "Survey of 300 customers", 2, { max: 1 }),
        input("worth", "Yearly profit from a customer", 55, 90, 130, money, "Past customer orders", 3),
        input("refund", "Refund and handling per complaint", 14, 22, 32, money, "Customer care costs", 3),
        input("saved", "Won back by a personal reply", 0.12, 0.3, 0.45, share, "Team judgement", 1, { max: 1 }),
        input("fixed", "Complaints a fix would stop", 0.35, 0.7, 0.9, share, "Two past fixes", 1, { max: 1 })],
      choices: [{ key: "keep", name: "Keep watching", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        { key: "reply", name: "Reply to each customer personally", cost: weekly * 16, value: (d) => contact(d, people(d)), days: 7, undo: "Stop any day" },
        { key: "fix", name: `Fix the cause with ${t.owner}`, cost: 6000, value: (d) => 0.75 * people(d) * d.fixed * harm(d) - 6000, days: 14, undo: "Hard to undo", run: clear },
        { key: "both", name: "Fix the cause and reply personally", cost: 6000 + weekly * 16, value: (d) => 0.75 * people(d) * d.fixed * harm(d) - 6000 + contact(d, people(d) * (1 - 0.75 * d.fixed)), days: 14, undo: "Partly", run: clear },
        ...(stop ? [{ key: "stop", name: "Stop selling the affected shoes", cost: 15000, value: (d) => 0.95 * people(d) * harm(d) - 15000, days: 3, undo: "Within a day", run: clear }] : [])],
      tests: { fixed: ["Try the fix on one batch first", 900, 7], saved: ["Reply to half of them and compare", 150, 14], leave: ["Call 50 affected customers", 400, 5] },
      scenarios: [["It spreads to more shoes", { count: 2.5 }], ["The fix only half works", { fixed: -1.8 }], ["It fades by itself", { count: -2 }], ["The story reaches social media", { count: 1.5, leave: 1.8 }]],
      map: [["Personal replies", "Fixing the cause", "Pausing sales"], ["New complaints", "Customers who stay"], "Profit kept", ["Batch quality", "Social media", "Delivery partners"]],
      rules: ["Safety complaints go straight to a person", "Refund every faulty pair", "Unsure messages are read by a person"],
      side: ["Personal replies take care time away from other queues.", "Pausing sales can empty shelves in stores."],
      watch: [`${t.topic[0].toUpperCase() + t.topic.slice(1)} messages per hour`, "Repeat orders from people who complained"],
    };
  },
  funnel() {
    const w = S.sessions.slice(-3600), rate = (device) => { const at = w.filter((s) => s.device === device && s.reached >= 2); return [at.filter((s) => s.reached > 2).length / (at.length || 1), at.length]; };
    const [m, n] = rate("mobile"), [desk, k] = rate("desktop"), gap = Math.max(0, desk - m), noise = Math.hypot(spread(m, n), spread(desk, k)), found = findings().length > 0;
    const orders = (d) => 28 * n * d.gap * 0.85, fix = (d) => orders(d) * d.closed * d.profit;
    const done = () => { if (S.flags.broken) ACTIONS.fix(); };
    return {
      module: "Ecommerce Funnel IQ", question: "What should we do about mobile checkout?", owner: "Head of Digital", due: found ? "Today: orders are being lost" : "At the next release", weeks: 4, period: "over 4 weeks",
      goal: "Win back lost orders without breaking checkout for others",
      inputs: [input("gap", "Mobile gap at the payment step", gap - noise, gap, gap + noise, share, `${num(n + k)} live checkouts`, 3, { min: 0 }),
        input("closed", "Share of the gap a redesign closes", 0.15, 0.5, 0.8, share, "Three past redesigns", 1, { min: -0.2, max: 1 }),
        input("undone", "Share of the gap a rollback closes", 0.2, 0.75, 0.95, share, "Release notes and timing", 2, { max: 1 }),
        input("profit", "Profit per order", 34, 41, 48, money, "Finance, last quarter", 3)],
      choices: [{ key: "keep", name: "Leave it", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        { key: "back", name: "Roll back the last release", cost: 1500, value: (d) => orders(d) * d.undone * d.profit - 1500, days: 2, undo: "Within an hour", run: done },
        { key: "test", name: "Test a redesign on half the visitors", cost: 7500, value: (d) => (d.closed > 0 ? 0.6 * fix(d) : 0.25 * fix(d)) - 7500, days: 14, undo: "Within an hour" },
        { key: "ship", name: "Give everyone the redesign now", cost: 6000, value: (d) => 0.8 * fix(d) - 6000, days: 7, undo: "Within a day", breaks: "Checkout changes must be tested first", run: done }],
      tests: { undone: ["Roll back for 5% of visitors for a day", 200, 1], closed: ["Watch 8 shoppers use the redesign", 1200, 5] },
      scenarios: [["The release was not the cause", { undone: -2.2 }], ["The gap is mostly chance", { gap: -2.5 }], ["The redesign makes it worse", { closed: -2.4 }], ["A sale brings more visitors", { gap: 1.3, profit: -1 }]],
      map: [["Rollback", "Redesign", "Who sees it"], ["Shoppers who reach payment", "Completed orders"], "Profit won back", ["Phone updates", "Payment provider faults", "Traffic mix"]],
      rules: ["Checkout changes are tested before everyone gets them", "Payment errors stay under 1%", "Stop at once if desktop orders fall"],
      side: ["A rollback also removes other changes in that release.", "A test delays the full benefit by two weeks."],
      watch: ["Mobile shoppers reaching payment", "Payment errors, every hour"],
    };
  },
  shelf() {
    const n = S.answers.length || 1, wrong = wrongAnswers().length / n, noise = spread(wrong, n), stake = (d) => d.asks * d.wrong * d.lost * 45;
    const stopIt = () => { S.flags.wrong = false; S.alerts = S.alerts.filter((a) => a.page !== "shelf"); };
    return {
      module: "Brand AI Shelf Monitor", question: "How should we correct what AI assistants say about us?", owner: "Head of Ecommerce", due: S.flags.wrong ? "This week: a wrong price is spreading" : "At the monthly review", weeks: 8, period: "over 8 weeks",
      goal: "Shoppers get true facts, for less than the sales being lost",
      inputs: [input("wrong", "Answers with a wrong fact", wrong - noise, wrong, wrong + noise, share, `${num(n)} answers checked against the catalogue`, 3, { min: 0, max: 1 }),
        input("asks", "Shoppers asking about us each week", 1800, 4000, 7500, num, "Outside estimate", 1),
        input("lost", "Sales lost per wrong answer", 0.006, 0.02, 0.04, share, "Small survey", 1),
        input("uptake", "Answers that pick up a correction", 0.25, 0.55, 0.8, share, "Two past corrections", 2, { max: 1 })],
      choices: [{ key: "keep", name: "Leave the answers alone", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        { key: "report", name: "Report the wrong answers", cost: 300, value: (d) => 7 * stake(d) * d.uptake * 0.4 - 300, days: 14, undo: "Not needed" },
        { key: "feed", name: "Correct our product data", cost: 800, value: (d) => 6 * stake(d) * d.uptake - 800, days: 14, undo: "Within a day", run: stopIt },
        { key: "page", name: "Correct the data and publish a facts page", cost: 2600, value: (d) => 6 * stake(d) * Math.min(0.95, d.uptake * 1.35) - 2600, days: 21, undo: "Within a day", run: stopIt },
        { key: "match", name: "Honour the wrong price", cost: 9000, value: (d) => 8 * stake(d) * 0.7 - 9000, days: 1, undo: "Hard to undo", breaks: "Sells below the approved price" }],
      tests: { asks: ["Buy one month of outside data", 700, 7], uptake: ["Correct one product and recheck", 150, 10], lost: ["Ask 200 shoppers", 500, 7] },
      scenarios: [["Assistants ignore corrections", { uptake: -2 }], ["AI shopping grows fast", { asks: 2 }], ["Shoppers check the price anyway", { lost: -2 }], ["The wrong price keeps spreading", { wrong: 2.5 }]],
      map: [["Product data", "Facts page", "Reports to assistants"], ["Wrong answers", "Shoppers put off"], "Sales kept", ["Assistant updates", "Old web pages", "Rival claims"]],
      rules: ["Every correction matches the catalogue", "Never sell below the approved price", "No claims about rivals without proof"],
      side: ["A facts page needs an owner, or it goes out of date too."],
      watch: ["Share of answers with a wrong fact", "Days until a correction shows up"],
    };
  },
  inventory(pickKey) {
    const all = stock(), low = all.filter((r) => r.risk === "Stockout risk"), high = all.filter((r) => r.risk === "Excess").reverse();
    const rows = [...low.slice(0, 6), ...high.slice(0, 4)], list = rows.length ? rows : all.slice(0, 4), r = list.find((x) => x.key === pickKey) || list[0];
    const subjects = list.map((x) => [x.key, `${x.product}, ${x.region}: ${x.cover.toFixed(1)} weeks left`]), profit = r.price * 0.45, move = (k, n) => (S.moved[k] = (S.moved[k] || 0) + n);
    const shared = { module: "Shoe Inventory Copilot", subjects, subject: r.key, owner: "Inventory Planner", weeks: 8, period: "over 8 weeks",
      rules: ["Orders over $25,000 need the finance director", "Keep 1 week of stock where a transfer starts", "No price cuts on new styles"] };
    if (r.risk === "Excess") {
      const extra = Math.max(5, Math.round(r.onHand - 6 * r.weekly)), to = all.find((x) => x.product === r.product && x.region !== r.region) || all[0];
      return { ...shared, question: `What should we do with ${num(extra)} spare ${r.product} in ${r.region}?`, due: "Before the season ends, in 6 weeks", goal: "Turn spare pairs into sales before they lose value",
        inputs: [input("there", `Moved pairs that sell in ${to.region}`, 0.3, to.cover < 6 ? 0.8 : 0.4, 0.95, share, "Live orders, both regions", 2, { max: 1 }),
          input("cutSells", "Spare pairs a 20% price cut sells", 0.35, 0.6, 0.85, share, "Last season's sale", 2, { max: 1 }),
          input("self", "Spare pairs that sell anyway", 0.1, 0.25, 0.45, share, "Last season", 2, { max: 1 }),
          input("carry", "Cost of a pair left over", r.price * 0.12, r.price * 0.2, r.price * 0.35, money, "Finance", 3)],
        choices: [{ key: "keep", name: "Keep them where they are", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
          { key: "move", name: `Move them to ${to.region}`, cost: extra * 4, value: (d) => extra * (d.there - d.self) * (profit + d.carry) - extra * 4, days: 7, undo: "Hard to undo", run: () => { move(r.key, -extra); move(to.key, extra); } },
          { key: "cut", name: "Cut the price by 20%", cost: extra * r.price * 0.1, value: (d) => extra * (d.cutSells * (profit - r.price * 0.2 + d.carry) - d.self * (profit + d.carry)), days: 21, undo: "Hard to undo", run: () => move(r.key, -Math.round(extra * 0.6)) }],
        tests: { there: ["Move 20% first and watch for a week", 60, 7], cutSells: ["Cut the price in two stores", 80, 7] },
        scenarios: [["Demand falls everywhere", { there: -1.8, cutSells: -1.5, self: -1.5 }], ["The other region also slows", { there: -2 }], ["They sell anyway", { self: 2 }]],
        map: [["Where pairs sit", "Price"], ["Pairs sold in season", "Pairs left over"], "Profit after leftovers", ["Weather", "Rival sales", "New styles"]],
        side: ["A price cut in one region can reach shoppers in the others online.", "A transfer ties up store staff for a day."], watch: ["Weekly sales in both regions", "Weeks of stock left"] };
    }
    const need = Math.max(10, 4 * r.weekly - r.onHand), from = [...all].reverse().find((x) => x.product === r.product && x.region !== r.region), spare = Math.max(0, Math.min(need, Math.floor((from?.onHand || 0) - 3 * (from?.weekly || 0))));
    const result = (d, n, arrives) => { const early = Math.min(r.onHand, d.demand * arrives), late = Math.min(r.onHand - early + n, d.demand * (8 - arrives)); return (early + late) * profit - Math.max(0, r.onHand + n - early - late) * d.carry; };
    const gain = (d, n, arrives, cost) => result(d, n, Math.min(8, arrives)) - result(d, 0, 0) - cost;
    return { ...shared, question: `${r.product} in ${r.region} has ${r.cover.toFixed(1)} weeks of stock. What should we do?`, due: r.cover < 2 ? `Before stock runs out, in ${Math.max(1, Math.round(r.cover * 7))} days` : "At the weekly review", goal: "Fewest lost sales, without being left with spare pairs",
      inputs: [input("demand", "Pairs wanted each week", r.weekly * 0.6, r.weekly, r.weekly * (S.flags.surge ? 1.7 : 1.45), num, S.flags.surge ? "Live orders and the rain forecast" : "Live orders", 2, { min: 1 }),
        input("lead", "Weeks for a normal order", 2, 3, 5.5, (x) => x.toFixed(1), "Supplier's last 12 orders", 3, { min: 1, max: 8 }),
        input("carry", "Cost of a pair left over", r.price * 0.12, r.price * 0.2, r.price * 0.35, money, "Finance", 3)],
      choices: [{ key: "keep", name: "Wait", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        { key: "order", name: `Order ${num(need)} pairs`, cost: need * r.price * 0.55, value: (d) => gain(d, need, d.lead, 0), days: 21, undo: "For 2 days", run: () => move(r.key, need) },
        { key: "fast", name: `Order ${num(need)} pairs by air`, cost: need * (r.price * 0.55 + 14), value: (d) => gain(d, need, 1, need * 14), days: 7, undo: "No", run: () => move(r.key, need) },
        ...(spare > 4 ? [{ key: "move", name: `Move ${num(spare)} pairs from ${from.region}`, cost: spare * 4, value: (d) => gain(d, spare, 0.7, spare * 4), days: 5, undo: "Hard to undo", run: () => { move(r.key, spare); move(from.key, -spare); } }] : []),
        { key: "double", name: `Order ${num(need * 2)} pairs to be safe`, cost: need * 2 * r.price * 0.55, value: (d) => gain(d, need * 2, d.lead, 0), days: 21, undo: "For 2 days", run: () => move(r.key, need * 2) }].map((c) => (c.cost > 25000 ? { ...c, breaks: "Over $25,000" } : c)),
      tests: { demand: ["Check early orders and store counts for 3 days", 120, 3], lead: ["Get the ship date in writing", 20, 1] },
      scenarios: [["Rain drives demand up", { demand: 2.2 }], ["The supplier runs late", { lead: 2 }], ["Demand drops off", { demand: -2 }], ["Both late and busy", { demand: 1.6, lead: 1.6 }]],
      map: [["How many to order", "How it ships", "Transfers"], ["Weeks of stock", "Sales lost to empty shelves"], "Profit after leftovers", ["Weather", "Supplier delays", "Rival prices"]],
      side: ["Cash is tied up until the pairs sell.", "Air freight produces far more carbon than sea freight."], watch: ["Pairs sold each day", "Supplier ship date"] };
  },
  portfolio(pickKey) {
    const list = INITIATIVES.map((x, i) => ({ name: x[0], owner: x[1], behind: Math.max(0, x[3] - x[2]), risks: x[4], benefit: [70, 55, 60, 48, 52, 35][i] * 1000, status: status(x) })).sort((a, b) => b.behind + 3 * b.risks - (a.behind + 3 * a.risks));
    const i = list.find((x) => x.name === pickKey) || list[0], late = 0.2 + i.behind / 8 + i.risks * 0.4;
    return {
      module: "Projects: Executive Portfolio", question: `What should we do about ${i.name}?`, subjects: list.map((x) => [x.name, `${x.name} (${x.status.toLowerCase()})`]), subject: i.name, owner: `Head of ${i.owner}`, due: "At Monday's leadership meeting", weeks: 52, period: "over 12 months",
      goal: "Most benefit this year from the same people",
      inputs: [input("late", "Months late if nothing changes", late * 0.6, late, late * 1.6, (x) => x.toFixed(1), `${i.behind} points behind, ${i.risks} open risks`, 2),
        input("benefit", "Benefit a month once live", i.benefit * 0.5, i.benefit, i.benefit * 1.3, money, "Business case", 1),
        input("recover", "Delay that extra people recover", 0.1, 0.4, 0.65, share, "Four past projects", 2, { max: 1 }),
        input("dropped", "Benefit lost with a smaller scope", 0.08, 0.18, 0.35, share, "Owner's judgement", 1, { max: 1 })],
      choices: [{ key: "keep", name: "Carry on as planned", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        { key: "people", name: "Add two people for 3 months", cost: 66000, value: (d) => d.recover * d.late * d.benefit - 66000, days: 30, undo: "Partly" },
        { key: "smaller", name: "Launch a smaller version first", cost: 10000, value: (d) => 0.8 * d.late * d.benefit - d.dropped * 9 * d.benefit - 10000, days: 45, undo: "Yes, add the rest later" },
        { key: "pause", name: "Pause it and lend the team out for 3 months", cost: 0, value: (d) => 95000 - 3 * d.benefit, days: 90, undo: "Yes, with some loss" }],
      tests: { benefit: ["Check the business case against a pilot", 6000, 21], dropped: ["Ask 20 users what they need first", 2500, 10], recover: ["Ask the team what is blocking them", 500, 3] },
      scenarios: [["The benefit was oversold", { benefit: -2 }], ["The delay doubles", { late: 2.2 }], ["New people slow the team down", { recover: -2 }], ["Users need the full version", { dropped: 2 }]],
      map: [["People", "Scope", "Timing"], ["Launch date", "Share of benefit delivered"], "Benefit this year", ["Hiring market", "Supplier delays", "Other projects"]],
      rules: ["No team works on more than two initiatives", "Extra spending over $75,000 goes to the board", "Security checks are never cut"],
      side: ["Extra people come from another initiative, which then slows.", "A smaller launch may disappoint teams promised the full version."], watch: ["Work finished each week", "Open risks older than 14 days"],
    };
  },
  contracts(pickKey) {
    const list = [...CONTRACTS].sort((a, b) => a[2] - b[2]), c = list.find((x) => x[0] === pickKey) || list.find((x) => x[0] === "Cloud hosting"), [name, vendor, days, value, clause, use] = c;
    const spareShare = 1 - use / 100, notice = days - (name === "Cloud hosting" ? 30 : 0);
    const talk = (d) => value * (spareShare * d.removed + d.off + d.rise) - 9000;
    return {
      module: "Vendor Contract Intelligence", question: `How should we handle the ${name} renewal?`, subjects: list.map((x) => [x[0], `${x[0]}: ${x[2]} days left`]), subject: name, owner: "Head of Procurement", due: `Notice is due in ${notice} days`, weeks: 52, period: "over 12 months",
      goal: "Pay only for what we use, without a break in service",
      inputs: [input("removed", "Unused capacity they agree to remove", 0.15, 0.5, 0.8, share, `${use}% in use, from usage logs`, 2, { max: 1 }),
        input("off", "Extra discount won", 0, 0.04, 0.09, share, "Six past negotiations", 2),
        input("rise", "Price rise if we do nothing", 0, 0.04, 0.08, share, "Contract terms", 3),
        input("cheaper", "Saving with another vendor", 0.05, 0.2, 0.32, share, "Two early quotes", 1, { min: -0.1 }),
        input("moving", "Cost of moving, as a share of the price", 0.1, 0.22, 0.45, share, "Team's estimate", 1)],
      choices: [{ key: "keep", name: "Let it renew", cost: 0, value: () => 0, days: 0, undo: "Not for 12 months" },
        { key: "talk", name: "Negotiate from our real usage", cost: 9000, value: talk, days: Math.min(30, days), undo: "Until signed" },
        { key: "short", name: "Extend 3 months, then negotiate", cost: 9000 + value * 0.03, value: (d) => 0.75 * talk(d) - value * 0.03, days: 90, undo: "Yes" },
        { key: "switch", name: "Move to another vendor", cost: value * 0.22, value: (d) => value * (d.cheaper + d.rise - d.moving) - 5000, days: 120, undo: "No", breaks: days < 90 ? "Needs 90 days, too late" : "" }],
      tests: { removed: ["Ask the vendor for a price on real usage", 300, 5], cheaper: ["Get a firm quote", 1500, 14], moving: ["Move one small service first", 4000, 30] },
      scenarios: [["The vendor will not budge", { removed: -2, off: -1.5 }], ["Our usage grows", { removed: -1.6 }], ["Moving costs double", { moving: 2.2 }], ["A big price rise", { rise: 2.5 }]],
      map: [["When we give notice", "What we ask for", "Who we buy from"], ["Seats or capacity paid for", "Price per unit"], "Money saved", ["Vendor's sales targets", "Market prices", "Our growth"]],
      rules: ["No gap in service", "Legal reads every changed clause", "Give notice in writing and on time"],
      side: [`Clause to handle: ${clause.toLowerCase()}.`, `${vendor} may offer less support after a hard negotiation.`], watch: ["Days until notice is due", "Seats used each month"],
    };
  },
  analyst() {
    const groups = {}; for (const o of S.orders) { const g = (groups[o.product] ||= { n: 0, back: 0 }); g.n++; g.back += o.returned; }
    const [name, g] = Object.entries(groups).sort((a, b) => b[1].back / b[1].n - a[1].back / a[1].n)[0], rate = g.back / g.n, noise = spread(rate, g.n);
    const back = (d) => 13 * 180 * d.rate, cost = (d) => d.each;
    return {
      module: "Sales Data Governed Analyst", question: `${name} has the highest return rate. What should we do?`, owner: "Head of Product", due: "At the weekly trading meeting", weeks: 13, period: "over 13 weeks",
      goal: "Fewer returns, without acting on a chance blip",
      inputs: [input("rate", "Its true return rate", rate - noise, rate, rate + noise, share, `${num(g.back)} returns in ${num(g.n)} live orders`, g.n > 150 ? 3 : 2, { min: 0.01, max: 1 }),
        input("each", "Cost of one return", 32, 46, 60, money, "Finance and warehouse", 3),
        input("words", "Returns that better sizing advice stops", 0.05, 0.22, 0.4, share, "One past product", 1, { max: 1 }),
        input("batch", "Returns caused by a faulty batch", 0.02, 0.2, 0.6, share, "No checks done yet", 1, { max: 1 })],
      choices: [{ key: "keep", name: "Leave it", cost: 0, value: () => 0, days: 0, undo: "Nothing to undo" },
        { key: "words", name: "Rewrite the sizing advice", cost: 700, value: (d) => 0.9 * back(d) * d.words * cost(d) - 700, days: 14, undo: "Within a day" },
        { key: "check", name: "Inspect the stock and pull faulty pairs", cost: 2200, value: (d) => 0.85 * back(d) * d.batch * cost(d) - 2200, days: 10, undo: "Not needed" },
        { key: "both", name: "Do both", cost: 2900, value: (d) => back(d) * cost(d) * (0.9 * d.words + 0.85 * d.batch * (1 - d.words)) - 2900, days: 14, undo: "Partly" },
        { key: "stop", name: "Stop selling it", cost: 0, value: (d) => back(d) * cost(d) - 13 * 180 * 38, days: 1, undo: "Within a day" }],
      tests: { batch: ["Open 40 returned boxes", 120, 2], words: ["Show the new advice to half the visitors", 250, 14] },
      scenarios: [["The high rate is just chance", { rate: -2 }], ["A whole batch is faulty", { batch: 2 }], ["Shoppers ignore sizing advice", { words: -2 }]],
      map: [["Sizing advice", "Stock checks", "What we sell"], ["Wrong-size orders", "Faulty pairs shipped"], "Return costs avoided", ["Season", "Free-returns offers", "Factory changes"]],
      rules: ["Only approved tables are read", "No customer details are shown", "Every figure keeps its query"],
      side: ["Clearer sizing advice may shift orders to other sizes, so check stock."], watch: ["Return rate for this shoe", "Reasons given for returns"],
    };
  },
  roi() {
    const r = S.roi, asks = (BASE_ASKS + S.answered) * 22;
    const year = (d, use, run, wrong) => 12 * ((asks * use * (d.minutes * d.reuse - 2) * r.wage) / 60 - run - asks * use * wrong * d.harm);
    return {
      module: "AI Agent ROI Ledger", question: "Should we keep, grow or stop the analyst agent?", owner: "Head of Data", due: "At the quarterly budget review", weeks: 52, period: "over 12 months",
      goal: "Time saved must be worth more than the agent costs, errors included",
      inputs: [input("minutes", "Minutes saved per answer", r.minutes * 0.5, r.minutes, r.minutes * 1.4, (x) => x.toFixed(0) + " min", "Your assumption", 1),
        input("reuse", "Saved time that is really reused", (r.reuse / 100) * 0.6, r.reuse / 100, Math.min(1, (r.reuse / 100) * 1.3), share, "Your assumption", 1, { max: 1 }),
        input("wrong", "Answers that are wrong", 0.01, 0.03, 0.08, share, "200 answers checked by people", 3, { max: 1 }),
        input("harm", "Cost of a wrong answer", 5, 15, 45, money, "Team judgement", 1),
        input("adopt", "Use after opening it to more teams", 1.2, 2, 3.2, times, "One other tool's rollout", 2, { min: 1 })],
      choices: [{ key: "stop", name: "Switch it off", cost: 0, value: () => 0, days: 0, undo: "Within a day" },
        { key: "same", name: "Keep it as it is", cost: r.run * 12, value: (d) => year(d, 1, r.run, d.wrong), days: 30, undo: "Any month" },
        { key: "better", name: "Improve accuracy first", cost: 8000 + r.run * 12, value: (d) => year(d, 1.15, r.run, d.wrong * 0.4) - 8000, days: 45, undo: "Any month" },
        { key: "grow", name: "Open it to three more teams", cost: 14000 + r.run * 19, value: (d) => year(d, d.adopt, r.run * 1.6, d.wrong) - 14000, days: 90, undo: "Any month" }],
      tests: { minutes: ["Time 30 questions with and without it", 600, 10], reuse: ["Ask 15 users what they did with the time", 300, 5], harm: ["Trace 10 wrong answers to their effect", 700, 10], adopt: ["Try it with one more team", 1500, 30] },
      scenarios: [["People save less time than they say", { minutes: -1.8 }], ["A wrong answer reaches the board", { harm: 2.5, wrong: 1 }], ["New teams barely use it", { adopt: -2 }], ["Saved time is not reused", { reuse: -2 }]],
      map: [["Who can use it", "Accuracy work", "Running budget"], ["Questions answered", "Time saved", "Wrong answers"], "Net value", ["Model prices", "Staff turnover", "Rules on AI use"]],
      rules: ["Read-only access", "People check a sample every week", "Pause it if over 10% of answers are wrong"],
      side: ["Analysts may lose practice on simple questions.", "More teams means more questions about what a figure means."], watch: ["Questions asked per person", "Share of checked answers that are wrong"],
    };
  },
};
const BASE_ASKS = 30;                            // questions a day from simulated colleagues

/* ---------- solving a decision ---------- */
const truthOf = (page, key) => Math.max(-2, Math.min(2, normals(`truth ${page} ${key}`).z[S.world]));
function solve(page) {
  const spec = DECISIONS[page](S.subject[page]), at = `${page}|${spec.subject || ""}`;
  for (const d of spec.inputs) {
    d.id = `${at}|${d.key}`; d.start = [d.low, d.high]; d.raw = { ...d };
    const learned = S.learned[d.id], guess = S.assume[d.id];
    if (learned) { const real = valueAt(d, learned.z), lo = (d.mid - d.low) / 4, hi = (d.high - d.mid) / 4; Object.assign(d, { mid: real, low: real - lo, high: real + hi, strength: 3, source: learned.name }); }
    if (guess !== undefined) Object.assign(d, { low: guess - (d.mid - d.low), high: guess + (d.high - d.mid), mid: guess, moved: true });
    d.low = Math.max(d.min ?? 0, d.low); d.high = Math.min(d.max ?? Infinity, d.high); d.mid = Math.min(d.high, Math.max(d.low, d.mid));
    d.rand = normals(`${page} ${d.key}`);
  }
  const at0 = (z = {}) => Object.fromEntries(spec.inputs.map((d) => [d.key, valueAt(d, z[d.key] || 0)]));
  const runs = spec.choices.map(() => new Float64Array(FUTURES)), drawn = {};
  for (let i = 0; i < FUTURES; i++) {
    for (const d of spec.inputs) drawn[d.key] = valueAt(d, d.rand.z[i]);
    spec.choices.forEach((c, j) => (runs[j][i] = c.value(drawn)));
  }
  spec.choices.forEach((c, j) => {
    const sorted = Float64Array.from(runs[j]).sort();
    Object.assign(c, { runs: runs[j], mean: average(runs[j]), low: sorted[FUTURES * 0.1], high: sorted[FUTURES * 0.9], beats: j ? runs[j].filter((v) => v > 0).length / FUTURES : null,
      dots: Array.from({ length: 20 }, (_, k) => sorted[Math.floor(((k + 0.5) / 20) * FUTURES)]) });
  });
  const allowed = spec.choices.filter((c) => !c.breaks), score = (c) => (S.goal === "safe" ? c.low : c.mean);
  const best = allowed.reduce((a, c) => (score(c) > score(a) + 1e-9 ? c : a)), blocked = spec.choices.filter((c) => c.breaks && score(c) > score(best)).sort((a, b) => score(b) - score(a))[0];
  const topAt = (d) => allowed.reduce((a, c) => (c.value(d) > a.value(d) + 1e-9 ? c : a));
  let won = 0;
  for (let i = 0; i < FUTURES; i++) won += allowed.every((c) => c.runs[i] <= best.runs[i]);
  const top = Math.max(...allowed.map((c) => c.mean)), steady = topAt(at0()) === best;
  const drivers = spec.inputs.map((d) => {
    const lowEnd = best.value(at0({ [d.key]: -EDGE })), highEnd = best.value(at0({ [d.key]: EDGE }));
    let known = 0;                               // expected result if this one input were known before choosing
    for (let b = 0; b < 10; b++) { const part = d.rand.order.slice((b * FUTURES) / 10, ((b + 1) * FUTURES) / 10); known += Math.max(...allowed.map((c) => part.reduce((s, i) => s + c.runs[i], 0) / part.length)) / 10; }
    let flip = null;
    if (steady) for (let s = 0.1; s <= 2.01 && !flip; s += 0.1) for (const z of [-s, s]) { const other = topAt(at0({ [d.key]: z })); if (!flip && other !== best) flip = { value: valueAt(d, z), below: z < 0, other }; }
    const t = spec.tests[d.key], learned = !!S.learned[d.id];
    return { d, lowEnd, highEnd, swing: Math.abs(highEnd - lowEnd), worth: Math.max(0, known - top), flip, test: t && { name: t[0], cost: t[1], days: t[2] }, learned };
  }).sort((a, b) => b.swing - a.swing);
  const test = drivers.filter((x) => x.test && !x.learned && x.worth > x.test.cost).sort((a, b) => b.worth - b.test.cost - (a.worth - a.test.cost))[0];
  const doNothing = best === spec.choices[0];
  const scenarios = spec.scenarios.map(([name, z]) => { const d = at0(z), other = topAt(d); return { name, value: best.value(d), other, holds: other === best || best.value(d) >= other.value(d) - 1 }; });
  const pays = !!test && test.worth - test.test.cost > 0.05 * Math.max(Math.abs(best.mean), 1), firm = best.beats >= 0.75 && scenarios.filter((v) => v.holds).length * 2 >= scenarios.length;
  const verdict = pays ? "Test first" : doNothing ? "Hold" : firm ? "Act now" : "Lean this way";
  // what really happens uses the original evidence, so a person's guess can never make itself come true
  const actual = (c) => c.value(Object.fromEntries(spec.inputs.map((d) => [d.key, valueAt(d.raw, truthOf(page, d.key))])));
  return { ...spec, page, at, best, blocked, won: won / FUTURES, drivers, test: pays ? test : null, verdict, doNothing, scenarios, actual, evidence: average(spec.inputs.map((d) => d.strength)) };
}

/* ---------- deciding, checking and learning ---------- */
const form = (page) => (S.form[page] ||= { who: "", why: "", pick: "" });
function record(x, c, who, why, how) {
  c.run?.();
  S.decisions.unshift({ page: x.page, module: x.module, question: x.question, choice: c.name, suggested: x.best.name, followed: c === x.best, who, why, at: clock(), mean: c.mean, low: c.low, high: c.high, period: x.period,
    actual: x.actual(c), due: S.minute + 30, checked: false, watch: x.watch[0] });
  if (how) S.log.unshift({ at: clock(), who, decision: "approved", module: x.module, item: c.name, why });
  note(`${who} decided: ${c.name}`);
}
Object.assign(window, { DECISION_ACTIONS: {
  decideNow(page, send) {
    const x = solve(page), f = form(page), c = x.choices.find((o) => o.key === f.pick);
    if (!c) return toast("Pick a choice first.");
    if (c.breaks) return toast(`That choice breaks a rule: ${c.breaks.toLowerCase()}.`);
    if (!f.who.trim()) return toast("Enter your name first.");
    if (c !== x.best && !f.why.trim()) return toast("You chose differently from the suggestion. Say why, so others can learn from it.");
    if (send) propose(x.module, `${c.name} (asked by ${f.who.trim()})`, (who) => record(x, c, who, f.why.trim()));
    else { record(x, c, f.who.trim(), f.why.trim(), true); toast("Decision recorded. Its result can be checked in 30 simulated minutes."); }
    S.form[page] = { who: f.who, why: "", pick: "" };
  },
  sendNow(page) { DECISION_ACTIONS.decideNow(page, true); },
  runTest(arg) {
    const [page, key] = arg.split(":"), x = solve(page), found = x.drivers.find((v) => v.d.key === key), before = x.best.name;
    if (!found || found.learned) return;
    delete S.assume[found.d.id];
    S.learned[found.d.id] = { z: truthOf(page, key), name: `Your test: ${found.test.name.toLowerCase()}` };
    S.testCost += found.test.cost;
    const after = solve(page), now = after.inputs.find((d) => d.key === key);
    note(`Test finished: ${found.d.label} is about ${now.fmt(now.mid)}`);
    toast(`${found.d.label}: about ${now.fmt(now.mid)}. ${after.best.name === before ? "The suggestion stands." : "The suggestion has changed."}`);
  },
  checkNow(i) { const r = S.decisions[Number(i)]; r.checked = true; note(`Result checked: ${r.choice}`); },
  clearGuess(page) { for (const k of Object.keys(S.assume)) if (k.startsWith(page + "|")) delete S.assume[k]; toast("Back to the evidence."); },
} });

/* ---------- drawing ---------- */
const odds = (p) => (p > 0.99 ? "over 99%" : p < 0.01 ? "under 1%" : pct(p));   // 2,000 futures never show certainty
const TONE = { "Act now": "ok", "Test first": "v", "Lean this way": "v", Hold: "" };
const GRADE = ["", "Weak", "Fair", "Strong"];
function ranges(list, best) {
  const lo = Math.min(0, ...list.map((c) => c.low)), hi = Math.max(1, ...list.map((c) => c.high)), pos = (v) => (100 * (v - lo)) / (hi - lo);
  return (c) => `<div class="range" title="Bad case ${money(c.low)}, average ${money(c.mean)}, good case ${money(c.high)}"><u style="left:${pos(0)}%"></u><i class="${c === best ? "on" : ""}" style="left:${pos(c.low)}%;width:${Math.max(0.5, pos(c.high) - pos(c.low))}%"></i><b style="left:${pos(c.mean)}%"></b></div>`;
}
function dots(c) {
  const lo = Math.min(0, c.dots[0]), hi = Math.max(1, c.dots[19]), step = (hi - lo) / 14, piles = {};
  const marks = c.dots.map((v) => { const k = Math.min(13, Math.floor((v - lo) / step)), up = (piles[k] = (piles[k] || 0) + 1); return `<circle cx="${20 + k * 40 + 20}" cy="${150 - up * 17 + 6}" r="7.5" fill="${v > 0 ? "#ff4a1c" : "#8b807b"}"><title>${money(v)}</title></circle>`; }).join("");
  const tall = Math.max(...Object.values(piles)) * 17 + 14, zero = 20 + ((0 - lo) / (hi - lo)) * 560;
  return `<svg class="dots" viewBox="0 ${150 - tall} 600 ${tall + 28}" role="img" aria-label="Twenty equally likely results from ${money(c.dots[0])} to ${money(c.dots[19])}"><line x1="20" x2="580" y1="150" y2="150" stroke="#140e0c" stroke-width="1.5"/><line x1="${zero}" x2="${zero}" y1="${152 - tall}" y2="150" stroke="#140e0c" stroke-dasharray="4 4"/>${marks}<text x="20" y="170">${money(lo)}</text><text x="580" y="170" text-anchor="end">${money(hi)}</text></svg>`;
}
function swings(x) {
  const list = x.drivers.filter((v) => v.swing > 1), all = list.flatMap((v) => [v.lowEnd, v.highEnd, x.best.mean]), lo = Math.min(...all), hi = Math.max(...all, lo + 1), pos = (v) => (100 * (v - lo)) / (hi - lo);
  if (!list.length) return `<p class="muted">Nothing moves the result: the suggestion is to change nothing.</p>`;
  return list.map(({ d, lowEnd, highEnd, flip }) => { const a = Math.min(lowEnd, highEnd), b = Math.max(lowEnd, highEnd);
    return `<div class="swing"><span>${d.label}</span><div class="range" title="${money(a)} to ${money(b)}"><i class="on" style="left:${pos(a)}%;width:${Math.max(0.5, pos(b) - pos(a))}%"></i></div><small>${money(a)} to ${money(b)}${flip ? `. <b>Changes the answer</b> ${flip.below ? "below" : "above"} ${d.fmt(flip.value)}` : ""}</small></div>`; }).join("");
}
function against(x) {
  const weak = x.drivers.find((v) => v.flip);
  if (weak) return `If ${weak.d.label.toLowerCase()} is ${weak.flip.below ? "below" : "above"} ${weak.d.fmt(weak.flip.value)}, “${weak.flip.other.name}” is better.`;
  const bad = x.scenarios.filter((s) => !s.holds)[0];
  if (bad) return `If this happens, “${bad.other.name}” is better: ${bad.name.toLowerCase()}.`;
  return x.doNothing ? "No single input in its likely range makes acting worthwhile." : `No single input in its likely range changes the answer. The bad case is ${money(x.best.low)}.`;
}
function verdictPanel(x) {
  const b = x.best;
  return `<section class="verdict"><div class="ask"><h2>${x.question}</h2>${x.subjects ? `<label class="muted">Look at <select data-subject="${x.page}">${x.subjects.map(([k, l]) => `<option value="${esc(k)}"${k === x.subject ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>` : ""}
    <dl><div><dt>Decides</dt><dd>${x.owner}</dd></div><div><dt>By when</dt><dd>${x.due}</dd></div><div><dt>Goal</dt><dd>${x.goal}</dd></div></dl></div>
    <div class="answer"><p><span class="tag ${TONE[x.verdict]}">${x.verdict}</span>${why("The suggestion")}</p><h2>${b.name}</h2>
    ${x.doNothing ? `<p>No allowed choice is expected to do better ${x.period}.</p>` : `<p><b class="num">${signed(b.mean)}</b> expected ${x.period}, against “${x.choices[0].name.toLowerCase()}”.</p><p>Likely between <b>${money(b.low)}</b> and <b>${money(b.high)}</b>. It comes out ahead in <b>${odds(b.beats)}</b> of futures tried.</p>`}
    ${x.test ? `<p><b>Before you commit:</b> ${x.test.test.name.toLowerCase()}. It costs ${money(x.test.test.cost)}, takes ${x.test.test.days} day${x.test.test.days === 1 ? "" : "s"}, and is worth up to ${money(x.test.worth)}. <button class="small pri" data-act="runTest" data-arg="${x.page}:${x.test.d.key}">Run this test</button></p>` : ""}
    <p class="con"><b>Strongest reason not to:</b> ${against(x)}</p></div></section>`;
}
function choicesCard(x) {
  const draw = ranges(x.choices, x.best);
  return card("What are the choices?", table(["Choice", "Expected", "Bad to good case", "Ahead of doing nothing", "Up-front cost", "Days to know", "Can it be undone?"],
    x.choices.map((c, i) => [`${c === x.best ? "<b>" + c.name + "</b> <span class='tag ok'>Suggested</span>" : c.name}${c.breaks ? ` <span class="tag bad">${c.breaks}</span>` : ""}`, `<b>${i ? signed(c.mean) : "$0"}</b>`, i ? draw(c) + `<small class="muted">${money(c.low)} to ${money(c.high)}</small>` : "–", i ? odds(c.beats) : "–", money(c.cost), c.days || "–", c.undo]))
    + `<p class="muted">Judge by <select data-goal aria-label="Judge by"><option value="average"${S.goal === "average" ? " selected" : ""}>the best average</option><option value="safe"${S.goal === "safe" ? " selected" : ""}>the best bad case</option></select> Each choice is tried against the same ${num(FUTURES)} possible futures. The suggested one is the best of all in ${odds(x.won)} of them.</p>`
    + (x.blocked ? `<div class="alert"><span><b>What a rule costs:</b> “${x.blocked.name}” would do ${money(x.blocked.mean - x.best.mean)} better on average, but it is not allowed: ${x.blocked.breaks.toLowerCase()}. Check that the rule is still worth it.</span></div>` : ""));
}
function evidenceCard(x) {
  return card("What is this based on?", `<div class="ev">${x.inputs.map((d) => { const lo = Math.min(d.start[0], d.low), hi = Math.max(d.start[1], d.high);
    return `<div><label><span>${d.label}: <b>${d.fmt(d.mid)}</b>${d.moved ? " <em>your guess</em>" : ""}</span><input type="range" min="${Math.max(d.min ?? 0, lo)}" max="${hi}" step="${(hi - lo) / 100 || 1}" value="${d.mid}" data-assume="${d.id}"></label><small>${d.source}. Likely ${d.fmt(d.low)} to ${d.fmt(d.high)}. <span class="tag ${["", "bad", "v", "ok"][d.strength]}">${GRADE[d.strength]}</span></small></div>`; }).join("")}</div>
    <p class="muted">Move a slider if you know better. Everything on this page recalculates. ${x.inputs.some((d) => d.moved) ? `<button class="small" data-act="clearGuess" data-arg="${x.page}">Go back to the evidence</button>` : ""}</p>`);
}
function testsCard(x) {
  const list = x.drivers.filter((v) => v.test).sort((a, b) => b.worth - a.worth);
  return card("Is it worth finding out more?", table(["Unknown", "Test", "Cost", "Worth up to", ""], list.map((v) => [v.d.label, `${v.test.name} (${v.test.days} day${v.test.days === 1 ? "" : "s"})`, money(v.test.cost), money(v.worth),
    v.learned ? '<span class="tag ok">Done</span>' : `<button class="small${v.worth > v.test.cost ? " pri" : ""}" data-act="runTest" data-arg="${x.page}:${v.d.key}">Run</button>`])) + `<p class="muted">A test is worth running only if the answer could change the decision by more than it costs.</p>`);
}
const scenarioCard = (x) => card("What if things go differently?", table(["If this happens", "The suggestion gives", "Still the best?"], x.scenarios.map((s) => [s.name, signed(s.value), s.holds ? '<span class="tag ok">Yes</span>' : `<span class="tag bad">No</span> ${s.other.name}`])));
function mapCard(x) {
  const [levers, middle, outcome, outside] = x.map, col = (title, items, cls) => `<div class="${cls}"><small>${title}</small>${items.map((i) => `<span>${i}</span>`).join("")}</div>`;
  return card("How does it work?", `<div class="flow">${col("You choose", levers, "lev")}<i>→</i>${col("Which changes", middle, "mid")}<i>→</i>${col("Which gives", [outcome], "out")}</div><p class="muted"><b>Outside your control:</b> ${outside.join(", ").toLowerCase()}.</p>`);
}
const rulesCard = (x) => card("Rules and side effects", `<h3>Rules it keeps to</h3><ul>${x.rules.map((r) => `<li>${r}</li>`).join("")}</ul><h3>Side effects to plan for</h3><ul>${x.side.map((r) => `<li>${r}</li>`).join("")}</ul>`);
function decideCard(x) {
  const f = form(x.page), stop = x.drivers.find((v) => v.flip);
  return card("Make the decision", `<div class="form"><label>Your choice<select data-field="${x.page}:pick"><option value="">Choose one</option>${x.choices.map((c) => `<option value="${c.key}"${c.key === f.pick ? " selected" : ""}${c.breaks ? " disabled" : ""}>${esc(c.name)}${c.breaks ? " (breaks a rule)" : ""}</option>`).join("")}</select></label>
    <label>Your name<input data-field="${x.page}:who" maxlength="80" value="${esc(f.who)}"></label><label>Why (needed if you go against the suggestion)<input data-field="${x.page}:why" maxlength="200" value="${esc(f.why)}"></label></div>
    <p><button class="pri" data-act="decideNow" data-arg="${x.page}">Record my decision</button> <button data-act="sendNow" data-arg="${x.page}">Send for approval</button></p>
    <h3>After you decide</h3><ul>${x.watch.map((w) => `<li>Watch: ${w.toLowerCase()}</li>`).join("")}<li>${stop ? `Think again if ${stop.d.label.toLowerCase()} is ${stop.flip.below ? "below" : "above"} ${stop.d.fmt(stop.flip.value)}` : `Think again if the result falls below ${money(x.best.low)}`}</li></ul>`);
}
function trackCard(page) {
  const list = S.decisions.map((r, i) => ({ r, i })).filter(({ r }) => !page || r.page === page), done = list.filter(({ r }) => r.checked), inside = done.filter(({ r }) => r.actual >= Math.min(r.low, r.high) - 1 && r.actual <= r.high + 1).length;
  return card(page ? "Did past decisions work?" : "Did our decisions work?", table([...(page ? [] : ["Project"]), "Decision", "By", "Expected", "Real result", "In the likely range?"], list.slice(0, 8).map(({ r, i }) => [...(page ? [] : [r.module]), `${r.choice}${r.followed ? "" : ' <span class="tag v">Against the suggestion</span>'}`, esc(r.who), `${signed(r.mean)}<br><small class="muted">${money(r.low)} to ${money(r.high)}</small>`,
    r.checked ? `<b>${signed(r.actual)}</b>` : S.minute >= r.due ? `<button class="small pri" data-act="checkNow" data-arg="${i}">Check now</button>` : `<button class="small" data-act="checkNow" data-arg="${i}">Skip ahead</button>`,
    r.checked ? (r.actual >= r.low - 1 && r.actual <= r.high + 1 ? '<span class="tag ok">Yes</span>' : '<span class="tag bad">No</span>') : "Waiting"]))
    + (done.length ? `<p>${inside} of ${done.length} results fell in the likely range. About 8 in 10 should. Expected ${signed(done.reduce((a, { r }) => a + r.mean, 0))}, got <b>${signed(done.reduce((a, { r }) => a + r.actual, 0))}</b>.</p>` : `<p class="muted">Each decision keeps its forecast, so it can be checked against what really happened. Results here are simulated.</p>`));
}
/** The whole decision on one page: `now` shows the current numbers, `detail` the project's own working tools. */
function board(page, now, detail) {
  const x = solve(page);
  const sure = card("How sure are we?", x.doNothing ? `<p class="muted">The suggestion is to change nothing, so there is no result to forecast.</p>` : dots(x.best) + `<p class="muted">20 equally likely results for the suggested choice. ${x.best.dots.filter((v) => v > 0).length} of 20 come out ahead (orange).</p>`);
  return verdictPanel(x) + now + `<div class="grid wide">${choicesCard(x)}</div>`
    + `<div class="grid two"><div class="stack">${sure}${evidenceCard(x)}${mapCard(x)}${rulesCard(x)}</div><div class="stack">${card("What could change the answer?", swings(x))}${testsCard(x)}${scenarioCard(x)}</div></div>`
    + `<div class="grid">${decideCard(x)}</div><div class="grid wide">${trackCard(page)}</div>` + detail;
}
/** Every open decision side by side, biggest monthly value first. */
function queue() {
  const list = Object.keys(DECISIONS).map(solve).map((x) => ({ x, month: (x.best.mean / x.weeks) * 4.33 })).sort((a, b) => b.month - a.month), act = list.filter(({ x }) => !x.doNothing);
  return `<div class="grid wide">${card("Decisions waiting, biggest first", table(["Decision", "Suggestion", "Status", "Worth a month", "Ahead of doing nothing", "Evidence", "By when", ""], list.map(({ x, month }) => [x.question, `<b>${x.best.name}</b>`, `<span class="tag ${TONE[x.verdict]}">${x.verdict}</span>`, x.doNothing ? "–" : signed(month), x.doNothing ? "–" : odds(x.best.beats),
    x.evidence >= 2.4 ? "Strong" : x.evidence >= 1.8 ? "Fair" : "Weak", x.due, `<a href="#${x.page}">Open</a>`])) + `<p class="muted">${act.length} of ${list.length} decisions call for action. Together they are worth about ${money(act.reduce((a, { month }) => a + month, 0))} a month and need ${money(act.reduce((a, { x }) => a + x.best.cost, 0))} up front.</p>`)}</div><div class="grid wide">${trackCard()}</div>`;
}
