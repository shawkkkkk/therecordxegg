const $ = (selector) => document.querySelector(selector);

const state = {
  site: null,
  leaderboard: [],
  totalRaisedUsd: null,
};

function safeExternalUrl(value) {
  if (!value || typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function configureLink(element, value, pendingLabel) {
  const url = safeExternalUrl(value);
  if (!url) {
    element.classList.add("is-disabled");
    element.setAttribute("aria-disabled", "true");
    element.removeAttribute("target");
    element.removeAttribute("rel");
    element.href = "#";
    const label = element.querySelector(".button-label");
    if (label) label.textContent = pendingLabel;
    return;
  }
  element.href = url.href;
  element.target = "_blank";
  element.rel = "noopener noreferrer";
  element.classList.remove("is-disabled");
  element.removeAttribute("aria-disabled");
}

function formatLikes(value) {
  if (!Number.isSafeInteger(value) || value < 0) return "POST COMING SOON";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(value).toUpperCase() + " LIKES";
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function renderSite() {
  const site = state.site;
  const hasXPost = Boolean(safeExternalUrl(site.xPostUrl));
  $("#like-count").textContent = Number.isSafeInteger(site.currentLikes) ? formatLikes(site.currentLikes) : (hasXPost ? "POST LIVE" : "POST COMING SOON");
  $("#record-target").textContent = `GOAL ${site.recordTargetLabel || "6.7M+"}`;
  configureLink($("#like-button"), site.xPostUrl, "X POST UNAVAILABLE");
  $("#like-button").hidden = !hasXPost;
  $(".progress-card").hidden = !hasXPost;

  const current = Number.isSafeInteger(site.currentLikes) ? site.currentLikes : 0;
  const target = Number.isSafeInteger(site.recordTarget) && site.recordTarget > 0 ? site.recordTarget : 6_700_001;
  const progress = Math.max(0, Math.min(100, current / target * 100));
  $("#progress-fill").style.width = `${progress}%`;
}

function validDonor(item) {
  return item && item.verified === true && ["xmoney", "site", "solana", "evm"].includes(item.route) &&
    typeof item.donor === "string" && item.donor.trim().length > 0 && item.donor.length <= 32 &&
    typeof item.eggName === "string" && item.eggName.trim().length > 0 && item.eggName.length <= 32 &&
    Number.isFinite(item.amountUsd) && item.amountUsd > 0 &&
    typeof item.verifiedAt === "string" && Number.isFinite(Date.parse(item.verifiedAt));
}

function renderImpact() {
  const tracker = $(".impact-tracker");
  if (state.site?.showImpact === false || !Number.isFinite(state.totalRaisedUsd) || state.totalRaisedUsd < 0) {
    tracker.hidden = true;
    return;
  }

  tracker.hidden = false;
  const totalRaised = state.totalRaisedUsd;
  const estimatedMeals = Math.floor(Math.round(totalRaised * 100) / 80);
  $("#total-raised").textContent = formatCurrency(totalRaised);
  $("#estimated-meals").textContent = new Intl.NumberFormat("en-US").format(estimatedMeals);
}

function renderLeaderboard() {
  const list = $("#donor-list");
  list.replaceChildren();
  const donors = state.site?.showLeaderboard === false
    ? []
    : state.leaderboard.filter(validDonor).sort((a, b) => b.amountUsd - a.amountUsd || Date.parse(a.verifiedAt) - Date.parse(b.verifiedAt)).slice(0, 10);
  $("#empty-state").hidden = donors.length > 0;

  donors.forEach((donor, index) => {
    const item = document.createElement("li");
    item.className = "donor";

    const main = document.createElement("div");
    main.className = "donor-main";
    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = String(index + 1).padStart(2, "0");
    const eggName = document.createElement("span");
    eggName.className = "egg-name";
    eggName.textContent = donor.eggName.trim();
    main.append(rank, eggName);

    const identity = document.createElement("span");
    identity.className = "donor-identity";
    const name = document.createElement("span");
    name.className = "donor-name";
    name.textContent = donor.donor.trim();
    identity.append(name);

    const amount = document.createElement("span");
    amount.className = "donor-amount";
    amount.textContent = formatCurrency(donor.amountUsd);
    item.append(main, identity, amount);
    list.append(item);
  });
}

async function loadData() {
  try {
    const [siteResponse, leaderboardResponse, stripeResponse] = await Promise.all([
      fetch("/api/site-status", { cache: "no-store" }),
      fetch("/data/leaderboard.json", { cache: "no-store" }),
      fetch("/api/contributions", { cache: "no-store" }).catch(() => null),
    ]);
    if (!siteResponse.ok || !leaderboardResponse.ok) throw new Error("Campaign data unavailable");
    const site = await siteResponse.json();
    const leaderboard = await leaderboardResponse.json();
    state.site = site;
    const staticDonors = Array.isArray(leaderboard.donors) ? leaderboard.donors : [];
    const manualTotalUsd = typeof leaderboard.totalRaisedUsd === "number" ? leaderboard.totalRaisedUsd : null;
    const stripeLeaderboard = stripeResponse?.ok ? await stripeResponse.json() : { donors: [] };
    const stripeDonors = Array.isArray(stripeLeaderboard.donors) ? stripeLeaderboard.donors : [];
    // Manual entries and the manual baseline exclude live Stripe checkout receipts.
    const stripeTotalUsd = stripeLeaderboard.stripeStatus === "ok" && Number.isFinite(stripeLeaderboard.stripeTotalUsd)
      ? stripeLeaderboard.stripeTotalUsd : null;
    state.totalRaisedUsd = manualTotalUsd !== null && stripeTotalUsd !== null
      ? (Math.round(manualTotalUsd * 100) + Math.round(stripeTotalUsd * 100)) / 100
      : manualTotalUsd;
    state.leaderboard = [...staticDonors, ...stripeDonors];
    renderSite();
    renderImpact();
    renderLeaderboard();
  } catch {
    state.site = { campaignStatus: "Pre-launch", recordTarget: 6_700_001, recordTargetLabel: "6.7M+" };
    renderSite();
    renderImpact();
    renderLeaderboard();
  }
}

const dialog = $("#contribution-dialog");
const amountInput = $("#amount");
const presetAmountButtons = [...document.querySelectorAll(".amount-option[data-amount]")];
const customAmountButton = $("#custom-amount-button");

function markSelectedAmount(value, customSelected = false) {
  presetAmountButtons.forEach((button) => {
    const selected = button.dataset.amount === value;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  customAmountButton.classList.toggle("is-selected", customSelected);
  customAmountButton.setAttribute("aria-pressed", String(customSelected));
}

presetAmountButtons.forEach((button) => {
  button.addEventListener("click", () => {
    amountInput.value = button.dataset.amount;
    markSelectedAmount(button.dataset.amount);
  });
});

customAmountButton.addEventListener("click", () => {
  amountInput.value = "";
  markSelectedAmount("", true);
  amountInput.focus();
});

amountInput.addEventListener("input", () => {
  const matchingPreset = presetAmountButtons.find((button) => button.dataset.amount === amountInput.value);
  markSelectedAmount(matchingPreset?.dataset.amount || "", !matchingPreset);
});
$("#direct-button").addEventListener("click", () => dialog.showModal());
$("#dialog-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

$("#contribution-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = $("#form-status");
  const highValueLink = $("#high-value-link");
  const checkoutButton = $("#checkout-button");
  highValueLink.hidden = true;
  const donor = $("#donor-name").value.trim() || "Anonymous";
  const donorEmail = $("#donor-email").value.trim();
  const eggName = $("#egg-name").value.trim();
  const amount = $("#amount").value.trim();
  const validEmail = donorEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(donorEmail);
  const validAmount = /^\d+(?:\.\d{1,2})?$/.test(amount) && Number.isFinite(Number(amount)) && Number(amount) >= 1;
  if (!eggName || eggName.length > 32 || !validEmail || !validAmount || !$("#public-consent").checked) {
    status.textContent = "Check the email, name, amount, and leaderboard consent before continuing.";
    return;
  }
  checkoutButton.disabled = true;
  status.textContent = "Opening secure Stripe checkout…";
  try {
    const response = await fetch("/api/create-checkout-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ donor, donorEmail, eggName, amount, consent: true }),
    });
    const payload = await response.json();
    if (!response.ok) {
      status.textContent = payload.error || "Secure checkout is unavailable.";
      const highValueUrl = safeExternalUrl(payload.highValueUrl);
      if (payload.code === "bank_transfer_required" && highValueUrl) {
        highValueLink.href = highValueUrl.href;
        highValueLink.hidden = false;
      }
      return;
    }
    const checkout = safeExternalUrl(payload.url);
    if (!checkout) throw new Error("Invalid checkout URL");
    window.location.assign(checkout.href);
  } catch {
    status.textContent = "Secure checkout is temporarily unavailable. Please try again.";
  } finally {
    checkoutButton.disabled = false;
  }
});

async function showPaymentResult() {
  const query = new URLSearchParams(window.location.search);
  const paymentState = query.get("payment");
  if (paymentState !== "success" && paymentState !== "cancelled") return;
  const banner = $("#payment-banner");
  banner.hidden = false;
  if (paymentState === "cancelled") {
    banner.textContent = "Checkout was cancelled. No payment was submitted.";
  } else {
    banner.textContent = "Verifying the Stripe checkout…";
    const sessionId = query.get("session_id");
    try {
      const response = await fetch(`/api/checkout-status?session_id=${encodeURIComponent(sessionId || "")}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error("Unverified checkout");
      if (payload.status === "paid") await loadData();
      banner.textContent = payload.status === "paid"
        ? "Payment confirmed. Your verified contribution will appear on the leaderboard."
        : "Payment submitted. Your leaderboard entry appears after Stripe confirms settlement.";
    } catch {
      banner.textContent = "We could not verify that checkout. No contribution will appear unless Stripe confirms settlement.";
    }
  }
  window.history.replaceState({}, "", `${window.location.pathname}${window.location.hash}`);
}

document.querySelectorAll(".copy-wallet").forEach((button) => {
  button.addEventListener("click", async () => {
    const address = document.getElementById(button.dataset.wallet);
    const status = $("#wallet-copy-status");
    if (!address || !status) return;
    try {
      await navigator.clipboard.writeText(address.textContent.trim());
      status.textContent = `${button.dataset.wallet === "solana-address" ? "Solana" : "EVM"} address copied.`;
    } catch {
      status.textContent = "Could not copy automatically. Select the address and copy it manually.";
    }
  });
});

$("#year").textContent = new Date().getFullYear();
loadData().then(showPaymentResult);
