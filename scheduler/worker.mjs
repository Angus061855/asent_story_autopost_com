const COUNT = 20;
const EXPECTED = 'asent_061855_';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Refreshed credentials stay in private Cloudflare storage, never in responses/logs.
async function connectedEnv(env, refresh = false) {
  const saved = await env.STATE.get(`${EXPECTED}:instagram-auth`, 'json');
  const current = {...env, IG_ACCESS_TOKEN: saved?.token || env.IG_ACCESS_TOKEN};
  const refreshedAt = saved?.refreshedAt || 0;
  if (refresh && Date.now() - refreshedAt > 7 * 86400000) {
    await account(current);
    const url = new URL('https://graph.instagram.com/refresh_access_token');
    url.searchParams.set('grant_type', 'ig_refresh_token');
    url.searchParams.set('access_token', current.IG_ACCESS_TOKEN);
    const response = await fetch(url);
    const result = await response.json();
    if (response.ok && result.access_token) {
      current.IG_ACCESS_TOKEN = result.access_token;
      await env.STATE.put(`${EXPECTED}:instagram-auth`, JSON.stringify({token: result.access_token, refreshedAt: Date.now()}));
    } else {
      console.error(`Instagram token refresh failed (${result.error?.code || response.status})`);
    }
  }
  return current;
}

async function graph(env, path, data) {
  const url = new URL(`https://graph.instagram.com/v24.0/${path}`);
  const options = {headers: {Authorization: `Bearer ${env.IG_ACCESS_TOKEN}`}};
  if (data) {
    options.method = 'POST';
    options.body = new URLSearchParams(data);
  }
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok || result.error) {
    const stage = path.split('?')[0] === 'me' ? 'account' : 'media';
    const reason = /expired/i.test(result.error?.message || '') ? 'expired' : 'rejected';
    throw new Error(`Meta ${stage} ${reason} request (${result.error?.code || response.status}/${result.error?.error_subcode || 0})`);
  }
  return result;
}

async function account(env) {
  if (!env.IG_ACCESS_TOKEN) throw new Error('Instagram connection not configured');
  const user = await graph(env, 'me?fields=id,user_id,username');
  if (user.username?.toLowerCase() !== EXPECTED) throw new Error(`Instagram account must be ${EXPECTED}`);
  if (!user.user_id) throw new Error('Instagram account ID missing');
  env.IG_USER_ID = user.user_id;
  return user;
}

function slot(time) {
  const date = new Date(time);
  if (date.getUTCMinutes() === 55) date.setUTCMinutes(60, 0, 0);
  else date.setUTCMinutes(0, 0, 0);
  return date.toISOString();
}

async function prepare(env, key) {
  const previous = await env.STATE.get(key, 'json');
  if (previous) return previous;
  await account(env);
  const index = key.endsWith(":line") ? "line" : Number(await env.STATE.get('next') || 1);
  const filename = `${String(index).padStart(2, '0')}.jpg`;
  const container = await graph(env, `${env.IG_USER_ID}/media`, {
    media_type: 'STORIES', image_url: `${env.PUBLIC_ORIGIN}/stories/${filename}`
  });
  if (!container.id) throw new Error('Meta did not return a container');
  const record = {index, container: container.id, status: 'prepared'};
  await env.STATE.put(key, JSON.stringify(record), {expirationTtl: 604800});
  return record;
}

async function publish(env, key) {
  await account(env);
  const record = await prepare(env, key);
  if (record.status !== 'prepared') return;
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await graph(env, `${record.container}?fields=status_code`);
    if (state.status_code === 'FINISHED') break;
    if (state.status_code === 'ERROR' || state.status_code === 'EXPIRED') throw new Error('Story processing failed');
    if (attempt === 4) throw new Error('Story processing not ready');
    await sleep(10000);
  }
  // A lost publish response needs manual reconciliation; never blindly repost.
  record.status = 'publishing';
  await env.STATE.put(key, JSON.stringify(record), {expirationTtl: 604800});
  const result = await graph(env, `${env.IG_USER_ID}/media_publish`, {creation_id: record.container});
  if (!result.id) throw new Error('Meta did not return a published story');
  record.status = 'published';
  record.mediaId = result.id;
  record.publishedAt = new Date().toISOString();
  await env.STATE.put(key, JSON.stringify(record), {expirationTtl: 604800});
  if (record.index !== 'line') await env.STATE.put('next', String(record.index % COUNT + 1));
  await env.STATE.put(`${EXPECTED}:last`, JSON.stringify(record));
  console.log(`Published story ${record.index} for ${EXPECTED}`);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/health') return Response.json({account: EXPECTED, enabled: env.ENABLED === 'true', configured: Boolean(env.IG_ACCESS_TOKEN), count: COUNT, extra: "line.jpg", timezone: 'Asia/Taipei', times: ['18:00', '21:00']});
    if (path === '/verify') {
      try {
        env = await connectedEnv(env);
        const user = await account(env);
        const last = await env.STATE.get(`${EXPECTED}:last`, 'json');
        const media = last?.mediaId ? await graph(env, `${last.mediaId}?fields=id,media_type,timestamp`) : null;
        return Response.json({ok: true, account: user.username, last, media});
      } catch (error) {
        return Response.json({ok: false, error: error.message}, {status: 503});
      }
    }
    if (/^\/stories\/(?:\d{2}|line)\.jpg$/.test(path)) return env.ASSETS.fetch(request);
    return new Response('Not found', {status: 404});
  },
  async scheduled(controller, env) {
    if (env.ENABLED !== 'true') return;
    env = await connectedEnv(env, true);
    const time = controller.scheduledTime;
    const utc = new Date(time);
    if (!([9, 12].includes(utc.getUTCHours()) && utc.getUTCMinutes() === 55) &&
        !([10, 13].includes(utc.getUTCHours()) && utc.getUTCMinutes() === 0)) return;
    if (Date.now() - time > 600000) throw new Error('Schedule delayed more than 10 minutes; skipped');
    const key = `${EXPECTED}:${slot(time)}`;
    const run = utc.getUTCMinutes() === 55 ? prepare : publish;
    const errors = [];
    for (const id of [key, key + ':line']) {
      try { await run(env, id); }
      catch (error) { errors.push(id + ' ' + error.message); }
    }
    if (errors.length) throw new Error(errors.join(', '));
  }
};
