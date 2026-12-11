// Feature 4: daily reflection.
const $ = (id) => document.getElementById(id);
let range = 'today';

function rangeBounds(r) {
  const today = startOfDay();
  if (r === 'yesterday') return [today - DAY_MS, today];
  if (r === 'week') return [today - 6 * DAY_MS, today + DAY_MS];
  return [today, today + DAY_MS];
}

async function render() {
  const [from, to] = rangeBounds(range);
  $('rangeLabel').textContent = range === 'week'
    ? `${new Date(from).toLocaleDateString([], { month: 'short', day: 'numeric' })} to today`
    : new Date(from).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  const settings = await getSettings();
  const { history = [], session } = await chrome.storage.local.get(['history', 'session']);
  const all = session ? [...history, { ...session, status: 'active' }] : history;
  const s = summarizeRange(all, from, to, settings.distractingSites);

  const when = range === 'today' ? 'today' : range === 'yesterday' ? 'yesterday' : 'this week';
  if (!s.sessions) {
    $('story').innerHTML = `<p>No focus sessions ${when}.</p>
      <p class="muted">${range === 'today' ? 'Open a new tab and write what you came to do.' : 'Pick another day above.'}</p>`;
  } else {
    const lines = [`<p>You set out to do <b>${plural(s.sessions, 'thing', 'things')}</b> and finished <b>${s.completed}</b>.</p>`];
    lines.push(s.distractions
      ? `<p>You got distracted <b>${plural(s.distractions, 'time', 'times')}</b> and came back to your intent <b>${plural(s.returns, 'time', 'times')}</b>.</p>`
      : '<p>Nothing pulled you away.</p>');
    if (s.topSites[0]) lines.push(`<p>${escapeHtml(siteName(s.topSites[0].domain))} pulled you away the most.</p>`);
    if (s.breaks) lines.push(`<p>You took ${plural(s.breaks, 'break', 'breaks')}.</p>`);
    $('story').innerHTML = lines.join('');
  }

  $('f-focus').textContent = fmtMinutes(s.focusMin);
  $('f-ontrack').textContent = fmtPct(s.onTrackRate);
  $('f-rate').textContent = s.perHour != null ? s.perHour.toFixed(1) : '–';
  $('f-distract').textContent = fmtMinutes(s.distractMin);

  const weight = (t) => Math.max(t.seconds, t.count * 60);
  const maxW = Math.max(1, ...s.topSites.map(weight));
  $('sites').innerHTML = s.topSites.length
    ? s.topSites.slice(0, 6).map((t) => `
        <div class="siteRow">
          <div>${escapeHtml(siteName(t.domain))}</div>
          <div class="track" role="img" aria-label="${escapeHtml(siteName(t.domain))}: ${fmtMinutes(t.seconds / 60)}, ${plural(t.count, 'time', 'times')}"><div class="bar" style="width:${Math.max(4, (weight(t) / maxW) * 100)}%"></div></div>
          <div class="small muted">${fmtMinutes(t.seconds / 60)}, ${plural(t.count, 'time', 'times')}</div>
        </div>`).join('')
    : '<p class="muted small">None.</p>';

  const label = { completed: 'Finished', ended: 'Ended', switched: 'Switched', active: 'In progress' };
  const badge = { completed: 'done', active: 'active' };
  $('list').querySelector('tbody').innerHTML = s.list.length
    ? s.list.map((x) => `<tr>
        <td class="small muted">${new Date(x.startedAt).toLocaleString([], { weekday: range === 'week' ? 'short' : undefined, hour: 'numeric', minute: '2-digit' })}</td>
        <td class="intent">${escapeHtml(x.intent)}</td>
        <td class="num">${fmtMinutes(((x.endedAt || Date.now()) - x.startedAt) / 60000)}${x.plannedMin ? `<span class="muted"> / ${x.plannedMin}m</span>` : ''}</td>
        <td class="num">${x.distracted || 0}</td>
        <td class="num">${x.returns || 0}</td>
        <td><span class="badge ${badge[x.status] || ''}">${label[x.status] || x.status}</span></td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="muted">Your focus sessions will show up here.</td></tr>';
  $('ai').textContent = '';
}

document.querySelectorAll('.range button').forEach((b) => b.addEventListener('click', () => {
  range = b.dataset.r;
  document.querySelectorAll('.range button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  render();
}));

$('aiBtn').addEventListener('click', async () => {
  const [from, to] = rangeBounds(range);
  $('aiBtn').disabled = true;
  $('ai').textContent = 'Writing…';
  try {
    const r = await api('aiReflection', { from, to });
    $('ai').textContent = r.text + (r.note ? `\n\n(${r.note})` : '');
  } catch (e) {
    $('ai').textContent = e.message;
  }
  $('aiBtn').disabled = false;
});

// Keep the page current if a session changes while it's open.
onSessionChange((next, prev) => { if (!next !== !prev || next?.distracted !== prev?.distracted || next?.returns !== prev?.returns) render(); });
render();
