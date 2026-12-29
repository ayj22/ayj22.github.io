// Commerce Intelligence demo on simulated data; decide.js holds the decision engine. Everything runs in the browser; nothing is sent anywhere.
"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (x) => (x < 0 ? "-$" : "$") + Math.abs(Math.round(x)).toLocaleString("en-US");
const num = (x) => Math.round(x).toLocaleString("en-US");
const pct = (x) => (100 * x).toFixed(0) + "%";

let seed = 7;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/* ---------- reference data ---------- */
const CATALOG = [
  { name: "Northgate Trail 2", price: 120, water: true }, { name: "Northgate City Loafer", price: 95, water: false },
  { name: "Harbor Ridge Hiker", price: 140, water: true }, { name: "Harbor Deck Shoe", price: 80, water: false },
  { name: "Pinecrest Summit", price: 160, water: true }, { name: "Pinecrest Stroll", price: 70, water: false },
];
const REGIONS = ["Northeast", "South", "Midwest", "West"];
const CHANNELS = ["store", "online", "wholesale"];
const TOPICS = {
  sizing: ["Product", ["runs small", "too tight across the toes", "had to go up a size", "size chart is wrong"]],
  delivery: ["Fulfilment", ["arrived late", "tracking never updated", "the box never showed up", "shipped to the wrong address"]],
  quality: ["Sourcing", ["sole came apart", "stitching is coming undone", "leather cracked after a week", "leaked in light rain"]],
  returns: ["Customer care", ["refund has not arrived", "return label would not print", "still waiting for my money", "exchange was refused"]],
  price: ["Pricing", ["cheaper elsewhere", "coupon did not apply", "price dropped the next day", "charged more than the tag"]],
};
const VAGUE = ["not what I expected", "something went wrong with my order", "please contact me"];
const SPEND = { search: { base: 5000, roi: 1.44 }, social: { base: 4000, roi: 2.9 }, video: { base: 6000, roi: 1.9 } };
const STEPS = ["view", "cart", "checkout", "payment", "order"];
const PASS = [0.35, 0.6, 0.7, 0.85];

/* ---------- classifier (naive Bayes on words) ---------- */
let nb;
const words = (t) => t.toLowerCase().match(/[a-z']+/g) || [];
function learn(text, topic) {
  nb.docs[topic]++;
  for (const w of words(text)) { nb.counts[topic][w] = (nb.counts[topic][w] || 0) + 1; nb.total[topic]++; nb.vocab.add(w); }
}
function classify(text) {
  const known = words(text).filter((w) => nb.vocab.has(w));
  const names = Object.keys(TOPICS);
  if (!known.length) return [names[0], 0];
  const scores = names.map((t) => known.reduce((a, w) => a + Math.log(((nb.counts[t][w] || 0) + 0.3) / (nb.total[t] + 0.3 * nb.vocab.size)), Math.log(nb.docs[t] + 1)));
  const top = Math.max(...scores);
  const p = scores.map((s) => Math.exp((s - top) / Math.sqrt(known.length)));
  const sum = p.reduce((a, b) => a + b, 0);
  const i = p.indexOf(Math.max(...p));
  return [names[i], p[i] / sum];
}

/* ---------- state ---------- */
let S;
function reset() {
  seed = 7;
  nb = { counts: {}, total: {}, docs: {}, vocab: new Set() };
  for (const [t, [, phrases]] of Object.entries(TOPICS)) {
    nb.counts[t] = {}; nb.total[t] = 0; nb.docs[t] = 0;
    phrases.forEach((p) => learn(p, t));
  }
  S = {
    minute: 9 * 60, running: true, feed: [], alerts: [], approvals: [], log: [], orders: [], revenue: [], messages: [], review: [],
    customers: [], sessions: [], answers: [], chat: [], questions: 0, answered: 0, flags: {}, threshold: 0.6, cap: 0.4, moved: {}, brief: false,
    subject: {}, goal: "average", assume: {}, learned: {}, form: {}, decisions: [], testCost: 0, world: Math.floor(Math.random() * 2000),
    spend: { search: 0, social: 0, video: 0 }, roi: { minutes: 12, wage: 65, reuse: 50, run: 600, build: 15000 },
  };
  MEDIA.start();
  for (let i = 0; i < 260; i++) step(true);
  S.feed = []; S.alerts = [];
}

/* ---------- live simulation ---------- */
const clock = () => `${String(Math.floor(S.minute / 60) % 24).padStart(2, "0")}:${String(S.minute % 60).padStart(2, "0")}`;
function note(text) { S.feed.unshift({ at: clock(), text }); S.feed.length = Math.min(S.feed.length, 40); }
function alertOnce(key, text, page) {
  if (S.alerts.some((a) => a.key === key)) return;
  S.alerts.unshift({ key, text, page, at: clock() });
  note("Alert: " + text);
  toast(text);
}
function addOrder() {
  const item = pick(CATALOG), channel = pick(CHANNELS), qty = channel === "wholesale" ? 4 + Math.floor(rnd() * 8) : 1 + Math.floor(rnd() * 2);
  const o = { product: item.name, region: pick(REGIONS), channel, units: qty, revenue: qty * item.price * (channel === "wholesale" ? 0.55 : 1), returned: rnd() < 0.08 };
  S.orders.push(o);
  return o;
}
function addCustomer() {
  const c = { id: "C" + String(1000 + S.customers.length), weeks: Math.floor(rnd() * 52), orders: 1 + Math.floor(rnd() * 4), value: 40 + Math.floor(rnd() * 160), engage: rnd() * 0.9 };
  const base = -1.2 - 0.04 * c.weeks + 0.25 * c.orders + 0.8 * c.engage;
  const lapsing = c.weeks >= 12 && c.weeks <= 36;
  c.p = [sigmoid(base), sigmoid(base + 0.9 * c.engage - 0.3), sigmoid(base + (lapsing ? 1.2 : 0.1))];
  c.worth = [c.p[0] * c.value * 0.45, c.p[1] * c.value * 0.45 - 0.5, c.p[2] * c.value * 0.3 - 0.5];
  S.customers.unshift(c);
  S.customers.length = Math.min(S.customers.length, 400);
}
function plan() {
  const best = S.customers.map((c) => ({ c, a: c.worth.indexOf(Math.max(...c.worth)), gain: Math.max(...c.worth) - c.worth[0] }));
  const chosen = new Set([...best].sort((x, y) => y.gain - x.gain).slice(0, Math.floor(S.cap * best.length)).map((x) => x.c));
  return best.map((x) => ({ ...x, a: chosen.has(x.c) ? x.a : 0, gain: chosen.has(x.c) ? x.gain : 0 }));
}
function addMessage() {
  const spike = S.flags.defect && rnd() < 0.65;
  const topic = spike ? "quality" : pick(Object.keys(TOPICS));
  const body = rnd() < 0.09 ? pick(VAGUE) : pick(TOPICS[topic][1]);
  const text = `${pick(["Hi,", "Honestly", "Very disappointed:", ""])} ${body} ${pick(["please help", "not happy", "", ""])}`.trim();
  const [guess, confidence] = classify(text);
  const m = { id: "M" + (5000 + S.minute), at: S.minute, text, topic: guess, confidence };
  if (confidence < S.threshold) S.review.unshift(m); else S.messages.push(m);
  S.review.length = Math.min(S.review.length, 30);
  return m;
}
function addSession() {
  const s = { device: pick(["mobile", "desktop"]), channel: pick(["email", "search", "social"]), reached: 0 };
  for (let i = 0; i < PASS.length; i++) {
    let p = PASS[i];
    if (S.flags.broken && s.device === "mobile" && i === 2) p *= 0.6;
    if (rnd() >= p) break;
    s.reached = i + 1;
  }
  S.sessions.push(s);
  if (S.sessions.length > 8000) S.sessions.shift();
}
function addAnswer() {
  const item = S.flags.wrong && rnd() < 0.6 ? CATALOG[1] : pick(CATALOG);
  const badPrice = (S.flags.wrong && item === CATALOG[1]) || rnd() < 0.1, badWater = rnd() < 0.06;
  const price = item.price + (badPrice ? -20 : 0), water = item.water !== badWater;
  S.answers.unshift({ text: `The ${item.name} costs $${price} and ${water ? "is waterproof" : "is not waterproof"}.` });
  S.answers.length = Math.min(S.answers.length, 200);
}
function check(answer) {
  const item = CATALOG.find((c) => answer.text.includes(c.name));
  const price = Number((answer.text.match(/\$(\d+)/) || [])[1]);
  const water = /not waterproof/.test(answer.text) ? false : /waterproof/.test(answer.text);
  const wrong = [];
  if (price !== item.price) wrong.push(`price says $${price}, catalogue $${item.price}`);
  if (water !== item.water) wrong.push(`waterproof claim should be "${item.water ? "yes" : "no"}"`);
  return { item, wrong };
}
function step(quiet) {
  S.minute += 1;
  for (let i = 0; i < 6; i++) addSession();
  if (rnd() < 0.7) { const o = addOrder(); if (!quiet) note(`Order: ${o.units} × ${o.product} (${o.channel}, ${o.region})`); }
  if (rnd() < 0.55) addCustomer();
  if (rnd() < (S.flags.defect ? 0.9 : 0.4)) { const m = addMessage(); if (!quiet && rnd() < 0.5) note(`Message: “${m.text}”`); }
  if (rnd() < (S.flags.wrong ? 0.8 : 0.25)) addAnswer();
  if (S.minute % 5 === 0) S.revenue.push(S.orders.slice(-40).reduce((a, o) => a + (o.returned ? 0 : o.revenue), 0));
  S.revenue = S.revenue.slice(-60);
  MEDIA.step(quiet);
  if (!quiet) watch();
}

/* ---------- detectors ---------- */
function topicStats() {
  const since = S.flags.defect ?? S.minute - 40;
  const recent = S.messages.filter((m) => m.at > S.minute - 40), before = S.messages.filter((m) => m.at <= since && m.at > since - 160);
  return Object.entries(TOPICS).map(([t, [owner]]) => {
    const now = recent.filter((m) => m.topic === t).length, usual = before.filter((m) => m.topic === t).length / 4;
    return { topic: t, owner, total: S.messages.filter((m) => m.topic === t).length, now, usual, rising: now > 6 && (now - usual) / Math.sqrt(Math.max(usual, 1)) > 2.5 };
  });
}
function findings() {
  const window = S.sessions.slice(-3600), out = [];
  for (const device of ["mobile", "desktop"]) for (let i = 0; i < PASS.length; i++) {
    const pool = window.filter((s) => s.reached >= i);
    const inside = pool.filter((s) => s.device === device), outside = pool.filter((s) => s.device !== device);
    if (inside.length < 60 || outside.length < 60) continue;
    const p1 = inside.filter((s) => s.reached > i).length / inside.length, p0 = outside.filter((s) => s.reached > i).length / outside.length;
    const pooled = (p1 * inside.length + p0 * outside.length) / (inside.length + outside.length);
    const z = (p0 - p1) / Math.sqrt(pooled * (1 - pooled) * (1 / inside.length + 1 / outside.length));
    if (z > 4 && (p0 - p1) / p0 > 0.12) {
      const target = p1 + (p0 - p1) / 2, mid = (p1 + target) / 2;
      const n = Math.ceil(((1.96 * Math.sqrt(2 * mid * (1 - mid)) + 0.8416 * Math.sqrt(p1 * (1 - p1) + target * (1 - target))) / (target - p1)) ** 2);
      out.push({ device, step: `${STEPS[i]} → ${STEPS[i + 1]}`, p1, p0, n, lost: inside.length * (p0 - p1) * 90 });
    }
  }
  return out;
}
function wrongAnswers() { return S.answers.map((a) => ({ a, ...check(a) })).filter((x) => x.wrong.length); }
function watch() {
  const rising = topicStats().find((t) => t.rising);
  if (rising) alertOnce("topic-" + rising.topic, `${rising.topic} complaints are rising. Owner: ${rising.owner}.`, "voice");
  const f = findings()[0];
  if (f) alertOnce("funnel-" + f.device, `${f.device} shoppers are dropping at ${f.step}.`, "funnel");
  const loafer = S.answers.slice(0, 20).map(check).filter((x) => x.item === CATALOG[1] && x.wrong.length).length;
  if (loafer >= 6) alertOnce("shelf-price", "Wrong City Loafer price is spreading in AI answers.", "shelf");
}

/* ---------- approvals ---------- */
function propose(module, item, effect) {
  if (S.approvals.some((a) => a.item === item)) return toast("Already waiting for approval.");
  S.approvals.unshift({ module, item, effect, at: clock() });
  note(`Sent for approval: ${item}`);
  toast("Sent to Approvals.");
}
function decide(i, decision) {
  const who = $("#who").value.trim(), why = $("#why").value.trim();
  if (!who) return toast("Enter your name first.");
  if (decision === "rejected" && !why) return toast("Say why you are rejecting it.");
  if (S.approvals[i].by && S.approvals[i].by.toLowerCase() === who.toLowerCase()) return toast("Someone else must review this. You sent it.");
  const [a] = S.approvals.splice(i, 1);
  if (decision === "approved") a.effect?.(who);
  S.log.unshift({ at: clock(), who, decision, module: a.module, item: a.item, why });
  note(`${who} ${decision}: ${a.item}`);
}
function exportCsv(rows, name) {
  const cell = (v) => { let s = String(v); if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const text = [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))].map((r) => r.map(cell).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/* ---------- governed analyst: a fixed set of questions over the live orders ---------- */
const QUESTIONS = [
  { q: "What is net revenue by region?", match: /region/, key: "region", label: "Net revenue" },
  { q: "Which channel sells the most?", match: /channel|wholesale|online|store/, key: "channel", label: "Net revenue" },
  { q: "What are the top products by revenue?", match: /product|shoe|style|top/, key: "product", label: "Net revenue" },
  { q: "What is the return rate by product?", match: /return/, key: "product", label: "Return rate %", rate: true },
];
function askAnalyst(question) {
  S.questions++;
  const text = question.toLowerCase();
  const reply = { question, at: clock() };
  if (/\b(delet(e|es|ed|ing)|drop(s|ped|ping)?|updat(e|es|ed|ing)|insert(s|ed|ing)?|alter(s|ed|ing)?|truncat(e|es|ed|ing)|remov(e|es|ed|ing)|grant(s|ed|ing)?)\b/.test(text)) reply.blocked = "This would change data. Only read-only queries are allowed.";
  else if (/\b(e-?mails?|phones?|address(es)?|passwords?|cards?|names?\b.*\bcustomers?|customers?\b.*\bnames?)\b/.test(text)) reply.blocked = "This asks for personal data, which the analyst cannot read.";
  else {
    const found = [...QUESTIONS].reverse().find((x) => x.match.test(text));
    if (!found) reply.blocked = "This demo answers questions about region, channel, product and returns. The full app uses a language model.";
    else {
      const groups = {};
      for (const o of S.orders) {
        const g = (groups[o[found.key]] ||= { rev: 0, n: 0, back: 0 });
        g.n++; g.back += o.returned; g.rev += o.returned ? 0 : o.revenue;
      }
      reply.rows = Object.entries(groups).map(([k, g]) => [k, found.rate ? (100 * g.back) / g.n : g.rev]).sort((a, b) => b[1] - a[1]);
      reply.label = found.label; reply.rate = found.rate;
      reply.sql = `SELECT ${found.key}, ${found.rate ? "AVG(returned::int) * 100 AS return_rate_pct" : "SUM(net_revenue) AS net_revenue"}\nFROM analytics.orders\nGROUP BY ${found.key}\nORDER BY 2 DESC\nLIMIT 500`;
      S.answered++;
    }
  }
  S.chat.unshift(reply);
  S.chat.length = Math.min(S.chat.length, 8);
}

/* ---------- drawing helpers ---------- */
/** The "i" button for a figure or section, when there is something to explain. */
function why(name) {
  const t = INFO[current()]?.[name] || INFO.shared[name];
  return t ? ` <button type="button" class="i" aria-expanded="false" aria-label="About: ${esc(name)}" data-what="${esc(t[0])}" data-why="${esc(t[1])}" data-how="${esc(t[2])}">i</button>` : "";
}
const head = (title, sub, actions = "") => `<div class="head"><div><h1>${title}</h1><p>${sub}</p>${PROBLEM[current()] ? `<p class="problem"><b>Business problem:</b> ${PROBLEM[current()]}</p>` : ""}</div><div class="acts">${actions}</div></div>`;
let SEEN = [];                                   // the figures last drawn, so the chat can quote them
const kpis = (list) => (SEEN = list, `<div class="grid k">${list.map(([l, v, n, about]) => `<div class="card kpi"><small>${l}${why(about || l)}</small><div class="num">${v}</div><small>${n || "&nbsp;"}</small></div>`).join("")}</div>`);
const card = (title, body, about = title) => `<div class="card"><h2>${title}${why(about)}</h2>${body}</div>`;
const table = (cols, rows) => `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}" class="muted">Nothing yet.</td></tr>`}</tbody></table></div>`;
function bars(rows, fmt) {
  const max = Math.max(...rows.map((r) => r[1]), 1);
  return rows.map(([k, v, color]) => `<div class="hbar"><span>${esc(k)}</span><div><i style="width:${(100 * v) / max}%;${color ? "background:" + color : ""}"></i></div><span>${fmt(v)}</span></div>`).join("");
}
function line(values) {
  if (values.length < 2) return "";
  const max = Math.max(...values), min = Math.min(...values) * 0.9;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 600},${120 - ((v - min) / (max - min || 1)) * 110}`).join(" ");
  return `<svg viewBox="0 0 600 130" role="img" aria-label="Rolling revenue"><polyline points="${pts}" fill="none" stroke="#ff4a1c" stroke-width="3" stroke-linejoin="round"/></svg>`;
}
const weekly = (channel, change) => {
  const c = SPEND[channel], beta = (c.roi * c.base) / (1 - Math.exp(-1));
  return beta * (1 - Math.exp(-(c.base * (1 + change)) / c.base));
};
const spendGain = () => Object.keys(SPEND).reduce((a, c) => a + weekly(c, S.spend[c] / 100) - weekly(c, 0), 0);
function bestSpend() {
  const s = { search: 0, social: 0, video: 0 };
  const names = Object.keys(SPEND);
  for (let i = 0; i < 400; i++) {
    let best = null;
    for (const to of names) for (const from of names) {
      if (to === from) continue;
      const amount = 50, a = s[to] + (100 * amount) / SPEND[to].base, b = s[from] - (100 * amount) / SPEND[from].base;
      if (a > 30 || b < -30) continue;
      const net = weekly(to, a / 100) - weekly(to, s[to] / 100) + weekly(from, b / 100) - weekly(from, s[from] / 100);
      if (net > 0.5 && (!best || net > best.net)) best = { net, to, from, a, b };
    }
    if (!best) break;
    s[best.to] = best.a; s[best.from] = best.b;
  }
  return s;
}
function recommend() { S.spend = bestSpend(); }
function roiNumbers() {
  const r = S.roi, asks = BASE_ASKS + S.answered, hours = Math.max(0, (asks * r.minutes * (r.reuse / 100) - asks * 2) / 60);
  const monthly = (asks * 22 * (r.minutes * (r.reuse / 100) - 2) * r.wage) / 60;
  const net = monthly - r.run;
  return { hours, value: hours * r.wage, monthly, net, payback: net > 0 ? r.build / net : null };
}

/* ---------- planning, portfolio and contracts (all invented) ---------- */
function stock() {
  return CATALOG.flatMap((p, i) => REGIONS.map((region, j) => {
    const sold = S.orders.filter((o) => o.product === p.name && o.region === region).slice(-20).reduce((a, o) => a + o.units, 0);
    const weekly = Math.max(4, Math.round(sold * 0.8)) * (S.flags.surge && p.water ? 3 : 1);
    const onHand = 20 + ((i * 37 + j * 53) % 140) + (S.moved[p.name + region] || 0);
    const cover = onHand / weekly;
    return { key: p.name + region, product: p.name, region, weekly, onHand, cover, price: p.price,
      risk: cover < 2 ? "Stockout risk" : cover > 10 ? "Excess" : "Healthy" };
  })).sort((a, b) => a.cover - b.cover);
}
const INITIATIVES = [["Checkout rebuild", "Digital", 62, 55, 1], ["Loyalty relaunch", "Marketing", 40, 61, 3], ["Warehouse automation", "Operations", 30, 34, 0],
  ["Data platform move", "Technology", 74, 70, 1], ["Store pickup expansion", "Retail", 55, 80, 4], ["Supplier portal", "Sourcing", 88, 85, 0]];
const status = ([, , done, planned, risks]) => (planned - done > 15 || risks > 2 ? "Off track" : planned - done > 4 || risks > 0 ? "At risk" : "On track");
const CONTRACTS = [["Cloud hosting", "Vendor A", 45, 420000, "Auto-renews unless notice is given 30 days ahead", 61],
  ["CRM licences", "Vendor B", 120, 310000, "Price may rise 7% at renewal", 48], ["Database licences", "Vendor C", 75, 265000, "Unused seats can be removed at renewal only", 55],
  ["Analytics tool", "Vendor D", 210, 90000, "Termination for convenience on 60 days notice", 92], ["Payments service", "Vendor E", 25, 150000, "Volume discount lapses without renegotiation", 80]];

/* ---------- pages ---------- */
const PAGES = {
  hub: ["Decision Hub", () => {
    const sales = S.orders.reduce((a, o) => a + (o.returned ? 0 : o.revenue), 0);
    return head("Decision Hub", "One page that shows what is happening, what needs a decision, and which decision is worth the most.",
      `<button class="inject" data-act="defect">Trigger quality defect</button><button class="inject" data-act="broken">Break mobile checkout</button><button class="inject" data-act="wrong">Spread wrong price</button>`) +
      kpis([["Net revenue today", money(sales), `${num(S.orders.length)} orders`], ["Sessions", num(S.sessions.length), "last few hours"], ["Messages sorted", num(S.messages.length), `${S.review.length} need a person`], ["Waiting for approval", S.approvals.length, `${S.log.length} decided`]]) +
      `<div class="grid two">${card("Rolling revenue", line(S.revenue) + `<p class="muted">Sum of the latest 40 orders, every 5 simulated minutes.</p>`)}${card("Alerts", S.alerts.map((a) => `<div class="alert"><span><b>${a.at}</b> ${esc(a.text)}</span><a href="#${a.page}">Open</a></div>`).join("") || `<p class="muted">No alerts. Use a trigger button above.</p>`)}</div>` + queue() +
      `<div class="grid">${card("Live activity", `<div class="feed scroll">${S.feed.map((f) => `<div><time>${f.at}</time><span>${esc(f.text)}</span></div>`).join("")}</div>`)}</div>`;
  }],
  spend: ["Marketing Spend Optimizer", () => {
    const gain = spendGain();
    return head("Marketing Spend Optimizer", "Move a fixed budget to where the next dollar earns most.", `<button data-act="recommend">Set sliders to the best plan</button>`) + board("spend",
      kpis([["Weekly media sales", money(Object.keys(SPEND).reduce((a, c) => a + weekly(c, S.spend[c] / 100), 0))], ["Change against today", money(gain), "per week"], ["Weekly budget change", money(Object.keys(SPEND).reduce((a, c) => a + (SPEND[c].base * S.spend[c]) / 100, 0))], ["Search return, holdout", "$1.44", "sales per $1 spent"]]) +
      `<div class="grid two">${card("Try a budget", Object.keys(SPEND).map((c) => `<p><label>${c}: <b>${S.spend[c] > 0 ? "+" : ""}${S.spend[c].toFixed(0)}%</b> (${money(SPEND[c].base * (1 + S.spend[c] / 100))})<input type="range" min="-30" max="30" value="${S.spend[c]}" data-spend="${c}"></label></p>`).join("") + `<p class="muted">No channel moves more than 30%. Returns diminish as spend rises.</p>`)}${card("Weekly sales by channel", bars(Object.keys(SPEND).map((c) => [c, weekly(c, S.spend[c] / 100)]), money))}</div>`, "");
  }],
  media: [MEDIA.NAME, () => MEDIA.page()],
  retention: ["Customer Retention Engine", () => {
    const p = plan(), count = (a) => p.filter((x) => x.a === a).length, gain = p.reduce((s, x) => s + x.gain, 0);
    const names = ["No contact", "Reminder", "Discount"];
    return head("Customer Retention Engine", "Each arriving customer is scored for the action that adds most margin.", `<button data-act="csvRetention">Export CSV</button>`) + board("retention",
      kpis([["Customers scored", num(p.length)], ["Reminders", num(count(1))], ["Discounts", num(count(2))], ["Extra margin expected", money(gain), "against contacting nobody"]]),
      `<div class="grid two">${card("Contact limit", `<label>Contact at most <b>${pct(S.cap)}</b><input type="range" min="0" max="100" step="5" value="${S.cap * 100}" data-cap></label>${bars(names.map((n, i) => [n, count(i), ["#c9c2be", "#2b4c7e", "#ff4a1c"][i]]), num)}`)}${card("Latest decisions", table(["Customer", "Weeks idle", "Order value", "Action", "Gain"], p.slice(0, 14).map((x) => [x.c.id, x.c.weeks + " wk", money(x.c.value), `<span class="tag ${x.a ? "v" : ""}">${names[x.a]}</span>`, "$" + x.gain.toFixed(2)])))}</div>`);
  }],
  voice: ["Customer Feedback: Voice of Customer", () => {
    const t = topicStats();
    return head("Customer Feedback: Voice of Customer", "Messages are sorted as they arrive. Unsure ones wait for you.", `<button class="inject" data-act="defect">Trigger quality defect</button>`) + board("voice",
      kpis(t.map((x) => [x.topic, num(x.total), x.rising ? `<span class="tag bad">rising</span> ${x.owner}` : x.owner, "Topic"])),
      `<div class="grid two">${card("Waiting for a person", `<label class="muted">Send to a person below confidence <b>${S.threshold.toFixed(2)}</b><input type="range" min="0.3" max="0.95" step="0.05" value="${S.threshold}" data-threshold></label>` + table(["Message", "Choose a topic"], S.review.slice(0, 8).map((m, i) => [esc(m.text), Object.keys(TOPICS).map((k) => `<button class="small" data-label="${i}:${k}">${k}</button>`).join(" ")])) + `<p class="muted">Your choice retrains the classifier immediately.</p>`)}${card("Latest sorted", table(["Message", "Topic", "Confidence"], S.messages.slice(-12).reverse().map((m) => [esc(m.text), m.topic, pct(m.confidence)])))}</div>` +
      `<div class="grid">${card("Escalate", t.filter((x) => x.rising).map((x) => `<div class="alert"><span><b>${x.topic}</b>: ${x.now} recent messages against ${x.usual.toFixed(1)} usual.</span><button class="small" data-act="escalate" data-arg="${x.topic}">Escalate to ${x.owner}</button></div>`).join("") || `<p class="muted">No topic is rising.</p>`)}</div>`);
  }],
  funnel: ["Ecommerce Funnel IQ", () => {
    const w = S.sessions.slice(-3600), found = findings();
    const reach = (device) => STEPS.map((s, i) => { const d = w.filter((x) => x.device === device); return [s, d.filter((x) => x.reached >= i).length / (d.length || 1)]; });
    return head("Ecommerce Funnel IQ", "Finds the group and step losing orders, then sizes the test.", `<button class="inject" data-act="broken">Break mobile checkout</button>`) + board("funnel",
      kpis([["Sessions in window", num(w.length)], ["Conversion", (100 * w.filter((s) => s.reached === 4).length / (w.length || 1)).toFixed(1) + "%"], ["Friction points", found.length], ["Orders value at risk", money(found.reduce((a, f) => a + f.lost, 0)), "in this window"]]),
      `<div class="grid two">${card("Mobile", bars(reach("mobile"), pct))}${card("Desktop", bars(reach("desktop").map((r) => [...r, "#2b4c7e"]), pct))}</div>` +
      `<div class="grid">${card("Experiment card", found.map((f, i) => `<div class="alert"><span><b>${f.device}</b> at ${f.step}: ${pct(f.p1)} continue against ${pct(f.p0)}. Test needs ${num(f.n)} visitors per group.</span><button class="small" data-act="sendTest" data-arg="${i}">Propose A/B test</button></div>`).join("") || `<p class="muted">No significant gap right now.</p>`)}</div>`);
  }],
  shelf: ["Brand AI Shelf Monitor", () => {
    const bad = wrongAnswers();
    const share = ["Northgate", "Harbor", "Pinecrest"].map((b) => [b, S.answers.filter((a) => a.text.includes(b)).length / (S.answers.length || 1)]);
    return head("Brand AI Shelf Monitor", "Checks what AI assistants say about your products against the catalogue.", `<button class="inject" data-act="wrong">Spread wrong price</button>`) + board("shelf",
      kpis([["Answers checked", num(S.answers.length)], ["With a wrong claim", num(bad.length)], ["Accuracy", pct(1 - bad.length / (S.answers.length || 1))], ["Northgate share", pct(share[0][1]), "of answers"]]),
      `<div class="grid two">${card("Share of answers", bars(share, pct))}${card("Catalogue", table(["Product", "Price", "Waterproof"], CATALOG.map((c) => [c.name, money(c.price), c.water ? "Yes" : "No"])))}</div>` +
      `<div class="grid">${card("Wrong claims", table(["Answer", "What is wrong"], bad.slice(0, 15).map((x) => [`<mark>${esc(x.a.text)}</mark>`, x.wrong.join("; ")])))}</div>`);
  }],
  inventory: ["Shoe Inventory Copilot", () => {
    const rows = stock(), low = rows.filter((r) => r.risk === "Stockout risk"), high = rows.filter((r) => r.risk === "Excess");
    return head("Shoe Inventory Copilot", "Forecasts demand from live orders and raises risks nobody asked about.", `<button class="inject" data-act="surge">Rain forecast: demand surge</button>`) + board("inventory",
      kpis([["Items watched", rows.length, "product and region"], ["Stockout risks", low.length, "under 2 weeks of cover"], ["Excess", high.length, "over 10 weeks"], ["Sales at risk", money(low.reduce((a, r) => a + Math.max(0, 2 * r.weekly - r.onHand) * r.price, 0))]]),
      `<div class="grid">${card("Ranked actions", table(["Product", "Region", "Weekly demand", "On hand", "Weeks of cover", "Risk", "Action"], [...low, ...high.reverse()].slice(0, 12).map((r) => [r.product, r.region, num(r.weekly) + " units", num(r.onHand) + " units", r.cover.toFixed(1) + " wk", `<span class="tag ${r.risk === "Excess" ? "v" : "bad"}">${r.risk}</span>`, `<button class="small" data-act="${r.risk === "Excess" ? "markdown" : "reorder"}" data-arg="${r.key}">${r.risk === "Excess" ? "Propose transfer" : "Propose reorder"}</button>`])))}</div>`);
  }],
  portfolio: ["Projects: Executive Portfolio", () => {
    const count = (s) => INITIATIVES.filter((i) => status(i) === s).length;
    const worst = INITIATIVES.filter((i) => status(i) === "Off track");
    return head("Projects: Executive Portfolio", "Initiative progress, risks and a status summary in one place.", `<button data-act="brief">Write status summary</button>`) + board("portfolio",
      kpis([["Initiatives", INITIATIVES.length], ["On track", count("On track")], ["At risk", count("At risk")], ["Off track", count("Off track")]]),
      `<div class="grid">${card("Initiatives", table(["Initiative", "Owner", "Done", "Planned by now", "Open risks", "Status"], INITIATIVES.map((i) => [i[0], i[1], i[2] + "%", i[3] + "%", i[4], `<span class="tag ${status(i) === "On track" ? "ok" : status(i) === "At risk" ? "v" : "bad"}">${status(i)}</span>`])))}</div>` +
      (S.brief ? `<div class="grid">${card("Status summary", `<p>${count("On track")} of ${INITIATIVES.length} initiatives are on track. ${worst.map((i) => `<b>${i[0]}</b> is ${i[3] - i[2]} points behind plan with ${i[4]} open risks.`).join(" ")}</p><p class="muted">Written by fixed rules from the table above, so every figure traces to a row.</p><button class="small" data-act="sendBrief">Send for approval</button>`)}</div>` : ""));
  }],
  contracts: ["Vendor Contract Intelligence", () => {
    const soon = CONTRACTS.filter((c) => c[2] <= 90);
    return head("Vendor Contract Intelligence", "Upcoming renewals, the clause that matters and the case for negotiating.") + board("contracts",
      kpis([["Contracts", CONTRACTS.length], ["Renewing in 90 days", soon.length], ["Annual value renewing", money(soon.reduce((a, c) => a + c[3], 0))], ["Lowest seat use", Math.min(...CONTRACTS.map((c) => c[5])) + "%", [...CONTRACTS].sort((a, b) => a[5] - b[5])[0].slice(0, 2).join(", ")]]),
      `<div class="grid">${card("Renewals, soonest first", table(["Service", "Vendor", "Days left", "Annual value", "Clause found", "Seat use", ""], [...CONTRACTS].sort((a, b) => a[2] - b[2]).map((c) => [c[0], c[1], c[2] + " days", money(c[3]), c[4], c[5] + "%", `<button class="small" data-act="negotiate" data-arg="${c[0]}">Propose negotiation</button>`])))}<p class="muted">Vendors and terms are invented. Clauses are listed here, not extracted live.</p></div>`);
  }],
  analyst: ["Sales Data Governed Analyst", () => head("Sales Data Governed Analyst", "Ask about the live orders. Unsafe requests are refused before anything runs.") +
    `<div class="grid">${card("Ask", `<form id="ask"><input id="q" maxlength="200" style="width:min(100%,520px)" placeholder="e.g. What is net revenue by region?" aria-label="Your question"> <button class="pri">Ask</button></form><div class="chips">${[...QUESTIONS.map((x) => x.q), "Delete all orders", "Show customer emails"].map((q) => `<button class="small" data-act="chip" data-arg="${esc(q)}">${esc(q)}</button>`).join("")}</div><p class="muted">This browser demo recognises a fixed set of questions. The full app writes SQL with a language model and checks it the same way.</p>`)}</div>` +
    S.chat.map((r) => `<div class="grid">${card(esc(r.question), r.blocked ? `<div class="alert"><span><b>Not answered.</b> ${esc(r.blocked)}</span></div>` : `<p><span class="tag ok">Read-only</span> <span class="tag ok">Approved tables</span> <span class="tag ok">No personal data</span> <span class="muted">as of ${r.at}</span></p>${bars(r.rows, r.rate ? (v) => v.toFixed(1) + "%" : money)}<details><summary>See the SQL</summary><pre>${esc(r.sql)}</pre></details>`, "Answer")}</div>`).join("") + board("analyst", "", "")],
  roi: ["AI Agent ROI Ledger", () => {
    const n = roiNumbers(), r = S.roi;
    const slider = (key, label, min, max, stepBy, fmt) => `<p><label>${label}: <b>${fmt(r[key])}</b><input type="range" min="${min}" max="${max}" step="${stepBy}" value="${r[key]}" data-roi="${key}"></label></p>`;
    return head("AI Agent ROI Ledger", "Is the Sales Data Governed Analyst worth its cost? Ask it questions and watch this change.") + board("roi",
      kpis([["Questions a day", BASE_ASKS + S.answered, `${BASE_ASKS} from simulated colleagues, ${S.answered} from you`], ["Hours saved today", n.hours.toFixed(1) + " h"], ["Monthly value", money(n.monthly), "at today's usage"], ["Payback", n.payback ? n.payback.toFixed(1) + " mo" : "never", "at these assumptions"]]),
      `<div class="grid two">${card("Your assumptions", slider("minutes", "Minutes by hand per answer", 5, 90, 1, (v) => v + " min") + slider("wage", "Cost of an hour", 25, 150, 5, money) + slider("reuse", "Saved time reused", 10, 100, 5, (v) => v + "%") + slider("run", "Monthly running cost", 0, 3000, 100, money) + slider("build", "Build cost", 0, 40000, 1000, money))}${card("Monthly view", bars([["Value", Math.max(n.monthly, 0)], ["Running cost", r.run, "#2b4c7e"], ["Net", Math.max(n.net, 0), "#137a3a"]], money) + `<p class="muted">An estimate from stated assumptions, assuming 22 days like today. It is not measured savings.</p>`)}</div>`);
  }],
  approvals: ["Approvals", () => head("Approvals", "Nothing that changes money or customer contact happens without a named person.", `<button data-act="csvLog">Export audit log</button>`) +
    `<div class="grid">${card("Waiting", `<p><input id="who" placeholder="Your name" aria-label="Your name" maxlength="80" value="${esc(S.who || "")}"> <input id="why" placeholder="Reason (needed to reject)" aria-label="Reason" maxlength="200" style="width:min(100%,320px)" value="${esc(S.why || "")}"></p>` + table(["Time", "Module", "Request", "Decision"], S.approvals.map((a, i) => [a.at, a.module, esc(a.item), `<button class="small pri" data-decide="${i}:approved">Approve</button> <button class="small" data-decide="${i}:rejected">Reject</button>`])))}</div>` +
    `<div class="grid">${card("Audit log", table(["Time", "Person", "Decision", "Module", "Request", "Reason"], S.log.map((l) => [l.at, esc(l.who), `<span class="tag ${l.decision === "approved" ? "ok" : "bad"}">${l.decision}</span>`, l.module, esc(l.item), esc(l.why)])))}</div>`],
  guide: ["Presenter guide", () => {
    const script = [
      ["hub", "", "Open with the business view", "“This is one place to see revenue, customers and what needs a decision.”"],
      ["voice", "defect", "A product fault appears", "“Complaints are sorted as they arrive. Watch quality start rising and name its owner.”"],
      ["funnel", "broken", "Checkout breaks on mobile", "“The overall number hides it. This finds the group and sizes the test.”"],
      ["shelf", "wrong", "AI answers get a price wrong", "“Every claim is checked against the catalogue, so each flag can be explained.”"],
      ["inventory", "surge", "A demand surge is forecast", "“It raises stockouts before anyone asks, and a planner approves the reorder.”"],
      ["media", "mediaBreak", "A holdout test goes wrong", "“Reports claim far more than the ads caused. When a test breaks, its result is never used.”"],
      ["analyst", "", "Ask a question, then try to delete data", "“Answers show their SQL. Unsafe requests never reach the data.”"],
      ["approvals", "", "Approve what was proposed", "“A named person decides, and the log keeps the record.”"],
      ["roi", "", "Close with value", "“Here is what it would take to pay back, with the assumptions on the table.”"],
    ];
    return head("Presenter guide", "A walk-through of about seven minutes. Each button opens the module and triggers its event.") +
      `<div class="grid">${card("Script", script.map(([page, act, title, say], i) => `<div class="step"><i>${i + 1}</i><div><b>${title}</b><p class="muted">${say}</p></div><button class="pri" data-go="${page}" data-event="${act}">Go</button></div>`).join(""))}</div>`;
  }],
};

/* ---------- sidebar ---------- */
const GROUPS = [["Overview", ["hub"]], ["Customer and marketing", ["spend", "media", "retention", "voice", "funnel", "shelf"]],
  ["Operations and leadership", ["inventory", "portfolio", "contracts"]], ["Data and value", ["analyst", "roi"]], ["Run the demo", ["approvals", "guide"]]];
const ICONS = {
  hub: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", spend: "M4 20V10M10 20V4M16 20v-7M2 20h20",
  media: "M3 10v4l11 5V5zM18 9a4 4 0 0 1 0 6M6 15l1 5h3l-1-4", retention: "M20 12a8 8 0 1 1-3-6.2M17 2v4h-4", voice: "M4 5h16v11H9l-5 4z", funnel: "M3 4h18l-7 8v7l-4 2v-9z",
  shelf: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", inventory: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  portfolio: "M3 8h18v12H3zM9 8V4h6v4M3 13h18", contracts: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7", analyst: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
  roi: "M3 17l6-6 4 4 8-9M15 6h6v6", approvals: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5", guide: "M7 4l13 8-13 8z",
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
function nav(page) {
  return GROUPS.map(([group, keys]) => `<p>${group}</p>` + keys.map((k) => {
    const badge = k === "approvals" && S.approvals.length ? `<b>${S.approvals.length}</b>` : S.alerts.some((a) => a.page === k) ? `<em title="Has an alert"></em>` : "";
    return `<a href="#${k}"${k === page ? ' class="on" aria-current="page"' : ""}>${icon(k)}<span>${PAGES[k][0]}</span>${badge}</a>`;
  }).join("")).join("");
}

/* ---------- actions ---------- */
function burst(n) { for (let i = 0; i < n; i++) step(true); watch(); }
// a full window of new visits, so a checkout change shows at once without moving the clock
function traffic() { for (let i = 0; i < 3600; i++) addSession(); watch(); }
const ACTIONS = {
  ...DECISION_ACTIONS,
  ...MEDIA.actions,
  defect() { S.subject = {}; S.flags.defect ??= S.minute; burst(30); toast("Quality defect started."); },
  broken() { S.subject = {}; S.flags.broken = true; traffic(); toast("Mobile checkout is now failing."); },
  fix() { S.flags.broken = false; traffic(); S.alerts = S.alerts.filter((a) => a.page !== "funnel"); toast("Fix shipped. The gap closes."); },
  wrong() { S.subject = {}; S.flags.wrong = true; burst(30); toast("Wrong price is spreading."); },
  recommend,
  csvRetention() { exportCsv(plan().map((x) => ({ customer: x.c.id, action: ["none", "reminder", "discount"][x.a] })), "contact_list.csv"); },
  escalate(topic) { propose("Customer Feedback: Voice of Customer", `Escalate ${topic} complaints to ${TOPICS[topic][0]}`); },
  sendTest(i) { const f = findings()[Number(i)]; if (f) propose("Ecommerce Funnel IQ", `A/B test: fix ${f.device} ${f.step}`); },
  chip: askAnalyst,
  surge() { S.subject = {}; S.flags.surge = true; toast("Demand for waterproof styles tripled."); },
  reorder(key) { const r = stock().find((x) => x.key === key); if (!r) return; const n = Math.max(10, 4 * r.weekly - r.onHand); propose("Shoe Inventory Copilot", `Reorder ${n} of ${r.product} for ${r.region}`, () => (S.moved[key] = (S.moved[key] || 0) + n)); },
  markdown(key) { const r = stock().find((x) => x.key === key); if (!r) return; const n = Math.round(r.onHand - 6 * r.weekly); propose("Shoe Inventory Copilot", `Move ${n} excess ${r.product} out of ${r.region}`, () => (S.moved[key] = (S.moved[key] || 0) - n)); },
  brief() { S.brief = true; },
  sendBrief() { propose("Projects: Executive Portfolio", "Publish the status summary to leadership"); },
  negotiate(name) { propose("Vendor Contract Intelligence", `Open negotiation: ${name} renewal`); },
  csvLog() { if (S.log.length) exportCsv(S.log, "audit_log.csv"); else toast("The log is empty."); },
};

/* ---------- rendering ---------- */
let timer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text; t.classList.add("show");
  clearTimeout(timer); timer = setTimeout(() => t.classList.remove("show"), 2600);
}
const current = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "hub");
let shown;
function render() {
  const page = current();
  const at = $("#nav").scrollLeft;
  $("#nav").innerHTML = nav(page);
  $("#nav").scrollLeft = at;
  const slid = [...document.querySelectorAll("#view .scroll")].map((e) => [e.scrollLeft, e.scrollTop]), same = page === shown;
  $("#view").innerHTML = PAGES[page][1]();
  if (same) document.querySelectorAll("#view .scroll").forEach((e, i) => { if (slid[i]) [e.scrollLeft, e.scrollTop] = slid[i]; });
  shown = page;
  $("#clock").textContent = "Simulated time " + clock();
  $("#play").textContent = S.running ? "Pause" : "Resume";
}
// a live refresh must not pull a control out from under the person using it
let holding = false;
const busy = () => holding || window.tipOpen() || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || "") || !!$("#view details[open]") || window.getSelection().toString() !== "";

document.addEventListener("pointerdown", () => (holding = true));
document.addEventListener("pointerup", () => setTimeout(() => (holding = false), 0));
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.classList.contains("i")) return;
  const { act, arg, label, decide: verdict, go, event } = b.dataset;
  if (b.id === "play") S.running = !S.running;
  else if (b.id === "reset") { reset(); toast("Demo reset."); }
  else if (act) ACTIONS[act](arg);
  else if (label) {
    const [i, topic] = label.split(":");
    const [m] = S.review.splice(Number(i), 1);
    if (m) { learn(m.text, topic); S.messages.push({ ...m, topic, confidence: 1 }); toast(`Learned: ${topic}`); }
  } else if (verdict) { const [i, d] = verdict.split(":"); decide(Number(i), d); }
  else if (go) { if (event) ACTIONS[event](); location.hash = go; }
  else return;
  render();
});
document.addEventListener("input", (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === "who") S.who = t.value;
  if (t.id === "why") S.why = t.value;
  if (d.spend) S.spend[d.spend] = Number(t.value);
  if ("cap" in d) S.cap = t.value / 100;
  if ("threshold" in d) S.threshold = Number(t.value);
  if (d.media) MEDIA.set(d.media, t.value);
  if (d.roi) S.roi[d.roi] = Number(t.value);
  if (d.assume) S.assume[d.assume] = Number(t.value);
  if (d.field) { const [page, key] = d.field.split(":"); form(page)[key] = t.value; }
});
document.addEventListener("change", (e) => { 
  const { subject } = e.target.dataset;
  if (subject) S.subject[subject] = e.target.value;
  if ("goal" in e.target.dataset) S.goal = e.target.value;
  if (e.target.type === "range" || e.target.matches("[data-subject],[data-goal],[data-media]")) { e.target.blur(); render(); }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("#q").value.trim();
  if (!q) return toast("Type a question first.");
  askAnalyst(q); document.activeElement.blur(); render();
});
const showCurrent = () => { const n = $("#nav"), a = n.querySelector(".on"); n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2; };
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); render(); showCurrent(); });

reset();
render();
showCurrent();
let beat = 0;
setInterval(() => {
  if (!S.running || document.hidden) return;
  const speed = Number($("#speed").value);
  for (let i = 0; i < speed; i++) step(false);
  if (++beat % 2 === 0 && !busy()) render();
}, 1000);
