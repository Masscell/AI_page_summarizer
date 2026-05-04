# AI Page Summarizer Chrome Extension

A local Manifest V3 Chrome Extension that extracts readable content from the active page, sends it to a secure AI proxy, caches the result by URL, and displays a structured summary in the popup.

## Features

- Manifest V3 extension with popup, content script, and background service worker
- Heuristic readable-content extraction that prefers `article`, `main`, and `[role="main"]`
- Structured AI summary with bullet points and key insights
- Reading time and word count
- Per-URL caching with `chrome.storage.local`
- Copy summary and clear/reset actions
- Optional in-page highlighting of important sections
- Keyboard accessible popup with visible focus states
- No API key in content scripts, popup code, or committed files

## Local Installation

1. Clone or download this repository.
2. Start the local AI proxy:

   ```powershell
   $env:GEMINI_API_KEY="your_api_key_here"
   node server/proxy-server.mjs
   ```

3. Open Chrome and go to `chrome://extensions`.
4. Enable **Developer mode**.
5. Click **Load unpacked**.
6. Select this repository folder.
7. Open an article page and click the extension icon.
8. Click **Summarize Page**.

This extension is intended for local unpacked use and should not be uploaded to the Chrome Web Store as-is.

## Architecture

- `manifest.json`: MV3 configuration, permissions, popup, background service worker, and content script registration.
- `popup.html`, `popup.css`, `popup.js`: Popup interface, settings, summary rendering, loading state, copy, clear, and highlight actions.
- `contentScript.js`: Extracts readable page text and applies/removes highlights in the active tab.
- `background.js`: Validates messages, checks cache, calls the AI proxy, normalizes the response, and stores summaries.
- `server/proxy-server.mjs`: Minimal Node proxy that keeps `GEMINI_API_KEY` outside extension files.

## AI Integration

The extension sends extracted page text to the background service worker. The background service worker calls the configured proxy URL, which defaults to:

```text
http://localhost:8787/summarize
```

The proxy reads `GEMINI_API_KEY` from the environment and calls the Gemini API. The default manifest only grants host access to `localhost` and `127.0.0.1` to keep permissions minimal. If you deploy a remote proxy, add that exact HTTPS host to `host_permissions` in `manifest.json`, then reload the unpacked extension.

Any compatible proxy endpoint should accept:

```json
{
  "title": "Page title",
  "url": "https://example.com/article",
  "wordCount": 1200,
  "readingTime": "6 min",
  "text": "Extracted page text..."
}
```

And returns:

```json
{
  "summary": {
    "bullets": ["..."],
    "insights": ["..."]
  }
}
```

## Security Decisions

- No API keys are hardcoded or committed.
- Page scripts never receive the API key.
- Remote proxy URLs must use HTTPS; `localhost` is allowed for local development.
- Messages are validated before processing.
- Popup summary rendering uses `textContent`, not `innerHTML`, to avoid XSS.
- Highlighting adds a CSS class to matching paragraphs instead of injecting untrusted HTML.
- Permissions are limited to `activeTab`, `scripting`, `storage`, HTTP(S) pages, and the configured proxy host access.

## Trade-offs

- The content extractor uses lightweight heuristics instead of a full readability library, keeping the extension dependency-free and easy to inspect.
- The local proxy is intentionally small and uses Node built-ins only. A production deployment should add authentication, origin allow-listing, logging controls, and stricter rate limiting.
- Chrome extension source is visible to users after installation, so secrets belong in a server or local proxy environment, not in extension JavaScript.

## Usage Notes

- Keep the proxy terminal open while using the extension.
- If you change the proxy URL or reload the extension files, reload the extension from `chrome://extensions`.
- Revoke and replace any API key that is accidentally shared or committed.
