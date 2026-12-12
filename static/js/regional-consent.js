// Read site settings from the banner and region policy from CloudFront.
(() => {
  const banner = document.querySelector('[data-regional-consent]');
  if (!banner) return;
  const { storageKey, googleId, googleMode } = banner.dataset;
  const accept = banner.querySelector('[data-consent="granted"]');
  const gpc = navigator.globalPrivacyControl === true;
  const lifetime = 180 * 24 * 60 * 60 * 1000;
  let storageAvailable = false;
  try {
    const probeKey = `${storageKey}-availability`;
    localStorage.setItem(probeKey, '1');
    localStorage.removeItem(probeKey);
    storageAvailable = true;
  } catch { /* No automatic analytics when preferences cannot be saved. */ }
  let loaded = false;
  let revision = 0;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag('consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied',
    functionality_storage: 'granted', security_storage: 'granted'
  });
  gtag('set', 'ads_data_redaction', true);
  gtag('set', 'url_passthrough', false);
  gtag('set', 'allow_google_signals', false);
  gtag('set', 'allow_ad_personalization_signals', false);
  gtag('set', 'allow_user_provided_data', false);

  function readChoice() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === 'granted' || raw === 'denied') return raw;
      const saved = JSON.parse(raw);
      // Optional migration for an earlier explicit analytics preference.
      if (saved?.version === undefined && typeof saved?.analytics === 'boolean') {
        return saved.analytics ? 'granted' : 'denied';
      }
      if (saved?.version !== 1 || !['granted', 'denied'].includes(saved.choice)) return null;
      if (!Number.isFinite(saved.updatedAt) || saved.updatedAt > Date.now() || Date.now() - saved.updatedAt > lifetime) return null;
      return saved.choice;
    } catch { return null; }
  }

  function showSettings() {
    banner.hidden = false;
    banner.classList.remove('hidden');
  }

  function clearAnalyticsCookies() {
    const domains = [''];
    const labels = location.hostname.split('.');
    for (let i = 0; i < labels.length - 1; i += 1) {
      const domain = labels.slice(i).join('.');
      domains.push(`; domain=${domain}`, `; domain=.${domain}`);
    }
    for (const part of document.cookie.split(';')) {
      const name = part.split('=')[0].trim();
      if (!/^(_ga|_gid|_gat)/.test(name)) continue;
      for (const domain of domains) {
        document.cookie = `${name}=; Max-Age=0; path=/${domain}; SameSite=Lax`;
      }
    }
  }

  function applyChoice(choice) {
    const granted = choice === 'granted' && !gpc;
    gtag('consent', 'update', { analytics_storage: granted ? 'granted' : 'denied' });
    if (granted && !loaded) {
      loaded = true;
      const script = document.createElement('script');
      script.async = true;
      if (googleMode === 'gtm') {
        window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
        script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(googleId)}`;
      } else {
        gtag('js', new Date());
        gtag('config', googleId, {
          allow_google_signals: false, allow_ad_personalization_signals: false,
          allow_user_provided_data: false
        });
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleId)}`;
      }
      document.head.append(script);
    } else if (!granted) {
      clearAnalyticsCookies();
      if (loaded) location.reload();
    }
    banner.hidden = true;
  }

  banner.addEventListener('click', event => {
    const button = event.target.closest('[data-consent]');
    if (!button || !['granted', 'denied'].includes(button.dataset.consent)) return;
    revision += 1;
    const choice = gpc ? 'denied' : button.dataset.consent;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 1, choice, updatedAt: Date.now() }));
    } catch { /* Choice still applies to this page when storage is unavailable. */ }
    applyChoice(choice);
  });
  for (const control of document.querySelectorAll('[data-privacy-settings]')) {
    control.addEventListener('click', event => {
      event.preventDefault();
      revision += 1;
      showSettings();
    });
  }
  if (gpc) {
    accept.disabled = true;
    accept.title = 'Analytics disabled by your browser privacy signal';
  }

  async function initialize() {
    const saved = storageAvailable ? readChoice() : null;
    if (gpc || saved) { applyChoice(gpc ? 'denied' : saved); return; }
    if (!storageAvailable) { showSettings(); return; }
    const initialRevision = revision;
    let policy = 'opt-in';
    try {
      const response = await fetch('/privacy-region', {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) throw new Error('Region lookup failed');
      const result = await response.json();
      if (result.version === 1 && result.policy === 'no-prompt') policy = 'no-prompt';
    } catch { /* Unknown location or a failed lookup requires explicit opt-in. */ }
    if (revision !== initialRevision) return;
    if (policy === 'no-prompt') applyChoice('granted');
    else showSettings();
  }
  initialize();
})();
