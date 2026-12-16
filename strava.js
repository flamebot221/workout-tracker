// Decode the Google encoded polyline format used by Strava summary maps.
function routePoints(encoded) {
  let index = 0, lat = 0, lon = 0;
  const points = [];
  function delta() {
    let value = 0;
    for (let shift = 0; shift <= 25 && index < encoded.length; shift += 5) {
      const byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) break;
      value |= (byte & 31) << shift;
      if (byte < 32) return value & 1 ? ~(value >> 1) : value >> 1;
    }
    throw Error('Invalid route');
  }
  while (index < encoded.length) {
    lat += delta();
    lon += delta();
    if (Math.abs(lat) > 9000000 || Math.abs(lon) > 18000000) throw Error('Invalid coordinates');
    points.push([lat / 1e5, lon / 1e5]);
  }
  return points;
}

function stravaSession(a) {
  if (typeof a.id !== 'string' || !/^\d{1,16}$/.test(a.id) || !['Run','Walk','Ride'].includes(a.sport) ||
      typeof a.local !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(a.local) ||
      !Number.isFinite(Date.parse(a.local + 'Z')) || new Date(a.end).toISOString() !== a.end ||
      ![a.meters,a.moving,a.elapsed,a.gain ?? 0].every(n => Number.isFinite(n) && n >= 0 && n < 1e9) ||
      typeof a.route !== 'string' || a.route.length > 60000) throw Error('Invalid activity');
  routePoints(a.route);
  return {
    id: 'strava_' + a.id, date: a.local.slice(0,10), dayId: 'strava', dayName: 'Strava',
    title: a.sport, completedAt: a.end, exercises: [], volume: 0, completedSets: 0, totalSets: 0,
    strava: {id:a.id, sport:a.sport, local:a.local, end:a.end, meters:a.meters,
      moving:a.moving, elapsed:a.elapsed, gain:a.gain ?? null, route:a.route}
  };
}

function cardioTime(seconds) {
  const n = Math.round(seconds);
  return (n >= 3600 ? Math.floor(n/3600) + ':' : '') +
    String(Math.floor(n/60)%60).padStart(2,'0') + ':' + String(n%60).padStart(2,'0');
}

function cardioSummary(a) {
  return (a.meters / 1000).toFixed(2) + ' km · ' + cardioTime(a.moving);
}

function cardioDetails(a) {
  const stats = ['Moving ' + cardioTime(a.moving), 'Elapsed ' + cardioTime(a.elapsed)];
  if (a.gain != null) stats.push(Math.round(a.gain) + ' m ascent');
  if (a.meters && a.moving) stats.push(a.sport === 'Ride'
    ? (a.meters * 3.6 / a.moving).toFixed(1) + ' km/h' : cardioTime(a.moving * 1000 / a.meters) + ' /km');
  const points = routePoints(a.route);
  let route = 'No GPS route saved';
  if (points.length > 1) {
    const ys = points.map(p => -p[0]);
    const xs = points.map(p => p[1] * Math.cos(points[0][0] * Math.PI / 180));
    const left = Math.min(...xs), top = Math.min(...ys);
    const width = Math.max(...xs)-left, height = Math.max(...ys)-top;
    const scale = Math.min(280/(width || 1e-8), 130/(height || 1e-8));
    const path = xs.map((x,i) => [150+(x-left-width/2)*scale,75+(ys[i]-top-height/2)*scale]
      .map(v => v.toFixed(1)).join(',')).join(' ');
    route = `<svg role="img" aria-label="GPS route preview" viewBox="0 0 300 150" style="max-height:180px;width:100%">
      <polyline points="${path}" fill="none" stroke="#fc650e" stroke-width="2" stroke-linejoin="round"/></svg>
      <details><summary>GPS coordinates (${points.length})</summary><pre style="max-height:120px;overflow:auto">${points.join('\n')}</pre></details>`;
  }
  return `<p>${stats.join(' · ')}</p><div>${route}</div>
    <a class="text-amber-400" target="_blank" rel="noopener noreferrer" href="https://www.strava.com/activities/${a.id}">View on Strava ↗</a>`;
}

async function setupStrava(db, userId, sync) {
  const button = document.getElementById('connect-strava');
  const status = document.getElementById('strava-status');
  const list = document.getElementById('strava-list');
  async function request(body) {
    const {data:{session}} = await db.auth.getSession();
    if (session?.user.id !== userId) throw Error('Sign in again.');
    const {data,error} = await db.functions.invoke('strava', {body});
    if (error) throw Error(error.context?.status === 429 ? 'Strava request limit reached. Try later.' :
      'Strava unavailable. Check your connection and the Strava function setup, then reconnect.');
    return data;
  }
  button.onclick = async () => {
    button.disabled = true;
    status.textContent = 'Connecting…';
    try {
      const {client_id} = await request({});
      const state = crypto.randomUUID();
      const gps = document.getElementById('strava-gps').checked;
      sessionStorage.setItem('stravaPending', JSON.stringify({state,userId,gps,expires:Date.now()+600000}));
      const query = new URLSearchParams({client_id,state,response_type:'code',scope:'activity:read',
        redirect_uri:new URL('strava-callback.html',location.href).href});
      location.assign('https://www.strava.com/oauth/authorize?' + query);
    } catch (err) {
      status.textContent = err.message;
      button.disabled = false;
    }
  };
  const pending = JSON.parse(sessionStorage.getItem('stravaReturn') || 'null');
  sessionStorage.removeItem('stravaReturn');
  if (!pending || pending.userId !== userId) return;
  switchNavTab('progress');
  button.scrollIntoView({block:'center'});
  if (!pending.code || pending.expires < Date.now()) {
    status.textContent = 'Authorization expired or activity access declined. Reconnect to try again.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Loading recent activities…';
  try {
    const {activities} = await request({code:pending.code,gps:pending.gps});
    const sessions = activities.map(stravaSession);
    const existing = new Set((await dbGetAllSessions()).map(s => s.id));
    status.textContent = sessions.length ? 'Choose an activity to add to your history.' :
      'No runs, walks or rides found in your last 50 visible activities.';
    for (const session of sessions) {
      const a = session.strava;
      const add = document.createElement('button');
      add.className = 'block w-full text-left btn-dark rounded p-3 mt-2';
      const label = a.local.slice(0,16).replace('T',' ') + ' · ' + a.sport + ' · ' + cardioSummary(a);
      function saved() {
        add.disabled = true;
        add.textContent = label + ' · Already logged';
      }
      add.textContent = label + (a.route ? ' · Import with GPS' : ' · Import');
      if (existing.has(session.id)) saved();
      add.onclick = async () => {
        add.disabled = true;
        try {
          if ((await dbGetAllSessions()).some(s => s.id === session.id)) return saved();
          if (!await dbPutSession(session)) throw Error();
          saved();
          status.textContent = 'Saved to session history.';
          renderSessionHistory();
          sync();
        } catch {
          add.disabled = false;
          status.textContent = 'Could not save. Check device storage and retry.';
        }
      };
      list.appendChild(add);
    }
  } catch (err) {
    status.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}
