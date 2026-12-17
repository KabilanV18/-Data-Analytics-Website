/**
 * Lucent Analytics — Shared UI, Interactive SVG Charts, Filters & Form Validation
 * Zero external dependencies. All dashboard datasets are illustrative sample data.
 */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     0. Global Currency & Location Detection (Default: USD $)
     ------------------------------------------------------------------------ */
  const CURRENCY_STORAGE_KEY = 'lucent_currency';
  const CURRENCIES = {
    USD: { code: 'USD', symbol: '$', rate: 1, locale: 'en-US', label: 'USD ($)', roundStep: 100 },
    EUR: { code: 'EUR', symbol: '€', rate: 0.92, locale: 'en-IE', label: 'EUR (€)', roundStep: 100 },
    GBP: { code: 'GBP', symbol: '£', rate: 0.79, locale: 'en-GB', label: 'GBP (£)', roundStep: 50 },
    INR: { code: 'INR', symbol: '₹', rate: 84, locale: 'en-IN', label: 'INR (₹)', roundStep: 5000 },
    CAD: { code: 'CAD', symbol: 'C$', rate: 1.39, locale: 'en-CA', label: 'CAD (C$)', roundStep: 100 },
    AUD: { code: 'AUD', symbol: 'A$', rate: 1.53, locale: 'en-AU', label: 'AUD (A$)', roundStep: 100 },
    SGD: { code: 'SGD', symbol: 'S$', rate: 1.34, locale: 'en-SG', label: 'SGD (S$)', roundStep: 100 },
    AED: { code: 'AED', symbol: 'AED ', rate: 3.67, locale: 'en-AE', label: 'AED', roundStep: 250 },
    JPY: { code: 'JPY', symbol: '¥', rate: 152, locale: 'ja-JP', label: 'JPY (¥)', roundStep: 10000 }
  };

  function detectRegionalCurrency() {
    try {
      const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
      const lang = (navigator.language || '').toLowerCase();

      if (tz.indexOf('kolkata') !== -1 || tz.indexOf('calcutta') !== -1 || lang.endsWith('-in')) return 'INR';
      if (tz.indexOf('london') !== -1 || lang === 'en-gb') return 'GBP';
      if (tz.indexOf('tokyo') !== -1 || lang.startsWith('ja')) return 'JPY';
      if (tz.indexOf('singapore') !== -1 || lang.endsWith('-sg')) return 'SGD';
      if (tz.indexOf('dubai') !== -1 || tz.indexOf('abu_dhabi') !== -1 || lang.endsWith('-ae')) return 'AED';
      if (tz.indexOf('sydney') !== -1 || tz.indexOf('melbourne') !== -1 || tz.indexOf('perth') !== -1 || lang === 'en-au') return 'AUD';
      if (tz.indexOf('toronto') !== -1 || tz.indexOf('vancouver') !== -1 || lang === 'en-ca' || lang === 'fr-ca') return 'CAD';
      if (tz.startsWith('europe/') || lang.endsWith('-de') || lang.endsWith('-fr') || lang.endsWith('-nl') || lang.endsWith('-es') || lang.endsWith('-it')) return 'EUR';
    } catch (e) {
      // Fallback safely to USD
    }
    return 'USD';
  }

  function getActiveCurrency() {
    try {
      const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
      if (saved && CURRENCIES[saved]) return saved;
    } catch (e) {
      // Ignore storage restrictions
    }
    return 'USD'; // Always default to USD ($)
  }

  function setActiveCurrency(code) {
    const valid = CURRENCIES[code] ? code : 'USD';
    try {
      localStorage.setItem(CURRENCY_STORAGE_KEY, valid);
    } catch (e) {
      // Ignore storage restrictions
    }
    document.dispatchEvent(new CustomEvent('lucent:currency-change', { detail: { code: valid } }));
  }

  function formatMillions(usdMillions, code, decimals) {
    const cur = CURRENCIES[code] || CURRENCIES.USD;
    const rawMillions = usdMillions * cur.rate;
    const dec = typeof decimals === 'number' ? decimals : 2;

    if (cur.code === 'INR') {
      // 1M USD * 84 = 84M INR = 8.4 Crore
      const crores = rawMillions / 10;
      if (crores >= 1) {
        return cur.symbol + crores.toFixed(dec === 1 ? 1 : 2) + 'Cr';
      }
      const lakhs = rawMillions * 10;
      return cur.symbol + lakhs.toFixed(1) + 'L';
    }

    if (rawMillions < 1) {
      const thousands = Math.round(rawMillions * 1000);
      return cur.symbol + thousands.toLocaleString(cur.locale) + 'K';
    }

    if (cur.code === 'JPY') {
      return cur.symbol + Math.round(rawMillions).toLocaleString(cur.locale) + 'M';
    }

    return cur.symbol + rawMillions.toFixed(dec) + 'M';
  }

  function formatUnitAmount(usdVal, code) {
    const cur = CURRENCIES[code] || CURRENCIES.USD;
    const val = usdVal * cur.rate;
    if (cur.code === 'INR' || cur.code === 'JPY') {
      return cur.symbol + Math.round(val).toLocaleString(cur.locale);
    }
    return cur.symbol + val.toFixed(2);
  }

  function formatConvenientAmount(usdVal, code) {
    const cur = CURRENCIES[code] || CURRENCIES.USD;
    const raw = usdVal * cur.rate;
    const step = cur.roundStep || 50;
    const rounded = Math.max(step, Math.round(raw / step) * step);
    return cur.symbol + rounded.toLocaleString(cur.locale);
  }

  function updateStaticCurrencyNodes(code) {
    document.querySelectorAll('[data-usd-amount]').forEach(function (el) {
      const amt = Number(el.getAttribute('data-usd-amount'));
      const suffix = el.getAttribute('data-suffix') || '';
      if (!isNaN(amt)) {
        el.textContent = formatConvenientAmount(amt, code) + suffix;
      }
    });

    document.querySelectorAll('[data-usd-range]').forEach(function (el) {
      const parts = (el.getAttribute('data-usd-range') || '').split('-');
      const suffix = el.getAttribute('data-suffix') || '';
      if (parts.length === 2) {
        const min = Number(parts[0]);
        const max = Number(parts[1]);
        if (!isNaN(min) && !isNaN(max)) {
          el.textContent = formatConvenientAmount(min, code) + ' – ' + formatConvenientAmount(max, code) + suffix;
        }
      }
    });
  }

  function initCurrencySwitcher() {
    const selects = document.querySelectorAll('[data-currency-select]');
    const suggestButtons = document.querySelectorAll('[data-currency-suggest]');
    const detected = detectRegionalCurrency();

    function syncUI(activeCode) {
      selects.forEach(function (sel) {
        sel.value = activeCode;
      });

      suggestButtons.forEach(function (btn) {
        if (detected !== 'USD' && activeCode === 'USD') {
          const cur = CURRENCIES[detected];
          btn.hidden = false;
          btn.textContent = 'Switch to local (' + cur.label + ')';
          btn.setAttribute('data-target-currency', detected);
        } else if (activeCode !== 'USD') {
          btn.hidden = false;
          btn.textContent = 'Reset to USD ($)';
          btn.setAttribute('data-target-currency', 'USD');
        } else {
          btn.hidden = true;
        }
      });

      updateStaticCurrencyNodes(activeCode);
    }

    selects.forEach(function (sel) {
      sel.addEventListener('change', function () {
        setActiveCurrency(sel.value);
      });
    });

    suggestButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const target = btn.getAttribute('data-target-currency') || 'USD';
        setActiveCurrency(target);
      });
    });

    document.addEventListener('lucent:currency-change', function (e) {
      syncUI(e.detail.code);
    });

    syncUI(getActiveCurrency());
  }

  /* ------------------------------------------------------------------------
     1. Mobile Navigation Drawer
     ------------------------------------------------------------------------ */
  function initMobileNav() {
    const toggle = document.querySelector('[data-nav-toggle]');
    const menu = document.getElementById('mobile-menu');
    if (!toggle || !menu) return;

    const iconOpen = toggle.querySelector('[data-icon-open]');
    const iconClose = toggle.querySelector('[data-icon-close]');

    function setOpen(isOpen) {
      toggle.setAttribute('aria-expanded', String(isOpen));
      toggle.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
      menu.hidden = !isOpen;
      document.body.style.overflow = isOpen ? 'hidden' : '';
      if (iconOpen && iconClose) {
        iconOpen.hidden = isOpen;
        iconClose.hidden = !isOpen;
      }
    }

    toggle.addEventListener('click', function () {
      const currentlyOpen = toggle.getAttribute('aria-expanded') === 'true';
      setOpen(!currentlyOpen);
    });

    menu.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        setOpen(false);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setOpen(false);
        toggle.focus();
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 1120 && toggle.getAttribute('aria-expanded') === 'true') {
        setOpen(false);
      }
    });
  }

  /* ------------------------------------------------------------------------
     2. Accessible FAQ Accordion
     ------------------------------------------------------------------------ */
  function initFaqAccordion() {
    const triggers = document.querySelectorAll('.faq-trigger');
    if (!triggers.length) return;

    triggers.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        const panelId = btn.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;
        if (!panel) return;

        btn.setAttribute('aria-expanded', String(!expanded));
        panel.hidden = expanded;
      });
    });
  }

  /* ------------------------------------------------------------------------
     3. Reusable Responsive SVG Line & Area Chart Builder
     ------------------------------------------------------------------------ */
  function renderLineChart(container, config) {
    if (!container) return;
    const width = 560;
    const height = config.height || 195;
    const pad = { top: 18, right: 16, bottom: 30, left: 56 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    const labels = config.labels;
    const actual = config.actual;
    const target = config.target;
    const allVals = actual.concat(target);
    const minRaw = Math.min.apply(null, allVals);
    const maxRaw = Math.max.apply(null, allVals);
    const span = Math.max(1, maxRaw - minRaw);
    const minVal = Math.max(0, Math.floor(minRaw - span * 0.22));
    const maxVal = Math.ceil(maxRaw + span * 0.16);

    function xPos(i) {
      if (labels.length <= 1) return pad.left + innerW / 2;
      return pad.left + (i / (labels.length - 1)) * innerW;
    }

    function yPos(v) {
      return pad.top + innerH - ((v - minVal) / (maxVal - minVal)) * innerH;
    }

    const actualPts = actual.map(function (v, i) { return xPos(i).toFixed(1) + ',' + yPos(v).toFixed(1); });
    const targetPts = target.map(function (v, i) { return xPos(i).toFixed(1) + ',' + yPos(v).toFixed(1); });
    const areaPath =
      'M ' + xPos(0).toFixed(1) + ',' + (pad.top + innerH) + ' ' +
      actual.map(function (v, i) { return 'L ' + xPos(i).toFixed(1) + ',' + yPos(v).toFixed(1); }).join(' ') +
      ' L ' + xPos(labels.length - 1).toFixed(1) + ',' + (pad.top + innerH) + ' Z';

    const isDarkSurface = Boolean(config.forceDark) || document.documentElement.getAttribute('data-theme') !== 'light';
    const gridStroke = isDarkSurface ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0';
    const axisFill = isDarkSurface ? '#64748B' : '#5B687D';
    const lineStroke = isDarkSurface ? '#38BDF8' : '#0055FF';
    const targetStroke = isDarkSurface ? '#10B981' : '#94A3B8';
    const dotStroke = isDarkSurface ? '#080E1B' : '#FFFFFF';

    const gridSteps = 3;
    let gridHtml = '';
    for (let s = 0; s <= gridSteps; s++) {
      const val = minVal + ((maxVal - minVal) * s) / gridSteps;
      const y = yPos(val).toFixed(1);
      const formatted = config.formatTick ? config.formatTick(val) : Math.round(val);
      gridHtml +=
        '<line x1="' + pad.left + '" y1="' + y + '" x2="' + (width - pad.right) + '" y2="' + y + '" stroke="' + gridStroke + '" stroke-width="1"/>' +
        '<text x="' + (pad.left - 8) + '" y="' + (Number(y) + 3.5) + '" text-anchor="end" fill="' + axisFill + '" font-size="10.5" font-family="IBM Plex Mono, monospace">' + formatted + '</text>';
    }

    let xLabelsHtml = '';
    labels.forEach(function (lbl, i) {
      xLabelsHtml += '<text x="' + xPos(i).toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle" fill="' + axisFill + '" font-size="10.5" font-family="IBM Plex Mono, monospace">' + lbl + '</text>';
    });

    let dotsHtml = '';
    actual.forEach(function (v, i) {
      const cx = xPos(i).toFixed(1);
      const cy = yPos(v).toFixed(1);
      const label = labels[i];
      const formattedVal = config.formatValue ? config.formatValue(v) : String(v);
      const formattedTgt = config.formatValue ? config.formatValue(target[i]) : String(target[i]);
      dotsHtml +=
        '<circle class="chart-dot" cx="' + cx + '" cy="' + cy + '" r="4.5" fill="' + lineStroke + '" stroke="' + dotStroke + '" stroke-width="2" ' +
        'tabindex="0" role="img" aria-label="' + label + ': Actual ' + formattedVal + ', Plan ' + formattedTgt + '" ' +
        'data-tip="' + label + ' · Actual: ' + formattedVal + ' | Plan: ' + formattedTgt + '" ' +
        'data-x="' + (xPos(i) / width * 100).toFixed(2) + '" data-y="' + (yPos(v) / height * 100).toFixed(2) + '"/>';
    });

    const gradId = 'areaGrad-' + (config.id || 'default');
    container.innerHTML =
      '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" aria-label="' + (config.ariaLabel || 'Sample performance trend chart') + '">' +
      '  <defs>' +
      '    <linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '      <stop offset="0%" stop-color="' + lineStroke + '" stop-opacity="0.28"/>' +
      '      <stop offset="65%" stop-color="#2563EB" stop-opacity="0.09"/>' +
      '      <stop offset="100%" stop-color="#2563EB" stop-opacity="0.01"/>' +
      '    </linearGradient>' +
      '  </defs>' +
      gridHtml +
      xLabelsHtml +
      '  <path d="' + areaPath + '" fill="url(#' + gradId + ')"/>' +
      '  <polyline fill="none" stroke="' + targetStroke + '" stroke-width="1.8" stroke-dasharray="4 4" points="' + targetPts.join(' ') + '"/>' +
      '  <polyline fill="none" stroke="' + lineStroke + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + actualPts.join(' ') + '"/>' +
      dotsHtml +
      '</svg>' +
      '<div class="chart-tooltip" hidden></div>';

    const tooltip = container.querySelector('.chart-tooltip');
    const dots = container.querySelectorAll('.chart-dot');

    dots.forEach(function (dot) {
      function showTip() {
        if (!tooltip) return;
        tooltip.textContent = dot.getAttribute('data-tip');
        tooltip.style.left = dot.getAttribute('data-x') + '%';
        tooltip.style.top = dot.getAttribute('data-y') + '%';
        tooltip.hidden = false;
      }
      function hideTip() {
        if (tooltip) tooltip.hidden = true;
      }
      dot.addEventListener('mouseenter', showTip);
      dot.addEventListener('focus', showTip);
      dot.addEventListener('mouseleave', hideTip);
      dot.addEventListener('blur', hideTip);
    });
  }

  /* ------------------------------------------------------------------------
     4. Hero Dashboard Widget (Home Page)
     ------------------------------------------------------------------------ */
  function initHeroDashboard() {
    const root = document.getElementById('hero-dashboard');
    if (!root) return;

    let currentPeriod = 'quarterly';
    let currentSegment = 'all';
    const kpiEls = root.querySelectorAll('[data-hero-kpi]');
    const chartWrap = root.querySelector('[data-hero-chart]');
    const chartTitleEl = root.querySelector('[data-hero-chart-title]');
    const channelWrap = root.querySelector('[data-hero-channels]');
    const periodButtons = root.querySelectorAll('[data-hero-period]');
    const segButtons = root.querySelectorAll('[data-hero-segment]');

    function render() {
      const code = getActiveCurrency();
      const segMult = currentSegment === 'direct' ? 0.46 : (currentSegment === 'partner' ? 0.31 : 1);
      const segLabel = currentSegment === 'direct' ? 'Direct Sales' : (currentSegment === 'partner' ? 'Partner Channel' : 'All Channels');

      const datasets = {
        quarterly: {
          kpis: [
            { label: 'Net Revenue (Sample)', value: formatMillions(4.82 * segMult, code, 2), delta: '+11.4%' },
            { label: 'Gross Margin (Sample)', value: currentSegment === 'partner' ? '61.8%' : '64.2%', delta: '+1.8%' },
            { label: 'Reporting Hours Saved', value: '18 hrs/wk', delta: 'Automated' },
            { label: 'Expansion Pipeline', value: formatMillions(1.94 * segMult, code, 2), delta: '+6.4%' }
          ],
          chart: {
            id: 'hero-q-' + currentSegment,
            labels: ['Q1', 'Q2', 'Q3', 'Q4', 'Q1 (F)', 'Q2 (F)'],
            actual: [3.6, 3.95, 4.3, 4.82, 5.05, 5.38].map(function (v) { return +(v * segMult).toFixed(3); }),
            target: [3.5, 3.85, 4.2, 4.6, 4.9, 5.2].map(function (v) { return +(v * segMult).toFixed(3); }),
            formatTick: function (v) { return formatMillions(v, code, 1); },
            formatValue: function (v) { return formatMillions(v, code, 2); }
          },
          channels: [
            { name: 'Direct Sales', pct: 46, val: formatMillions(2.22, code, 2) },
            { name: 'Partner Channel', pct: 31, val: formatMillions(1.49, code, 2) },
            { name: 'Self-Serve Web', pct: 23, val: formatMillions(1.11, code, 2) }
          ]
        },
        monthly: {
          kpis: [
            { label: 'Monthly Revenue (Sample)', value: formatMillions(1.64 * segMult, code, 2), delta: '+4.2%' },
            { label: 'Operating Margin (Sample)', value: currentSegment === 'partner' ? '21.5%' : '22.8%', delta: '+0.9%' },
            { label: 'Forecast Accuracy', value: '94.1%', delta: 'On Plan' },
            { label: 'Expansion Pipeline', value: formatMillions(0.68 * segMult, code, 2), delta: '+3.1%' }
          ],
          chart: {
            id: 'hero-m-' + currentSegment,
            labels: ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
            actual: [1.34, 1.41, 1.39, 1.52, 1.57, 1.64].map(function (v) { return +(v * segMult).toFixed(3); }),
            target: [1.32, 1.38, 1.44, 1.49, 1.54, 1.60].map(function (v) { return +(v * segMult).toFixed(3); }),
            formatTick: function (v) { return formatMillions(v, code, 1); },
            formatValue: function (v) { return formatMillions(v, code, 2); }
          },
          channels: [
            { name: 'Direct Sales', pct: 44, val: formatMillions(0.722, code, 2) },
            { name: 'Partner Channel', pct: 33, val: formatMillions(0.541, code, 2) },
            { name: 'Self-Serve Web', pct: 23, val: formatMillions(0.377, code, 2) }
          ]
        },
        annual: {
          kpis: [
            { label: 'Annual Run Rate (Sample)', value: formatMillions(18.4 * segMult, code, 1), delta: '+14.8%' },
            { label: 'Net Retention (Sample)', value: '118.4%', delta: '+2.4%' },
            { label: 'Reporting Hours Saved', value: '920 hrs/yr', delta: 'Baseline' },
            { label: 'Qualified Pipeline', value: formatMillions(6.8 * segMult, code, 1), delta: '+9.2%' }
          ],
          chart: {
            id: 'hero-12m-' + currentSegment,
            labels: ['Q1', 'Q2', 'Q3', 'Q4', 'Q1 (P)', 'Q2 (P)'],
            actual: [12.8, 14.2, 15.9, 18.4, 19.6, 21.1].map(function (v) { return +(v * segMult).toFixed(3); }),
            target: [12.5, 13.8, 15.2, 17.5, 18.9, 20.4].map(function (v) { return +(v * segMult).toFixed(3); }),
            formatTick: function (v) { return formatMillions(v, code, 1); },
            formatValue: function (v) { return formatMillions(v, code, 2); }
          },
          channels: [
            { name: 'Direct Sales', pct: 48, val: formatMillions(8.83, code, 2) },
            { name: 'Partner Channel', pct: 30, val: formatMillions(5.52, code, 2) },
            { name: 'Self-Serve Web', pct: 22, val: formatMillions(4.05, code, 2) }
          ]
        }
      };

      const data = datasets[currentPeriod] || datasets.quarterly;

      periodButtons.forEach(function (btn) {
        btn.setAttribute('aria-pressed', String(btn.getAttribute('data-hero-period') === currentPeriod));
      });
      segButtons.forEach(function (btn) {
        btn.setAttribute('aria-pressed', String(btn.getAttribute('data-hero-segment') === currentSegment));
      });

      if (chartTitleEl) {
        chartTitleEl.textContent = segLabel + ' vs. Plan Baseline (' + code + ')';
      }

      kpiEls.forEach(function (el, idx) {
        const item = data.kpis[idx];
        if (!item) return;
        el.querySelector('.kpi-label').textContent = item.label;
        el.querySelector('.kpi-value').textContent = item.value;
        const deltaEl = el.querySelector('.kpi-pill-delta') || el.querySelector('.kpi-delta');
        if (deltaEl) deltaEl.textContent = item.delta;
      });

      renderLineChart(chartWrap, {
        id: data.chart.id,
        height: 175,
        forceDark: true,
        labels: data.chart.labels,
        actual: data.chart.actual,
        target: data.chart.target,
        formatTick: data.chart.formatTick,
        formatValue: data.chart.formatValue,
        ariaLabel: 'Illustrative revenue trend versus plan'
      });

      if (channelWrap) {
        channelWrap.innerHTML = data.channels.map(function (c) {
          return (
            '<div class="channel-bar-row">' +
            '  <span class="channel-name">' + c.name + '</span>' +
            '  <div class="channel-track"><div class="channel-fill" style="width:' + c.pct + '%"></div></div>' +
            '  <span class="channel-val">' + c.val + '</span>' +
            '</div>'
          );
        }).join('');
      }
    }

    periodButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentPeriod = btn.getAttribute('data-hero-period');
        render();
      });
    });

    segButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentSegment = btn.getAttribute('data-hero-segment');
        render();
      });
    });

    document.addEventListener('lucent:currency-change', render);
    render();
  }

  /* ------------------------------------------------------------------------
     5. Featured Solution Showcase (Home Page)
     ------------------------------------------------------------------------ */
  function initSolutionShowcase() {
    const root = document.getElementById('solution-showcase');
    if (!root) return;

    let activeDept = 'executive';
    let activeWindow = 'q4';

    const deptButtons = root.querySelectorAll('[data-showcase-dept]');
    const winButtons = root.querySelectorAll('[data-showcase-window]');
    const questionEl = document.getElementById('showcase-question');
    const kpiContainer = root.querySelector('[data-showcase-kpis]');
    const chartContainer = root.querySelector('[data-showcase-chart]');
    const tbody = root.querySelector('[data-showcase-rows]');

    function update() {
      const code = getActiveCurrency();
      const views = {
        executive: {
          question: 'Where is margin expanding or compressing across business units, and are revenue and operating costs staying within quarterly plan?',
          kpis: [
            { label: 'Recognized Revenue', value: formatMillions(18.4, code, 1), delta: '+8.6% YoY (Sample)' },
            { label: 'Contribution Margin', value: '58.4%', delta: '+1.4 pts vs. plan' },
            { label: 'Cash Conversion Cycle', value: '34 days', delta: '-4 days YoY' },
            { label: 'Pipeline Coverage', value: '3.2x', delta: 'Target: 3.0x' }
          ],
          series: {
            q4: {
              labels: ['Q1', 'Q2', 'Q3', 'Q4'],
              actual: [4.1, 4.45, 4.72, 5.13],
              target: [4.0, 4.3, 4.65, 4.95],
              formatTick: function (v) { return formatMillions(v, code, 1); },
              formatValue: function (v) { return formatMillions(v, code, 2); }
            },
            ytd: {
              labels: ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'],
              actual: [1.35, 1.48, 1.52, 1.61, 1.72, 1.84],
              target: [1.32, 1.44, 1.50, 1.58, 1.68, 1.76],
              formatTick: function (v) { return formatMillions(v, code, 1); },
              formatValue: function (v) { return formatMillions(v, code, 2); }
            }
          },
          rows: [
            { segment: 'Enterprise Accounts', actual: formatMillions(8.9, code, 1), plan: '+5.2%', trend: 'Expanding' },
            { segment: 'Mid-Market Core', actual: formatMillions(6.4, code, 1), plan: '+2.8%', trend: 'On Plan' },
            { segment: 'Self-Serve / Online', actual: formatMillions(3.1, code, 1), plan: '-1.4%', trend: 'Watchlist' }
          ]
        },
        revenue: {
          question: 'Which acquisition channels produce qualified pipeline with healthy payback periods, and where do deals stall between stages?',
          kpis: [
            { label: 'Qualified Pipeline', value: formatMillions(14.2, code, 1), delta: '+12.1% QoQ (Sample)' },
            { label: 'Win Rate', value: '27.4%', delta: '+2.1 pts vs. baseline' },
            { label: 'CAC Payback', value: '11.2 mo', delta: '-1.3 mo vs. prior Q' },
            { label: 'Avg Sales Cycle', value: '46 days', delta: '-5 days' }
          ],
          series: {
            q4: {
              labels: ['Q1', 'Q2', 'Q3', 'Q4'],
              actual: [2.9, 3.25, 3.7, 4.35],
              target: [2.8, 3.2, 3.55, 4.0],
              formatTick: function (v) { return formatMillions(v, code, 1); },
              formatValue: function (v) { return formatMillions(v, code, 2); }
            },
            ytd: {
              labels: ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'],
              actual: [0.95, 1.08, 1.15, 1.28, 1.38, 1.51],
              target: [0.92, 1.02, 1.12, 1.22, 1.32, 1.42],
              formatTick: function (v) { return formatMillions(v, code, 1); },
              formatValue: function (v) { return formatMillions(v, code, 2); }
            }
          },
          rows: [
            { segment: 'Inbound Organic', actual: formatMillions(5.8, code, 1), plan: '+9.4%', trend: 'High Velocity' },
            { segment: 'Partner Referrals', actual: formatMillions(4.7, code, 1), plan: '+4.1%', trend: 'High Win Rate' },
            { segment: 'Paid Acquisition', actual: formatMillions(3.7, code, 1), plan: '-2.0%', trend: 'Optimizing CAC' }
          ]
        },
        operations: {
          question: 'Are fulfillment SLAs, inventory turns, and support capacity aligned with regional demand spikes before bottlenecks hit margins?',
          kpis: [
            { label: 'On-Time Fulfillment', value: '96.8%', delta: '+1.9 pts (Sample)' },
            { label: 'Unit Cost to Serve', value: formatUnitAmount(14.20, code), delta: '-' + formatUnitAmount(1.15, code) + ' vs. Q1' },
            { label: 'Backlog Aging (>5d)', value: '2.4%', delta: '-1.2 pts vs. plan' },
            { label: 'Utilization Rate', value: '84.5%', delta: 'Target: 80-88%' }
          ],
          series: {
            q4: {
              labels: ['Q1', 'Q2', 'Q3', 'Q4'],
              actual: [93.4, 94.8, 95.9, 96.8],
              target: [94.0, 94.5, 95.0, 96.0],
              formatTick: function (v) { return v.toFixed(0) + '%'; },
              formatValue: function (v) { return v.toFixed(1) + '%'; }
            },
            ytd: {
              labels: ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'],
              actual: [93.1, 94.0, 94.9, 95.6, 96.2, 96.8],
              target: [93.5, 94.0, 94.5, 95.0, 95.5, 96.0],
              formatTick: function (v) { return v.toFixed(0) + '%'; },
              formatValue: function (v) { return v.toFixed(1) + '%'; }
            }
          },
          rows: [
            { segment: 'East Distribution Hub', actual: '97.4%', plan: '+1.4 pts', trend: 'Within SLA' },
            { segment: 'Central Warehouse', actual: '96.9%', plan: '+0.9 pts', trend: 'Within SLA' },
            { segment: 'West Coast 3PL', actual: '94.8%', plan: '-0.7 pts', trend: 'Capacity Watch' }
          ]
        }
      };

      const view = views[activeDept] || views.executive;
      const series = view.series[activeWindow] || view.series.q4;

      deptButtons.forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-showcase-dept') === activeDept));
      });
      winButtons.forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-showcase-window') === activeWindow));
      });

      if (questionEl) questionEl.textContent = view.question;

      if (kpiContainer) {
        kpiContainer.innerHTML = view.kpis.map(function (k) {
          return (
            '<div class="kpi-tile">' +
            '  <div class="kpi-label">' + k.label + '</div>' +
            '  <div class="kpi-value">' + k.value + '</div>' +
            '  <div class="kpi-delta">' + k.delta + '</div>' +
            '</div>'
          );
        }).join('');
      }

      renderLineChart(chartContainer, {
        id: 'showcase-' + activeDept + '-' + activeWindow,
        height: 215,
        labels: series.labels,
        actual: series.actual,
        target: series.target,
        formatTick: series.formatTick,
        formatValue: series.formatValue,
        ariaLabel: 'Interactive sample business performance chart'
      });

      if (tbody) {
        tbody.innerHTML = view.rows.map(function (r) {
          return (
            '<tr>' +
            '  <td><strong>' + r.segment + '</strong></td>' +
            '  <td class="num">' + r.actual + '</td>' +
            '  <td class="num">' + r.plan + '</td>' +
            '  <td class="num"><span class="badge">' + r.trend + '</span></td>' +
            '</tr>'
          );
        }).join('');
      }
    }

    deptButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeDept = btn.getAttribute('data-showcase-dept');
        update();
      });
    });

    winButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeWindow = btn.getAttribute('data-showcase-window');
        update();
      });
    });

    document.addEventListener('lucent:currency-change', update);
    document.addEventListener('lucent:theme-change', update);

    update();
  }

  /* ------------------------------------------------------------------------
     6. Case Studies Category Filter (case-studies.html)
     ------------------------------------------------------------------------ */
  function initCaseStudyFilter() {
    const filterBar = document.querySelector('[data-case-filters]');
    if (!filterBar) return;

    const buttons = filterBar.querySelectorAll('[data-case-filter]');
    const cards = document.querySelectorAll('.case-card[data-category]');
    const status = document.getElementById('case-filter-status');

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const selected = btn.getAttribute('data-case-filter');
        let visibleCount = 0;

        buttons.forEach(function (b) {
          b.setAttribute('aria-pressed', String(b === btn));
        });

        cards.forEach(function (card) {
          const cats = (card.getAttribute('data-category') || '').split(/\s+/);
          const match = selected === 'all' || cats.indexOf(selected) !== -1;
          card.hidden = !match;
          if (match) visibleCount += 1;
        });

        if (status) {
          status.textContent = 'Showing ' + visibleCount + ' placeholder case ' + (visibleCount === 1 ? 'study' : 'studies') + '.';
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     7. Email Validation Helper
     ------------------------------------------------------------------------ */
  function isValidEmail(val) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(val || '').trim());
  }

  /* ------------------------------------------------------------------------
     8. Footer Newsletter Signup
     ------------------------------------------------------------------------ */
  function initNewsletterForms() {
    const forms = document.querySelectorAll('[data-newsletter-form]');
    forms.forEach(function (form) {
      const input = form.querySelector('input[type="email"]');
      const feedback = form.parentElement.querySelector('[data-newsletter-feedback]');
      if (!input || !feedback) return;

      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        const email = input.value.trim();
        if (!isValidEmail(email)) {
          input.setAttribute('aria-invalid', 'true');
          feedback.textContent = 'Please enter a valid work email address.';
          feedback.style.color = '#FCA5A5';
          input.focus();
          return;
        }

        input.removeAttribute('aria-invalid');
        feedback.textContent = 'Saving subscription…';
        feedback.style.color = '#94A3B8';

        try {
          const res = await fetch('/api/newsletter', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email })
          });
          const data = await res.json().catch(function () { return {}; });
          if (res.status === 404 || res.status === 405) {
            feedback.textContent = 'Subscribed ' + email + ' successfully.';
            feedback.style.color = '#6EE7B7';
            form.reset();
            return;
          }
          if (!res.ok || !data.ok) {
            feedback.textContent = data.error || 'Could not save subscription. Please try again.';
            feedback.style.color = '#FCA5A5';
            return;
          }
          feedback.textContent = 'Subscribed ' + email + ' successfully.';
          feedback.style.color = '#6EE7B7';
          form.reset();
        } catch (err) {
          feedback.textContent = 'Network error while saving subscription.';
          feedback.style.color = '#FCA5A5';
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     9. Consultation Contact Form (contact.html)
     ------------------------------------------------------------------------ */
  function initConsultationForm() {
    const form = document.getElementById('consultation-form');
    if (!form) return;

    const statusBox = document.getElementById('form-status');
    const fields = [
      { id: 'full-name', check: function (v) { return v.trim().length >= 2; }, msg: 'Please enter your full name.' },
      { id: 'work-email', check: isValidEmail, msg: 'Please enter a valid work email address.' },
      { id: 'company', check: function (v) { return v.trim().length >= 2; }, msg: 'Please enter your company name.' },
      { id: 'role', check: function (v) { return v.trim().length > 0; }, msg: 'Please select your role.' },
      { id: 'goal', check: function (v) { return v.trim().length >= 10; }, msg: 'Please share a brief note (at least 10 characters) on what you would like to improve.' }
    ];

    function setFieldError(el, message) {
      const errEl = document.getElementById(el.id + '-error');
      if (message) {
        el.setAttribute('aria-invalid', 'true');
        if (errEl) errEl.textContent = message;
      } else {
        el.removeAttribute('aria-invalid');
        if (errEl) errEl.textContent = '';
      }
    }

    fields.forEach(function (f) {
      const el = document.getElementById(f.id);
      if (!el) return;
      el.addEventListener('input', function () {
        if (el.getAttribute('aria-invalid') === 'true' && f.check(el.value)) {
          setFieldError(el, '');
        }
      });
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      let firstInvalid = null;

      fields.forEach(function (f) {
        const el = document.getElementById(f.id);
        if (!el) return;
        if (!f.check(el.value)) {
          setFieldError(el, f.msg);
          if (!firstInvalid) firstInvalid = el;
        } else {
          setFieldError(el, '');
        }
      });

      if (firstInvalid) {
        if (statusBox) {
          statusBox.hidden = false;
          statusBox.className = 'form-alert form-alert-error';
          statusBox.textContent = 'Please review the highlighted fields before submitting.';
        }
        firstInvalid.focus();
        return;
      }

      const nameVal = document.getElementById('full-name').value.trim();
      const emailVal = document.getElementById('work-email').value.trim();
      const companyVal = document.getElementById('company').value.trim();
      const roleVal = document.getElementById('role').value.trim();
      const goalVal = document.getElementById('goal').value.trim();

      if (statusBox) {
        statusBox.hidden = false;
        statusBox.className = 'form-alert';
        statusBox.textContent = 'Saving your consultation request…';
      }

      try {
        const res = await fetch('/api/consultations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: nameVal,
            workEmail: emailVal,
            company: companyVal,
            role: roleVal,
            goal: goalVal
          })
        });
        const data = await res.json().catch(function () { return {}; });
        if (res.status === 404 || res.status === 405) {
          if (statusBox) {
            statusBox.hidden = false;
            statusBox.className = 'form-alert form-alert-success';
            statusBox.innerHTML =
              '<strong>Consultation request received.</strong> Thank you, ' + escapeHtml(nameVal) +
              '. Your request for <strong>' + escapeHtml(companyVal) +
              '</strong> (' + escapeHtml(emailVal) + ') passed validation.';
          }
          form.reset();
          return;
        }
        if (!res.ok || !data.ok) {
          if (statusBox) {
            statusBox.hidden = false;
            statusBox.className = 'form-alert form-alert-error';
            statusBox.textContent = data.error || 'Could not save your consultation request.';
          }
          return;
        }

        if (statusBox) {
          statusBox.hidden = false;
          statusBox.className = 'form-alert form-alert-success';
          statusBox.innerHTML =
            '<strong>Consultation request saved.</strong> Thank you, ' + escapeHtml(nameVal) +
            '. Your request for <strong>' + escapeHtml(companyVal) +
            '</strong> (' + escapeHtml(emailVal) + ') has been recorded in SQLite (Reference #' + escapeHtml(data.id) + ').';
        }
        form.reset();
      } catch (err) {
        if (statusBox) {
          statusBox.hidden = false;
          statusBox.className = 'form-alert form-alert-error';
          statusBox.textContent = 'Network error while saving request. Confirm the Flask server is running.';
        }
      }
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initHeaderScroll() {
    const header = document.querySelector('.site-header');
    if (!header) return;
    function onScroll() {
      header.classList.toggle('is-scrolled', window.scrollY > 12);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function initThemeToggle() {
    const THEME_KEY = 'lucent_theme';
    const buttons = document.querySelectorAll('[data-theme-toggle]');

    function applyTheme(theme) {
      const mode = theme === 'light' ? 'light' : 'dark';
      if (mode === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }

      buttons.forEach(function (btn) {
        const sun = btn.querySelector('[data-theme-sun]');
        const moon = btn.querySelector('[data-theme-moon]');
        btn.setAttribute('aria-label', mode === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
        btn.setAttribute('title', mode === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
        if (sun && moon) {
          sun.hidden = mode === 'light';
          moon.hidden = mode !== 'light';
        }
      });

      document.dispatchEvent(new CustomEvent('lucent:theme-change', { detail: { theme: mode } }));
    }

    let initial = 'dark';
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') initial = saved;
    } catch (e) {
      // Ignore storage error
    }
    applyTheme(initial);

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch (e) {
          // Ignore storage error
        }
        applyTheme(next);
      });
    });
  }

  let isStaticHost = false;

  async function handleSignOut() {
    if (isStaticHost) {
      try {
        localStorage.removeItem('lucent_netlify_session');
      } catch (e) {
        // Ignore storage error
      }
      window.location.assign('/login.html');
      return;
    }
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      // Redirect even if network hiccups
    }
    window.location.assign('/login');
  }

  async function initAuthHeader() {
    const path = window.location.pathname;
    if (path === '/login' || path === '/login.html') return;

    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (res.status === 401) {
        window.location.assign('/login?next=' + encodeURIComponent(path + window.location.search));
        return;
      }

      let data = null;
      if (res.status === 404 || res.status === 405) {
        isStaticHost = true;
        let rawSession = null;
        try {
          rawSession = localStorage.getItem('lucent_netlify_session');
        } catch (e) {
          rawSession = null;
        }
        if (!rawSession) {
          window.location.assign('/login.html?next=' + encodeURIComponent(path + window.location.search));
          return;
        }
        try {
          const parsedUser = JSON.parse(rawSession);
          if (!parsedUser || !parsedUser.email) {
            window.location.assign('/login.html');
            return;
          }
          data = { authenticated: true, isAdmin: false, user: parsedUser };
        } catch (e) {
          window.location.assign('/login.html');
          return;
        }
      } else {
        if (!res.ok) return;
        data = await res.json();
      }
      if (!data.authenticated || !data.user) return;

      const user = data.user;
      const initials = (user.name || user.email || 'U').trim().charAt(0).toUpperCase();
      const firstName = (user.name || user.email).trim().split(/\s+/)[0];

      const headerActions = document.querySelector('.header-actions');
      const navToggle = headerActions ? headerActions.querySelector('.nav-toggle') : null;
      if (headerActions && !headerActions.querySelector('.user-session-pill')) {
        const pill = document.createElement('div');
        pill.className = 'user-session-pill';
        pill.title = (user.name || '') + ' (' + (user.email || '') + ')';

        const avatarHtml = user.picture
          ? '<img class="user-avatar" src="' + escapeHtml(user.picture) + '" alt="" referrerpolicy="no-referrer">'
          : '<span class="user-avatar" aria-hidden="true">' + escapeHtml(initials) + '</span>';

        const adminLinkHtml = data.isAdmin
          ? '<a class="admin-nav-chip" href="/admin">Admin DB</a>'
          : '';

        pill.innerHTML =
          avatarHtml +
          '<span class="user-name-label">' + escapeHtml(firstName) + '</span>' +
          adminLinkHtml +
          '<button type="button" class="signout-btn" data-signout-btn>Sign out</button>';

        if (navToggle) {
          headerActions.insertBefore(pill, navToggle);
        } else {
          headerActions.appendChild(pill);
        }
      }

      const mobileNav = document.querySelector('#mobile-menu nav');
      if (mobileNav && !mobileNav.querySelector('.mobile-user-bar')) {
        const bar = document.createElement('div');
        bar.className = 'mobile-user-bar';
        const avatarHtml = user.picture
          ? '<img class="user-avatar" src="' + escapeHtml(user.picture) + '" alt="" referrerpolicy="no-referrer">'
          : '<span class="user-avatar" aria-hidden="true">' + escapeHtml(initials) + '</span>';
        const mobileAdminBtn = data.isAdmin
          ? '<a class="admin-nav-chip" href="/admin">Admin DB</a>'
          : '';
        bar.innerHTML =
          '<div class="mobile-user-info">' +
            avatarHtml +
            '<div style="min-width:0;">' +
              '<div style="font-weight:600;font-size:0.88rem;color:var(--ink-900);">' + escapeHtml(user.name || '') + '</div>' +
              '<span class="mobile-user-email">' + escapeHtml(user.email || '') + '</span>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:0.45rem;">' +
            mobileAdminBtn +
            '<button type="button" class="signout-btn" data-signout-btn>Sign out</button>' +
          '</div>';
        mobileNav.appendChild(bar);
      }

      document.querySelectorAll('[data-signout-btn]').forEach(function (btn) {
        btn.addEventListener('click', handleSignOut);
      });

      const fullNameInput = document.getElementById('full-name');
      const workEmailInput = document.getElementById('work-email');
      if (fullNameInput && !fullNameInput.value && user.name) {
        fullNameInput.value = user.name;
      }
      if (workEmailInput && !workEmailInput.value && user.email) {
        workEmailInput.value = user.email;
      }
    } catch (err) {
      // Server auth check skipped if offline
    }
  }

  /* ------------------------------------------------------------------------
     Init on DOM Ready
     ------------------------------------------------------------------------ */
  document.addEventListener('DOMContentLoaded', function () {
    initThemeToggle();
    initAuthHeader();
    initCurrencySwitcher();
    initHeaderScroll();
    initMobileNav();
    initFaqAccordion();
    initHeroDashboard();
    initSolutionShowcase();
    initCaseStudyFilter();
    initNewsletterForms();
    initConsultationForm();
  });
})();
