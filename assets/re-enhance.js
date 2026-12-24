/* ROOF EXPRESS® — re-enhance.js (vanilla, no dependencies, load with `defer`)
   Adds, OUTSIDE #root only: top strip (emergency line + Bay Area / Sacramento links), contact dock,
   3-step AJAX quote dialog (POST /api/quote), lazy Elfsight, prefetch rules, opt-in reveal, analytics.
   Never mutates React-managed DOM. Docs: _reports/22-design-implementation.md */
(function () {
  'use strict';
  if (window.__reEnhance) return;
  window.__reEnhance = 1;

  var d = document, de = d.documentElement, w = window;
  var TEL = '+16506665554', TEL_TXT = '(650) 666-5554';
  var JOBBER = 'https://clienthub.getjobber.com/hubs/fadfd1d3-6aef-4c07-a4c9-58294a0539f2/public/requests/447045/new';
  // Off: quote links open the Jobber request form directly. Turn on only after /api/quote is configured and tested.
  var QUOTE_FORM = false;
  var API = '/api/quote';
  var CONSENT_VERSION = 'quote-consent-2026-12-15';
  // ZIP -> team. Single source of truth on the client; the server must use the same list.
  var REGIONS = {
    // Sacramento & North Valley team: Sacramento, Placer, El Dorado, Yolo, Solano, Napa, Sonoma counties.
    // 956xx–958xx by prefix; everything else is an explicit ZIP list (945xx/949xx/954xx also hold East Bay,
    // Marin and Mendocino ZIPs, so no prefixes there). Edit this one list to change the team split.
    sacPrefixes: ['956', '957', '958'],
    sacZips: [
      /* Yolo */ '95605', '95606', '95607', '95612', '95616', '95617', '95618', '95627', '95637', '95645', '95691', '95694', '95695', '95697', '95698', '95776', '95798', '95799', '95937',
      /* Solano */ '94503', '94510', '94533', '94534', '94535', '94571', '94585', '94589', '94590', '94591', '94592', '95620', '95625', '95687', '95688', '95696',
      /* Napa */ '94508', '94515', '94558', '94559', '94562', '94567', '94573', '94574', '94576', '94581', '94599',
      /* Sonoma */ '94922', '94923', '94926', '94927', '94928', '94931', '94951', '94952', '94953', '94954', '94955', '94972', '94975', '94999',
      '95401', '95402', '95403', '95404', '95405', '95406', '95407', '95409', '95416', '95419', '95421', '95425', '95430', '95431', '95433', '95436', '95439', '95441', '95442', '95444', '95446', '95448', '95450', '95452', '95462', '95465', '95471', '95472', '95473', '95476', '95480', '95486', '95487', '95492',
      /* El Dorado + Placer (Lake Tahoe side) */ '96140', '96141', '96142', '96143', '96145', '96146', '96148', '96150', '96151', '96152', '96154', '96155', '96156', '96157', '96158'
    ],
    bayPrefixes: ['940', '941', '942', '943', '944', '945', '946', '947', '948', '949', '950', '951']
  };
  // emergency promise depends on the team (owner, 2026-12-15); unknown ZIP: no time promise
  var ONSITE = { 'bay-area': 'crews on site within 2 hours', sacramento: 'crews on site within 6 hours' };
  function promise(region) { return 'phones answered 24/7' + (ONSITE[region] ? ', ' + ONSITE[region] : ''); }
  function regionOf(zip) {
    if (!/^\d{5}$/.test(zip)) return '';
    var p = zip.slice(0, 3);
    if (REGIONS.sacZips.indexOf(zip) > -1 || REGIONS.sacPrefixes.indexOf(p) > -1) return 'sacramento';
    if (REGIONS.bayPrefixes.indexOf(p) > -1) return 'bay-area';
    return 'outside';
  }
  w.RE_REGION_OF = regionOf;

  /* ---------- analytics (no PII; only if a tag is present) ---------- */
  function track(name, params) {
    try {
      if (typeof w.gtag === 'function') w.gtag('event', name, params || {});
      else if (w.dataLayer && typeof w.dataLayer.push === 'function') w.dataLayer.push(Object.assign({ event: name }, params || {}));
    } catch (e) { /* ignore */ }
  }

  /* ---------- tiny helpers ---------- */
  var ICONS = {
    phone: '<path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    text: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>'
  };
  function ico(n) { return '<svg class="re-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICONS[n] + '</svg>'; }
  function el(html) { var t = d.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function $(sel, root) { return (root || d).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || d).querySelectorAll(sel)); }
  function idle(fn, t) { if ('requestIdleCallback' in w) w.requestIdleCallback(fn, { timeout: t || 2000 }); else setTimeout(fn, 200); }
  function afterHydration(fn) {
    var n = 0;
    (function wait() {
      if (w.__APP_MOUNTED__ || !d.getElementById('root') || n++ > 100) {
        if (d.readyState === 'complete') return idle(fn);
        var ran = false, run = function () { if (!ran) { ran = true; idle(fn); } };
        w.addEventListener('load', run, { once: true });
        setTimeout(run, 3500); // a slow third-party request must not hold back the enhancements
      } else setTimeout(wait, 100);
    })();
  }

  // UTM capture for lead attribution (first landing in this tab)
  try {
    var qs = new URLSearchParams(location.search), utm = {};
    ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) { var v = qs.get(k); if (v) utm[k] = v.replace(/[^\w.\-]/g, '').slice(0, 60); });
    if (Object.keys(utm).length) sessionStorage.setItem('re_utm', JSON.stringify(utm));
  } catch (e) { /* storage blocked */ }

  /* ---------- 1. dock (sibling of #root: safe before hydration) ---------- */
  function mountChrome() {
    if (!$('.re-dock')) {
      d.body.appendChild(el(
        '<nav class="re-dock" aria-label="Contact ROOF EXPRESS">' +
        '<a class="re-dock__call" href="tel:' + TEL + '" data-re-track="dock">' + ico('phone') + '<span>Call 24/7</span><span class="re-dock__num">&nbsp;' + TEL_TXT + '</span></a>' +
        '<a class="re-dock__text" href="sms:' + TEL + '" data-re-track="dock">' + ico('text') + '<span>Text</span></a>' +
        '<a class="re-dock__quote" href="' + JOBBER + '" target="_blank" rel="noopener noreferrer" data-re-quote="dock">' + ico('doc') + '<span>Free quote</span></a>' +
        '</nav>'));
      de.classList.add('re-has-dock'); // desktop only; on phones the site's own CALL NOW / WHATSAPP / QUOTE bar stays
    }
    var on = false;
    function onScroll() { var s = w.scrollY > 480; if (s !== on) { on = s; de.classList.toggle('re-scrolled', s); } }
    w.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }

  /* ---------- 3. quote dialog ---------- */
  var SERVICES = [
    ['leak', 'Active leak', 'Water coming in now', 1], ['repair', 'Roof repair', 'Damage or a past leak'],
    ['replacement', 'Roof replacement', 'New roof system'], ['inspection', 'Inspection', 'Or not sure yet'],
    ['flat', 'Flat or low-slope', 'TPO, torch-down'], ['gutters', 'Gutters', 'Install or repair'],
    ['skylights', 'Skylights', 'New or leaking'], ['commercial', 'Commercial', 'Business or multi-unit']
  ];
  var STEP_OF = { service: 0, zip: 1, property_type: 1, roof_material: 1, stories: 1, timeline: 1, details: 1,
    first_name: 2, last_name: 2, phone: 2, email: 2, street: 2, city: 2, contact_method: 2, consent_contact: 2, consent_marketing: 2 };
  var STEP_NAMES = ['What do you need?', 'Where is the property?', 'How should we reach you?'];
  var CONSENT_A = 'I agree that ROOF EXPRESS® may contact me about this request by phone call, text message or email at the number and email I entered. Messages may be sent using automated technology. Msg frequency varies; msg & data rates may apply. Reply STOP to opt out, HELP for help.';
  var CONSENT_B = '(Optional) Also send me occasional roof-care tips and offers from ROOF EXPRESS® by text and email. Consent is not a condition of any purchase. Reply STOP or click unsubscribe anytime.';
  var NEXT_STEPS = [['Submit your request', 'About 2 minutes.'], ['We call you back', 'Phones answered 24/7. Office Mon–Fri 8–5.'],
    ['On-site inspection', 'Then you get a written estimate.'], ['Work starts', 'On the date we agree.']];
  var inlineHost = null, dlg, form, steps, cur = 0, openedAt = 0, sending = false, lastTrigger = null, tsWidget = null;

  function radios(name, opts, def) {
    return opts.map(function (o) {
      return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === def ? ' checked' : '') + '><span>' + o[1] + '</span></label>';
    }).join('');
  }
  function field(id, label, attrs, hint) {
    return '<div class="re-q__f"><label for="re-' + id + '">' + label + '</label>' +
      (hint ? '<p class="re-q__hint" id="re-h-' + id + '">' + hint + '</p>' : '') +
      '<input id="re-' + id + '" name="' + id + '" ' + attrs + ' aria-describedby="re-e-' + id + (hint ? ' re-h-' + id : '') + '">' +
      '<p class="re-q__err" id="re-e-' + id + '"></p></div>';
  }

  function buildDialog() {
    var tiles = SERVICES.map(function (s) {
      return '<label class="re-q__tile' + (s[3] ? ' re-q__tile--urgent' : '') + '"><input type="radio" name="service" value="' + s[0] + '"><span>' + s[1] + '<small>' + s[2] + '</small></span></label>';
    }).join('');
    var html =
      (inlineHost ? '<section class="re-q re-q--inline" id="re-quote" aria-labelledby="re-q-title">' : '<dialog class="re-q" id="re-quote" aria-labelledby="re-q-title" aria-describedby="re-q-sub">') +
      '<div class="re-q__wrap">' +
      '<aside class="re-q__next" aria-labelledby="re-q-next-h"><h3 id="re-q-next-h">What happens next</h3><ol>' +
      NEXT_STEPS.map(function (s) { return '<li><b>' + s[0] + '</b><span>' + s[1] + '</span></li>'; }).join('') +
      '</ol><p class="re-q__creds">CSLB Lic. #1072766 · GAF Certified Plus</p>' +
      '<p class="re-q__creds">Prefer to talk? <a href="tel:' + TEL + '" data-re-track="quote-aside">' + TEL_TXT + '</a></p></aside>' +
      '<form class="re-q__in" method="post" action="' + API + '" novalidate>' +
      '<div class="re-q__top"><div><h2 class="re-q__title" id="re-q-title">Get a free roof quote</h2>' +
      '<p class="re-q__sub" id="re-q-sub">3 short steps · about 2 minutes · no obligation</p></div>' +
      (inlineHost ? '' : '<button type="button" class="re-q__x" data-re-close aria-label="Close">' + ico('x') + '</button>') + '</div>' +
      '<div class="re-q__form">' +
      '<div class="re-q__bar" aria-hidden="true"><i></i></div><p class="re-q__count" aria-live="polite">Step 1 of 3</p>' +
      '<div class="re-q__hp" aria-hidden="true"><label for="re-website">Leave this empty</label><input id="re-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>' +

      '<section class="re-q__step" data-step="0"><h3 tabindex="-1">What do you need?</h3>' +
      '<fieldset aria-describedby="re-e-service"><legend class="re-sr">Service</legend><div class="re-q__tiles">' + tiles + '</div></fieldset>' +
      '<p class="re-q__err" id="re-e-service"></p>' +
      '<div class="re-q__alert" id="re-q-leak" role="status" hidden><span><b>Water coming in now?</b> Calling is fastest — phones answered 24/7.</span>' +
      '<a class="re-q__btn re-q__btn--call" href="tel:' + TEL + '" data-re-track="quote-leak">' + ico('phone') + 'Call ' + TEL_TXT + '</a></div>' +
      '</section>' +

      '<section class="re-q__step" data-step="1" hidden><h3 tabindex="-1">Where is the property?</h3>' +
      field('zip', 'Property ZIP code', 'type="text" inputmode="numeric" autocomplete="postal-code" maxlength="5" pattern="[0-9]{5}" required', '5 digits, for example 94127') +
      '<p class="re-q__region" id="re-q-region" aria-live="polite"></p>' +
      '<fieldset aria-describedby="re-e-property_type"><legend>Property type</legend><div class="re-q__seg">' +
      radios('property_type', [['house', 'House'], ['townhome', 'Townhome / condo'], ['multi', 'Multi-unit (2–4)'], ['commercial', 'Commercial']]) +
      '</div><p class="re-q__err" id="re-e-property_type"></p></fieldset>' +
      '<div class="re-q__f"><label for="re-roof_material">Current roof <small>(if you know)</small></label><select id="re-roof_material" name="roof_material">' +
      [['', 'Not sure'], ['asphalt', 'Asphalt shingle'], ['tile', 'Tile (clay or concrete)'], ['wood', 'Wood shake'], ['flat-torch', 'Flat – torch-down'], ['flat-single-ply', 'Flat – TPO / PVC'], ['metal', 'Metal'], ['other', 'Other']]
        .map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<fieldset><legend>When do you need this done? <small>(optional)</small></legend><div class="re-q__seg">' +
      radios('timeline', [['asap', 'As soon as possible'], ['1-3-months', 'In 1–3 months'], ['planning', 'Just planning']]) + '</div></fieldset>' +
      '<div class="re-q__f"><label for="re-details">Anything else we should know? <small>(optional)</small></label>' +
      '<p class="re-q__hint" id="re-h-details">For example: where the leak is, HOA rules, gate code. Please don’t include payment or ID numbers.</p>' +
      '<textarea id="re-details" name="details" maxlength="1000" aria-describedby="re-h-details"></textarea></div>' +
      '</section>' +

      '<section class="re-q__step" data-step="2" hidden><h3 tabindex="-1">How should we reach you?</h3>' +
      '<div class="re-q__row">' + field('first_name', 'First name', 'type="text" autocomplete="given-name" maxlength="50" required') +
      field('last_name', 'Last name', 'type="text" autocomplete="family-name" maxlength="50" required') + '</div>' +
      '<div class="re-q__row">' + field('phone', 'Mobile phone', 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20"') +
      field('email', 'Email <small>(optional)</small>', 'type="email" autocomplete="email" maxlength="120"') + '</div>' +
      field('street', 'Property street address', 'type="text" autocomplete="street-address" maxlength="100" required', 'So we can look at the roof before we call.') +
      field('city', 'City', 'type="text" autocomplete="address-level2" maxlength="50" required') +
      '<fieldset><legend>Best way to reach you</legend><div class="re-q__seg">' +
      radios('contact_method', [['call', 'Call'], ['text', 'Text'], ['email', 'Email']], 'call') + '</div></fieldset>' +
      '<label class="re-q__check"><input type="checkbox" name="consent_contact" id="re-consent_contact" aria-describedby="re-e-consent_contact"><span>' + CONSENT_A +
      ' See our <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a> and <a href="/privacy#notice-at-collection" target="_blank" rel="noopener">Notice at Collection</a>.</span></label>' +
      '<p class="re-q__err" id="re-e-consent_contact"></p>' +
      '<label class="re-q__check"><input type="checkbox" name="consent_marketing"><span>' + CONSENT_B + '</span></label>' +
      '<div class="re-q__ts" id="re-q-ts"></div>' +
      '</section>' +

      '<p class="re-q__fail" id="re-q-fail" role="alert"></p>' +
      '<div class="re-q__nav"><button type="button" class="re-q__btn re-q__btn--sec" data-re-back hidden>Back</button>' +
      '<button type="submit" class="re-q__btn re-q__btn--pri" data-re-next>Next</button></div>' +
      '<p class="re-q__notice" data-re-notice hidden>We collect your name, contact details, property address and roof details to prepare your estimate and schedule an inspection. ' +
      'We keep this for up to 24 months if you don’t hire us (longer for customers, for warranty records). ' +
      '<a href="/privacy#notice-at-collection" target="_blank" rel="noopener">Privacy Policy &amp; your California privacy rights</a>. CSLB Lic. #1072766.</p>' +
      '<p class="re-q__alt">Prefer to talk? <a href="tel:' + TEL + '" data-re-track="quote">Call ' + TEL_TXT + '</a> · <a href="sms:' + TEL + '" data-re-track="quote">Text us</a> — answered 24/7.</p>' +
      '</div>' +
      '<div class="re-q__done" tabindex="-1" role="status" hidden></div>' +
      '</form></div>' + (inlineHost ? '</section>' : '</dialog>');
    dlg = el(html);
    (inlineHost || d.body).appendChild(dlg);
    form = $('form', dlg);
    steps = $$('.re-q__step', dlg);

    form.addEventListener('submit', function (e) { e.preventDefault(); if (cur < 2) go(1); else submit(); });
    $('[data-re-back]', dlg).addEventListener('click', function () { go(-1); });
    if (!inlineHost) {
      $('[data-re-close]', dlg).addEventListener('click', closeQuote);
      dlg.addEventListener('close', onClosed);
      dlg.addEventListener('click', function (e) { if (e.target === dlg) closeQuote(); }); // backdrop click
    }
    $$('input[name=service]', dlg).forEach(function (r) {
      r.addEventListener('change', function () { setErr('service', ''); $('#re-q-leak').hidden = r.value !== 'leak' || !r.checked; });
    });
    $$('input[name=property_type]', dlg).forEach(function (r) { r.addEventListener('change', function () { setErr('property_type', ''); }); });
    var zip = $('#re-zip', dlg);
    zip.addEventListener('input', function () {
      var v = zip.value.replace(/\D/g, '').slice(0, 5); if (v !== zip.value) zip.value = v;
      var r = regionOf(v), out = $('#re-q-region');
      out.className = 're-q__region' + (r === 'outside' ? ' is-out' : '');
      out.textContent = r === 'bay-area' ? 'Bay Area — handled by our Bay Area team (San Francisco office).' :
        r === 'sacramento' ? 'Sacramento & North Valley — handled by our Sacramento & North Valley team (Harvard St office).' :
        r === 'outside' ? 'We may not serve this ZIP yet — send it anyway and we’ll tell you honestly.' : '';
    });
    $('#re-phone', dlg).addEventListener('blur', function (e) {
      var n = digits(e.target.value); if (n.length === 10) e.target.value = '(' + n.slice(0, 3) + ') ' + n.slice(3, 6) + '-' + n.slice(6);
    });
    $$('input[name=contact_method]', dlg).forEach(function (r) { r.addEventListener('change', function () { syncRequired(); }); });
    // validate on blur, clear as soon as valid
    Object.keys(CHECKS).forEach(function (k) {
      var i = form.elements[k]; if (!i || !i.addEventListener || i.length) return;
      i.addEventListener('blur', function () { if (i.value || i.getAttribute('aria-invalid') === 'true') setErr(k, CHECKS[k](i.value)); });
      i.addEventListener('input', function () { if (i.getAttribute('aria-invalid') === 'true') setErr(k, CHECKS[k](i.value)); });
    });
    $('#re-consent_contact', dlg).addEventListener('change', function (e) { if (e.target.checked) setErr('consent_contact', ''); });
    syncRequired();
    form.addEventListener('focusin', function () { if (!openedAt) openedAt = Date.now(); });
  }

  function digits(v) { var n = String(v || '').replace(/\D/g, ''); return n.length === 11 && n[0] === '1' ? n.slice(1) : n; }
  function method() { var m = form.querySelector('input[name=contact_method]:checked'); return m ? m.value : 'call'; }
  var CHECKS = {
    zip: function (v) { return /^\d{5}$/.test(v) ? '' : 'Enter your 5-digit ZIP code.'; },
    first_name: function (v) { return v.trim().length >= 1 ? '' : 'Enter your first name.'; },
    last_name: function (v) { return v.trim().length >= 1 ? '' : 'Enter your last name.'; },
    phone: function (v) {
      if (!v.trim() && method() === 'email') return '';
      return digits(v).length === 10 ? '' : 'Enter a 10-digit phone number, like (650) 555-0123.';
    },
    email: function (v) {
      if (!v.trim()) return method() === 'email' ? 'Enter your email, or choose Call or Text.' : '';
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Enter an email like name@example.com.';
    },
    street: function (v) { return v.trim().length >= 3 ? '' : 'Enter the street address of the property.'; },
    city: function (v) { return v.trim().length >= 2 ? '' : 'Enter the city.'; }
  };
  function syncRequired() {
    var m = method();
    var pl = $('label[for=re-phone]', dlg), el2 = $('label[for=re-email]', dlg);
    pl.innerHTML = 'Mobile phone' + (m === 'email' ? ' <small>(optional)</small>' : '');
    el2.innerHTML = 'Email' + (m === 'email' ? '' : ' <small>(optional)</small>');
    $('#re-phone').required = m !== 'email'; $('#re-email').required = m === 'email';
  }
  function setErr(name, msg) {
    var p = $('#re-e-' + name, dlg); if (p) p.textContent = msg || '';
    var i = form.elements[name];
    if (i && !i.length && i.setAttribute) i.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (i && i.length && i[0] && i[0].type === 'radio') { var fs = i[0].closest('fieldset'); if (fs) fs.setAttribute('aria-invalid', msg ? 'true' : 'false'); }
    return !msg;
  }
  function focusField(name) {
    var i = form.elements[name]; if (!i) return;
    if (i.length && i[0]) i = i[0];
    if (i.focus) i.focus();
  }
  function validate(n) {
    var bad = [];
    if (n === 0) { if (!form.querySelector('input[name=service]:checked')) { setErr('service', 'Choose the option closest to what you need.'); bad.push('service'); } }
    if (n === 1) {
      if (!setErr('zip', CHECKS.zip(form.elements.zip.value))) bad.push('zip');
      if (!form.querySelector('input[name=property_type]:checked')) { setErr('property_type', 'Choose the type of property.'); bad.push('property_type'); }
    }
    if (n === 2) {
      ['first_name', 'last_name', 'phone', 'email', 'street', 'city'].forEach(function (k) { if (!setErr(k, CHECKS[k](form.elements[k].value))) bad.push(k); });
      if (!form.elements.consent_contact.checked) { setErr('consent_contact', 'Please tick this box so we can contact you about your request.'); bad.push('consent_contact'); }
    }
    if (bad.length) focusField(bad[0]);
    return !bad.length;
  }
  function show(n, focus) {
    steps.forEach(function (s, k) { s.hidden = k !== n; });
    cur = n;
    $('.re-q__bar i', dlg).style.width = ((n + 1) / 3 * 100) + '%';
    $('.re-q__count', dlg).textContent = 'Step ' + (n + 1) + ' of 3: ' + STEP_NAMES[n];
    $('[data-re-back]', dlg).hidden = n === 0;
    $('[data-re-next]', dlg).textContent = n === 2 ? 'Send my request' : 'Next';
    $('[data-re-notice]', dlg).hidden = n !== 2;
    if (n === 2) renderTurnstile();
    if (focus !== false) { var h = $('h3', steps[n]); h && h.focus({ preventScroll: true }); if (!inlineHost) dlg.scrollTop = 0; else if (dlg.getBoundingClientRect().top < 0) dlg.scrollIntoView({ block: 'start' }); }
  }
  function go(dir) {
    if (dir > 0 && !validate(cur)) return;
    var n = Math.max(0, Math.min(2, cur + dir));
    if (n !== cur) { show(n); if (dir > 0) track('quote_step', { step: n + 1 }); }
  }

  function renderTurnstile() {
    var keyMeta = d.querySelector('meta[name="re-turnstile-sitekey"]'); /* set by the worker: a meta tag, no inline script */
    var key = (keyMeta && keyMeta.getAttribute('content')) || w.RE_TURNSTILE_SITEKEY; if (!key || tsWidget !== null) return;
    tsWidget = 'pending';
    var draw = function () { try { tsWidget = w.turnstile.render('#re-q-ts', { sitekey: key, action: 'quote', appearance: 'interaction-only' }); } catch (e) { tsWidget = null; } };
    if (w.turnstile) return draw();
    w.__reTsLoad = draw;
    var s = d.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__reTsLoad'; s.async = true; s.defer = true;
    s.onerror = function () { tsWidget = null; }; d.head.appendChild(s);
  }

  function payload() {
    var f = form.elements, v = function (k) { return (f[k] && f[k].value || '').trim(); };
    var chk = function (k) { var r = form.querySelector('input[name=' + k + ']:checked'); return r ? r.value : ''; };
    var utm = {}; try { utm = JSON.parse(sessionStorage.getItem('re_utm') || '{}'); } catch (e) { /* */ }
    var token = ''; try { if (w.turnstile && tsWidget && tsWidget !== 'pending') token = w.turnstile.getResponse(tsWidget) || ''; } catch (e) { /* */ }
    return {
      service: chk('service'), zip: v('zip'), region: regionOf(v('zip')), property_type: chk('property_type'),
      roof_material: v('roof_material'), timeline: chk('timeline'), details: v('details').slice(0, 1000),
      first_name: v('first_name'), last_name: v('last_name'), phone: v('phone'), email: v('email'),
      street: v('street'), city: v('city'), contact_method: method(),
      consent_contact: !!f.consent_contact.checked, consent_marketing: !!f.consent_marketing.checked,
      consent_version: CONSENT_VERSION, consent_contact_text: CONSENT_A, consent_marketing_text: f.consent_marketing.checked ? CONSENT_B : '',
      website: f.website.value, form_started_at: openedAt, elapsed_ms: Date.now() - openedAt,
      source: location.hostname + location.pathname, utm_source: utm.utm_source || '', utm_medium: utm.utm_medium || '', utm_campaign: utm.utm_campaign || '',
      turnstile_token: token
    };
  }

  function submit() {
    if (sending || !validate(2)) return;
    var data = payload(), btn = $('[data-re-next]', dlg), fail = $('#re-q-fail', dlg);
    sending = true; fail.textContent = '';
    btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Sending';
    var ctl = 'AbortController' in w ? new AbortController() : null, timer = ctl && setTimeout(function () { ctl.abort(); }, 20000);
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (j) { return { status: res.status, j: j }; });
      })
      .then(function (r) {
        var j = r.j;
        if (j && j.ok) return success(data, j.ref || j.id || '');
        if (j && j.ok === false && (j.field || j.errors)) {
          var errs = j.errors || {}; if (j.field) errs[j.field] = j.error || j.message || 'Please check this field.';
          var first = null;
          Object.keys(errs).forEach(function (k) { if (STEP_OF[k] !== undefined) { setErr(k, String(errs[k]).slice(0, 200)); if (first === null || STEP_OF[k] < STEP_OF[first]) first = k; } });
          if (first !== null) { show(STEP_OF[first], false); focusField(first); return; }
        }
        if (j && j.ok === false && (j.error || j.message) && r.status < 500 && r.status !== 404) {
          fail.textContent = String(j.error || j.message).slice(0, 240);
          return;
        }
        throw new Error('http ' + r.status);
      })
      .catch(function () {
        fail.innerHTML = 'We couldn’t send your request — nothing was lost. Please try again, call <a href="tel:' + TEL + '">' + TEL_TXT +
          '</a> (answered 24/7), or use our <a href="' + JOBBER + '" target="_blank" rel="noopener">backup request form</a>.';
        track('quote_submit_error', { reason: 'network' });
        fail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      })
      .then(function () {
        if (timer) clearTimeout(timer);
        sending = false; btn.removeAttribute('aria-busy');
        if (btn.textContent === 'Sending') btn.textContent = 'Send my request';
      });
  }

  function success(data, ref) {
    var verb = { call: 'call', text: 'text', email: 'email' }[data.contact_method] || 'call';
    var done = $('.re-q__done', dlg);
    $('.re-q__form', dlg).hidden = true;
    done.innerHTML = '<div class="re-q__tick">' + ico('check') + '</div>' +
      '<h3>Thank you, ' + esc(data.first_name) + ' — your request is in.</h3>' +
      (ref ? '<p><b>Request #' + esc(String(ref).slice(0, 40)) + '</b></p>' : '') +
      (data.service === 'leak'
        ? '<p class="re-q__urgent">Water coming in now? Call now: <a href="tel:' + TEL + '">' + TEL_TXT + '</a> — ' + promise(data.region) + '.</p>' +
          '<p style="margin-top:.75rem"><a class="re-q__btn re-q__btn--pri" href="tel:' + TEL + '" data-re-track="success">' + ico('phone') + 'Call ' + TEL_TXT + '</a></p>'
        : '<p>We’ll ' + verb + ' you to set up your free inspection.</p>') +
      '<h4 class="re-q__h4">What happens next</h4><ol><li>We contact you by ' + ({ call: 'phone', text: 'text message', email: 'email' }[data.contact_method] || 'phone') + ' — phones answered 24/7, office Mon–Fri 8–5.</li>' +
      '<li>On-site inspection, then a written estimate.</li><li>Work starts on the date we agree.</li></ol>' +
      (data.service === 'leak' ? '' : '<p class="re-q__alt">Roof leaking right now? Call <a href="tel:' + TEL + '">' + TEL_TXT + '</a>, answered 24/7.</p>') +
      (inlineHost ? '' : '<div class="re-q__nav"><button type="button" class="re-q__btn re-q__btn--sec" data-re-close>Close</button></div>');
    done.hidden = false;
    var cb = $('[data-re-close]', done); if (cb) cb.addEventListener('click', closeQuote);
    done.focus();
    track('quote_submit_success', { service: data.service, region: data.region, contact_method: data.contact_method });
    track('generate_lead', { service: data.service, contact_method: data.contact_method });
    form.dataset.sent = '1';
  }

  /* After a completed request the next open starts a brand-new form: step 1, empty fields, no errors, no
     success panel, new timer. A form that was only closed part-way is NOT reset (the entries are kept). */
  function resetQuote() {
    try { if (w.turnstile && tsWidget && tsWidget !== 'pending') w.turnstile.remove(tsWidget); } catch (e) { /* */ }
    if (dlg) dlg.remove();
    dlg = null; tsWidget = null; cur = 0; openedAt = 0; sending = false;
    buildDialog();
    if (inlineHost) show(0, false);
  }
  function openQuote(trigger, source) {
    if (!dlg) buildDialog();
    else if (form.dataset.sent) resetQuote();
    if (inlineHost) { // on-page form (static pages): scroll to it instead of opening a dialog
      dlg.scrollIntoView({ behavior: w.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      if (!openedAt) openedAt = Date.now();
      setTimeout(function () { var h = form.dataset.sent ? $('.re-q__done', dlg) : $('h3', steps[cur]); h && h.focus({ preventScroll: true }); }, 450);
      track('quote_open', { source: (source || 'cta') + '-inline' });
      return;
    }
    if (dlg.open) return;
    lastTrigger = trigger || d.activeElement;
    if (!openedAt) openedAt = Date.now();
    de.classList.add('re-modal-open');
    if (typeof dlg.showModal === 'function') dlg.showModal(); else { dlg.setAttribute('open', ''); }
    show(cur);
    track('quote_open', { source: source || 'cta' });
  }
  function closeQuote() { if (dlg && dlg.open) { if (dlg.close) dlg.close(); else { dlg.removeAttribute('open'); onClosed(); } } }
  function onClosed() {
    de.classList.remove('re-modal-open');
    if (lastTrigger && lastTrigger.focus && d.contains(lastTrigger)) lastTrigger.focus({ preventScroll: true });
  }
  w.REQuote = { open: function (src) { openQuote(null, src || 'api'); }, close: closeQuote };

  /* delegated clicks: never touches React's DOM, only reads it */
  function isQuoteLink(a) {
    if (a.hasAttribute('data-re-quote')) return true;
    var h = a.getAttribute('href') || '';
    return /clienthub\.getjobber\.com\/hubs\/[^/]+\/public\/requests\//.test(h) || h === '#quote';
  }
  d.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (h.indexOf('tel:') === 0) { track('call_click', { location: a.getAttribute('data-re-track') || (a.closest('#root') ? 'page' : 'other') }); return; }
    if (h.indexOf('sms:') === 0) { track('text_click', { location: a.getAttribute('data-re-track') || (a.closest('#root') ? 'page' : 'other') }); return; }
    if (dlg && dlg.contains(a)) return;
    if (QUOTE_FORM && isQuoteLink(a)) { e.preventDefault(); openQuote(a, a.getAttribute('data-re-quote') || 'cta'); }
  }, true);
  w.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dlg && dlg.open && !dlg.showModal) closeQuote(); });

  /* ---------- 5. Elfsight: load platform.js only when a widget nears the viewport ---------- */
  function lazyElfsight() {
    if (d.querySelector('script[src*="static.elfsight.com/platform/platform.js"]')) return; // still in HTML: nothing to do
    var tries = 0;
    (function find() {
      var t = d.querySelector('[class*="elfsight-app-"]');
      if (!t) { if (tries++ < 5) setTimeout(find, 1500); return; }
      var load = function () {
        if (d.querySelector('script[src*="elfsight.com/platform"]')) return;
        var s = d.createElement('script'); s.src = 'https://static.elfsight.com/platform/platform.js'; s.async = true; d.body.appendChild(s);
      };
      if (!('IntersectionObserver' in w)) return load();
      var io = new IntersectionObserver(function (en) {
        if (en.some(function (x) { return x.isIntersecting; })) { io.disconnect(); load(); }
      }, { rootMargin: '800px 0px' });
      io.observe(t);
      // React may replace the node during client render: re-target once if it gets detached
      setTimeout(function () { if (!d.contains(t)) { io.disconnect(); tries = 0; find(); } }, 4000);
    })();
  }

  /* ---------- 4. prefetch likely navigations + opt-in reveal outside #root ---------- */
  function speculation() {
    if (!(HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules'))) return;
    var s = d.createElement('script'); s.type = 'speculationrules';
    s.textContent = JSON.stringify({ prefetch: [{ source: 'document', where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/api/*' } }, { not: { selector_matches: '[target=_blank],[download]' } }] }, eagerness: 'moderate' }] });
    d.head.appendChild(s);
  }
  function reveal() {
    if (!('IntersectionObserver' in w) || w.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var items = $$('[data-reveal], #page section').filter(function (n) { return !n.closest('#root') && n.getBoundingClientRect().top > w.innerHeight; });
    if (!items.length) return;
    var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('is-in'); io.unobserve(x.target); } }); }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach(function (n) { n.classList.add('re-reveal'); io.observe(n); });
  }

  /* ---------- 5. home on phones: long sections start folded; the text stays in the page ---------- */
  var FOLD = ['section[data-testid="section-roof-decision"]', '#why-roof-matters', 'section[data-testid="section-service-areas-preview"]', 'section[data-testid="section-home-recent-projects"]', 'section[data-testid="section-blog-preview"]', '#process + section'];
  function foldHome() {
    if (location.pathname !== '/' || !w.matchMedia('(max-width: 767px)').matches) return;
    FOLD.forEach(function (sel) {
      var s = $('#root ' + sel); if (!s || s.querySelector('.re-more')) return;
      var h = s.querySelector('h2'), name = h ? h.textContent.trim() : '';
      var b = el('<div class="re-more"><button type="button">Show more</button></div>'), btn = b.firstChild;
      btn.setAttribute('aria-label', 'Show more: ' + name);
      function open() { s.classList.remove('re-fold'); b.remove(); }
      btn.addEventListener('click', function () { open(); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } });
      s.addEventListener('focusin', function (e) { if (!b.contains(e.target) && s.classList.contains('re-fold') && e.target.getBoundingClientRect().bottom > b.getBoundingClientRect().top) open(); });
      s.classList.add('re-fold'); s.appendChild(b);
      if (location.hash && s.querySelector(':scope ' + '[id="' + location.hash.slice(1).replace(/[^\w-]/g, '') + '"]')) open();
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    var host = d.querySelector('[data-re-quote-inline]');
    if (host && !host.closest('#root')) { inlineHost = host; buildDialog(); show(0, false); openedAt = 0; }
    mountChrome();
    afterHydration(function () { lazyElfsight(); speculation(); reveal(); foldHome(); });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();

/* ---------- Field Notes: keep the prerendered JSON-LD (#re-schema) after the app replaces it (report 43, section 5.3) ---------- */
(function(){var src=document.getElementById('re-schema-src');if(!src)return;var path=src.getAttribute('data-seo-path');
function norm(p){return p.replace(/\/+$/,'')||'/';}
function fix(){if(norm(location.pathname)!==path)return;var fn=document.getElementById('field-notes-schema');if(fn)fn.remove();
if(!document.getElementById('re-schema')){var s=document.createElement('script');s.type='application/ld+json';s.id='re-schema';s.setAttribute('data-seo-path',path);s.textContent=src.textContent;document.head.appendChild(s);}}
new MutationObserver(fix).observe(document.head,{childList:true});fix();})();

/* ---------- Home: pause the project map animation while it is off screen ---------- */
if (document.readyState === 'complete') mapPause(); else window.addEventListener('load', mapPause, { once: true });
function mapPause() { setTimeout(function () { (function(){var f=document.getElementById('project-map');if(!f||!('IntersectionObserver' in window))return;var rm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)');function set(on){var m=document.getElementById('project-map');if(!m)return;m.querySelectorAll('svg').forEach(function(s){try{on?s.unpauseAnimations():s.pauseAnimations()}catch(e){}});m.querySelectorAll('.animate-ping').forEach(function(p){p.style.animationPlayState=on?'':'paused'})}new IntersectionObserver(function(e){set(e[e.length-1].isIntersecting&&!(rm&&rm.matches))}).observe(f)})(); }, 1500); }
