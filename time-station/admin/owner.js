"use strict";
const $ = (id) => document.getElementById(id);
const api = document.querySelector('meta[name="station-api"]').content;
const esc = (x) =>
  String(x ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const money = (x) =>
  x == null
    ? "—"
    : (x / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const date = (x) =>
  x
    ? new Date(x).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";
const size = 20;
let token = sessionStorage.ownerToken,
  generation = 0,
  timer,
  views = {},
  active = "All records",
  page = 0,
  shown = [],
  detailId = 0;
const paths = {
  "All records": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  Stations:
    "M3 8V4q0-1 1-1h4m8 0h4q1 0 1 1v4m0 8v4q0 1-1 1h-4m-8 0H4q-1 0-1-1v-4M7 7h4v4H7zm7 0h3v3h-3zM7 14h3v3H7zm7 0h3v3m-3 0h.1",
  Employers:
    "M3 21V5q0-2 2-2h10v18m0-12h6v12H3M7 7h1m3 0h.5M7 11h1m3 0h.5M7 15h1m3 0h.5M9 21v-2",
  Orders: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5",
  Subscriptions:
    "M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2zM2 9h20M6 15h4",
  collapse:
    "M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2zM9 3v18m8-12-3 3 3 3",
  logout: "M10 3H5q-2 0-2 2v14q0 2 2 2h5m-1-9h12m-5-5 5 5-5 5",
  refresh:
    "M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6",
  bell: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6",
  next: "M9 6l6 6-6 6",
};
function icon(name) {
  return (
    '<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[name] +
    '"/></svg>'
  );
}
for (const id of ["refresh", "logout", "bell", "collapse"])
  $(id).insertAdjacentHTML("afterbegin", icon(id));
$("search").insertAdjacentHTML("beforebegin", icon("search"));
const mobile = matchMedia("(max-width:720px)");
function compact(value) {
  $("portal").classList.toggle("compact", value);
  const label = value ? "Expand sidebar" : "Collapse sidebar";
  $("collapse").innerHTML = icon("collapse") + "<span>" + label + "</span>";
  $("collapse").title = label;
  $("collapse").setAttribute("aria-label", label);
  $("collapse").setAttribute("aria-expanded", String(!value));
}
function resetRail() {
  compact(mobile.matches || localStorage.ownerCompact === "true");
}
resetRail();
mobile.onchange = resetRail;
$("collapse").onclick = () => {
  const value = !$("portal").classList.contains("compact");
  compact(value);
  if (!mobile.matches) localStorage.ownerCompact = String(value);
};
function alerts(open) {
  $("alerts").hidden = !open;
  $("bell").setAttribute("aria-expanded", String(open));
}
$("bell").onclick = () => alerts($("alerts").hidden);
document.addEventListener("click", (e) => {
  if (!e.target.closest("#actions")) alerts(false);
  if (mobile.matches && !e.target.closest("aside")) compact(true);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!$("alerts").hidden) $("bell").focus();
    alerts(false);
    if (mobile.matches) compact(true);
  }
});
function notifications(rows) {
  $("alerts").innerHTML = "<b>Needs attention</b>";
  $("bell").classList.toggle("pending", !!rows.length);
  if (!rows.length)
    $("alerts").insertAdjacentHTML("beforeend", "<p>No outstanding items.</p>");
  for (const r of rows) {
    const b = document.createElement("button");
    b.innerHTML = label(
      r.title,
      r.status === "Paid" ? "Paid order · awaiting issuance" : r.status,
    );
    b.onclick = () => {
      alerts(false);
      $("bell").focus();
      details(r);
    };
    $("alerts").append(b);
  }
}

function lock(reason = "") {
  generation++;
  detailId++;
  clearTimeout(timer);
  token = null;
  delete sessionStorage.ownerToken;
  delete sessionStorage.ownerExpiry;
  views = {};
  shown = [];
  page = 0;
  active = "All records";
  alerts(false);
  $("details").close();
  for (const id of [
    "tabs",
    "results",
    "alerts",
    "summary",
    "record",
    "count",
    "filter",
    "sync",
  ])
    $(id).replaceChildren();
  $("search").value = "";
  $("portal").hidden = $("actions").hidden = true;
  $("login").hidden = false;
  $("credentials").reset();
  $("error").textContent = reason;
}
async function request(op, data = {}, key = token) {
  const r = await fetch(api + "/api/" + op, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(data),
    cache: "no-store",
    credentials: "omit",
  });
  if (r.status === 401 && key && key === token)
    lock("Session ended. Sign in again.");
  if (r.status === 429)
    throw Error("Too many requests. Try again in a minute.");
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Unable to load records.");
  return result;
}
function enter() {
  const remaining = Number(sessionStorage.ownerExpiry) - Date.now();
  if (!token || !(remaining > 0)) return lock();
  clearTimeout(timer);
  timer = setTimeout(() => lock("Session ended. Sign in again."), remaining);
  $("portal").hidden = $("actions").hidden = false;
  $("login").hidden = true;
  refresh();
}
$("credentials").onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button");
  btn.disabled = true;
  $("error").textContent = "";
  try {
    const result = await request(
      "ownerLogin",
      Object.fromEntries(new FormData(e.target)),
      null,
    );
    e.target.reset();
    token = sessionStorage.ownerToken = result.token;
    sessionStorage.ownerExpiry = result.until;
    enter();
  } catch (e) {
    $("error").textContent = e.message;
  } finally {
    btn.disabled = false;
  }
};
$("logout").onclick = async () => {
  const key = token;
  lock();
  try {
    await request("ownerLogout", {}, key);
  } catch {
    if (!token)
      $("error").textContent =
        "Signed out locally. Server sign-out could not be confirmed.";
  }
};
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
async function load(kind, version) {
  const rows = [];
  let cursor = null;
  do {
    const data = await request("ownerPage", { kind, cursor });
    if (version !== generation) throw Error("Session changed.");
    rows.push(...data.rows);
    cursor = data.next;
  } while (cursor);
  return rows;
}
function badge(s) {
  const color = ["Active", "Paid", "Issued"].includes(s)
    ? "good"
    : ["Awaiting payment", "Unpaid", "Pending"].includes(s)
      ? "warn"
      : ["Inactive", "On hold", "Refund recorded", "Disputed"].includes(s)
        ? "bad"
        : "";
  return '<span class="badge ' + color + '">' + esc(s) + "</span>";
}
const label = (a, b) => esc(a) + (b ? "<small>" + esc(b) + "</small>" : "");
const serials = (s) => s?.plates.map((p) => p.serial || p.tag).join(", ");
function entry(type, s, o, p) {
  const name = s?.profile?.business || o?.shipping.name;
  const email = s?.email || o?.shipping.email;
  const title =
    type === "Station"
      ? p.serial || p.tag
      : type === "Order"
        ? o.shipping.name
        : name || serials(s);
  const status = type === "Order" ? o.payment : s.status;
  const source = s?.retail ? "Retail" : o ? "Online" : "Direct";
  const subtitle = type === "Station" ? name || source : email;
  const summary =
    type === "Order"
      ? o.quantity +
        " " +
        (o.quantity === 1 ? "station" : "stations") +
        (o.issued ? " · Issued" : " · Not issued")
      : type === "Subscription"
        ? money(s.monthly) + "/mo"
        : type === "Station"
          ? source
          : serials(s);
  const time = type === "Order" ? o.created : s.created;
  const key = JSON.stringify([
    s,
    o,
    source,
    type,
    status,
    title,
    serials(s),
  ]).toLowerCase();
  return { type, s, o, p, title, subtitle, summary, status, time, key };
}
function populate(stations, orders) {
  const byTag = new Map(stations.map((s) => [s.tag, s]));
  const ordersByTag = new Map(
    orders.filter((o) => o.issued).map((o) => [o.issued, o]),
  );
  const accounts = stations.filter((s) => s.email);
  const plates = stations.flatMap((s) =>
    s.plates.map((p) => entry("Station", s, ordersByTag.get(s.tag), p)),
  );
  const purchases = orders.map((o) => entry("Order", byTag.get(o.issued), o));
  const employers = accounts.map((s) =>
    entry("Employer", s, ordersByTag.get(s.tag)),
  );
  const subscriptions = accounts.map((s) =>
    entry("Subscription", s, ordersByTag.get(s.tag)),
  );
  views = {
    "All records": [...plates, ...purchases, ...employers].sort(
      (a, b) => b.time - a.time,
    ),
    Stations: plates,
    Employers: employers,
    Orders: purchases,
    Subscriptions: subscriptions,
  };
  notifications([
    ...purchases.filter(
      (r) =>
        (r.status === "Paid" && !r.o.issued) ||
        ["Disputed", "On hold"].includes(r.status),
    ),
    ...subscriptions.filter((r) => ["Inactive", "On hold"].includes(r.status)),
  ]);
  $("tabs").replaceChildren();
  for (const name of Object.keys(views)) {
    const btn = document.createElement("button");
    btn.innerHTML = icon(name) + "<span>" + name + "</span>";
    btn.title = name;
    btn.setAttribute("aria-label", name);
    btn.onclick = () => {
      $("search").value = "";
      select(name);
      if (mobile.matches) compact(true);
    };
    $("tabs").append(btn);
  }
  select(active, $("filter").value);
}
async function refresh() {
  const version = ++generation;
  alerts(false);
  $("sync").textContent = "Loading records…";
  $("refresh").disabled = true;
  try {
    const [stations, orders] = await Promise.all([
      load("stations", version),
      load("orders", version),
    ]);
    if (version !== generation) return;
    populate(stations, orders);
    $("sync").textContent = "Updated " + new Date().toLocaleTimeString();
  } catch (e) {
    if (version === generation)
      $("sync").textContent = "Refresh failed. " + e.message;
  } finally {
    if (version === generation) $("refresh").disabled = false;
  }
}
$("refresh").onclick = refresh;
function select(tab, status = "") {
  active = tab;
  page = 0;
  $("title").textContent = active;
  $("search").placeholder = "Search " + active.toLowerCase();
  $("search").setAttribute("aria-label", $("search").placeholder);
  for (const b of $("tabs").children)
    b.setAttribute("aria-current", b.title === active ? "page" : "false");
  const rows = views[active];
  $("summary").textContent =
    active === "Orders"
      ? rows.filter((r) => r.status === "Paid").length + " paid"
      : active === "Subscriptions"
        ? rows.filter((r) => r.status === "Active").length + " active"
        : active === "Stations"
          ? rows.filter((r) => r.status === "Unclaimed").length + " unclaimed"
          : "";
  const options = [...new Set(views[active].map((x) => x.status))].sort();
  $("filter").replaceChildren(
    new Option("All statuses", ""),
    ...options.map((s) => new Option(s, s)),
  );
  if (options.includes(status)) $("filter").value = status;
  render();
}
function render() {
  const query = $("search")
    .value.trim()
    .toLowerCase()
    .replace(/^rt[ ]?([0-9a-f]{6})$/, "rt-$1");
  const filtered = (views[active] || []).filter(
    (r) =>
      (!$("filter").value || r.status === $("filter").value) &&
      r.key.includes(query),
  );
  const start = page * size;
  shown = filtered.slice(start, start + size);
  $("count").textContent = filtered.length
    ? start + 1 + "–" + (start + shown.length) + " of " + filtered.length
    : "0 records";
  $("prev").disabled = page === 0;
  $("next").disabled = start + size >= filtered.length;
  const headers = {
    Stations: ["Serial number", "Channel", "Issued"],
    Employers: ["Business", "Stations", "Kit issued"],
    Orders: ["Buyer", "Order total", "Ordered"],
    Subscriptions: ["Business", "Monthly plan", "Paid through"],
    "All records": ["Record", "Type", "Created"],
  }[active];
  $("results").innerHTML = shown.length
    ? "<table><thead><tr>" +
      [...headers, "Status", ""].map((x) => "<th>" + x + "</th>").join("") +
      "</tr></thead><tbody>" +
      shown
        .map((r, i) => {
          const second =
            active === "All records"
              ? r.type
              : active === "Orders"
                ? money(r.o.total)
                : r.summary;
          const sub =
            active === "Orders"
              ? r.subtitle + " · " + r.summary
              : r.type === "Station" && !r.s?.profile
                ? r.p.tag
                : r.subtitle;
          return (
            '<tr data-index="' +
            i +
            '"><td><button>' +
            esc(r.title) +
            "</button><small>" +
            esc(sub) +
            "</small></td><td>" +
            esc(second) +
            "</td><td>" +
            date(active === "Subscriptions" ? r.s.through : r.time) +
            "</td><td>" +
            badge(r.status) +
            "</td><td>" +
            icon("next") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>"
    : '<p class="empty">' +
      (query || $("filter").value
        ? "No matches. Try another search or status."
        : "No " +
          active.toLowerCase().replace("all records", "records") +
          " yet.") +
      "</p>";
}
$("prev").onclick = () => {
  page--;
  render();
};
$("next").onclick = () => {
  page++;
  render();
};
$("search").oninput = $("filter").onchange = () => {
  page = 0;
  render();
};
const info = (heading, fields) =>
  "<h3>" +
  esc(heading) +
  "</h3><dl>" +
  Object.entries(fields)
    .map(
      ([k, v]) => "<div><dt>" + esc(k) + "</dt><dd>" + esc(v) + "</dd></div>",
    )
    .join("") +
  "</dl>";
function details({ s, o, title, p }) {
  const current = ++detailId;
  let html = "<h2>" + esc(title) + "</h2>";
  if (s) {
    for (const plate of [...s.plates].sort(
      (a, b) => Number(b === p) - Number(a === p),
    ))
      html += info(
        plate.serial === title ? "Station" : plate.serial || "Station",
        {
          "Station ID": plate.tag,
          Channel: s.retail ? "Retail" : o ? "Online" : "Direct",
          Issued: date(s.created),
          Status: s.status,
        },
      );
    if (s.retail)
      html +=
        '<p class="note">In-store hardware payment is not tracked here.</p>';
    if (s.profile)
      html += info("Employer", {
        Business: s.profile.business,
        Owner: s.profile.owner,
        Email: s.email,
        Phone: s.profile.phone,
        Address: s.profile.address,
        "Payroll time zone": s.profile.zone,
        "Location check": s.radius ? s.radius + " ft" : "Off",
      });
    if (s.email)
      html += info("Subscription", {
        Access: s.status,
        "Monthly plan": money(s.monthly),
        "Paid through": date(s.through),
        "Subscription ID": s.sub,
        "Billing hold": s.hold ? "Yes" : "No",
        "Hardware hold": s.hardwareHold ? "Yes" : "No",
      });
    if (s.sub)
      html +=
        '<button data-kind="stations">View Stripe invoices</button><div id="stationsHistory"></div>';
  }
  if (o) {
    const a = o.shipping;
    html += info("Online order", {
      "Order ID": o.id,
      Ordered: date(o.created),
      Payment: o.payment,
      "Order total": money(o.total),
      "Shipping fee": money(o.freight),
      Quantity: o.quantity,
      Fulfillment: o.issued ? "Issued" : "Not issued",
      Buyer: a.name,
      Email: a.email,
      Shipping: [a.address, a.city, a.state, a.zip].join(", "),
      "Stripe checkout": o.checkout,
    });
    html +=
      '<button data-kind="orders">View Stripe payment</button><div id="ordersHistory"></div>';
  }
  $("record").innerHTML = html;
  for (const btn of $("record").querySelectorAll("button")) {
    btn.onclick = async () => {
      const kind = btn.dataset.kind,
        target = $(kind + "History");
      btn.disabled = true;
      target.textContent = "Checking Stripe…";
      try {
        const data = await request("ownerBilling", {
          kind,
          id: kind === "orders" ? o.id : s.id,
        });
        if (current !== detailId) return;
        target.innerHTML =
          (data.subscription
            ? info("Stripe subscription", {
                Status: data.subscription,
                "Cancellation scheduled": data.canceling ? "Yes" : "No",
              })
            : "") +
          data.items
            .map((item) =>
              info(date(item.date), {
                Status: item.status,
                Reference: item.id,
                ...(kind === "orders"
                  ? {
                      Total: money(item.amount),
                      Tax: money(item.tax),
                      Refunded: money(item.refunded),
                      Disputed: item.disputed ? "Yes" : "No",
                    }
                  : { Paid: money(item.amount), Remaining: money(item.due) }),
              }),
            )
            .join("") +
          (!data.items.length ? "No invoices found." : "") +
          (data.more ? "Showing the latest 100 invoices." : "");
      } catch (e) {
        target.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    };
  }
  $("details").showModal();
  $("details").scrollTop = 0;
}
$("results").onclick = (e) => {
  const row = e.target.closest("tr[data-index]");
  if (row) {
    row.querySelector("button").focus({ preventScroll: true });
    details(shown[+row.dataset.index]);
  }
};
$("close").onclick = () => $("details").close();
$("details").onclose = () => {
  $("record").replaceChildren();
  detailId++;
};
enter();
