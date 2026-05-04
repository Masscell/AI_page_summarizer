const HIGHLIGHT_CLASS = 'ai-page-summarizer-highlight';
const MAX_WORDS = 3200;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }

  if (message?.type === 'EXTRACT_PAGE') {
    sendResponse(extractReadablePage());
    return false;
  }

  if (message?.type === 'HIGHLIGHT_PHRASES') {
    sendResponse({ count: highlightPhrases(message.phrases) });
    return false;
  }

  if (message?.type === 'CLEAR_HIGHLIGHTS') {
    clearHighlights();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

function extractReadablePage() {
  const source = findBestContentRoot();
  const title = getTitle(source);
  const blocks = collectReadableBlocks(source);
  const text = trimToWordLimit(blocks.join('\n\n'), MAX_WORDS);
  const wordCount = countWords(text);

  return {
    title,
    url: location.href,
    text,
    wordCount,
    readingTime: `${Math.max(1, Math.ceil(wordCount / 225))} min`
  };
}

function findBestContentRoot() {
  const candidates = [
    ...document.querySelectorAll('article, main, [role="main"], .post, .entry-content, .article, .story')
  ];

  return candidates
    .map((node) => ({ node, score: scoreNode(node) }))
    .sort((a, b) => b.score - a.score)[0]?.node || document.body;
}

function scoreNode(node) {
  const text = cleanText(node.innerText || '');
  const paragraphCount = node.querySelectorAll('p').length;
  const linkText = [...node.querySelectorAll('a')]
    .map((anchor) => anchor.innerText || '')
    .join(' ');
  const linkDensity = linkText.length / Math.max(text.length, 1);
  return text.length + paragraphCount * 120 - linkDensity * 900;
}

function collectReadableBlocks(root) {
  const clone = root.cloneNode(true);
  clone.querySelectorAll([
    'script',
    'style',
    'noscript',
    'svg',
    'canvas',
    'iframe',
    'nav',
    'aside',
    'header',
    'footer',
    'form',
    'button',
    'input',
    '[aria-hidden="true"]',
    '[hidden]',
    '.ad',
    '.ads',
    '.advertisement',
    '.cookie',
    '.newsletter',
    '.sidebar',
    '.nav',
    '.menu',
    '.comments'
  ].join(',')).forEach((node) => node.remove());

  const blocks = [...clone.querySelectorAll('h1, h2, h3, p, li, blockquote')]
    .map((node) => cleanText(node.innerText || node.textContent || ''))
    .filter((text) => text.length >= 45)
    .filter((text) => !looksLikeClutter(text));

  return [...new Set(blocks)];
}

function getTitle(root) {
  return cleanText(
    root.querySelector?.('h1')?.innerText ||
      document.querySelector('meta[property="og:title"]')?.content ||
      document.title ||
      'Untitled page'
  );
}

function looksLikeClutter(text) {
  const lower = text.toLowerCase();
  const clutterTerms = ['subscribe', 'sign up', 'cookie', 'privacy policy', 'all rights reserved', 'advertisement'];
  const shortLinkList = text.split(/\s+/).length < 12 && /^(share|tweet|login|menu|next|previous)/i.test(text);
  return shortLinkList || clutterTerms.some((term) => lower.includes(term) && text.length < 160);
}

function trimToWordLimit(text, maxWords) {
  const words = cleanText(text).split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(' ');
}

function countWords(text) {
  return cleanText(text).split(/\s+/).filter(Boolean).length;
}

function cleanText(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function highlightPhrases(phrases) {
  clearHighlights();
  injectHighlightStyle();

  const cleanPhrases = Array.isArray(phrases)
    ? phrases.map((phrase) => cleanText(phrase).toLowerCase()).filter(Boolean)
    : [];

  if (!cleanPhrases.length) return 0;

  const paragraphs = [...document.querySelectorAll('article p, main p, [role="main"] p, p')]
    .filter((node) => !node.closest('nav, aside, header, footer, form'))
    .filter((node) => cleanText(node.innerText || '').length > 60);

  let count = 0;
  for (const paragraph of paragraphs) {
    const paragraphText = cleanText(paragraph.innerText || '').toLowerCase();
    const matched = cleanPhrases.some((phrase) => fuzzyIncludes(paragraphText, phrase));
    if (matched) {
      paragraph.classList.add(HIGHLIGHT_CLASS);
      count += 1;
    }
    if (count >= 5) break;
  }

  return count;
}

function fuzzyIncludes(text, phrase) {
  const importantWords = phrase
    .split(/\s+/)
    .filter((word) => word.length > 4)
    .slice(0, 8);

  if (!importantWords.length) return false;
  const hits = importantWords.filter((word) => text.includes(word)).length;
  return hits >= Math.max(2, Math.ceil(importantWords.length * 0.45));
}

function clearHighlights() {
  document.querySelectorAll(`.${HIGHLIGHT_CLASS}`).forEach((node) => {
    node.classList.remove(HIGHLIGHT_CLASS);
  });
}

function injectHighlightStyle() {
  if (document.getElementById('ai-page-summarizer-style')) return;
  const style = document.createElement('style');
  style.id = 'ai-page-summarizer-style';
  style.textContent = `
    .${HIGHLIGHT_CLASS} {
      background: linear-gradient(90deg, rgba(255, 213, 102, 0.45), rgba(255, 213, 102, 0.18)) !important;
      box-shadow: inset 4px 0 0 #f2aa4c !important;
      border-radius: 4px !important;
      padding-left: 8px !important;
      transition: background 160ms ease, box-shadow 160ms ease !important;
    }
  `;
  document.documentElement.appendChild(style);
}
