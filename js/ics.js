/**
 * Generatore file calendario .ics (RFC 5545) compatibile con iPhone, Android,
 * Google Calendar, Apple Calendar e Microsoft Outlook.
 */

function escapeIcsText(str = '') {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatLocalIcsDate(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    dateObj.getFullYear() +
    pad(dateObj.getMonth() + 1) +
    pad(dateObj.getDate()) +
    'T' +
    pad(dateObj.getHours()) +
    pad(dateObj.getMinutes()) +
    pad(dateObj.getSeconds())
  );
}

function buildVEvent(match) {
  const start = new Date(match.datetime);
  // Durata media stimata gara pallavolo: 2 ore
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const stamp = new Date();

  const locTag = match.isHome ? 'IN CASA' : 'TRASFERTA';
  const garaTag = match.matchNumber ? `Gara #${match.matchNumber}` : '';
  const summary = `[${match.federation} • ${locTag}] ${match.categoryShort}: ${match.homeTeam} vs ${match.awayTeam}`;
  const location = `${match.venueFullName}, ${match.venueAddress}`;
  const descLines = [
    `Campionato ${match.federation} - ${match.categoryName}${garaTag ? ' (' + garaTag + ')' : ''}`,
    `Sede: ${locTag}`,
    `${match.homeTeam} vs ${match.awayTeam}`,
    `Palestra: ${match.venueFullName} (${match.venueAddress})`,
    `Mappa Google Maps: ${match.mapsUrl}`,
  ];
  if (match.gironeUrl) {
    descLines.push(`Pagina Girone FIPAV: ${match.gironeUrl}`);
  }
  descLines.push(`Dirette YouTube ISVF: https://www.youtube.com/@isvf6364/streams`);
  descLines.push(`Instagram ISVF: https://www.instagram.com/isvf_isolasacravolleyfiumicino/`);
  const description = descLines.join('\n');

  return [
    'BEGIN:VEVENT',
    `UID:${match.id}@isvf-fiumicino.it`,
    `DTSTAMP:${formatLocalIcsDate(stamp)}`,
    `DTSTART;TZID=Europe/Rome:${formatLocalIcsDate(start)}`,
    `DTEND;TZID=Europe/Rome:${formatLocalIcsDate(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT60M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText('Tra 1 ora in campo: ' + summary)}`,
    'END:VALARM',
    'END:VEVENT',
  ].join('\r\n');
}

export function downloadMatchesIcs(matches, filename = 'calendario-isvf.ics') {
  if (!matches || matches.length === 0) return;

  const vtimezone = [
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Rome',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'TZNAME:CET',
    'DTSTART:19701025T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'END:STANDARD',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'TZNAME:CEST',
    'DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'END:DAYLIGHT',
    'END:VTIMEZONE',
  ].join('\r\n');

  const events = matches.map(buildVEvent).join('\r\n');
  const content = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ISVF Isola Sacra Volley Fiumicino//Calendario Partite//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:ISVF Pallavolo Fiumicino',
    'X-WR-TIMEZONE:Europe/Rome',
    vtimezone,
    events,
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
