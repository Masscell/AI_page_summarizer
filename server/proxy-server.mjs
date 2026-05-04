import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const MAX_BODY_BYTES = 512 * 1024;

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== 'POST' || req.url !== '/summarize') {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  if (!GEMINI_API_KEY) {
    sendJson(res, 500, { error: 'Set GEMINI_API_KEY before starting the proxy.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    validateBody(body);
    const summary = await summarizeWithGemini(body);
    sendJson(res, 200, { summary });
  } catch (error) {
    const status = error.statusCode || 500;
    sendJson(res, status, { error: error.message || 'Unable to summarize page.' });
  }
});

server.listen(PORT, () => {
  console.log(`AI Page Summarizer proxy listening on http://localhost:${PORT}/summarize`);
});

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let raw = '';

    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        const error = new Error('Request body is too large.');
        error.statusCode = 413;
        reject(error);
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch {
        const error = new Error('Invalid JSON request body.');
        error.statusCode = 400;
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function validateBody(body) {
  if (!body || typeof body !== 'object') {
    throw badRequest('Invalid request body.');
  }
  if (typeof body.url !== 'string' || !/^https?:\/\//.test(body.url)) {
    throw badRequest('A valid page URL is required.');
  }
  if (typeof body.text !== 'string' || body.text.trim().length < 200) {
    throw badRequest('Page text is too short to summarize.');
  }
}

async function summarizeWithGemini(page) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'x-goog-api-key': GEMINI_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: [
            'You summarize webpages for a Chrome extension.',
            'Return only JSON with this shape: {"bullets":["..."],"insights":["..."]}.',
            'Use 4-6 concise bullet summary items and 3-5 key insights.',
            'Do not include HTML or markdown.'
            ].join(' ')
          }
        ]
      },
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json'
      },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Title: ${page.title || 'Untitled'}\nURL: ${page.url}\nEstimated reading time: ${page.readingTime || 'unknown'}\nWords: ${page.wordCount || 'unknown'}\n\nPage text:\n${page.text}`
            }
          ]
        }
      ]
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Gemini returned HTTP ${response.status}.`);
  }

  const data = await response.json();
  const content = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();
  if (!content) {
    throw new Error('Gemini returned an empty response.');
  }

  const parsed = JSON.parse(content);
  return {
    bullets: cleanStringArray(parsed.bullets).slice(0, 6),
    insights: cleanStringArray(parsed.insights).slice(0, 5)
  };
}

function cleanStringArray(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean)
    : [];
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}
