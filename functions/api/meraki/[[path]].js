// Stateless pass-through proxy to the Meraki Dashboard API.
//
// The browser sends `X-Cisco-Meraki-API-Key` on each request. This function
// forwards the request to api.meraki.com with that header attached, and
// streams the response back. The key is never logged, stored, or persisted
// anywhere in this codebase. Cloudflare Pages Functions do not log request
// headers or bodies by default.
//
// Path mapping:  /api/meraki/<anything>  ->  https://api.meraki.com/api/v1/<anything>

const MERAKI_BASE = 'https://api.meraki.com/api/v1';
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']);

export async function onRequest(context) {
  const { request, params } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (!ALLOWED_METHODS.has(request.method)) {
    return json({ error: 'Method not allowed' }, 405);
  }

  const apiKey = request.headers.get('X-Cisco-Meraki-API-Key');
  if (!apiKey) {
    return json({ error: 'Missing X-Cisco-Meraki-API-Key header' }, 401);
  }

  const segments = Array.isArray(params.path) ? params.path : [params.path];
  const subpath = segments.filter(Boolean).map(encodeURIComponent).join('/');
  const search = new URL(request.url).search;
  const targetUrl = `${MERAKI_BASE}/${subpath}${search}`;

  const init = {
    method: request.method,
    headers: {
      'X-Cisco-Meraki-API-Key': apiKey,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'meraki-backup-tool/1.0 (+github.com/krainey-personal/meraki-backup)',
    },
    redirect: 'follow',
  };

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.text();
  }

  let upstream;
  try {
    upstream = await fetch(targetUrl, init);
  } catch (err) {
    return json({ error: 'Upstream fetch failed', detail: String(err) }, 502);
  }

  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
      ...corsHeaders(),
    },
  });
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Cisco-Meraki-API-Key',
    'Access-Control-Max-Age': '86400',
  };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}
