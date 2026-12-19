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

function getFipavStandingsUrl(catCode, categoriesCfg = {}) {
  const cfg = categoriesCfg[catCode];
  if (cfg && cfg.standingsUrl) return cfg.standingsUrl;
  const comi = getFipavCommitteeCode(catCode, categoriesCfg);
  return `https://public.fipavonline.it/campionati?comi=${encodeURIComponent(comi)}`;
}

/**
 * Il bottone "Live FIPAV" compare ESCLUSIVAMENTE per gare FIPAV attualmente in corso
 * (da 15 minuti prima dell'inizio fino a 2 ore e mezza dopo l'orario di gara).
 * Non compare mai per AICS, né per gare future, né per gare già terminate.
 */
function isFipavMatchLiveNow(match, now = new Date()) {
  if (!match || match.federation !== 'FIPAV') return false;
  const startMs = new Date(match.datetime).getTime();
  const nowMs = now.getTime();
  return nowMs >= startMs - 15 * 60 * 1000 && nowMs <= startMs + 150 * 60 * 1000;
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

function renderMatchCard(match, now = new Date(), mobileExtra = false, categoriesCfg = {}) {
  const isAics = match.federation === 'AICS';
  const relBadge = getRelativeDayBadge(match, now);
  const showLiveFipav = isFipavMatchLiveNow(match, now);
  const liveFipavUrl = showLiveFipav ? getFipavLiveUrl(match.categoryCode, categoriesCfg) : '';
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

  return `
    <article class="${cardClasses}">
      <div class="match-card__top">
        <div class="match-card__badges">
          <span class="circuit-pill ${pillClass}">${escapeHtml(match.federation)}</span>
          <span class="cat-badge" title="${escapeHtml(match.categoryName)}">${escapeHtml(match.categoryName)}</span>
          ${
            relBadge
              ? `<span class="day-flag ${relBadge.cls}">${escapeHtml(relBadge.label)}</span>`
              : ''
          }
        </div>
        <span class="match-card__inline-dt">
          ${escapeHtml(weekdayShort)} ${match.day} ${escapeHtml(match.monthShort)} • <strong>${escapeHtml(match.time)}</strong>
        </span>
      </div>

      <div class="match-card__datetime">
        <span class="match-card__date">
          ${escapeHtml(weekdayShort)} ${match.day} ${escapeHtml(match.monthShort)} ${match.year}
        </span>
        <span class="match-card__time">Ore ${escapeHtml(match.time)}</span>
      </div>

      <div class="match-card__teams">
        <div class="match-card__team-home">${escapeHtml(match.homeTeam)}</div>
        <div class="match-card__opponent-row">
          <span class="match-card__vs">vs</span>
          <h3 class="match-card__team-away">${escapeHtml(match.awayTeam)}</h3>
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
          ${
            showLiveFipav
              ? `<a
                  href="${escapeHtml(liveFipavUrl)}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn-card-action btn-card-action--live"
                  aria-label="Segui il Live Score FIPAV di ${escapeHtml(match.categoryName)}"
                >
                  <span class="live-dot" aria-hidden="true"></span>Live FIPAV
                </a>`
              : ''
          }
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

  // Aggiorna contatori statistiche (solo categorie/impianti effettivamente attivi)
  const activeTotalCategories = new Set(allMatches.map((m) => m.categoryCode)).size;
  const activeTotalVenues = new Set(allMatches.map((m) => m.venueCode)).size;
  const statTeamsEl = document.getElementById('stat-teams-count');
  const statMatchesEl = document.getElementById('stat-matches-count');
  const statVenuesEl = document.getElementById('stat-venues-count');
  if (statTeamsEl) statTeamsEl.textContent = activeTotalCategories || Object.keys(club.categories || {}).length;
  if (statMatchesEl) statMatchesEl.textContent = allMatches.length;
  if (statVenuesEl) statVenuesEl.textContent = activeTotalVenues || Object.keys(club.venues || {}).length;

  // 1. Spotlight Prossima Gara
  const categoriesCfg = club.categories || {};
  const spotlightEl = document.getElementById('next-match-spotlight');
  if (spotlightEl && upcoming.length > 0) {
    const nextMatch = upcoming[0];
    const rel = getRelativeDayBadge(nextMatch, now);
    const showSpotLive = isFipavMatchLiveNow(nextMatch, now);
    const spotLiveUrl = showSpotLive ? getFipavLiveUrl(nextMatch.categoryCode, categoriesCfg) : '';
    const badgeLabel = seasonFinished
      ? 'Ultima Gara Stagione'
      : rel && rel.isToday
      ? rel.label
      : 'Prossimo Appuntamento';
    const countdown = seasonFinished ? '' : formatCountdownText(nextMatch, now);

    spotlightEl.innerHTML = `
      <div style="flex:1;">
        <div class="spotlight__top" style="margin-bottom:6px;">
          <div class="spotlight__badge-group">
            <span class="badge-live">${escapeHtml(badgeLabel)}</span>
            <span class="circuit-pill ${
              nextMatch.federation === 'AICS' ? 'circuit-pill--aics' : 'circuit-pill--fipav'
            }">${escapeHtml(nextMatch.federation)}</span>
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
              📍 ${escapeHtml(nextMatch.venueName)} (${escapeHtml(nextMatch.venueAddress)})
            </span>
          </div>
        </div>
      </div>

      <div class="spotlight__actions">
        ${
          showSpotLive
            ? `<a
                href="${escapeHtml(spotLiveUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn--red"
                style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
              >
                <span class="live-dot live-dot--white" aria-hidden="true"></span>Live FIPAV
              </a>`
            : ''
        }
        <a
          href="https://www.youtube.com/@isvf6364"
          target="_blank"
          rel="noopener noreferrer"
          class="btn ${showSpotLive ? 'btn--outline-light' : 'btn--red'}"
          style="min-height:42px;padding:8px 14px;font-size:0.95rem;"
        >
          ▶ Diretta YouTube
        </a>
        <a
          href="${escapeHtml(nextMatch.mapsUrl)}"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn--outline-light"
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
  }

  // 2. Stato Filtri Match Center Home
  const state = {
    fed: 'ALL',
    cat: 'ALL',
  };

  const countAllEl = document.getElementById('count-all');
  const countFipavEl = document.getElementById('count-fipav');
  const countAicsEl = document.getElementById('count-aics');

  const upcomingFipavCount = upcoming.filter((m) => m.federation === 'FIPAV').length;
  const upcomingAicsCount = upcoming.filter((m) => m.federation === 'AICS').length;
  if (countAllEl) countAllEl.textContent = upcoming.length;
  if (countFipavEl) countFipavEl.textContent = upcomingFipavCount;
  if (countAicsEl) countAicsEl.textContent = upcomingAicsCount;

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
    const filtered = upcoming.filter((m) => {
      if (state.fed !== 'ALL' && m.federation !== state.fed) return false;
      if (state.cat !== 'ALL' && m.categoryCode !== state.cat) return false;
      return true;
    });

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
              <a href="calendario.html?fed=FIPAV" class="circuit-block__sub" style="color:#0e76c7;font-weight:800;">
                Tutte (${upcomingFipavCount}) →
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
              <a href="calendario.html?fed=AICS" class="circuit-block__sub" style="color:#dc2626;font-weight:800;">
                Tutte (${upcomingAicsCount}) →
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
        summaryEl.textContent = `In evidenza le prossime gare su ${upcoming.length} partite casalinghe ancora in calendario (${upcomingFipavCount} FIPAV e ${upcomingAicsCount} AICS).`;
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
        const venues = Array.from(new Set(catMatches.map((m) => m.venueName)));

        if (!groupsMap.has(cat.group)) groupsMap.set(cat.group, []);
        groupsMap.get(cat.group).push({
          ...cat,
          totalHome: catMatches.length,
          nextMatch: catUpcoming[0] || null,
          feds,
          venues,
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
                const hasFipav = item.feds.includes('FIPAV');
                const onlyAics = item.feds.length === 1 && item.feds[0] === 'AICS';
                const standingsUrl = hasFipav ? getFipavStandingsUrl(item.code, categoriesCfg) : '';
                const fedsBadges = item.feds
                  .map(
                    (f) =>
                      `<span class="circuit-pill ${
                        f === 'AICS' ? 'circuit-pill--aics' : 'circuit-pill--fipav'
                      }">${escapeHtml(f)}</span>`
                  )
                  .join('');
                const nextText = item.nextMatch
                  ? `Prossima in casa: <strong>${item.nextMatch.day} ${escapeHtml(
                      item.nextMatch.monthShort
                    )} ore ${escapeHtml(item.nextMatch.time)}</strong> vs ${escapeHtml(
                      item.nextMatch.awayTeam
                    )}`
                  : `Gare casalinghe in calendario: ${item.totalHome}`;

                return `
                  <article class="team-card ${onlyAics ? 'team-card--aics' : ''}">
                    <div>
                      <div class="team-card__head">
                        <span class="team-card__code">${escapeHtml(item.code)}</span>
                        <div class="team-card__feds">${fedsBadges}</div>
                      </div>
                      <h4 class="team-card__name">${escapeHtml(item.name)}</h4>
                      <div class="team-card__meta" style="margin-top:8px;">
                        <span>📍 ${escapeHtml(item.venues.join(' / '))}</span>
                        <span>🏐 ${nextText}</span>
                      </div>
                    </div>

                    <div class="team-card__actions">
                      <a href="calendario.html?cat=${encodeURIComponent(item.code)}" class="team-card__link">
                        <span>Calendario (${item.totalHome})</span>
                        <span>→</span>
                      </a>
                      ${
                        hasFipav
                          ? `<a
                              href="${escapeHtml(standingsUrl)}"
                              target="_blank"
                              rel="noopener noreferrer"
                              class="team-card__link team-card__link--standings"
                              aria-label="Classifica FIPAV per ${escapeHtml(item.name)}"
                            >
                              <span>Classifica</span>
                              <span>↗</span>
                            </a>`
                          : ''
                      }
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

  // 4. Sezione Palestre (mostra automaticamente le palestre attive nel CSV, arricchite coi dati di club.json)
  const venuesShowcaseEl = document.getElementById('venues-showcase');
  if (venuesShowcaseEl && club.venues) {
    const usedVenueKeys = new Set(allMatches.map((m) => m.venueCode));
    const venueEntries = Object.entries(club.venues).filter(
      ([venueKey]) => allMatches.length === 0 || usedVenueKeys.has(venueKey)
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
                ${upcomingInVenue} prossime gare (${totalInVenue} totali) →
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

  const presentVenueIds = new Set(allMatches.map((m) => m.venueId));
  Object.values(club.venues || {})
    .filter((v) => allMatches.length === 0 || presentVenueIds.has(v.id))
    .forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = `${v.shortName} — ${v.address.split(',')[0]}`;
      venueSelect.appendChild(opt);
    });

  // Pre-imposta filtri da query URL (?fed=AICS&cat=CF&venue=parco-leonardo)
  const params = new URLSearchParams(window.location.search);
  const state = {
    q: params.get('q') || '',
    fed: params.get('fed') || 'ALL',
    cat: params.get('cat') || 'ALL',
    venue: params.get('venue') || 'ALL',
    scope: params.get('scope') || 'upcoming',
  };

  if (searchInput) searchInput.value = state.q;
  if (fedSelect && ['ALL', 'FIPAV', 'AICS'].includes(state.fed)) fedSelect.value = state.fed;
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
      if (state.cat !== 'ALL' && m.categoryCode !== state.cat) return false;
      if (state.venue !== 'ALL' && m.venueId !== state.venue) return false;
      if (query) {
        const haystack = [
          m.homeTeam,
          m.awayTeam,
          m.categoryName,
          m.categoryCode,
          m.venueName,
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
    navigator.serviceWorker.register('sw.js').catch((err) => {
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
      fetch('data/club.json'),
      fetch('data/matches.json'),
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
        document.title = `Calendario Partite in Casa ${activeSeason} | ISVF Fiumicino`;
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
