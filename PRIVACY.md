# Intento privacy policy

Intento is a Chrome extension that helps you stay on what you opened the browser for. It has no server and no account.

**What it stores, and where.** Everything Intento records stays in your browser's local extension storage (`chrome.storage.local`) on your device:
- the intents you type, when each focus session started and ended, and how it ended;
- your answers to check-ins and to "Is this site part of your task?";
- during a focus session only, how long the active tab spent on each website (domain names and seconds, not page addresses or content);
- your settings.

History older than 120 days is deleted automatically. You can delete everything at any time in **Settings > Your data**. Uninstalling the extension also deletes it.

**What leaves your device.** Nothing, unless you turn on the optional AI feature by entering a Gemini API key. Then, when Intento checks whether a page fits your intent, it sends Google's Gemini API your intent text plus the current page's title and address. It never sends page content, form data, passwords or your browsing history. The reflection feature sends a summary of your numbers (no page addresses). On Gemini's free tier, Google may use this data to improve its products; see Google's terms for the Gemini API.

**What Intento never does.** It doesn't sell or share data, show ads, use analytics or trackers, or read the content of the pages you visit.

**Why it needs its permissions.**
- *Read your browsing activity on all sites (tabs, host access):* to know which site the active tab is on, to show the intent card and questions on web pages, and to take you back to your work tab.
- *Storage:* to keep your sessions and settings on your device.
- *Notifications:* for time-up, break-over and the daily reflection when the browser isn't in front.
- *Alarms, idle:* to time check-ins and to pause them while you're away from the keyboard.
- *Search:* the search box on the new tab page uses your default search engine.
- *Scripting:* to start working in tabs that were already open when Intento was installed or updated.
- *Context menus:* the right-click menu on the toolbar icon.
