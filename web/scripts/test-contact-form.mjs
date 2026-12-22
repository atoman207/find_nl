// Tests the contact-form engine against local mock forms. Nothing is sent to real companies.
// Usage: CONTACT_FORM_ALLOW_PRIVATE=1 node scripts/test-contact-form.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";

process.env.CONTACT_FORM_ALLOW_PRIVATE = "1";
const { sendContactMessage } = await import("../src/lib/contact-form.ts");

const received = {};
const page = (body) => `<!doctype html><html><head><title>Contact</title></head><body><nav><form action="/" class="search-form"><input type="search" name="s"></form></nav>${body}</body></html>`;

const PAGES = {
  "/generic": page(`
    <form action="/generic-submit" method="post">
      <input type="hidden" name="token" value="abc123">
      <label for="naam">Naam *</label><input id="naam" name="naam" required>
      <label for="bedrijf">Bedrijfsnaam</label><input id="bedrijf" name="bedrijfsnaam">
      <label for="mail">E-mailadres *</label><input id="mail" name="email" type="email" required>
      <label for="tel">Telefoonnummer</label><input id="tel" name="telefoon" type="tel">
      <label for="ond">Onderwerp</label><input id="ond" name="onderwerp">
      <label for="msg">Uw bericht</label><textarea id="msg" name="bericht" required></textarea>
      <div style="display:none"><input name="website_hp" value=""></div>
      <label><input type="checkbox" name="privacy" value="ja" required> Ik ga akkoord met de privacyverklaring</label>
      <label><input type="checkbox" name="nieuwsbrief" value="1"> Nieuwsbrief</label>
      <button type="submit">Versturen</button>
    </form>`),
  "/cf7": page(`
    <div class="wpcf7"><form action="/cf7#wpcf7-f42" method="post" class="wpcf7-form" novalidate>
      <input type="hidden" name="_wpcf7" value="42"><input type="hidden" name="_wpcf7_unit_tag" value="wpcf7-f42-p1-o1">
      <p><label> Voornaam<br><span><input type="text" name="first-name" class="wpcf7-validates-as-required"></span></label></p>
      <p><label> Achternaam<br><span><input type="text" name="last-name"></span></label></p>
      <p><label> Je e-mail<br><span><input type="email" name="your-email" class="wpcf7-validates-as-required"></span></label></p>
      <p><label> Je bericht<br><span><textarea name="your-message"></textarea></span></label></p>
      <input type="submit" value="Verzenden">
    </form></div>`),
  "/elementor": page(`
    <form class="elementor-form" method="post" name="Contact">
      <input type="hidden" name="post_id" value="9"><input type="hidden" name="form_id" value="f1">
      <input type="text" name="form_fields[name]" placeholder="Naam" required>
      <input type="email" name="form_fields[email]" placeholder="E-mail" required>
      <select name="form_fields[dienst]" required><option value="">Kies een dienst</option><option value="Advies">Advies</option></select>
      <textarea name="form_fields[message]" placeholder="Bericht"></textarea>
      <button type="submit">Verstuur</button>
    </form>`),
  "/captcha": page(`
    <form action="/generic-submit" method="post">
      <input name="name"><input type="email" name="email"><textarea name="message"></textarea>
      <div class="g-recaptcha" data-sitekey="x"></div><button>Send</button>
    </form>`),
  "/reject": page(`
    <form action="/reject-submit" method="post">
      <input name="name"><input type="email" name="email"><textarea name="message"></textarea><button>Send</button>
    </form>`),
  "/none": page(`<p>Bel ons op 010-1234567 of mail info@example.nl</p>`),
  // An Odoo website form, as on homemadeby.nl: its script posts to /website/form/crm.lead with the CSRF token.
  "/odoo": page(`
    <script>var odoo = { csrf_token: 'tok123abc456def789o1829049100' };</script>
    <form id="contactus_form" action="/website/form/" method="post" enctype="multipart/form-data" data-model_name="crm.lead">
      <label for="o1">Naam *</label><input id="o1" name="contact_name" required="1">
      <label for="o2">E-mailadres *</label><input id="o2" type="email" name="email_from" required="1">
      <label for="o3">Locatie *</label><select id="o3" name="store_company_id" required="">
        <option value="12">Boullart interieur</option><option value="52">Acme Woninginrichting</option></select>
      <label><input type="checkbox" name="Hoe kunnen we je helpen? " value="Ik wil iets bestellen" required="1"> Ik wil iets bestellen</label>
      <label><input type="checkbox" name="Hoe kunnen we je helpen? " value="Anders" required="1"> Anders</label>
      <label for="o4">Opmerkingen</label><textarea id="o4" name="Overige opmerkingen"></textarea>
      <label><input type="checkbox" name="Wanneer?" value="Ochtend" required="1"> Ochtend</label>
      <label><input type="checkbox" name="Wanneer?" value="Op elk moment" required="1"> Op elk moment</label>
      <a role="button" class="s_website_form_send">Verzenden</a>
    </form>`),
  "/cf7-mailfail": page(`
    <form action="/cf7-mailfail#wpcf7-f43" method="post" class="wpcf7-form">
      <input type="hidden" name="_wpcf7" value="43">
      <label> Naam <input type="text" name="your-name"></label><label> E-mail <input type="email" name="your-email"></label>
      <label> Bericht <textarea name="your-message"></textarea></label><input type="submit" value="Verzenden">
    </form>`),
  "/antispam": page(`
    <form action="/generic-submit" method="post">
      <label for="n">Naam</label><input id="n" name="naam"><label for="e">E-mail</label><input id="e" type="email" name="email">
      <label for="m">Bericht</label><textarea id="m" name="bericht"></textarea>
      <label for="q">Wat is 1 + 1? *</label><input id="q" name="vraag_check" required><button>Verstuur</button>
    </form>`),
  "/booking": page(`
    <form action="/generic-submit" method="post">
      <label for="n">Naam</label><input id="n" name="naam"><label for="e">E-mail</label><input id="e" type="email" name="email">
      <label for="d">Datum *</label><input id="d" type="date" name="datum" required>
      <label for="p">Aantal personen *</label><input id="p" type="number" name="personen" required>
      <label for="m">Opmerkingen</label><textarea id="m" name="bericht"></textarea><button>Reserveer</button>
    </form>`),
  "/no-message": page(`
    <form action="/generic-submit" method="post">
      <label for="n">Naam</label><input id="n" name="naam" required><label for="e">E-mail</label><input id="e" type="email" name="email" required>
      <label for="t">Telefoon</label><input id="t" type="tel" name="telefoon"><button>Bel mij terug</button>
    </form>`),
  "/labels": page(`
    <p>Vul het formulier in. E-mail is verplicht.</p>
    <form action="/label-submit">
      <input class="hp" name="website_trap" value="">
      <label for="n">Naam</label><input id="n" name="naam" required>
      <label for="e">E-mail</label><input id="e" type="email" name="email" required>
      <label for="m">Bericht</label><textarea id="m" name="bericht" required></textarea>
      <button>Verstuur</button>
    </form>`),
  "/turnstile": page(`
    <form action="/generic-submit" method="post" data-turnstile-sitekey="0x4AAAAAAA">
      <input name="naam"><input type="email" name="email"><textarea name="bericht"></textarea><button>Send</button>
    </form>`),
  "/json": page(`
    <script src="/contact.js"></script>
    <form id="contactformulier" method="post" action="/v1/contact">
      <input name="naam" required><input type="email" name="email" required>
      <textarea name="bericht" required></textarea>
      <div class="hp" aria-hidden="true"><input name="website" tabindex="-1"></div>
      <label><input type="checkbox" name="akkoord" value="1" required> Ik ga akkoord met de privacyverklaring</label>
      <button>Verstuur</button>
    </form>`),
};

// A second site whose contact page has no form but whose home page has one (one-page sites).
const HOME_SITE = {
  "/": PAGES["/generic"],
  "/contact": page(`<h1>Contact</h1><p>Gebruik het formulier op de homepage.</p>`),
};

function readBody(request) {
  return new Promise((resolve) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

async function formValues(request) {
  const body = await readBody(request);
  const type = request.headers["content-type"] ?? "";
  const data = await new Response(body, { headers: { "content-type": type } }).formData();
  return Object.fromEntries(data.entries());
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (request.method === "GET" && url.pathname === "/contact.js") {
    response.writeHead(200, { "content-type": "text/javascript" });
    return response.end(`fetch('/v1/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); var invultijd = true;`);
  }
  if (request.method === "GET" && PAGES[url.pathname]) {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "set-cookie": "sess=1; Path=/" });
    return response.end(PAGES[url.pathname]);
  }
  if (request.method === "POST" && url.pathname === "/label-submit") {
    const values = await formValues(request);
    received.labels = values;
    response.writeHead(200, { "content-type": "text/html" });
    return response.end(PAGES["/labels"]);
  }
  if (request.method === "POST" && url.pathname === "/v1/contact") {
    const body = await readBody(request);
    received.json = { type: request.headers["content-type"], body: JSON.parse(body.toString()) };
    const data = received.json.body;
    const ok = data.akkoord === true && data.website === "" && data.email && data.bericht && data.invultijd >= 3000;
    response.writeHead(ok ? 200 : 400, { "content-type": "application/json" });
    return response.end(JSON.stringify(ok ? { ok: true, nummer: "A1" } : { ok: false, fout: "Ga akkoord met de privacyverklaring." }));
  }
  if (request.method === "POST" && url.pathname === "/generic-submit") {
    const values = await formValues(request);
    received.generic = { values, cookie: request.headers.cookie };
    const ok = values.token === "abc123" && values.email && values.bericht && values.privacy === "ja" && values.website_hp === "";
    response.writeHead(200, { "content-type": "text/html" });
    return response.end(page(ok ? `<div class="success">Bedankt voor uw bericht!</div>` : `<form><p class="error">Dit veld is verplicht</p></form>`));
  }
  if (request.method === "POST" && url.pathname === "/wp-json/contact-form-7/v1/contact-forms/42/feedback") {
    const values = await formValues(request);
    received.cf7 = values;
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify(values["your-email"] && values["your-message"] ? { status: "mail_sent", message: "Bedankt!" } : { status: "validation_failed", message: "Fout" }));
  }
  if (request.method === "POST" && url.pathname === "/wp-admin/admin-ajax.php") {
    const values = await formValues(request);
    received.elementor = values;
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ success: values.action === "elementor_pro_forms_send_form", data: { message: "Verzonden" } }));
  }
  if (request.method === "POST" && url.pathname === "/website/form/") {
    // Posting the bare form, without the page's script, is what Odoo answers with 400.
    await readBody(request);
    return response.writeHead(400, { "content-type": "text/html" }).end("<p>Bad Request</p>");
  }
  if (request.method === "POST" && url.pathname === "/website/form/crm.lead") {
    const body = await readBody(request);
    const data = await new Response(body, { headers: { "content-type": request.headers["content-type"] ?? "" } }).formData();
    received.odoo = {
      csrf: data.get("csrf_token"),
      store: data.get("store_company_id"),
      help: data.getAll("Hoe kunnen we je helpen? "),
      when: data.getAll("Wanneer?"),
      message: data.get("Overige opmerkingen"),
    };
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ id: 4711 }));
  }
  if (request.method === "POST" && url.pathname === "/wp-json/contact-form-7/v1/contact-forms/43/feedback") {
    await readBody(request);
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(
      JSON.stringify({ status: "mail_failed", message: "There was an error trying to send your message. Please try again later." }),
    );
  }
  if (request.method === "POST" && url.pathname === "/reject-submit") {
    await readBody(request);
    response.writeHead(200, { "content-type": "text/html" });
    return response.end(page(`<form><span class="wpcf7-not-valid-tip">Dit veld is verplicht.</span></form>`));
  }
  response.writeHead(404).end("not found");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const sender = {
  firstName: "Anna",
  lastName: "de Vries",
  company: "Testbedrijf BV",
  email: "anna@example.nl",
  phone: "+31 6 12345678",
  website: "https://example.nl",
  subject: "Samenwerking met {company}",
  message: "Beste {company},\n\nWij willen graag kennismaken.",
};

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}

await check("odoo form: posts to /website/form/<model> with the CSRF token, one answer per checkbox question", async () => {
  const outcome = await sendContactMessage(`${base}/odoo`, sender, "Acme");
  assert.equal(outcome.status, "sent", outcome.detail);
  assert.equal(outcome.platform, "odoo");
  assert.equal(received.odoo.csrf, "tok123abc456def789o1829049100");
  assert.equal(received.odoo.store, "52", "the location named after the company is chosen");
  assert.deepEqual(received.odoo.help, ["Anders"]);
  assert.deepEqual(received.odoo.when, ["Op elk moment"]);
  assert.match(received.odoo.message ?? "", /Wij willen graag kennismaken/);
});

await check("contact form 7 mail_failed: reported as the website's own email failure", async () => {
  const outcome = await sendContactMessage(`${base}/cf7-mailfail`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /own email system failed/);
});

await check("generic form: fills every field, skips honeypot and newsletter, confirms", async () => {
  const outcome = await sendContactMessage(`${base}/generic`, sender, "Acme");
  assert.equal(outcome.status, "sent", outcome.detail);
  const v = received.generic.values;
  assert.equal(v.naam, "Anna de Vries");
  assert.equal(v.bedrijfsnaam, "Testbedrijf BV");
  assert.equal(v.email, "anna@example.nl");
  assert.equal(v.telefoon, "+31 6 12345678");
  assert.equal(v.onderwerp, "Samenwerking met Acme");
  assert.equal(v.bericht, "Beste Acme,\n\nWij willen graag kennismaken.");
  assert.equal(v.website_hp, "");
  assert.equal(v.nieuwsbrief, undefined);
  assert.equal(v.s, undefined, "the search form must not be used");
  assert.match(received.generic.cookie ?? "", /sess=1/);
});

await check("Contact Form 7: first/last name split, sent through the REST endpoint", async () => {
  const outcome = await sendContactMessage(`${base}/cf7`, sender, "Acme");
  assert.equal(outcome.status, "sent", outcome.detail);
  assert.equal(outcome.platform, "contact-form-7");
  assert.equal(received.cf7["first-name"], "Anna");
  assert.equal(received.cf7["last-name"], "de Vries");
  assert.equal(received.cf7._wpcf7_unit_tag, "wpcf7-f42-p1-o1");
});

await check("Elementor: admin-ajax with required select filled", async () => {
  const outcome = await sendContactMessage(`${base}/elementor`, sender, "Acme");
  assert.equal(outcome.status, "sent", outcome.detail);
  assert.equal(received.elementor["form_fields[dienst]"], "Advies");
  // Multipart encoding sends line breaks as CRLF, as browsers do.
  assert.equal(received.elementor["form_fields[message]"].replace(/\r\n/g, "\n"), "Beste Acme,\n\nWij willen graag kennismaken.");
});

await check("CAPTCHA: not submitted, reported for manual sending", async () => {
  const before = received.generic;
  const outcome = await sendContactMessage(`${base}/captcha`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /CAPTCHA/);
  assert.equal(received.generic, before, "nothing may be posted");
});

await check("validation error on the site is a failure", async () => {
  const outcome = await sendContactMessage(`${base}/reject`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /verplicht/);
});

await check("page without a form", async () => {
  const outcome = await sendContactMessage(`${base}/none`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /No contact form/);
});

await check("incomplete template is refused before contacting the site", async () => {
  const outcome = await sendContactMessage(`${base}/generic`, { ...sender, email: "" }, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /email/);
});

await check("anti-spam question: treated as a CAPTCHA, nothing posted", async () => {
  const before = received.generic;
  const outcome = await sendContactMessage(`${base}/antispam`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /CAPTCHA.*anti-spam/);
  assert.equal(received.generic, before, "nothing may be posted");
});

await check("reservation form is never used for a message", async () => {
  const before = received.generic;
  const outcome = await sendContactMessage(`${base}/booking`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /No contact form/);
  assert.equal(received.generic, before, "nothing may be posted");
});

await check("form without a message field is not used", async () => {
  const before = received.generic;
  const outcome = await sendContactMessage(`${base}/no-message`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.equal(received.generic, before, "nothing may be posted");
});

await check("contact page without a form falls back to the form on the home page", async () => {
  const home = createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (request.method === "GET" && HOME_SITE[url.pathname]) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return response.end(HOME_SITE[url.pathname]);
    }
    if (request.method === "POST" && url.pathname === "/generic-submit") {
      await readBody(request);
      response.writeHead(200, { "content-type": "text/html" });
      return response.end(page(`<div class="success">Bedankt voor uw bericht!</div>`));
    }
    response.writeHead(404).end("not found");
  });
  await new Promise((resolve) => home.listen(0, "127.0.0.1", resolve));
  try {
    const outcome = await sendContactMessage(`http://127.0.0.1:${home.address().port}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.match(outcome.formUrl, /\/$/);
  } finally {
    home.close();
  }
});

await check("a slow first answer is retried once", async () => {
  let calls = 0;
  const flaky = createServer(async (request, response) => {
    calls += 1;
    if (calls === 1) {
      response.writeHead(503).end("busy");
      return;
    }
    if (request.method === "GET") {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end(PAGES["/generic"].replace("/generic-submit", "/ok"));
    }
    await readBody(request);
    response.writeHead(200, { "content-type": "text/html" });
    return response.end(page(`<div class="success">Bedankt voor uw bericht!</div>`));
  });
  await new Promise((resolve) => flaky.listen(0, "127.0.0.1", resolve));
  try {
    const outcome = await sendContactMessage(`http://127.0.0.1:${flaky.address().port}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
  } finally {
    flaky.close();
  }
});

// Runs fn(baseUrl) against a one-off local site served by handler.
async function withSite(handler, fn) {
  const site = createServer(handler);
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  try {
    await fn(`http://127.0.0.1:${site.address().port}`);
  } finally {
    site.close();
  }
}

const html = (response, body, headers = {}) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers });
  response.end(body);
};
const cookieOf = (request) => request.headers.cookie ?? "";
const CONTACT_FORM = PAGES["/generic"].replace("/generic-submit", "/ok");
const THANKS = page(`<div class="success">Bedankt voor uw bericht!</div>`);

await check("cookie wall: clicks “Voorkeuren opslaan”, keeps the cookie through the redirect and sends", async () => {
  let consent = null;
  let posted = false;
  await withSite(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const agreed = /site_consent=yes/.test(cookieOf(request));
    if (request.method === "POST" && url.pathname === "/cookie-save") {
      consent = new URLSearchParams((await readBody(request)).toString());
      const ok = consent.get("choice") === "save";
      response.writeHead(302, { location: consent.get("return") || "/", "set-cookie": ok ? "site_consent=yes; Path=/; HttpOnly" : "site_consent=no; Path=/" });
      return response.end();
    }
    if (request.method === "POST" && url.pathname === "/ok") {
      await readBody(request);
      posted = agreed;
      return html(response, agreed ? THANKS : page(`<p class="error">Er is een fout opgetreden</p>`));
    }
    if (!agreed) {
      return html(
        response,
        page(`<div class="cookiewall"><h1>Wij gebruiken cookies</h1>
          <form action="/cookie-save" method="post"><input type="hidden" name="return" value="${url.pathname}">
            <label><input type="checkbox" name="cat[]" value="statistics"> Statistieken</label>
            <label><input type="checkbox" name="cat[]" value="marketing"> Marketing</label>
            <button type="submit" name="choice" value="reject">Weigeren</button>
            <button type="submit" name="choice" value="save">Voorkeuren opslaan</button>
          </form></div>`),
      );
    }
    return html(response, CONTACT_FORM);
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.equal(consent?.get("choice"), "save", "the Save button must be pressed, not Weigeren");
    assert.deepEqual(consent.getAll("cat[]"), ["statistics", "marketing"], "every cookie category is ticked");
    assert.ok(posted, "the message is posted with the consent cookie");
  });
});

await check("consent cookies are sent up front, so a banner-gated form shows at once", async () => {
  await withSite(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (request.method === "POST") {
      await readBody(request);
      return html(response, THANKS);
    }
    const allowed = /cookieconsent_status=allow/.test(cookieOf(request));
    return html(response, allowed || url.pathname !== "/contact" ? CONTACT_FORM : page(`<div id="cookie-notice">Accept cookies to see the form</div>`));
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.match(outcome.formUrl, /\/contact$/);
  });
});

await check("a label id with ] or \\ does not hide the form", async () => {
  await withSite(async (request, response) => {
    if (request.method === "POST") {
      await readBody(request);
      return html(response, THANKS);
    }
    return html(
      response,
      CONTACT_FORM.replace('<form action="/ok"', `<form id="x"><label for='odd]id\\'>Zoek</label><input id='odd]id\\' name="s"></form><form action="/ok"`),
    );
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
  });
});

await check("asks for HTML like a browser (sites that serve a form-less page to JSON clients)", async () => {
  await withSite(async (request, response) => {
    if (request.method === "POST") {
      await readBody(request);
      return html(response, THANKS);
    }
    return html(response, /json/.test(request.headers.accept ?? "") ? page(`<p>Contact</p>`) : CONTACT_FORM);
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
  });
});

await check("contact-page labels are not treated as a rejected form", async () => {
  const outcome = await sendContactMessage(`${base}/labels`, sender, "Acme");
  assert.equal(outcome.status, "unconfirmed", outcome.detail);
  assert.equal(received.labels.website_trap, "");
  assert.equal(received.labels.naam, "Anna de Vries");
});

await check("Turnstile on the form is reported and nothing is posted", async () => {
  const before = received.generic;
  const outcome = await sendContactMessage(`${base}/turnstile`, sender, "Acme");
  assert.equal(outcome.status, "failed");
  assert.match(outcome.detail, /CAPTCHA/);
  assert.equal(received.generic, before, "nothing may be posted");
});

await check("JSON contact API: posts JSON, leaves the honeypot empty and accepts the privacy box", async () => {
  const outcome = await sendContactMessage(`${base}/json`, sender, "Acme");
  assert.equal(outcome.status, "sent", outcome.detail);
  assert.match(received.json.type ?? "", /application\/json/);
  assert.equal(received.json.body.akkoord, true);
  assert.equal(received.json.body.website, "");
  assert.ok(received.json.body.invultijd >= 3000);
});

await check("script-only form posts JSON to the contact API named in the page script", async () => {
  let body = null;
  await withSite(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (request.method === "GET" && url.pathname === "/contact.js") {
      response.writeHead(200, { "content-type": "text/javascript" });
      return response.end(`fetch("/api/contact",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({naam:x,email:y,bericht:z})})`);
    }
    if (request.method === "GET") {
      return html(
        response,
        page(`<script src="/contact.js"></script>
          <form class="flex"><label>Naam</label><input name="naam"><label>E-mail</label><input type="email" name="email">
          <label>Bericht</label><textarea name="bericht" maxlength="40"></textarea><button>Verstuur</button></form>`),
      );
    }
    if (request.method === "POST" && url.pathname === "/api/contact") {
      body = JSON.parse((await readBody(request)).toString());
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(JSON.stringify({ ok: true }));
    }
    if (request.method === "POST") {
      await readBody(request);
      response.writeHead(502).end("native post refused");
      return;
    }
    response.writeHead(404).end("not found");
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, { ...sender, message: "x".repeat(80) }, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.equal(body.naam, "Anna de Vries");
    assert.equal(body.bericht.length, 40);
  });
});

await check("a honeypot hidden only by a stylesheet class is left empty", async () => {
  let posted = null;
  await withSite(async (request, response) => {
    if (request.method === "POST") {
      posted = await formValues(request);
      return html(response, THANKS);
    }
    return html(
      response,
      page(`<style>.form_field_class{visibility:hidden;display:none}</style>
        <form action="/ok" method="post">
          <input name="name" required><input type="email" name="email" required>
          <textarea name="message" required></textarea>
          <input type="text" name="website" class="form_field_class" autocomplete="off">
          <button>Send</button></form>`),
    );
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.equal(posted.website, "");
  });
});

await check("hidden URL honeypot is left empty", async () => {
  let posted = null;
  await withSite(async (request, response) => {
    if (request.method === "POST") {
      posted = await formValues(request);
      return html(response, THANKS);
    }
    return html(
      response,
      page(`<form action="/ok" method="post">
        <input type="text" name="url" class="gui-hide" value="">
        <input name="name" required><input type="email" name="email" required>
        <textarea name="message" required></textarea><button>Send</button></form>`),
    );
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.equal(posted.url, "");
  });
});

await check("The7 contact form posts to the theme REST endpoint", async () => {
  let posted = null;
  await withSite(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (request.method === "POST" && url.pathname === "/wp-json/the7/v1/send-mail") {
      posted = Object.fromEntries(new URLSearchParams((await readBody(request)).toString()));
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(JSON.stringify({ success: true }));
    }
    if (request.method === "POST") {
      await readBody(request);
      response.writeHead(404).end("no native post");
      return;
    }
    return html(
      response,
      page(`<script>var dtLocal={"REST":{"baseUrl":"${"BASE"}/wp-json/the7/v1","endpoints":{"sendMail":"/send-mail"}},"captchaSiteKey":""};</script>
        <form class="dt-contact-form dt-form" method="post">
          <input type="hidden" name="widget_id" value="w1"><input type="hidden" name="security_token" value="tok">
          <input type="text" name="name"><input type="text" name="email"><textarea name="message"></textarea>
        </form>`).replaceAll("BASE", `http://${request.headers.host}`),
    );
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact-ons/`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.equal(posted.security_token, "tok");
    assert.equal(posted["fields[name]"], "Anna de Vries");
    assert.equal(posted["fields[email]"], "anna@example.nl");
  });
});

await check("clubsite form fetches the JavaScript token before submit", async () => {
  let tokenCalls = 0;
  let posted = null;
  await withSite(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (request.method === "POST" && url.pathname.endsWith("ajax.formulier_callback.php")) {
      tokenCalls += 1;
      response.writeHead(200, { "content-type": "text/plain" });
      return response.end("tok-123");
    }
    if (request.method === "POST" && url.pathname.endsWith("handleactions.php")) {
      posted = await formValues(request);
      return html(response, posted.ts === "tok-123" ? THANKS : page(`<p>javascript ingeschakeld</p>`));
    }
    return html(
      response,
      page(`<script>$.post('ajax.formulier_callback.php', { callback: 'token', form: '1' }, function(data) {});</script>
        <form method="post" action="handleactions.php">
          <input type="hidden" name="action" value="email">
          <input name="naam"><input type="email" name="email"><textarea name="vragen"></textarea>
          <input type="text" name="website" style="display:none">
        </form>`),
    );
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
    assert.equal(tokenCalls, 1);
    assert.equal(posted.ts, "tok-123");
    assert.equal(posted.website, "");
  });
});

await check("reCAPTCHA Enterprise is reported and nothing is posted", async () => {
  let posted = false;
  await withSite(async (request, response) => {
    if (request.method === "POST") {
      posted = true;
      await readBody(request);
      response.writeHead(400).end("missing token");
      return;
    }
    return html(
      response,
      page(`<script src="https://www.google.com/recaptcha/enterprise.js?render=x"></script>
        <form action="/mailer.php" method="post"><input name="naam"><input type="email" name="email"><textarea name="bericht"></textarea></form>`),
    );
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/contact`, sender, "Acme");
    assert.equal(outcome.status, "failed");
    assert.match(outcome.detail, /CAPTCHA/);
    assert.equal(posted, false);
  });
});

await check("a missing contact URL falls back to another contact path", async () => {
  await withSite(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (request.method === "POST") {
      await readBody(request);
      return html(response, THANKS);
    }
    if (url.pathname === "/contact-ons" || url.pathname === "/contact-ons/") return html(response, CONTACT_FORM);
    response.writeHead(404, { "content-type": "text/html" });
    return response.end(page(`<p>Page not found</p><a href="/contact-ons/">Contact</a>`));
  }, async (site) => {
    const outcome = await sendContactMessage(`${site}/missing-contact`, sender, "Acme");
    assert.equal(outcome.status, "sent", outcome.detail);
  });
});

await check("private addresses are refused outside tests", async () => {
  delete process.env.CONTACT_FORM_ALLOW_PRIVATE;
  try {
    const { inspectContactPage } = await import("../src/lib/contact-form.ts");
    await assert.rejects(() => inspectContactPage("http://127.0.0.1:9/contact"), /private address/);
  } finally {
    process.env.CONTACT_FORM_ALLOW_PRIVATE = "1";
  }
});

server.close();
console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
