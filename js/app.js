import { downloadMatchesIcs } from './ics.js';

const MONTHS_FULL_IT = [
  '',
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
];

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toLocalDateStr(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Determina il codice comitato FIPAV Online per una categoria:
 * - 12000: Comitato Regionale Lazio (Serie C, Serie D, Serie B)
 * - 12061: Comitato Territoriale Viterbo (es. 1DM configurata in club.json)
 * - 12060: Comitato Territoriale Roma (default categorie territoriali e Under)
 */
function getFipavCommitteeCode(catCode, categoriesCfg = {}) {
  const cfg = categoriesCfg[catCode];
  if (cfg && cfg.fipavCommittee) return cfg.fipavCommittee;
  if (/^([BCD][12]?)([MF])/i.test(catCode || '')) return '12000';
  if ((catCode || '').toUpperCase() === '1DM') return '12061';
  return '12060';
}

function getFipavLiveUrl(catCode, categoriesCfg = {}) {
  const comi = getFipavCommitteeCode(catCode, categoriesCfg);
  return `https://public.fipavonline.it/live?comi=${encodeURIComponent(comi)}`;
}

/**
 * Finestra temporale di gara in corso: da 15 minuti prima dell'inizio fino a 2h30 dopo.
 */
function isMatchInLiveWindow(match, now = new Date()) {
  if (!match) return false;
  const startMs = new Date(match.datetime).getTime();
  const nowMs = now.getTime();
  return nowMs >= startMs - 15 * 60 * 1000 && nowMs <= startMs + 150 * 60 * 1000;
}

/**
 * Il bottone "Live FIPAV" compare ESCLUSIVAMENTE per gare FIPAV attualmente in corso.
 */
function isFipavMatchLiveNow(match, now = new Date()) {
  if (!match || match.federation !== 'FIPAV') return false;
  return isMatchInLiveWindow(match, now);
}

/**
 * Una partita resta tra le "Prossime Partite" fino a 2 ore e mezza dopo l'inizio
 * (così durante lo svolgimento resta ben visibile in prima pagina come "IN CAMPO / OGGI").
 */
function isUpcomingMatch(match, now = new Date()) {
  const start = new Date(match.datetime);
  const endBuffer = new Date(start.getTime() + 150 * 60 * 1000);
  return endBuffer >= now;
}

function getRelativeDayBadge(match, now = new Date()) {
  const todayStr = toLocalDateStr(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const tomorrowStr = toLocalDateStr(tomorrow);

  const start = new Date(match.datetime);
  const diffMs = start.getTime() - now.getTime();

  if (match.date === todayStr) {
    if (diffMs <= 0 && diffMs >= -150 * 60 * 1000) {
      return { label: 'In Campo Ora', cls: 'day-flag--today', isToday: true };
    }
    return { label: 'Oggi in Campo', cls: 'day-flag--today', isToday: true };
  }
  if (match.date === tomorrowStr) {
    return { label: 'Domani', cls: 'day-flag--tomorrow', isToday: false };
  }
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays > 1 && diffDays <= 6) {
    return { label: `Tra ${diffDays} gg`, cls: 'day-flag--soon', isToday: false };
  }
  return null;
}

function formatCountdownText(match, now = new Date()) {
  const start = new Date(match.datetime);
  const diffMs = start.getTime() - now.getTime();
  if (diffMs <= 0 && diffMs >= -150 * 60 * 1000) {
    return 'Gara in corso in palestra!';
  }
  if (diffMs < 0) return '';
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  if (days > 0) {
    return `Fischio d'inizio tra ${days}g ${hours}h`;
  }
  if (hours > 0) {
    return `Fischio d'inizio tra ${hours}h ${mins}m`;
  }
  return `Fischio d'inizio tra ${mins} minuti`;
}

/**
 * Tasto UNIFICATO Numero Gara / Live Score FIPAV:
 * - Se la gara FIPAV è IN CORSO: diventa il bottone "🔴 Live FIPAV #6520" (apre il Live Score del comitato)
 * - Se la gara FIPAV NON è in corso: è il bottone "Gara #356 ↗" (apre la pagina ufficiale del Girone FIPAV)
 * - Per gare AICS: mostra l'etichetta statica "Gara #95"
 */
function renderFusedGaraControl(match, now = new Date(), categoriesCfg = {}) {
  const showLiveFipav = isFipavMatchLiveNow(match, now);
  const num = match.matchNumber ? `#${escapeHtml(match.matchNumber)}` : '';

  if (showLiveFipav) {
    const liveUrl = getFipavLiveUrl(match.categoryCode, categoriesCfg);
    const liveText = num ? `Live ${num}` : 'Live FIPAV';
    return `<a
      href="${escapeHtml(liveUrl)}"
      target="_blank"
      rel="noopener noreferrer"
      class="gara-btn gara-btn--live"
      aria-label="Segui il Live Score FIPAV ${num}"
      title="Partita in corso: apri Live Score FIPAV"
    ><span class="live-dot" aria-hidden="true"></span>${liveText}</a>`;
  }

  if (!match.matchNumber && !match.gironeUrl) return '';
  const label = num ? `Gara ${num}` : 'Girone FIPAV';
  if (match.gironeUrl) {
    return `<a
      href="${escapeHtml(match.gironeUrl)}"
      target="_blank"
      rel="noopener noreferrer"
      class="gara-btn"
      title="Apri pagina ufficiale del girone su FIPAV Online"
    >${label} ↗</a>`;
  }
  return `<span class="gara-btn gara-btn--static">${label}</span>`;
}

function renderMatchCard(match, now = new Date(), mobileExtra = false, categoriesCfg = {}) {
  const isAics = match.federation === 'AICS';
  const relBadge = getRelativeDayBadge(match, now);
  const myTeam = match.isHome ? match.homeTeam : match.awayTeam;
  const opponentTeam = match.isHome ? match.awayTeam : match.homeTeam;
  const locBadge = match.isHome
    ? `<span class="loc-pill loc-pill--home"><span class="loc-lbl-full">🏠 Casa</span><span class="loc-lbl-short">🏠 Casa</span></span>`
    : `<span class="loc-pill loc-pill--away"><span class="loc-lbl-full">🚌 Trasferta</span><span class="loc-lbl-short">🚌 Trasf.</span></span>`;

  const cardClasses = [
    'match-card',
    isAics ? 'match-card--aics' : '',
    relBadge && relBadge.isToday ? 'match-card--today' : '',
    mobileExtra ? 'match-card--mobile-extra' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const pillClass = isAics ? 'circuit-pill--aics' : 'circuit-pill--fipav';
  const weekdayShort = match.weekday.slice(0, 3);
  const shortCat = match.categoryShort || match.categoryName;

  return `
    <article class="${cardClasses}">
      <div class="match-card__top">
        <div class="match-card__badges">
          <span class="circuit-pill ${pillClass}">${escapeHtml(match.federation)}</span>
          <span class="cat-badge" title="${escapeHtml(match.categoryName)}">
            <span class="cat-lbl-full">${escapeHtml(match.categoryName)}</span>
            <span class="cat-lbl-short">${escapeHtml(shortCat)}</span>
          </span>
          ${locBadge}
        </div>
        ${
          relBadge
            ? `<span class="day-flag ${relBadge.cls}">${escapeHtml(relBadge.label)}</span>`
            : ''
        }
      </div>

      <div class="match-card__datetime">
        <div class="match-card__dt-left">
          <span class="match-card__date">
            ${escapeHtml(weekdayShort)} ${match.day} ${escapeHtml(match.monthShort)}<span class="cat-lbl-full"> ${match.year}</span>
          </span>
          <span class="match-card__time">• ${escapeHtml(match.time)}</span>
        </div>
        ${renderFusedGaraControl(match, now, categoriesCfg)}
      </div>

      <div class="match-card__teams">
        <div class="match-card__team-home">${escapeHtml(myTeam)}</div>
        <div class="match-card__opponent-row">
          <span class="match-card__vs">vs</span>
          <h3 class="match-card__team-away">${escapeHtml(opponentTeam)}</h3>
        </div>
      </div>

      <div class="match-card__footer">
        <div class="match-card__venue" title="${escapeHtml(match.venueFullName)} — ${escapeHtml(match.venueAddress)}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true" style="flex-shrink:0;color:#0e76c7;">
            <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"></path>
            <circle cx="12" cy="10" r="3"></circle>
          </svg>
          <span>${escapeHtml(match.venueName)}</span>
        </div>

        <div class="match-card__actions">
          <a
            href="${escapeHtml(match.mapsUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn-card-action btn-card-action--map"
            aria-label="Apri mappa per ${escapeHtml(match.venueName)}"
          >
            Mappa
          </a>
          <button
            type="button"
            class="btn-card-action js-ics-single"
            data-match-id="${escapeHtml(match.id)}"
            aria-label="Salva gara nel calendario"
          >
            <span class="lbl-cal-full">+ Calendario</span>
            <span class="lbl-cal-short">+ Cal.</span>
          </button>
        </div>
      </div>
    </article>
  `;
}

/* ==========================================================================
   Menu Mobile Drawer
   ========================================================================== */
function initMobileDrawer() {
  const drawer = document.getElementById('mobile-drawer');
  const openBtn = document.getElementById('menu-open-btn');
  const closeBtn = document.getElementById('menu-close-btn');
  if (!drawer || !openBtn || !closeBtn) return;

  const openMenu = () => {
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    openBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
  };

  const closeMenu = () => {
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    openBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  };

  openBtn.addEventListener('click', openMenu);
  closeBtn.addEventListener('click', closeMenu);
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) closeMenu();
  });
  drawer.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMenu);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
      closeMenu();
    }
  });
}

/* ==========================================================================
   Inizializzazione Home Page (index.html)
   ========================================================================== */
function initHomePage(club, matchesData) {
  const allMatches = matchesData.matches || [];
  const now = new Date();
  let upcoming = allMatches.filter((m) => isUpcomingMatch(m, now));
  const seasonFinished = upcoming.length === 0;
  if (seasonFinished) {
    upcoming = allMatches.slice(-8);
  }

  const matchesById = new Map(allMatches.map((m) => [m.id, m]));

  // Aggiorna contatori statistiche (squadre attive, gare stagionali, 3 impianti casalinghi Fiumicino)
  const activeTotalCategories = new Set(allMatches.map((m) => m.categoryCode)).size;
  const clubHomeVenuesCount = Object.values(club.venues || {}).filter(
    (v) => v.isClubVenue !== false
  ).length;
  const statTeamsEl = document.getElementById('stat-teams-count');
  const statMatchesEl = document.getElementById('stat-matches-count');
  const statVenuesEl = document.getElementById('stat-venues-count');
  if (statTeamsEl) statTeamsEl.textContent = activeTotalCategories || Object.keys(club.categories || {}).length;
  if (statMatchesEl) statMatchesEl.textContent = allMatches.length;
  if (statVenuesEl) statVenuesEl.textContent = clubHomeVenuesCount || 3;

  // 1. Spotlight Prossima Gara (supporta automaticamente anche più gare in contemporanea!)
  const categoriesCfg = club.categories || {};
  const youtubeStreamsUrl =
    (club.social && club.social.youtubeUrl) || 'https://www.youtube.com/@isvf6364/streams';
  const spotlightEl = document.getElementById('next-match-spotlight');
  if (spotlightEl && upcoming.length > 0) {
    const liveNowList = seasonFinished ? [] : upcoming.filter((m) => isMatchInLiveWindow(m, now));
    const spotList =
      liveNowList.length > 0
        ? liveNowList
        : upcoming.filter((m) => m.datetime === upcoming[0].datetime);

    if (spotList.length === 1) {
      spotlightEl.classList.remove('spotlight-multi');
      const nextMatch = spotList[0];
      const rel = getRelativeDayBadge(nextMatch, now);
      const showSpotYoutube = isMatchInLiveWindow(nextMatch, now);
      const showSpotLive = isFipavMatchLiveNow(nextMatch, now);
      const spotLiveUrl = showSpotLive ? getFipavLiveUrl(nextMatch.categoryCode, categoriesCfg) : '';
      const badgeLabel = seasonFinished
        ? 'Ultima Gara Stagione'
        : rel && rel.isToday
        ? rel.label
        : 'Prossimo Appuntamento';
      const countdown = seasonFinished ? '' : formatCountdownText(nextMatch, now);
      const locTag = nextMatch.isHome
        ? '<span class="loc-pill loc-pill--home">🏠 In Casa</span>'
        : '<span class="loc-pill loc-pill--away">🚌 Trasferta</span>';
      const numSuffix = nextMatch.matchNumber ? ` #${escapeHtml(nextMatch.matchNumber)}` : '';
      const spotFipavAction = showSpotLive
        ? `<a
            href="${escapeHtml(spotLiveUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn--white"
            style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
          >
            <span class="live-dot" aria-hidden="true"></span>Live FIPAV${numSuffix}
          </a>`
        : nextMatch.gironeUrl
        ? `<a
            href="${escapeHtml(nextMatch.gironeUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn--outline-light"
            style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
          >
            Gara${numSuffix} ↗
          </a>`
        : '';

      spotlightEl.innerHTML = `
        <div style="flex:1;min-width:0;">
          <div class="spotlight__top" style="margin-bottom:6px;">
            <div class="spotlight__badge-group">
              <span class="badge-live">${escapeHtml(badgeLabel)}</span>
              <span class="circuit-pill ${
                nextMatch.federation === 'AICS' ? 'circuit-pill--aics' : 'circuit-pill--fipav'
              }">${escapeHtml(nextMatch.federation)}</span>
              ${locTag}
              <span style="font-family:var(--font-display);font-weight:800;font-size:0.98rem;text-transform:uppercase;color:#38bdf8;">
                ${escapeHtml(nextMatch.categoryName)}
              </span>
            </div>
            ${
              countdown
                ? `<span class="spotlight__countdown">${escapeHtml(countdown)}</span>`
                : ''
            }
          </div>

          <div class="spotlight__main">
            <div class="spotlight__teams">
              ${escapeHtml(nextMatch.homeTeam)}
              <span class="spotlight__vs">vs</span>
              ${escapeHtml(nextMatch.awayTeam)}
            </div>
            <div class="spotlight__meta">
              <span class="spotlight__meta-item">
                📅 ${escapeHtml(nextMatch.weekday)} ${nextMatch.day} ${escapeHtml(nextMatch.monthShort)} ${nextMatch.year} • <strong>Ore ${escapeHtml(nextMatch.time)}</strong>
              </span>
              <span class="spotlight__meta-item">
                📍 ${escapeHtml(nextMatch.venueFullName)} — ${escapeHtml(nextMatch.venueAddress)}
              </span>
            </div>
          </div>
        </div>

        <div class="spotlight__actions">
          ${
            showSpotYoutube
              ? `<a
                  href="${escapeHtml(youtubeStreamsUrl)}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn--red"
                  style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
                >
                  ▶ Diretta YouTube
                </a>`
              : ''
          }
          ${spotFipavAction}
          <a
            href="${escapeHtml(nextMatch.mapsUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn ${showSpotYoutube || showSpotLive ? 'btn--outline-light' : 'btn--red'}"
            style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
          >
            Indicazioni Palestra
          </a>
          <button
            type="button"
            class="btn btn--outline-light js-ics-single"
            data-match-id="${escapeHtml(nextMatch.id)}"
            style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
          >
            + Salva in Calendario
          </button>
        </div>
      `;
    } else {
      // 2 o più gare ISVF in contemporanea (o attualmente in corso insieme)
      spotlightEl.classList.add('spotlight-multi');
      const firstM = spotList[0];
      const headerLabel =
        liveNowList.length > 0
          ? `${spotList.length} Squadre ISVF in Campo Ora`
          : `Prossimo Turno: ${spotList.length} Gare in Contemporanea`;
      const countdown =
        liveNowList.length > 0 || seasonFinished ? '' : formatCountdownText(firstM, now);

      spotlightEl.innerHTML = `
        <div class="spotlight__top">
          <div class="spotlight__badge-group">
            <span class="badge-live">${escapeHtml(headerLabel)}</span>
            <span style="font-size:0.88rem;font-weight:700;color:#e2e8f0;">
              📅 ${escapeHtml(firstM.weekday)} ${firstM.day} ${escapeHtml(firstM.monthShort)} ${firstM.year} ${
                liveNowList.length > 0 ? '' : '• Ore ' + escapeHtml(firstM.time)
              }
            </span>
          </div>
          ${countdown ? `<span class="spotlight__countdown">${escapeHtml(countdown)}</span>` : ''}
        </div>

        <div class="spotlight-multi__grid">
          ${spotList
            .map((m) => {
              const showYt = isMatchInLiveWindow(m, now);
              const showLv = isFipavMatchLiveNow(m, now);
              const lvUrl = showLv ? getFipavLiveUrl(m.categoryCode, categoriesCfg) : '';
              const subNum = m.matchNumber ? ` #${escapeHtml(m.matchNumber)}` : '';
              const locBadge = m.isHome
                ? '<span class="loc-pill loc-pill--home">🏠 Casa</span>'
                : '<span class="loc-pill loc-pill--away">🚌 Trasferta</span>';
              const subFipavBtn = showLv
                ? `<a href="${escapeHtml(lvUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--white" style="min-height:32px;padding:4px 10px;font-size:0.8rem;"><span class="live-dot" aria-hidden="true"></span>Live${subNum}</a>`
                : m.gironeUrl
                ? `<a href="${escapeHtml(m.gironeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-light" style="min-height:32px;padding:4px 10px;font-size:0.8rem;">Gara${subNum} ↗</a>`
                : '';
              return `
                <div class="spotlight-subcard">
                  <div>
                    <div class="spotlight__badge-group" style="margin-bottom:5px;">
                      <span class="circuit-pill ${
                        m.federation === 'AICS' ? 'circuit-pill--aics' : 'circuit-pill--fipav'
                      }">${escapeHtml(m.federation)}</span>
                      <strong style="font-family:var(--font-display);font-size:0.98rem;text-transform:uppercase;color:#38bdf8;">
                        ${escapeHtml(m.categoryName)}
                      </strong>
                      ${locBadge}
                      <span style="margin-left:auto;font-family:var(--font-display);font-weight:800;color:#fde047;">
                        Ore ${escapeHtml(m.time)}
                      </span>
                    </div>
                    <div style="font-family:var(--font-display);font-size:1.18rem;font-weight:800;text-transform:uppercase;line-height:1.12;">
                      ${escapeHtml(m.homeTeam)} <span class="spotlight__vs">vs</span> ${escapeHtml(m.awayTeam)}
                    </div>
                    <div style="font-size:0.78rem;color:#cbd5e1;margin-top:3px;">
                      📍 ${escapeHtml(m.venueFullName)} — ${escapeHtml(m.venueAddress)}
                    </div>
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${
                      showYt
                        ? `<a href="${escapeHtml(youtubeStreamsUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--red" style="min-height:32px;padding:4px 10px;font-size:0.8rem;">▶ Diretta</a>`
                        : ''
                    }
                    ${subFipavBtn}
                    <a href="${escapeHtml(m.mapsUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-light" style="min-height:32px;padding:4px 10px;font-size:0.8rem;">Mappa</a>
                    <button type="button" class="btn btn--outline-light js-ics-single" data-match-id="${escapeHtml(m.id)}" style="min-height:32px;padding:4px 10px;font-size:0.8rem;">+ Cal.</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }
  }

  // 2. Stato Filtri Match Center Home
  const state = {
    fed: 'ALL',
    cat: 'ALL',
    loc: 'ALL',
  };

  const countAllEl = document.getElementById('count-all');
  const countFipavEl = document.getElementById('count-fipav');
  const countAicsEl = document.getElementById('count-aics');

  function matchPassesLoc(m) {
    if (state.loc === 'HOME') return Boolean(m.isHome);
    if (state.loc === 'AWAY') return !m.isHome;
    return true;
  }

  function updateFedTabCounts() {
    const locUpcoming = upcoming.filter(matchPassesLoc);
    const fCount = locUpcoming.filter((m) => m.federation === 'FIPAV').length;
    const aCount = locUpcoming.filter((m) => m.federation === 'AICS').length;
    if (countAllEl) countAllEl.textContent = locUpcoming.length;
    if (countFipavEl) countFipavEl.textContent = fCount;
    if (countAicsEl) countAicsEl.textContent = aCount;
    return { total: locUpcoming.length, fCount, aCount };
  }

  updateFedTabCounts();

  // Popola chip categorie presenti nelle prossime partite
  const chipsContainer = document.getElementById('home-category-chips');
  const activeCatCodes = Array.from(new Set(upcoming.map((m) => m.categoryCode))).sort(
    (a, b) => (categoriesCfg[a]?.order ?? 99) - (categoriesCfg[b]?.order ?? 99)
  );

  if (chipsContainer) {
    const chipsHtml = [
      `<button type="button" class="cat-chip is-active" data-cat="ALL">Tutte le Squadre</button>`,
      ...activeCatCodes.map((code) => {
        const label = categoriesCfg[code]?.shortLabel || code;
        return `<button type="button" class="cat-chip" data-cat="${escapeHtml(code)}">${escapeHtml(label)}</button>`;
      }),
    ].join('');
    chipsContainer.innerHTML = chipsHtml;
  }

  const containerEl = document.getElementById('home-matches-container');
  const summaryEl = document.getElementById('mc-summary-text');

  function renderHomeMatches() {
    if (!containerEl) return;
    const { total: locTotal, fCount: locFipavCount, aCount: locAicsCount } = updateFedTabCounts();
    const filtered = upcoming.filter((m) => {
      if (!matchPassesLoc(m)) return false;
      if (state.fed !== 'ALL' && m.federation !== state.fed) return false;
      if (state.cat !== 'ALL' && m.categoryCode !== state.cat) return false;
      return true;
    });

    const locQuery = state.loc !== 'ALL' ? `&loc=${encodeURIComponent(state.loc)}` : '';

    // Vista Predefinita "FIPAV + AICS": mette ENTRAMBI i circuiti in primo piano!
    if (state.fed === 'ALL' && state.cat === 'ALL') {
      const fipavNext = filtered.filter((m) => m.federation === 'FIPAV').slice(0, 6);
      const aicsNext = filtered.filter((m) => m.federation === 'AICS').slice(0, 3);

      let html = '';

      if (fipavNext.length > 0) {
        html += `
          <div class="circuit-block">
            <div class="circuit-block__header">
              <div class="circuit-block__title-wrap">
                <span class="circuit-pill circuit-pill--fipav">FIPAV</span>
                <h3 class="circuit-block__title">Prossime Gare Campionati FIPAV</h3>
              </div>
              <a href="calendario.html?fed=FIPAV${locQuery}" class="circuit-block__sub" style="color:#0e76c7;font-weight:800;">
                Tutte (${locFipavCount}) →
              </a>
            </div>
            <div class="matches-grid matches-grid--3col matches-grid--collapsible" id="fipav-home-grid">
              ${fipavNext.map((m, idx) => renderMatchCard(m, now, idx >= 3, categoriesCfg)).join('')}
            </div>
            ${
              fipavNext.length > 3
                ? `<button type="button" class="btn-mobile-more" id="btn-expand-fipav" data-closed-label="Mostra altre ${fipavNext.length - 3} gare FIPAV ▾">
                     Mostra altre ${fipavNext.length - 3} gare FIPAV ▾
                   </button>`
                : ''
            }
          </div>
        `;
      }

      if (aicsNext.length > 0) {
        html += `
          <div class="circuit-block">
            <div class="circuit-block__header">
              <div class="circuit-block__title-wrap">
                <span class="circuit-pill circuit-pill--aics">AICS</span>
                <h3 class="circuit-block__title">Prossime Gare Campionati AICS</h3>
              </div>
              <a href="calendario.html?fed=AICS${locQuery}" class="circuit-block__sub" style="color:#dc2626;font-weight:800;">
                Tutte (${locAicsCount}) →
              </a>
            </div>
            <div class="matches-grid matches-grid--3col">
              ${aicsNext.map((m) => renderMatchCard(m, now, false, categoriesCfg)).join('')}
            </div>
          </div>
        `;
      }

      containerEl.innerHTML =
        html || `<div class="empty-state">Nessuna partita in programma al momento.</div>`;

      if (summaryEl) {
        const locDesc =
          state.loc === 'HOME'
            ? 'in casa'
            : state.loc === 'AWAY'
            ? 'in trasferta'
            : 'in casa e in trasferta';
        summaryEl.textContent = `In evidenza le prossime gare su ${locTotal} partite ${locDesc} ancora in calendario (${locFipavCount} FIPAV e ${locAicsCount} AICS).`;
      }
      return;
    }

    // Vista Filtrata per Circuito o Categoria specifica
    if (filtered.length === 0) {
      containerEl.innerHTML = `
        <div class="empty-state">
          <p style="font-weight:700;color:#0f172a;margin-bottom:6px;">
            Nessuna prossima gara trovata con questi filtri.
          </p>
          <p style="font-size:0.88rem;">
            Prova a selezionare "FIPAV + AICS" oppure consulta l'intero calendario stagionale.
          </p>
        </div>
      `;
      if (summaryEl) summaryEl.textContent = '0 partite trovate con il filtro corrente.';
      return;
    }

    const shown = filtered.slice(0, 9);
    containerEl.innerHTML = `
      <div class="matches-grid matches-grid--3col">
        ${shown.map((m) => renderMatchCard(m, now, false, categoriesCfg)).join('')}
      </div>
    `;
    if (summaryEl) {
      summaryEl.textContent = `Mostrate ${shown.length} di ${filtered.length} prossime partite per la selezione attiva.`;
    }
  }

  // Eventi Tab Circuito
  document.querySelectorAll('.fed-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.fed = btn.dataset.fed || 'ALL';
      document.querySelectorAll('.fed-tab').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderHomeMatches();
    });
  });

  // Eventi Toggle Casa / Trasferta
  document.querySelectorAll('.loc-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.loc = btn.dataset.loc || 'ALL';
      document.querySelectorAll('.loc-filter-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderHomeMatches();
    });
  });

  // Eventi Chip Categoria
  if (chipsContainer) {
    chipsContainer.addEventListener('click', (e) => {
      const chip = e.target.closest('.cat-chip');
      if (!chip) return;
      state.cat = chip.dataset.cat || 'ALL';
      chipsContainer.querySelectorAll('.cat-chip').forEach((c) => {
        c.classList.toggle('is-active', c === chip);
      });
      renderHomeMatches();
    });
  }

  renderHomeMatches();

  // 3. Sezione Le Nostre Squadre
  const teamsShowcaseEl = document.getElementById('teams-showcase');
  if (teamsShowcaseEl) {
    const groupsMap = new Map();
    Object.values(categoriesCfg)
      .sort((a, b) => a.order - b.order)
      .forEach((cat) => {
        const catMatches = allMatches.filter((m) => m.categoryCode === cat.code);
        if (catMatches.length === 0) return;
        const catUpcoming = upcoming.filter((m) => m.categoryCode === cat.code);
        const feds = Array.from(new Set(catMatches.map((m) => m.federation)));
        const homeVenues = Array.from(
          new Set(catMatches.filter((m) => m.isHome).map((m) => m.venueName))
        );

        if (!groupsMap.has(cat.group)) groupsMap.set(cat.group, []);
        groupsMap.get(cat.group).push({
          ...cat,
          totalMatches: catMatches.length,
          nextMatch: catUpcoming[0] || null,
          feds,
          venues: homeVenues.length > 0 ? homeVenues : ['Fiumicino'],
        });
      });

    let groupsHtml = '';
    for (const [groupTitle, items] of groupsMap.entries()) {
      groupsHtml += `
        <div>
          <h3 class="team-group__title">${escapeHtml(groupTitle)}</h3>
          <div class="teams-grid">
            ${items
              .map((item) => {
                const onlyAics = item.feds.length === 1 && item.feds[0] === 'AICS';
                const fedsBadges = item.feds
                  .map(
                    (f) =>
                      `<span class="circuit-pill ${
                        f === 'AICS' ? 'circuit-pill--aics' : 'circuit-pill--fipav'
                      }">${escapeHtml(f)}</span>`
                  )
                  .join('');
                const nextOpponent = item.nextMatch
                  ? item.nextMatch.isHome
                    ? item.nextMatch.awayTeam
                    : item.nextMatch.homeTeam
                  : '';
                const nextLoc = item.nextMatch ? (item.nextMatch.isHome ? 'Casa' : 'Trasf.') : '';
                const nextText = item.nextMatch
                  ? `Prossima (${nextLoc}): <strong>${item.nextMatch.day} ${escapeHtml(
                      item.nextMatch.monthShort
                    )} ${escapeHtml(item.nextMatch.time)}</strong> vs ${escapeHtml(nextOpponent)}`
                  : `Gare stagionali: ${item.totalMatches}`;

                return `
                  <article class="team-card ${onlyAics ? 'team-card--aics' : ''}">
                    <div>
                      <div class="team-card__head">
                        <span class="team-card__code">${escapeHtml(item.code)}</span>
                        <div class="team-card__feds">${fedsBadges}</div>
                      </div>
                      <h4 class="team-card__name">${escapeHtml(item.name)}</h4>
                      <div class="team-card__meta" style="margin-top:8px;">
                        <span>🏠 Casa: ${escapeHtml(item.venues.join(' / '))}</span>
                        <span>🏐 ${nextText}</span>
                      </div>
                    </div>

                    <div class="team-card__actions">
                      <a href="calendario.html?cat=${encodeURIComponent(item.code)}" class="team-card__link">
                        <span>Calendario squadra (${item.totalMatches})</span>
                        <span>→</span>
                      </a>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    }
    teamsShowcaseEl.innerHTML = groupsHtml;
  }

  // 4. Sezione Palestre (i 3 impianti casalinghi di Fiumicino)
  const venuesShowcaseEl = document.getElementById('venues-showcase');
  if (venuesShowcaseEl && club.venues) {
    const venueEntries = Object.entries(club.venues).filter(
      ([, v]) => v.isClubVenue !== false
    );
    venuesShowcaseEl.innerHTML = venueEntries
      .map(([venueKey, v]) => {
        const totalInVenue = allMatches.filter((m) => m.venueCode === venueKey).length;
        const upcomingInVenue = upcoming.filter((m) => m.venueCode === venueKey).length;

        return `
          <article class="venue-card">
            <div>
              <span class="venue-card__area">${escapeHtml(v.area)}</span>
              <h3 class="venue-card__title">${escapeHtml(v.fullName)}</h3>
              <div class="venue-card__address">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="flex-shrink:0;color:#dc2626;margin-top:2px;">
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"></path>
                  <circle cx="12" cy="10" r="3"></circle>
                </svg>
                <span>${escapeHtml(v.address)}</span>
              </div>
              <p class="venue-card__desc">${escapeHtml(v.description)}</p>
            </div>

            <div class="venue-card__footer">
              <a href="calendario.html?venue=${encodeURIComponent(v.id)}" class="venue-card__count">
                ${upcomingInVenue} prossime gare in casa (${totalInVenue} totali) →
              </a>
              <a
                href="${escapeHtml(v.mapsUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn--primary"
                style="min-height:40px;padding:8px 14px;font-size:0.92rem;"
              >
                Apri Google Maps
              </a>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // Click delegato per download singolo .ics ed espansione lista mobile FIPAV
  document.addEventListener('click', (e) => {
    const expandBtn = e.target.closest('#btn-expand-fipav');
    if (expandBtn) {
      const grid = document.getElementById('fipav-home-grid');
      if (grid) {
        const expanded = grid.classList.toggle('is-expanded');
        expandBtn.textContent = expanded
          ? 'Mostra meno gare FIPAV ▴'
          : expandBtn.dataset.closedLabel || 'Mostra altre gare FIPAV ▾';
      }
      return;
    }

    const btn = e.target.closest('.js-ics-single');
    if (!btn) return;
    const match = matchesById.get(btn.dataset.matchId);
    if (match) {
      downloadMatchesIcs([match], `isvf-${match.id}.ics`);
    }
  });
}

/* ==========================================================================
   Inizializzazione Pagina Calendario Completo (calendario.html)
   ========================================================================== */
function initCalendarPage(club, matchesData) {
  const allMatches = matchesData.matches || [];
  const matchesById = new Map(allMatches.map((m) => [m.id, m]));
  const now = new Date();

  const searchInput = document.getElementById('cal-search');
  const fedSelect = document.getElementById('cal-fed');
  const locSelect = document.getElementById('cal-loc');
  const catSelect = document.getElementById('cal-cat');
  const venueSelect = document.getElementById('cal-venue');
  const countEl = document.getElementById('cal-results-count');
  const exportBtn = document.getElementById('btn-export-filtered-ics');
  const containerEl = document.getElementById('calendar-months-container');

  // Popola select categorie e palestre (solo quelle con gare o configurate, incluse nuove categorie extra!)
  const categoriesCfg = club.categories || {};
  const presentCatCodes = new Set(allMatches.map((m) => m.categoryCode));
  Object.values(categoriesCfg)
    .filter((cat) => presentCatCodes.has(cat.code))
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name))
    .forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat.code;
      opt.textContent = `${cat.name} (${cat.code})`;
      catSelect.appendChild(opt);
    });

  Object.values(club.venues || {})
    .filter((v) => v.isClubVenue !== false)
    .forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = `🏠 ${v.shortName} — ${v.address.split(',')[0]}`;
      venueSelect.appendChild(opt);
    });
  if (allMatches.some((m) => !m.isHome)) {
    const awayOpt = document.createElement('option');
    awayOpt.value = 'AWAY_VENUES';
    awayOpt.textContent = '🚌 Palestre Ospiti (Trasferte)';
    venueSelect.appendChild(awayOpt);
  }

  // Pre-imposta filtri da query URL (?fed=AICS&loc=HOME&cat=CF&venue=parco-leonardo)
  const params = new URLSearchParams(window.location.search);
  const state = {
    q: params.get('q') || '',
    fed: params.get('fed') || 'ALL',
    loc: params.get('loc') || 'ALL',
    cat: params.get('cat') || 'ALL',
    venue: params.get('venue') || 'ALL',
    scope: params.get('scope') || 'upcoming',
  };

  if (searchInput) searchInput.value = state.q;
  if (fedSelect && ['ALL', 'FIPAV', 'AICS'].includes(state.fed)) fedSelect.value = state.fed;
  if (locSelect && ['ALL', 'HOME', 'AWAY'].includes(state.loc)) locSelect.value = state.loc;
  if (catSelect && (state.cat === 'ALL' || categoriesCfg[state.cat])) catSelect.value = state.cat;
  if (venueSelect) venueSelect.value = state.venue;

  let currentFiltered = [];

  function getFilteredMatches() {
    const query = state.q.trim().toLowerCase();
    return allMatches.filter((m) => {
      const upcoming = isUpcomingMatch(m, now);
      if (state.scope === 'upcoming' && !upcoming) return false;
      if (state.scope === 'past' && upcoming) return false;
      if (state.fed !== 'ALL' && m.federation !== state.fed) return false;
      if (state.loc === 'HOME' && !m.isHome) return false;
      if (state.loc === 'AWAY' && m.isHome) return false;
      if (state.cat !== 'ALL' && m.categoryCode !== state.cat) return false;
      if (state.venue !== 'ALL') {
        if (state.venue === 'AWAY_VENUES' && m.isHome) return false;
        if (state.venue !== 'AWAY_VENUES' && m.venueId !== state.venue) return false;
      }
      if (query) {
        const haystack = [
          m.homeTeam,
          m.awayTeam,
          m.categoryName,
          m.categoryCode,
          m.venueName,
          m.venueAddress,
          m.matchNumber ? `#${m.matchNumber}` : '',
          m.federation,
          m.weekday,
          `${m.day} ${m.monthShort}`,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }

  function renderCalendar() {
    currentFiltered = getFilteredMatches();
    if (countEl) {
      countEl.textContent = `${currentFiltered.length} ${
        currentFiltered.length === 1 ? 'partita' : 'partite'
      }`;
    }
    if (exportBtn) {
      exportBtn.disabled = currentFiltered.length === 0;
      exportBtn.style.opacity = currentFiltered.length === 0 ? '0.5' : '1';
    }

    if (currentFiltered.length === 0) {
      containerEl.innerHTML = `
        <div class="empty-state">
          <p style="font-weight:800;color:#0f172a;font-size:1.05rem;margin-bottom:6px;">
            Nessuna partita corrisponde ai filtri selezionati.
          </p>
          <p style="font-size:0.9rem;">
            Prova a selezionare "Tutta la Stagione" oppure azzera la ricerca testuale.
          </p>
        </div>
      `;
      return;
    }

    // Raggruppa per Anno-Mese
    const byMonth = new Map();
    currentFiltered.forEach((m) => {
      const key = `${m.year}-${String(m.month).padStart(2, '0')}`;
      if (!byMonth.has(key)) {
        byMonth.set(key, {
          title: `${MONTHS_FULL_IT[m.month]} ${m.year}`,
          items: [],
        });
      }
      byMonth.get(key).items.push(m);
    });

    let html = '';
    for (const group of byMonth.values()) {
      html += `
        <div class="month-group">
          <div class="month-group__header">
            <h2 class="month-group__title">${escapeHtml(group.title)}</h2>
            <span class="month-group__count">${group.items.length} ${
              group.items.length === 1 ? 'gara' : 'gare'
            }</span>
          </div>
          <div class="matches-grid matches-grid--3col">
            ${group.items.map((m) => renderMatchCard(m, now, false, categoriesCfg)).join('')}
          </div>
        </div>
      `;
    }
    containerEl.innerHTML = html;
  }

  searchInput?.addEventListener('input', () => {
    state.q = searchInput.value;
    renderCalendar();
  });
  fedSelect?.addEventListener('change', () => {
    state.fed = fedSelect.value;
    renderCalendar();
  });
  locSelect?.addEventListener('change', () => {
    state.loc = locSelect.value;
    renderCalendar();
  });
  catSelect?.addEventListener('change', () => {
    state.cat = catSelect.value;
    renderCalendar();
  });
  venueSelect?.addEventListener('change', () => {
    state.venue = venueSelect.value;
    renderCalendar();
  });

  document.querySelectorAll('.scope-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.scope === state.scope);
    btn.addEventListener('click', () => {
      state.scope = btn.dataset.scope || 'upcoming';
      document.querySelectorAll('.scope-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderCalendar();
    });
  });

  exportBtn?.addEventListener('click', () => {
    if (currentFiltered.length === 0) return;
    const suffix = state.cat !== 'ALL' ? state.cat.toLowerCase() : state.fed.toLowerCase();
    downloadMatchesIcs(currentFiltered, `calendario-isvf-${suffix}.ics`);
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.js-ics-single');
    if (!btn) return;
    const match = matchesById.get(btn.dataset.matchId);
    if (match) {
      downloadMatchesIcs([match], `isvf-${match.id}.ics`);
    }
  });

  renderCalendar();
}

/* ==========================================================================
   Installazione Web App ISVF (Service Worker + Bottone Intelligente 1-Click)
   ========================================================================== */
function initPwaInstallPrompt() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('sw.js')
      .then((reg) => reg.update())
      .catch((err) => {
        console.warn('Registrazione Service Worker non riuscita:', err);
      });
  }

  let deferredPrompt = null;
  const hintEl = document.getElementById('pwa-status-hint');
  const installBtns = document.querySelectorAll('.js-install-webapp');
  const iosCard = document.querySelector('.pwa-guide-card--ios');
  const androidCard = document.querySelector('.pwa-guide-card--android');

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (isStandalone) {
    installBtns.forEach((b) => {
      b.textContent = '✓ Web App ISVF Attiva';
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installBtns.forEach((b) => {
      b.textContent = '✓ Web App ISVF Installata';
    });
    if (hintEl) {
      hintEl.style.display = 'block';
      hintEl.textContent =
        'Perfetto! La Web App ISVF è stata installata: ora la trovi direttamente tra le icone del tuo dispositivo.';
    }
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('.js-install-webapp');
    if (!btn) return;

    if (isStandalone) {
      if (hintEl) {
        hintEl.style.display = 'block';
        hintEl.textContent = 'Stai già utilizzando la Web App ISVF installata!';
      }
      return;
    }

    // Caso 1: Browser con installazione automatica nativa 1-click (Chrome / Edge / Samsung su Android e Desktop)
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        deferredPrompt = null;
      }
      return;
    }

    // Caso 2: iPhone/iPad (Apple blocca l'installazione automatica) o altri browser senza prompt automatico
    const webappSection = document.getElementById('webapp');
    if (webappSection) {
      webappSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    iosCard?.classList.toggle('is-highlighted', isIOS);
    androidCard?.classList.toggle('is-highlighted', !isIOS);

    if (hintEl) {
      hintEl.style.display = 'block';
      if (isIOS) {
        hintEl.innerHTML =
          '📱 <strong>Su iPhone e iPad</strong> Apple richiede la conferma dal menu di Safari: tocca <strong>Condividi ↑</strong> in basso e seleziona <strong>"Aggiungi alla schermata Home"</strong>.';
      } else {
        hintEl.innerHTML =
          '📲 Se il popup automatico non si è aperto nel tuo browser, apri il menu <strong>⋮</strong> in alto a destra (o l\'icona nella barra indirizzi) e tocca <strong>"Installa app"</strong> / <strong>"Aggiungi a schermata Home"</strong>.';
      }
    }
  });
}

/* ==========================================================================
   Bootstrap Applicazione
   ========================================================================== */
async function bootstrap() {
  initMobileDrawer();
  initPwaInstallPrompt();
  const page = document.body.dataset.page || 'home';

  try {
    const [clubRes, matchesRes] = await Promise.all([
      fetch('data/club.json', { cache: 'no-cache' }),
      fetch('data/matches.json', { cache: 'no-cache' }),
    ]);
    if (!clubRes.ok || !matchesRes.ok) {
      throw new Error('Impossibile caricare i file dati JSON');
    }
    const [club, matchesData] = await Promise.all([clubRes.json(), matchesRes.json()]);

    // Unisce automaticamente eventuali nuove categorie o palestre scoperte nel CSV!
    club.categories = {
      ...(matchesData.categories || {}),
      ...(club.categories || {}),
    };
    club.venues = {
      ...(matchesData.venues || {}),
      ...(club.venues || {}),
    };

    // Aggiorna automaticamente l'etichetta della stagione sportiva (es. 2026/2027 -> 2027/2028) ovunque
    const activeSeason = matchesData.season || club.season || '';
    if (activeSeason) {
      document.querySelectorAll('.js-season-label').forEach((el) => {
        el.textContent = activeSeason;
      });
      if (page === 'calendar') {
        document.title = `Calendario Completo Partite ${activeSeason} | ISVF Fiumicino`;
      }
    }

    if (page === 'calendar') {
      initCalendarPage(club, matchesData);
    } else {
      initHomePage(club, matchesData);
    }
  } catch (err) {
    console.error('Errore inizializzazione sito ISVF:', err);
    const fallback = document.getElementById('home-matches-container') ||
      document.getElementById('calendar-months-container');
    if (fallback) {
      fallback.innerHTML = `
        <div class="empty-state">
          <p style="font-weight:700;color:#dc2626;">
            Per visualizzare le partite in locale avvia il server di anteprima (es. <code>python3 -m http.server 8000</code>).
          </p>
        </div>
      `;
    }
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
