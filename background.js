const DEFAULT_PROXY_URL = 'http://localhost:8787/summarize';
const MAX_TEXT_LENGTH = 18000;
const CACHE_TTL_MS = 1000 * 60 * 60 * 24;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!isTrustedExtensionMessage(sender) || message?.type !== 'SUMMARIZE_PAGE') {
    return false;
  }

  summarizePage(message.payload)
    .then((summary) => sendResponse({ ok: true, ...summary }))
    .catch((error) => sendResponse({ ok: false, error: error.message || 'Summary request failed.' }));

  return true;
});

async function summarizePage(payload) {
  validatePayload(payload);

  const cacheKey = `summary:${payload.url}`;
  const cached = await chrome.storage.local.get(cacheKey);
  const cachedValue = cached[cacheKey];

  if (cachedValue?.summary && Date.now() - cachedValue.createdAt < CACHE_TTL_MS) {
    return { summary: cachedValue.summary, cached: true };
  }

  const { settings = {} } = await chrome.storage.local.get('settings');
  const proxyUrl = settings.proxyUrl || DEFAULT_PROXY_URL;
  validateProxyUrl(proxyUrl);

  const response = await fetch(proxyUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      title: payload.title,
      url: payload.url,
      wordCount: payload.wordCount,
      readingTime: payload.readingTime,
      text: payload.text.slice(0, MAX_TEXT_LENGTH)
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `AI proxy returned HTTP ${response.status}.`);
  }

  const data = await response.json();
  const summary = normalizeSummary(data);

  await chrome.storage.local.set({
    [cacheKey]: {
      summary,
      pageData: {
        title: payload.title,
        wordCount: payload.wordCount,
        readingTime: payload.readingTime
      },
      createdAt: Date.now()
    }
  });

  return { summary, cached: false };
}

function isTrustedExtensionMessage(sender) {
  return sender.id === chrome.runtime.id;
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid summary request.');
  }
  if (typeof payload.url !== 'string' || !/^https?:\/\//.test(payload.url)) {
    throw new Error('Only HTTP and HTTPS pages can be summarized.');
  }
  if (typeof payload.text !== 'string' || payload.text.trim().length < 200) {
    throw new Error('The page does not contain enough readable text.');
  }
}

function validateProxyUrl(proxyUrl) {
  const parsed = new URL(proxyUrl);
  const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !isLocalhost) {
    throw new Error('Use HTTPS for remote AI proxies.');
  }
}

function normalizeSummary(data) {
  const summary = data?.summary || data;
  const bullets = toCleanArray(summary?.bullets || summary?.bulletSummary);
  const insights = toCleanArray(summary?.insights || summary?.keyInsights);

  if (!bullets.length && !insights.length) {
    throw new Error('The AI proxy returned an unexpected summary format.');
  }

  return {
    bullets: bullets.slice(0, 6),
    insights: insights.slice(0, 5)
  };
}

function toCleanArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}
