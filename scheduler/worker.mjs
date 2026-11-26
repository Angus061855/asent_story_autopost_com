const COUNT = 23;
const EXPECTED = 'asent0618';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
    throw new Error(`Meta rejected request (${result.error?.code || response.status}/${result.error?.error_subcode || 0})`);
  }
  return result;
}

async function account(env) {
  if (!env.IG_ACCESS_TOKEN || !env.IG_USER_ID) throw new Error('Instagram connection not configured');
  const user = await graph(env, `${env.IG_USER_ID}?fields=id,username`);
  if (user.username?.toLowerCase() !== EXPECTED) throw new Error('Instagram account must be asent0618');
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
  const index = Number(await env.STATE.get('next') || 1);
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
  await env.STATE.put('next', String(record.index % COUNT + 1));
  await env.STATE.put('last', JSON.stringify(record));
  console.log(`Published story ${record.index} for ${EXPECTED}`);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/health') return Response.json({account: EXPECTED, enabled: env.ENABLED === 'true', configured: Boolean(env.IG_USER_ID && env.IG_ACCESS_TOKEN), count: COUNT, timezone: 'Asia/Taipei', times: ['15:00', '20:00']});
    if (path === '/verify') {
      try {
        const user = await account(env);
        return Response.json({ok: true, account: user.username});
      } catch (error) {
        return Response.json({ok: false, error: error.message}, {status: 503});
      }
    }
    if (/^\/stories\/\d{2}\.jpg$/.test(path)) return env.ASSETS.fetch(request);
    return new Response('Not found', {status: 404});
  },
  async scheduled(controller, env) {
    if (env.ENABLED !== 'true') return;
    const time = controller.scheduledTime;
    if (Date.now() - time > 600000) throw new Error('Schedule delayed more than 10 minutes; skipped');
    const key = slot(time);
    if (new Date(time).getUTCMinutes() === 55) await prepare(env, key);
    else await publish(env, key);
  }
};
