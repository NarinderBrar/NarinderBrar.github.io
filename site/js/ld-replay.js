// LaunchDarkly session replay + observability.
// Loaded after the page is idle so it never competes with first paint or the 3D scene.
// Only runs on the live site, so local previews don't create recordings.
const CLIENT_SIDE_ID = '6b1697414cd21a0743cea833';
const V = { sdk: '4.14.5', obs: '1.5.2', replay: '1.2.8' };

function visitorKey() {
  try {
    let k = localStorage.getItem('np-visitor');
    if (!k) { k = crypto.randomUUID(); localStorage.setItem('np-visitor', k); }
    return k;
  } catch (e) { return 'anon-' + Math.random().toString(36).slice(2); }
}

async function start() {
  const [{ createClient }, { default: Observability }, { default: SessionReplay }] = await Promise.all([
    import(`https://esm.sh/@launchdarkly/js-client-sdk@${V.sdk}?bundle`),
    import(`https://esm.sh/@launchdarkly/observability@${V.obs}?bundle`),
    import(`https://esm.sh/@launchdarkly/session-replay@${V.replay}?bundle`),
  ]);
  const client = createClient(CLIENT_SIDE_ID, { kind: 'user', key: visitorKey(), anonymous: true }, {
    plugins: [
      new Observability(),
      // 'default' masks form inputs and PII-looking text (emails, phones) but keeps page text readable.
      new SessionReplay({ privacySetting: 'default' }),
    ],
  });
  client.start();
}

if (location.hostname.endsWith('github.io')) {
  const run = () => start().catch(e => console.warn('[ld]', e));
  const kick = () => window.requestIdleCallback ? requestIdleCallback(run, { timeout: 4000 }) : setTimeout(run, 1500);
  if (document.readyState === 'complete') kick(); else addEventListener('load', kick, { once: true });
}
