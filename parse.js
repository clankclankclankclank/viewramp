// Pure parsing and timing helpers, shared by the page and the tests.
const number = new Intl.NumberFormat('en', {maximumFractionDigits: 2});
const format = value => value == null ? '—' : number.format(value);
const norm = value => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
function parseExport(text, name) {
  const [heading, ...body] = recordsFrom(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), ',');
  if (!heading) throw new Error('Empty CSV.');
  const keys = heading.map(norm);
  const retention = keys.find(key => /^(audienceretention|retention|audiencewatchratio|absoluteaudienceretention)(percent)?$/.test(key));
  const timestamp = keys.find(key => /^(time|timestamp|elapsedtime|elapsedseconds|timeseconds|elapsedtimeseconds)$/.test(key));
  const get = (row, key) => (row[keys.indexOf(key)] ?? '').trim();
  const readNumber = (row, key) => {
    const value = get(row, key).replace(/[, %]/g, '');
    return value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
  };
  const rows = body.filter(row => row.some(value => value.trim()));
  if (!rows.length) throw new Error('Header only. No data rows to load.');
  if (retention && timestamp) {
    const points = rows.map(row => {
      const time = get(row, timestamp);
      const seconds = time.includes(':') && /^\d+(?::[0-5]\d){1,2}(?:\.\d+)?$/.test(time)
        ? time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
        : /^\d+(?:\.\d+)?$/.test(time) ? Number(time) : NaN;
      let percent = readNumber(row, retention);
      if (percent != null && retention === 'audiencewatchratio') percent *= 100;
      if (!Number.isFinite(seconds) || !Number.isFinite(percent) || percent < 0) throw new Error('Retention rows need a valid timestamp and percentage.');
      return {seconds, percent};
    }).sort((a, b) => a.seconds - b.seconds);
    return {curve: {name: name.replace(/\.csv$/i, ''), points}};
  }
  if (keys.includes('videotitle') && keys.includes('watchtimehours')) {
    let total = null;
    const videos = [];
    for (const row of rows) {
      const views = readNumber(row, 'views');
      const hours = readNumber(row, 'watchtimehours');
      const length = readNumber(row, 'duration');
      const published = get(row, 'videopublishtime') || get(row, 'publishdate');
      const entry = {length, published: parseDate(published, false) || parseDate(published.replace(/^([a-z]+) (\d{1,2}), (\d{4})$/i, '$2 $1 $3'), false) || '', title: get(row, 'videotitle'), views, hours, subs: readNumber(row, 'subscribers'),
        impressions: readNumber(row, 'thumbnailimpressions'), ctr: readNumber(row, 'thumbnailclickthroughrate'),
        viewed: views > 0 && length > 0 && hours != null ? hours * 3600 / views / length * 100 : null};
      entry.conversion = views > 0 && entry.subs != null ? 1000 * entry.subs / views : null;
      const time = /(?:T| )([01]\d|2[0-3]):[0-5]\d/.exec(published);
      const zoned = time && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(published) ? new Date(published) : null;
      entry.publishHour = zoned && Number.isFinite(+zoned) ? zoned.getUTCHours() : time ? Number(time[1]) : null;
      entry.publishDay = zoned && Number.isFinite(+zoned) ? zoned.getUTCDay()
        : entry.published ? new Date(entry.published + 'T00:00:00Z').getUTCDay() : null;
      if (get(row, 'content').toLowerCase() === 'total') total = entry;
      else if (entry.title) videos.push(entry);
    }
    return {videos, total};
  }
  if (keys.includes('date') && keys.includes('views')) {
    const daily = rows.map(row => ({date: parseDate(get(row, 'date'), false), views: readNumber(row, 'views')}));
    if (daily.some(row => !row.date || row.views == null || row.views < 0)) throw new Error('Daily views need valid dates and view counts.');
    daily.sort((a,b) => a.date.localeCompare(b.date));
    return {daily};
  }
  throw new Error('Unrecognized YouTube CSV format.');
}

const timecode = seconds => {
  const whole = Math.max(0, Math.round(seconds));
  const h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
};
// Retention (%) at any second, interpolated between reported points.
function retentionAt(curve, seconds) {
  const points = curve.points;
  if (!points.length || !Number.isFinite(seconds)) return null;
  if (seconds <= points[0].seconds) return points[0].percent;
  if (seconds >= points.at(-1).seconds) return seconds > points.at(-1).seconds ? null : points.at(-1).percent;
  const i = points.findIndex(point => point.seconds >= seconds);
  const a = points[i - 1], b = points[i];
  return a.percent + (b.percent - a.percent) * (seconds - a.seconds) / (b.seconds - a.seconds || 1);
}
