// Production endpoint probe: GET each /api group, classify status
const routes = ['ai','analytics','appointments','automation','business','campaigns','chatbot','contacts','customer-security','documents','ecommerce','email','evolution','google-business','indiamart-email','integrations','intelligence','leads','notifications','posters','posts','instagram','qwen-preview','reports','reviews','settings','social-accounts','surveys','subscriptions','super-admin','team','two-factor','webhooks','whatsapp','whatsapp-catalog','workflows','payment-links','blog','client-portal','conversations','agency','courses','trigger-links','review-requests','custom-fields','funnels','sms-marketing','claude-whatsapp','unofficial-whatsapp','cart-recovery','live-chat','video-meetings','support-tickets','voice-calls','wallet','loyalty','ledger','goals','crm-invoices','deals','pipelines','admission','ca-copilot','appointment-reminders','ai-sales','lead-finder','outreach','wl','vcard','websites','sso','landing-pages','custom-roles','upload','store-features','store-advanced','store-customize','jimi','ava','admin','public-booking','user','referrals'];

const results = { ok200: [], auth401: [], auth403: [], notFound404: [], server500: [], other: [] };

async function probe(route) {
  const url = `https://bizzautoai.com/api/${route}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'manual' });
    const entry = `${route} (${res.status})`;
    if (res.status === 200) results.ok200.push(entry);
    else if (res.status === 401) results.auth401.push(route);
    else if (res.status === 403) results.auth403.push(entry);
    else if (res.status === 404) results.notFound404.push(route);
    else if (res.status >= 500) results.server500.push(entry);
    else results.other.push(entry);
  } catch (e) {
    results.other.push(`${route} (ERR: ${e.cause?.code || e.message})`);
  } finally {
    clearTimeout(t);
  }
}

(async () => {
  // parallel batches of 10
  for (let i = 0; i < routes.length; i += 10) {
    await Promise.all(routes.slice(i, i + 10).map(probe));
  }
  console.log('=== 200 OK (public, working):', results.ok200.length);
  console.log(results.ok200.join(', '));
  console.log('=== 401 (mounted, auth-gated, healthy):', results.auth401.length);
  console.log('=== 403:', results.auth403.join(', ') || 'none');
  console.log('=== 404 (no GET root handler OR not mounted):', results.notFound404.length);
  console.log(results.notFound404.join(', '));
  console.log('=== 5xx (BROKEN):', results.server500.length);
  console.log(results.server500.join(', '));
  console.log('=== OTHER/ERRORS:', results.other.length);
  console.log(results.other.join(', '));
})();
