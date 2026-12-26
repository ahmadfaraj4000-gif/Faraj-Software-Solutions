const $ = (id) => document.getElementById(id);
const main = $("main"),
  path = location.pathname.replace(/\/$/, ""),
  params = new URLSearchParams(location.search);
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const money = (n) => "$" + (n / 100).toFixed(2);
const field = (name, label, type = "text", extra = "") =>
  `<label>${label}<input name="${name}" type="${type}" required ${extra}></label>`;
const button = (label, id, style = "") =>
  `<button id="${id}" type="button" class="${style}">${label}</button>`;
const form = (html, submit) =>
  `<form id="form">${html}<button>${submit}</button></form>`;
const actions = {
  in: "Clock in",
  lunch: "Start lunch",
  resume: "End lunch",
  out: "Clock out",
};
const states = { off: "Off shift", working: "Clocked in", lunch: "On lunch" };
let zone,
  week = 0,
  tab = "Timesheet";
const fmt = (time, options) =>
  new Date(time).toLocaleString("en-US", { timeZone: zone, ...options });
const time = (t) => fmt(t, { hour: "numeric", minute: "2-digit" });
const day = (t) => fmt(t, { month: "short", day: "numeric" });
const local = (t) =>
  new Date(t)
    .toLocaleString("sv-SE", { timeZone: zone })
    .slice(0, 16)
    .replace(" ", "T");
async function api(op, data = {}) {
  const cloud =
    document.querySelector('meta[name="station-api"]')?.content || "";
  const device = ["pair", "clock", "punch"].includes(op);
  const storage = device ? localStorage : sessionStorage;
  const key = device ? "stationDevice" : "stationEmployer";
  const auth = cloud && storage.getItem(key);
  const r = await fetch(cloud + "/api/" + op, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: "Bearer " + auth } : {}),
    },
    body: JSON.stringify(data),
  });
  if (r.status === 429) throw Error("Too many requests. Please wait a minute.");
  const result = await r.json();
  if (result.error) throw Error(result.error);
  if (cloud && result.token) storage.setItem(key, result.token);
  if (cloud && op === "logout") storage.removeItem(key);
  return result.value;
}
function fail(e) {
  if (!$("message"))
    panel("Time Station", "Unable to continue", '<a href="/">Return home</a>');
  $("message").textContent = e.message;
  $("message").scrollIntoView({ block: "nearest" });
}
function listen(id, fn, event = "click") {
  $(id).addEventListener(event, async (e) => {
    e.preventDefault();
    const el = e.currentTarget,
      btn =
        el.querySelector("button[type=submit]") ||
        el.querySelector("button") ||
        el;
    btn.disabled = true;
    if ($("message")) $("message").textContent = "";
    try {
      await fn(el);
    } catch (e) {
      fail(e);
    } finally {
      btn.disabled = false;
    }
  });
}
const submit = (fn) =>
  listen("form", (el) => fn(Object.fromEntries(new FormData(el))), "submit");
function panel(step, title, html) {
  document.title = title + " | Reimage Tech";
  main.className = "panel";
  main.innerHTML = `<span class="eyebrow">${esc(step)}</span><h1>${esc(title)}</h1>${html}<div class="error" role="alert" id="message"></div>`;
  scrollTo(0, 0);
}
function gps() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation)
      return reject(Error("Location requires a secure browser connection."));
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) =>
        resolve({
          lat: coords.latitude,
          lon: coords.longitude,
          accuracy: coords.accuracy,
          time: timestamp,
        }),
      () =>
        reject(
          Error("Allow precise location in browser settings, then try again."),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}
const mobileCheckout = matchMedia("(max-width: 800px)");
async function pay(session, summary, complete, shipping = null) {
  const compact = mobileCheckout.matches && shipping;
  const savedForm = compact ? Array.from(main.childNodes) : null;
  const billingAddress = compact
    ? {
        name: shipping.name,
        address: {
          line1: shipping.address,
          city: shipping.city,
          state: shipping.state.toUpperCase(),
          postal_code: shipping.zip,
          country: "US",
        },
      }
    : null;
  if (session.reload) return location.reload();
  panel(
    "Secure checkout",
    "Payment",
    (compact
      ? button("‹  Shipping details", "editShipping", "link mobile-back")
      : "") +
      '<div class="purchase payment-layout"><section class="billing-section">' +
      (compact
        ? '<label class="same-address"><input type="checkbox" id="sameBilling" checked>Use shipping address for billing</label>'
        : "") +
      '<div id="billingWrap"><h3>Billing address</h3><div id="billing"></div></div></section><section class="methods"><h3>Payment method</h3><div id="card"></div>' +
      '<div class="paySummary">' +
      summary +
      "</div>" +
      button("Loading…", "pay") +
      "</section></div>",
  );
  main.className = "shop";
  $("pay").disabled = true;
  if (compact) {
    $("editShipping").disabled = true;
    $("billingWrap").hidden = true;
    $("sameBilling").disabled = true;
  }
  if (!window.Stripe)
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://js.stripe.com/endive/stripe.js";
      s.onload = resolve;
      s.onerror = () =>
        reject(Error("Could not load the payment form. Refresh to retry."));
      document.head.append(s);
    });
  const checkout = Stripe(session.key).initCheckoutElementsSdk({
    clientSecret: session.secret,
    ...(compact ? { defaultValues: { billingAddress } } : {}),
    elementsOptions: {
      appearance: {
        rules: {
          ".AccordionItem": { boxShadow: "none" },
          ".Input": { boxShadow: "none" },
        },
        variables: {
          colorPrimary: "#0877e8",
          colorText: "#071426",
          borderRadius: "10px",
        },
      },
    },
  });
  const ready = await checkout.loadActions();
  if (ready.type === "error") throw Error(ready.error.message);
  let billingElement;
  function enterBilling() {
    billingElement = checkout.createBillingAddressElement({
      fields: { phone: "never" },
    });
    billingElement.mount("#billing");
  }
  if (!compact) enterBilling();
  else {
    const same = $("sameBilling");
    const changeBilling = async () => {
      same.disabled = true;
      $("billingWrap").hidden = same.checked;
      if (!same.checked) enterBilling();
      else {
        billingElement?.destroy();
        billingElement = null;
        try {
          const result =
            await ready.actions.updateBillingAddress(billingAddress);
          if (result.type === "error") throw Error(result.error.message);
        } catch (error) {
          same.checked = false;
          $("billingWrap").hidden = false;
          enterBilling();
          fail(error);
        }
      }
      same.disabled = false;
    };
    same.onchange = changeBilling;
    await changeBilling();
  }
  let apple = false;
  try {
    apple = !!window.ApplePaySession?.canMakePayments();
  } catch {}
  const paymentElement = checkout.createPaymentElement({
    layout: {
      type: "accordion",
      defaultCollapsed: !!compact,
      radios: "always",
      visibleAccordionItemsCount: 4,
    },
    paymentMethodOrder: [
      "card",
      apple ? "apple_pay" : "google_pay",
      "cashapp",
      "klarna",
    ],
    fields: {
      billingDetails: {
        name: "never",
        email: "never",
        phone: "never",
        address: "never",
      },
    },
    wallets: {
      link: "never",
      applePay: apple ? "auto" : "never",
      googlePay: apple ? "never" : "auto",
    },
  });
  paymentElement.mount("#card");
  if (compact) {
    $("editShipping").disabled = false;
    $("editShipping").onclick = () => {
      if (busy) return;
      billingElement?.destroy();
      paymentElement.destroy();
      main.className = "shop ordering shipping-step";
      main.replaceChildren(...savedForm);
      document.title = "Order Time Station | Reimage Tech";
      scrollTo(0, 0);
    };
  }
  const payButton = $("pay");
  let busy = false;
  const update = (s) => {
    if ($("pay") !== payButton) return;
    $("pay").disabled = busy || !s.canConfirm || s.tax.status !== "ready";
    $("pay").textContent =
      s.tax.status === "ready"
        ? "Pay " + s.total.total.amount + " including tax"
        : "Enter address for total";
  };
  checkout.on("change", update);
  update(ready.actions.getSession());
  $("pay").onclick = async () => {
    busy = true;
    update(ready.actions.getSession());
    try {
      const result = await ready.actions.confirm({
        redirect: "if_required",
      });
      if (result.type === "error") throw Error(result.error.message);
      await complete(session.id);
    } catch (e) {
      fail(e);
      busy = false;
      if ($("pay")) update(ready.actions.getSession());
    }
  };
}
async function receipt(id) {
  panel("Time Station", "Confirming payment…", "");
  const paid = await api("verify", { id });
  panel(
    "Time Station",
    paid ? "Order confirmed" : "Payment pending",
    paid
      ? "<p>When your station arrives, scan its QR code to start setup.</p>"
      : "<p>Refresh to check the status before placing another order.</p>",
  );
}
function buy() {
  if (params.has("order")) return receipt(params.get("order"));
  document.title = "Order Time Station | Reimage Tech";
  main.className = "shop ordering";
  main.innerHTML = `<h1 tabindex="-1" id="orderHeading">Order Time Station</h1>
 <form id="form" class="purchase">
 <section class="kit">
 <div class="stage"><img src="/station.webp" alt="Blue Time Station with QR code"></div>
 <fieldset><legend>Stations for one business</legend><div class="choices">
 ${[1, 2].map((q) => `<label><input type="radio" name="quantity" value="${q}" ${q === (params.get("quantity") === "2" ? 2 : 1) ? "checked" : ""}><span>${q} station${q === 1 ? "" : "s"}<small>${money([0, 9999, 14999][q])}</small></span></label>`).join("")}
 </div></fieldset>
 <p id="plan" aria-live="polite"></p>
 <button type="button" id="nextShipping" class="mobile-only">Continue to shipping</button>
 </section>
 <section class="shipping">
 <button type="button" id="changeKit" class="link mobile-only mobile-back">‹  Change quantity</button>
 <h2 tabindex="-1" id="shippingHeading">Shipping details</h2>
 <div class="address">
 ${field("name", "Recipient", "text", 'autocomplete="shipping name"')}
 ${field("email", "Email", "email", 'autocomplete="email"')}
 ${field("address", "Street address and suite", "text", 'autocomplete="shipping street-address"')}
 ${field("city", "City", "text", 'autocomplete="shipping address-level2"')}
 ${field("state", "State", "text", 'maxlength="2" placeholder="CT" autocomplete="shipping address-level1" autocapitalize="characters"')}
 ${field("zip", "ZIP code", "text", 'inputmode="numeric" pattern="[0-9]{5}" autocomplete="shipping postal-code"')}
 </div>
 <label class="residence"><input type="checkbox" name="residential">Residential address</label>
 <div class="charges" aria-live="polite">
 <div class="row"><span id="line"></span><span id="hardware"></span></div>
 <div class="row"><span>UPS Ground</span><span id="delivery"></span></div>
 <div class="row"><strong>Subtotal before tax</strong><strong id="subtotal"></strong></div>
 </div>
 <button type="submit">Continue to payment</button>
 <small>Shipping per station is $14.99 in New England, NY, NJ and PA, and $16.99 elsewhere in the contiguous US.</small>
 <div class="error" id="message" role="alert"></div>
 </section></form>`;
  const update = () => {
    const f = $("form").elements,
      q = Number(f.quantity.value),
      state = f.state.value.trim().toUpperCase();
    const fee = "CT ME MA NH RI VT NJ NY PA".split(" ").includes(state)
      ? 1499
      : "AL AZ AR CA CO DE DC FL GA ID IL IN IA KS KY LA MD MI MN MS MO MT NE NV NM NC ND OH OK OR SC SD TN TX UT VA WA WV WI WY"
            .split(" ")
            .includes(state)
        ? 1699
        : 0;
    $("plan").textContent =
      money([0, 4999, 9999][q]) +
      "/month starting at activation. " +
      (q > 1
        ? "All stations share one timesheet."
        : "Service is billed separately.");
    $("line").textContent = q + " × Time Station";
    $("hardware").textContent = money([0, 9999, 14999][q]);
    $("delivery").textContent = fee
      ? money(fee * q)
      : state.length === 2
        ? "Check state"
        : "Enter state";
    $("subtotal").textContent = fee
      ? money([0, 9999, 14999][q] + fee * q)
      : "—";
  };
  function showShipping(open) {
    main.classList.toggle("shipping-step", open);
    const fields = document.querySelectorAll(".shipping input");
    fields.forEach(
      (input) => (input.disabled = mobileCheckout.matches && !open),
    );
    if (mobileCheckout.matches) {
      $(open ? "shippingHeading" : "orderHeading").focus({
        preventScroll: true,
      });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }
  $("nextShipping").onclick = () => showShipping(true);
  $("changeKit").onclick = () => showShipping(false);
  mobileCheckout.onchange = () => {
    if ($("orderHeading"))
      showShipping(main.classList.contains("shipping-step"));
  };
  if (mobileCheckout.matches) showShipping(false);
  $("form").oninput = update;
  $("form").onchange = update;
  update();
  submit(async (d) => {
    if (mobileCheckout.matches && !main.classList.contains("shipping-step"))
      return showShipping(true);
    const quantity = Number(d.quantity);
    const s = await api("order", {
      ...d,
      quantity,
      hardware: [0, 9999, 14999][quantity],
    });
    await pay(
      s,
      `<p>${quantity} × Time Station · ${money([0, 9999, 14999][quantity])}<br>UPS Ground · ${money(s.freight)}<br>${esc(d.address)}, ${esc(d.city)}, ${esc(d.state)} ${esc(d.zip)}</p><small>Service billed separately at activation.</small>`,
      receipt,
      d,
    );
  });
}
const email = field("email", "Email", "email", 'autocomplete="email"');
const password = (type) =>
  field(
    "password",
    "Password",
    "password",
    `minlength="12" maxlength="128" autocomplete="${type}-password"`,
  );
function signIn() {
  panel(
    "Time Station",
    "Employer sign in",
    form(email + password("current"), "Sign in") +
      '<p>New employer? <a href="/setup/">Set up your Time Station</a></p>',
  );
  submit(async (d) => {
    await api("login", d);
    await employer();
  });
}
function setup(plate = null) {
  const claim = plate ? null : location.hash.slice(1) || sessionStorage.claim;
  const direct = !!(plate || claim);
  const needsOrder = !claim && !plate?.retail;
  const steps = direct ? 3 : 4;
  if (claim) {
    sessionStorage.claim = claim;
    history.replaceState(null, "", "/setup/");
  }
  panel(
    `Step 1 of ${steps} · Account`,
    "Create your account",
    form(
      (plate?.retail
        ? "<p>Employer setup for this Time Station. Use your business email.</p>"
        : claim
          ? ""
          : plate
            ? "<p>Use the email from your Time Station order.</p>"
            : "<p>Use the email from your Time Station order. Have your station ready to scan.</p>") +
        field("owner", "Your name") +
        email +
        password("new") +
        "<p>Use at least 12 characters.</p>",
      "Continue",
    ) + '<p>Already connected? <a href="/employer/">Sign in</a></p>',
  );
  submit((credentials) => {
    const current = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zones = [
      ...new Set([current, ...Intl.supportedValuesOf("timeZone")]),
    ];
    panel(
      `Step 2 of ${steps} · Business`,
      "Where do you work?",
      form(
        field("business", "Business name") +
          field("phone", "Business phone", "tel") +
          field("address", "Full business address") +
          (!needsOrder
            ? ""
            : field(
                "zip",
                "Shipping ZIP from your order",
                "text",
                'inputmode="numeric" maxlength="5" pattern="[0-9]{5}"',
              )) +
          '<label>Payroll time zone<select name="zone">' +
          zones.map((z) => "<option>" + esc(z) + "</option>").join("") +
          "</select></label>",
        direct
          ? "Continue to activation"
          : "Create account and connect station",
      ) + button("Back", "back", "link"),
    );
    listen("back", () => setup(plate));
    submit(async (profile) => {
      await api("register", {
        ...credentials,
        ...profile,
        ...(plate ? { tag: plate.tag } : { claim }),
      });
      delete sessionStorage.claim;
      location.replace("/employer");
    });
  });
}
function connectStation(account) {
  panel(
    "Step 3 of 4 · Station",
    "Connect your Time Station",
    `<p>Scan the QR code on the station face. For a two-station kit, scan either plate to connect both.</p>
    <p>Purchase email · ${esc(account.email)}</p>
    <video id="preview" playsinline muted hidden style="width:100%;border-radius:12px"></video>
    ${button("Scan station QR code", "scan")}
    <details><summary>Use a photo or station link</summary>
    <label>Choose a photo of the station QR code<input type="file" accept="image/*" id="photo"></label>
    <p>Or copy the link from your phone’s QR scanner and paste it here.</p>
    ${form(field("url", "Station link", "url"), "Connect station")}</details>
    <p><a href="/setup/">Change setup details</a></p>`,
  );
  const video = $("preview"),
    canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let timer,
    running = false,
    busy = false;
  function stop() {
    running = false;
    clearTimeout(timer);
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    $("scan").textContent = "Scan station QR code";
  }
  window.addEventListener("pagehide", stop, { once: true });
  async function connect(raw) {
    if (busy) return;
    stop();
    const url = URL.canParse(raw) && new URL(raw);
    const tag = url && url.searchParams.get("tag");
    if (
      !url ||
      url.origin !== location.origin ||
      !/^\/clock\/?$/.test(url.pathname) ||
      !/^[a-f0-9]{24}$/.test(tag)
    )
      throw Error(
        "Scan the QR code on your Time Station plate, not the packaging.",
      );
    busy = true;
    try {
      await api("connect", { tag });
      location.reload();
    } catch (e) {
      busy = false;
      throw e;
    }
  }
  async function decoder() {
    if (window.jsQR) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/jsQR.js";
      script.onload = resolve;
      script.onerror = () =>
        reject(
          Error("Could not load the scanner. Paste the station link instead."),
        );
      document.head.append(script);
    });
  }
  function decode(source, w, h) {
    if (!w || !h) return;
    const scale = Math.min(1, 1200 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return window.jsQR(pixels.data, pixels.width, pixels.height)?.data;
  }
  function frame() {
    if (!running) return;
    try {
      const raw = decode(video, video.videoWidth, video.videoHeight);
      if (raw) return connect(raw).catch(fail);
      timer = setTimeout(frame, 200);
    } catch (e) {
      stop();
      fail(e);
    }
  }
  listen("scan", async () => {
    if (running) return stop();
    running = true;
    try {
      await decoder();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      if (!running) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      $("scan").textContent = "Stop camera";
      frame();
    } catch {
      stop();
      throw Error(
        "Camera unavailable. Allow camera access, choose a photo or paste the station link.",
      );
    }
  });
  listen(
    "photo",
    async (el) => {
      stop();
      const file = el.files[0];
      if (!file) return;
      el.value = "";
      await decoder();
      const img = await createImageBitmap(file);
      const raw = decode(img, img.width, img.height);
      img.close();
      if (!raw)
        throw Error("No QR code found. Try a clearer photo of the plate.");
      await connect(raw);
    },
    "change",
  );
  submit(({ url }) => connect(url));
}
async function employer() {
  let a;
  try {
    a = await api("account");
  } catch (e) {
    if (e.message.includes("sign in")) return signIn();
    throw e;
  }
  zone = a.zone;
  $("login").textContent = "Sign out";
  $("login").onclick = async (e) => {
    e.preventDefault();
    await api("logout");
    location.href = "/employer";
  };
  if (a.pending) return connectStation(a);
  if (a.active) {
    history.replaceState(null, "", "/employer");
    return dashboard();
  }
  const summary = `<div class="total"><strong>${esc(a.business)}</strong><p>${a.count} station${a.count === 1 ? "" : "s"} · ${money(a.amount)}/month</p>Renews monthly from activation, plus applicable tax.</div>`;
  if (a.existing)
    return panel(
      "Billing",
      "Subscription inactive",
      summary + "<p>Contact Reimage to restore service.</p>",
    );
  if (params.has("paid")) {
    panel("Billing", "Checking activation", button("Check status", "refresh"));
    listen("refresh", () => location.reload());
    if (await api("reconcile")) location.replace("/employer");
    else
      $("message").textContent =
        "Payment is processing. Check status again shortly.";
    return;
  }
  panel(
    "Activation",
    "Start your subscription",
    summary +
      button("Continue to payment", "activate") +
      (a.demo
        ? button("Simulate payment · development", "demo", "outline")
        : ""),
  );
  listen("activate", async () =>
    pay(await api("subscribe"), summary, () =>
      location.replace("/employer?paid=1"),
    ),
  );
  if (a.demo)
    listen("demo", async () => {
      await api("simulate");
      await dashboard();
    });
}
async function clock() {
  const tag = path.split("/")[2] || params.get("tag"),
    a = await api("clock", { tag });
  if (a.status === "setup") return setup({ tag, retail: a.retail });
  if (a.status === "activation")
    return panel(
      "Time Station",
      "Finish activation",
      '<p>This station is linked to an employer. Sign in to finish payment.</p><a href="/employer/">Employer sign in</a>',
    );
  if (a.status === "inactive")
    return panel(
      "Time Station",
      "Station inactive",
      '<p>Contact your employer to restore service.</p><a href="/employer/">Employer sign in</a>',
    );
  if (a.status === "legacy")
    return panel(
      "Time Station",
      "Activate your station",
      "<p>Scan the private setup code supplied with this station.</p>",
    );
  zone = a.zone;
  $("login").hidden = true;
  if (!a.name) {
    panel(
      a.business,
      "Connect your phone",
      form(
        field(
          "code",
          "Six-digit employee code",
          "text",
          'inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"',
        ) + "<p>Use the one-time code from your manager on your own phone.</p>",
        "Connect",
      ),
    );
    return submit(async (d) => {
      await api("pair", { tag, ...d });
      await clock();
    });
  }
  panel(
    a.business,
    a.name,
    `<h3>${states[a.state]}</h3><p>${a.last ? "Last activity · " + day(a.last) + " at " + time(a.last) : "Ready for your first shift."}</p>` +
      a.actions
        .map((x, i) => button(actions[x], x, i ? "outline" : ""))
        .join(""),
  );
  a.actions.forEach((action) =>
    listen(action, () => {
      panel(
        a.business,
        actions[action] + "?",
        `<p>${esc(a.name)} · ${time(Date.now())}</p>` +
          (a.radius
            ? `<p>Allow precise location to verify you’re within ${a.radius} feet. Your manager sees your distance from work.</p>`
            : "") +
          button("Confirm", "confirm") +
          button("Cancel", "cancel", "outline"),
      );
      listen("cancel", clock);
      listen("confirm", async () => {
        const at = await api("punch", {
          tag,
          last: a.last,
          action,
          point: a.radius ? await gps() : null,
        });
        panel(
          a.business,
          actions[action] + " recorded",
          "<p>" + day(at) + " at " + time(at) + "</p>" + button("Done", "done"),
        );
        listen("done", clock);
      });
    }),
  );
}
function table(head, rows) {
  return (
    '<div class="scroll"><table><thead><tr>' +
    head.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function hours(person, data) {
  const result = Array(7).fill(0);
  let working = ["in", "resume"].includes(person.prior),
    from = data.days[0];
  for (const event of [
    ...data.events.filter((e) => e.person === person.id),
    { time: Math.min(data.now, data.days[7]) },
  ]) {
    if (working)
      for (let i = 0; i < 7; i++)
        result[i] += Math.max(
          0,
          Math.min(event.time, data.days[i + 1]) - Math.max(from, data.days[i]),
        );
    from = event.time;
    working = ["in", "resume"].includes(event.action);
  }
  return result;
}
async function dashboard(notice = "") {
  const data = await api("dashboard", { week });
  const { profile, days, staff, events, tags, location: site } = data;
  if (!staff.length && tab === "Timesheet") tab = "Employees";
  const tabs = ["Timesheet", "Employees", "Activity", "Settings"];
  main.className = "wide";
  document.title = "Payroll | " + profile.business;
  main.innerHTML = `<span class="eyebrow">Time Station · Payroll</span><div class="row"><h1>${esc(profile.business)}</h1>${button("Refresh", "refresh", "link")}</div>
 <div class="tabs">${tabs.map((t) => button(t, t, t === tab ? "selected" : "")).join("")}</div>
 <div id="message" class="error" role="alert"></div>${notice ? '<div class="notice" role="status">' + notice + "</div>" : ""}<section id="view"></section>`;
  listen("refresh", () => dashboard());
  tabs.forEach((t) =>
    listen(t, () => {
      tab = t;
      return dashboard();
    }),
  );
  const view = $("view");
  if (tab === "Employees") {
    view.innerHTML =
      '<div class="narrow"><h3>' +
      (staff.length ? "Add an employee" : "Add your first employee") +
      "</h3><p>Give them the code privately. They can scan any station in this kit to pair their phone.</p>" +
      form(field("name", "Employee name"), "Generate code") +
      "</div>" +
      table(
        ["Employee", "Access", "Phone", "Time entries", ""],
        staff.map((p) => [
          esc(p.name),
          p.disabled
            ? "Removed"
            : p.paired
              ? "Paired"
              : p.pending
                ? "Code issued"
                : "Expired",
          p.disabled ? "" : button("New code", "new" + p.id, "link"),
          p.disabled ? "" : button("Add punch", "manual" + p.id, "link"),
          p.disabled ? "" : button("Remove access", "disable" + p.id, "link"),
        ]),
      );
    async function invite(d, name) {
      const code = await api("invite", d);
      await dashboard(
        `One-time code for ${esc(name)}<div class="code">${code}</div>Expires in 7 days. Save it before leaving this screen.`,
      );
    }
    submit((d) => invite(d, d.name));
    staff
      .filter((p) => !p.disabled)
      .forEach((p) => {
        listen("manual" + p.id, () => {
          const options = {
            off: ["in"],
            working: ["lunch", "out"],
            lunch: ["resume"],
          }[p.state];
          panel(
            p.name,
            "Add a missed punch",
            form(
              '<label>Action<select name="action">' +
                options
                  .map(
                    (x) =>
                      '<option value="' + x + '">' + actions[x] + "</option>",
                  )
                  .join("") +
                "</select></label>" +
                field("date", "Local time · " + esc(zone), "datetime-local") +
                field("reason", "Reason"),
              "Record punch",
            ) + button("Cancel", "cancel", "link"),
          );
          listen("cancel", () => dashboard());
          submit(async (d) => {
            await api("manual", { id: p.id, ...d });
            await dashboard("Punch recorded.");
          });
        });
        listen("new" + p.id, () => {
          if (
            confirm("Disconnect the old phone and replace the previous code?")
          )
            return invite({ id: p.id }, p.name);
        });
        listen("disable" + p.id, async () => {
          if (confirm("Remove access and keep payroll history?")) {
            await api("disable", { id: p.id });
            await dashboard();
          }
        });
      });
    return;
  }
  if (tab === "Settings") {
    view.innerHTML =
      `<div class="narrow"><h3>Business location</h3><p>${esc(profile.address)}<br>${esc(zone)}</p><p>${site ? "Within " + site.radius + " feet of " + site.lat.toFixed(5) + ", " + site.lon.toFixed(5) : "Location checks are off."}</p><p>Stand at your workplace to set the center. All stations in this kit use the same radius. Each clock and lunch action will require a location check.</p>` +
      form(
        field(
          "radius",
          "Allowed distance in feet",
          "number",
          `min="100" max="5000" value="${site?.radius || 300}"`,
        ),
        "Use current location and save",
      ) +
      (site ? button("Turn off location checks", "off", "outline") : "") +
      "<h3>Stations</h3>" +
      tags
        .map(
          (t, i) =>
            `<p><a href="/clock/?tag=${t}">Station ${i + 1}</a> · ${t.slice(-6)}</p>`,
        )
        .join("") +
      "</div>";
    submit(async (d) => {
      const location = await gps();
      if (location.accuracy * 3.28084 > Number(d.radius))
        throw Error(
          "Location too imprecise. Enable precise location and retry.",
        );
      await api("location", { location, radius: Number(d.radius) });
      await dashboard("Location saved.");
    });
    if (site)
      listen("off", async () => {
        await api("location");
        await dashboard("Location checks are off.");
      });
    return;
  }
  view.innerHTML = `<div class="row"><h3>${day(days[0])} – ${day(days[6])}, ${fmt(days[6], { year: "numeric" })}</h3><div class="row">${button("Previous", "prev", "link")}${button("This week", "today", "link")}${button("Next", "next", "link")}</div></div><small>${esc(zone)}</small><div id="report"></div>`;
  for (const [key, offset] of Object.entries({
    prev: week - 1,
    today: 0,
    next: week + 1,
  }))
    listen(key, () => {
      week = Math.max(-519, Math.min(519, offset));
      return dashboard();
    });
  if (tab === "Timesheet") {
    const decimal = (ms) => (ms / 3600000).toFixed(2);
    $("report").innerHTML =
      table(
        [
          "Employee",
          ...days
            .slice(0, 7)
            .map((t) => fmt(t, { weekday: "short", day: "numeric" })),
          "Hours",
        ],
        staff.map((p) => {
          const totals = hours(p, data);
          return [
            esc(p.name) +
              '<small class="noprint">' +
              states[p.state] +
              "</small>",
            ...totals.map((ms) => (ms ? decimal(ms) : "–")),
            "<strong>" +
              decimal(totals.reduce((a, b) => a + b, 0)) +
              "</strong>",
          ];
        }),
      ) +
      "<p>Decimal hours exclude lunch. Open shifts count through " +
      day(data.now) +
      " at " +
      time(data.now) +
      '.</p><div class="row">' +
      button("Print timesheet", "print") +
      button("Edit hours in Activity", "edit", "link") +
      "</div>";
    listen("print", () => window.print());
    listen("edit", () => {
      tab = "Activity";
      return dashboard();
    });
  } else {
    $("report").innerHTML = events.length
      ? table(
          ["Employee", "Action", "Business time", "Station", "Distance", ""],
          events
            .slice()
            .reverse()
            .map((e) => [
              esc(staff.find((p) => p.id === e.person)?.name),
              actions[e.action],
              day(e.time) + " · " + time(e.time),
              e.manual ? "Manager" : tags.indexOf(e.station) + 1,
              e.distance === null
                ? "Not checked"
                : Math.round(e.distance) +
                  " ft ± " +
                  Math.ceil(e.accuracy) +
                  " ft",
              button("Edit", e._id, "link"),
            ]),
        )
      : "<p>No activity this week.</p>";
    events.forEach((e) =>
      listen(e._id, () => {
        panel(
          actions[e.action],
          "Edit time",
          form(
            field(
              "date",
              "Local time · " + esc(zone),
              "datetime-local",
              'value="' + local(e.time) + '"',
            ) + field("reason", "Reason for correction"),
            "Save correction",
          ) + button("Cancel", "cancel", "link"),
        );
        listen("cancel", () => dashboard());
        submit(async (d) => {
          await api("edit", { ...d, id: e._id, before: e.time });
          await dashboard("Correction saved.");
        });
      }),
    );
  }
}
async function start() {
  if (path === "/buy") return buy();
  if (path === "/setup") return setup();
  if (path === "/employer") return employer();
  if (path === "/clock" || path.startsWith("/clock/")) return clock();
}
start().catch(fail);
