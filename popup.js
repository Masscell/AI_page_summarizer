const DEFAULT_PROXY_URL = 'http://localhost:8787/summarize';

const elements = {
  pageTitle: document.querySelector('#pageTitle'),
  summarizeButton: document.querySelector('#summarizeButton'),
  summarizeText: document.querySelector('#summarizeText'),
  clearButton: document.querySelector('#clearButton'),
  copyButton: document.querySelector('#copyButton'),
  highlightButton: document.querySelector('#highlightButton'),
  status: document.querySelector('#status'),
  error: document.querySelector('#error'),
  summaryPanel: document.querySelector('#summaryPanel'),
  bulletList: document.querySelector('#bulletList'),
  insightList: document.querySelector('#insightList'),
  readingTime: document.querySelector('#readingTime'),
  wordCount: document.querySelector('#wordCount'),
  settingsToggle: document.querySelector('#settingsToggle'),
  settingsPanel: document.querySelector('#settingsPanel'),
  proxyUrl: document.querySelector('#proxyUrl'),
  saveSettings: document.querySelector('#saveSettings')
};

let activeTab;
let lastSummary;
let lastPageData;

init();

async function init() {
  activeTab = await getActiveTab();
  elements.pageTitle.textContent = activeTab?.title || 'Current page';
  await loadSettings();
  await loadCachedSummary();
  bindEvents();
}

function bindEvents() {
  elements.summarizeButton.addEventListener('click', summarizeCurrentPage);
  elements.clearButton.addEventListener('click', clearSummary);
  elements.copyButton.addEventListener('click', copySummary);
  elements.highlightButton.addEventListener('click', highlightSummary);
  elements.settingsToggle.addEventListener('click', () => {
    elements.settingsPanel.hidden = !elements.settingsPanel.hidden;
  });
  elements.saveSettings.addEventListener('click', saveSettings);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function loadSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  elements.proxyUrl.value = settings.proxyUrl || DEFAULT_PROXY_URL;
}

async function saveSettings() {
  const proxyUrl = elements.proxyUrl.value.trim() || DEFAULT_PROXY_URL;
  try {
    new URL(proxyUrl);
  } catch {
    showError('Enter a valid proxy URL.');
    return;
  }

  await chrome.storage.local.set({ settings: { proxyUrl } });
  showStatus('Settings saved.');
}

async function loadCachedSummary() {
  if (!activeTab?.url) return;
  const cacheKey = getCacheKey(activeTab.url);
  const { [cacheKey]: cached } = await chrome.storage.local.get(cacheKey);
  if (cached?.summary) {
    lastSummary = cached.summary;
    lastPageData = cached.pageData;
    elements.readingTime.textContent = cached.pageData?.readingTime || '--';
    elements.wordCount.textContent = String(cached.pageData?.wordCount || '--');
    renderSummary(cached.summary);
    showStatus('Loaded cached summary for this URL.');
  }
}

async function summarizeCurrentPage() {
  if (!activeTab?.id || !/^https?:/.test(activeTab.url || '')) {
    showError('Open a regular webpage before summarizing.');
    return;
  }

  setLoading(true);
  showStatus('Extracting readable page content...');
  hideError();

  try {
    const pageData = await sendTabMessage(activeTab.id, { type: 'EXTRACT_PAGE' });
    if (!pageData?.text || pageData.wordCount < 40) {
      throw new Error('This page does not have enough readable text to summarize.');
    }

    lastPageData = pageData;
    elements.pageTitle.textContent = pageData.title || activeTab.title || 'Current page';
    elements.readingTime.textContent = pageData.readingTime;
    elements.wordCount.textContent = String(pageData.wordCount);
    showStatus('Asking AI for a structured summary...');

    const response = await chrome.runtime.sendMessage({
      type: 'SUMMARIZE_PAGE',
      payload: {
        url: activeTab.url,
        title: pageData.title,
        text: pageData.text,
        wordCount: pageData.wordCount,
        readingTime: pageData.readingTime
      }
    });

    if (!response?.ok) {
      throw new Error(response?.error || 'The AI service did not return a summary.');
    }

    lastSummary = response.summary;
    renderSummary(response.summary);
    showStatus(response.cached ? 'Loaded cached summary.' : 'Summary ready.');
  } catch (error) {
    showError(error.message || 'Something went wrong while summarizing this page.');
  } finally {
    setLoading(false);
  }
}

function sendTabMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      const error = chrome.runtime.lastError;
      if (error) {
        injectContentScript(tabId)
          .then(() => chrome.tabs.sendMessage(tabId, message, (retryResponse) => {
            const retryError = chrome.runtime.lastError;
            if (retryError) {
              reject(new Error('Content extraction is unavailable on this page. Try refreshing the tab.'));
              return;
            }
            resolve(retryResponse);
          }))
          .catch(() => reject(new Error('Content extraction is unavailable on this page. Try refreshing the tab.')));
        return;
      }
      resolve(response);
    });
  });
}

async function injectContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['contentScript.js']
  });
}

async function clearSummary() {
  lastSummary = undefined;
  elements.summaryPanel.hidden = true;
  elements.bulletList.replaceChildren();
  elements.insightList.replaceChildren();
  elements.status.textContent = '';
  hideError();

  if (activeTab?.url) {
    await chrome.storage.local.remove(getCacheKey(activeTab.url));
  }

  if (activeTab?.id) {
    chrome.tabs.sendMessage(activeTab.id, { type: 'CLEAR_HIGHLIGHTS' });
  }
}

async function copySummary() {
  if (!lastSummary) return;
  const lines = [
    'Bullet Summary:',
    ...lastSummary.bullets.map((item) => `- ${item}`),
    '',
    'Key Insights:',
    ...lastSummary.insights.map((item) => `- ${item}`)
  ];
  await navigator.clipboard.writeText(lines.join('\n'));
  showStatus('Summary copied.');
}

async function highlightSummary() {
  if (!activeTab?.id || !lastSummary) return;
  const phrases = [...lastSummary.bullets, ...lastSummary.insights]
    .map((item) => item.replace(/[^\w\s-]/g, ' ').trim())
    .filter((item) => item.length > 24)
    .slice(0, 5);

  const response = await sendTabMessage(activeTab.id, {
    type: 'HIGHLIGHT_PHRASES',
    phrases
  });

  showStatus(response?.count ? `Highlighted ${response.count} key section(s).` : 'No matching sections found to highlight.');
}

function renderSummary(summary) {
  elements.bulletList.replaceChildren(...summary.bullets.map(createListItem));
  elements.insightList.replaceChildren(...summary.insights.map(createListItem));
  elements.summaryPanel.hidden = false;
}

function createListItem(text) {
  const li = document.createElement('li');
  li.textContent = text;
  return li;
}

function setLoading(isLoading) {
  elements.summarizeButton.disabled = isLoading;
  elements.summarizeButton.classList.toggle('is-loading', isLoading);
  elements.summarizeText.textContent = isLoading ? 'Summarizing...' : 'Summarize Page';
}

function showStatus(message) {
  elements.status.textContent = message;
}

function showError(message) {
  elements.error.textContent = message;
  elements.error.hidden = false;
  elements.status.textContent = '';
}

function hideError() {
  elements.error.hidden = true;
  elements.error.textContent = '';
}

function getCacheKey(url) {
  return `summary:${url}`;
}
