"use strict";

const $ = (selector) => document.querySelector(selector);
const form = $("#purchase-form");
const format = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });
const money = (value) => "PKR " + format.format(value);

const themeToggle = $("#theme-toggle");
const page = document.documentElement;

function applyTheme(enabled) {
  page.dataset.theme = enabled ? "dark" : "light";
  themeToggle.setAttribute("aria-pressed", String(enabled));
}

try {
  applyTheme(localStorage.getItem("motion-desk-theme") === "dark");
} catch {
  // The toggle still works in browsers that block storage.
}

themeToggle.addEventListener("click", () => {
  const enabled = page.dataset.theme !== "dark";
  applyTheme(enabled);
  try {
    localStorage.setItem("motion-desk-theme", page.dataset.theme);
  } catch {
    // The current page can still use the selected theme.
  }
});

// All calculations come from Python. The browser only displays them.
async function api(path, options) {
  const read = () => JSON.parse(localStorage.getItem("motion-desk-reviews") || "[]");
  if (path === "/api/settings") return {live_ai:false,example:{title:"Buy a packaging machine",investment:"600000",cash:"900000",monthly_sales:"100000",monthly_costs:"60000"}};
  if (path === "/api/meetings" && !options) return read().map(record => ({id:record.id,title:record.motion.title,decision:record.resolution.decision}));
  if (!options) {
    const record = read().find(item => item.id === decodeURIComponent(path.split("/").pop()));
    if (!record) throw new Error("This review is stored in the browser where it was created.");
    return record;
  }
  const motion = JSON.parse(options.body);
  motion.title = motion.title.trim();
  if (!motion.title) throw new Error("Enter a purchase name.");
  const cents = key => {
    let value = Number(motion[key]);
    if (!Number.isFinite(value) || value < 0 || value > 1e12) throw new Error("Enter valid purchase amounts.");
    return BigInt(Math.round(value * 100));
  };
  const cost = cents("investment"), cash = cents("cash"), expenses = cents("monthly_costs");
  if (cost < 100n) throw new Error("Enter an upfront cost of at least PKR 1.");
  const gain = cents("monthly_sales") - expenses, left = cash - cost;
  const paysBack = gain > 0n && cost <= 24n * gain;
  const hasBuffer = left >= 3n * expenses;
  const conditions = [];
  if (!paysBack) conditions.push("Bring payback within 24 months.");
  if (!hasBuffer) conditions.push("Keep enough cash for three months of the added costs.");
  let decision = "Approve", summary = "The purchase has a monthly gain, pays back within 24 months, and leaves enough cash.";
  if (left < 0n) {
    decision = "Decline";
    summary = "The upfront cost is more than the cash available.";
  } else if (gain <= 0n) {
    decision = "Decline";
    summary = "Extra monthly sales need to be higher than extra monthly costs.";
  } else if (conditions.length) {
    decision = "Approve with conditions";
    summary = conditions.join(" ");
  }
  const record = {
    id: crypto.randomUUID(), motion, resolution:{decision,summary},
    figures:{monthly_gain:Number(gain)/100,cash_left:Number(left)/100,payback_months:gain>0n?Number(cost)/Number(gain):null},
    reviews:[
      {name:"Finance",note:gain<=0n?"The purchase cannot pay for itself at the current sales and costs.":paysBack?"The estimated payback is within the 24-month target.":"Payback exceeds the 24-month target."},
      {name:"Cash",note:left<0n?"Cash available is less than the upfront cost.":hasBuffer?"Cash left covers at least three months of added costs.":"Cash left covers less than three months of added costs."},
      {name:"Sales",note:gain>0n?"Extra sales cover added costs and leave a monthly gain.":"Extra sales do not exceed added costs."}
    ]
  };
  localStorage.setItem("motion-desk-reviews", JSON.stringify([record,...read()]));
  return record;
}

function showReview(record) {
  $("#result-empty").hidden = true;
  $("#review-error").hidden = true;
  $("#review").hidden = false;
  $("#purchase-name").textContent = record.motion.title;
  $("#decision").textContent = record.resolution.decision;
  $("#decision").dataset.decision = record.resolution.decision;
  $("#explanation").textContent = record.resolution.summary;

  // Older reviews still open with their recorded decision and summary.
  const figures = record.figures;
  $("#figures").hidden = !figures;
  if (figures) {
    $("#monthly-gain").textContent = money(figures.monthly_gain);
    $("#cash-left").textContent = money(figures.cash_left);
    $("#payback").textContent = figures.payback_months === null
      ? "No payback at these estimates"
      : format.format(figures.payback_months) + " months";
  }
  $("#review-notes").hidden = !record.reviews?.length;
  $("#review-notes").open = false;
  $("#notes").replaceChildren(...(record.reviews || []).map(({ name, note }) => {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = name + " — ";
    item.append(label, note);
    return item;
  }));
  $("#ai-result").hidden = !record.ai_requested;
  $("#ai-text").textContent = record.ai_note || "The AI service was unavailable for this review. The decision and reviewer notes are ready.";
}

async function loadHistory() {
  const list = $("#history");
  const status = $("#history-status");
  try {
    const reviews = await api("/api/meetings");
    status.textContent = reviews.length ? "" : "No reviews saved yet.";
    list.replaceChildren(...reviews.map((review) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      const decision = document.createElement("span");
      link.href = "?meeting=" + encodeURIComponent(review.id);
      decision.textContent = review.decision;
      link.append(review.title, decision);
      item.append(link);
      return item;
    }));
  } catch {
    status.textContent = "Saved reviews could not be loaded. Try refreshing the page.";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = $("#purchase-fields");
  if (fields.disabled) return;
  const data = Object.fromEntries(new FormData(form));
  data.use_ai = $("#use-ai").checked;
  const status = $("#form-status");
  const error = $("#form-error");
  fields.disabled = true;
  $("#example").disabled = true;
  error.hidden = true;
  status.textContent = data.use_ai ? "Reviewing purchase and requesting an AI explanation…" : "Reviewing purchase…";
  status.hidden = false;
  try {
    const record = await api("/api/meetings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    showReview(record);
    history.replaceState(null, "", "?meeting=" + encodeURIComponent(record.id));
    $("#use-ai").checked = false;
    $("#result-panel").focus();
    await loadHistory();
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
  } finally {
    status.hidden = true;
    fields.disabled = false;
    $("#example").disabled = false;
  }
});

async function start() {
  void loadHistory();
  try {
    const settings = await api("/api/settings");
    $("#ai-option").hidden = !settings.live_ai;
    $("#example").disabled = false;
    $("#example").addEventListener("click", () => {
      for (const [key, value] of Object.entries(settings.example)) form.elements[key].value = value;
      $("#title").focus();
    });
  } catch {
    $("#form-error").textContent = "The example and AI settings could not be loaded. You can still enter a purchase.";
    $("#form-error").hidden = false;
  }
  const meeting = new URLSearchParams(location.search).get("meeting");
  if (meeting) {
    try {
      showReview(await api("/api/meetings/" + encodeURIComponent(meeting)));
    } catch (error) {
      $("#review-error").textContent = error.message;
      $("#review-error").hidden = false;
    }
  }
}

start();

