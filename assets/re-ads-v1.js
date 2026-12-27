// Google Ads lead measurement for roof-ex.com.
// Google's tag is loaded only for visitors who arrived from a Google ad (now or earlier in this browser).
// Two outcomes: a tap on the phone number, and opening the Jobber form. No names, numbers or form data are sent.
(function () {
  'use strict';
  var ID = 'AW-16459361173';
  var PHONE = ID + '/vIF6CPnIq9QdEJXXt6g9', FORM = ID + '/T9JJCPzIq9QdEJXXt6g9';
  var w = window, d = document;
  if (w.__reAds || navigator.globalPrivacyControl) return;
  var q = new URLSearchParams(location.search);
  var fromAd = ['gclid', 'gbraid', 'wbraid'].some(function (k) { return /^[\w.-]{10,512}$/.test(q.get(k) || ''); });
  if (!fromAd && !/(?:^|;\s*)_gcl_(?:aw|gb)=/.test(d.cookie)) return;
  w.__reAds = true;
  // Private queue: the site's own analytics code keeps working as before.
  w.reAdsLayer = w.reAdsLayer || [];
  function tag() { w.reAdsLayer.push(arguments); }
  // Exclude legacy and quote-only destinations. Respect existing opt-outs for the active property.
  var GA = 'G-QQFVGDE5PD';
  ['G-KY2L7HGTGN', 'G-Z3HR361NG6', 'G-WJCTTYKQMF'].forEach(function (g) { w['ga-disable-' + g] = true; });
  tag('js', new Date());
  tag('config', ID, { allow_ad_personalization_signals: false, allow_enhanced_conversions: false, send_page_view: false });
  // Only supply a paid page view when no site analytics queue owns it.
  // Leave consent management and existing tracking to the site's tag if present.
  if (!w['ga-disable-' + GA] && !w.gtag && !w.dataLayer &&
      location.hostname === 'roof-ex.com') {
    tag('config', GA, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      send_page_view: true
    });
  }
  var s = d.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID + '&l=reAdsLayer';
  d.head.appendChild(s);
  var last = {};
  function send(to) {
    var now = Date.now();
    if (last[to] && now - last[to] < 3000) return; // double tap
    last[to] = now;
    tag('event', 'conversion', { send_to: to, value: 1.0, currency: 'USD', transport_type: 'beacon' });
  }
  function onClick(e) {
    if (e.type === 'auxclick' && e.button !== 1) return;
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    if (/^tel:/i.test(h)) send(PHONE);
    else if (/^https:\/\/clienthub\.getjobber\.com\/hubs\/[^/]+\/public\/requests\//.test(h)) send(FORM);
  }
  d.addEventListener('click', onClick, true);
  d.addEventListener('auxclick', onClick, true);
})();
