
function waitForElement(selector) {
  return new Promise(function (resolve, reject) {
    var element = document.querySelector(selector);

    if (element) {
      resolve(element);
      return;
    }

    var observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        var nodes = Array.from(mutation.addedNodes);
        for (var node of nodes) {
          if (node.querySelectorAll) {
            var elements = node.querySelectorAll(selector);
            if (elements && elements.length > 0) {
              observer.disconnect();
              resolve(elements[0]);
              return;
            }
          }
        };
      });
    });

    observer.observe(document.body, { childList: true, subtree: true });
  });
}

function waitForElementRemoval(selector) {
  return new Promise(function (resolve, reject) {
    var element = document.querySelector(selector);

    if (!element) {
      resolve();
      return;
    }

    var observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        var nodes = Array.from(mutation.removedNodes);
        for (var node of nodes) {
          if (node.matches && node.matches(selector)) {
            observer.disconnect();
            resolve();
            return;
          }
          if (node.querySelectorAll) {
            var elements = node.querySelectorAll(selector);
            if (elements.length) {
              observer.disconnect();
              resolve();
              return;
            }
          }
        }
      });
    });

    observer.observe(document.body, { childList: true, subtree: true });
  });
}

// Wait for the "Your post was sent" toast to appear, then close the tab
async function waitForPostSuccessAndClose() {
  console.log("[TweetAssist] Waiting for post success toast...");

  // Wait up to 120 seconds for the success toast (video uploads can take a while)
  const maxWaitMs = 120000;
  const startTime = Date.now();
  let lastLogTime = Date.now();

  return new Promise((resolve) => {
    const checkInterval = setInterval(() => {
      // Look for the success toast
      const toasts = document.querySelectorAll('[data-testid="toast"]');
      for (const toast of toasts) {
        const textContent = toast.innerText || "";
        if (textContent.includes("Your post was sent") || textContent.includes("View") || (textContent.toLowerCase().includes("sent") && textContent.toLowerCase().includes("post"))) {
          console.log("[TweetAssist] Post success toast detected!");
          clearInterval(checkInterval);

          // Extract the tweet ID from the toast's "View" link if present
          const viewLink = toast.querySelector('a[href*="/status/"]');
          if (viewLink) {
            const href = viewLink.getAttribute('href');
            const match = href.match(/\/status\/(\d+)/);
            if (match && match[1]) {
              const repliedToId = match[1];
              console.log("[TweetAssist] New post ID from toast:", repliedToId);

              // Mark this tweet as replied in storage (for Scout)
              chrome.storage.local.get(['scout-replied-tweets']).then((result) => {
                const storedIds = result['scout-replied-tweets'] || [];
                if (!storedIds.includes(repliedToId)) {
                  storedIds.push(repliedToId);
                  if (storedIds.length > 100) storedIds.shift();
                  chrome.storage.local.set({ 'scout-replied-tweets': storedIds });
                }

                // Increment Daily Post Stats
                incrementDailyPostStats();

              });

              // Set flag to resume scouting when the main page reloads
              chrome.storage.local.set({ 'scout-resume-scouting': true });
            }
          }

          // Small delay to ensure toast is fully visible, then conditionally close
          setTimeout(() => {
            // Check if this tab is the specific one opened for a scheduled post
            chrome.runtime.sendMessage({ action: 'get-current-tab-id' }, (response) => {
              const currentTabId = response ? response.tabId : null;

              chrome.storage.local.get(['automatic-window-close', 'active-compose-tab-id']).then((res) => {
                const activeComposeTabId = res['active-compose-tab-id'];
                const currentUrl = window.location.href;

                // Robust verification: Matches ID OR matches specific intent/compose URLs
                const isScheduledPostTab = (currentTabId && activeComposeTabId && currentTabId === activeComposeTabId) ||
                  currentUrl.includes('/intent/tweet') ||
                  currentUrl.includes('/compose/tweet') ||
                  currentUrl.includes('/compose/post');

                if (!isScheduledPostTab) {
                  console.log("[TweetAssist] Regular feed/reply tab — not closing. Scout can continue scanning.");
                  resolve(true);
                  return;
                }

                // Default to true if undefined
                const shouldClose = res['automatic-window-close'] !== false;

                if (shouldClose) {
                  console.log("[TweetAssist] Closing scheduled post tab after successful post.");
                  // Clear the active ID since we're closing it
                  if (activeComposeTabId === currentTabId) {
                    chrome.storage.local.remove(['active-compose-tab-id']);
                  }
                  chrome.runtime.sendMessage({ action: 'close-tab' });
                } else {
                  console.log("[TweetAssist] Auto-close disabled. Keeping tab open.");
                }
                resolve(true);
              });
            });
          }, 500);
          return;
        }
      }

      // Log progress every 15 seconds
      if (Date.now() - lastLogTime > 15000) {
        console.log(`[TweetAssist] Still waiting for post success... (${Math.round((Date.now() - startTime) / 1000)}s elapsed)`);
        lastLogTime = Date.now();
      }

      // Timeout check
      if (Date.now() - startTime > maxWaitMs) {
        console.log("[TweetAssist] Timed out waiting for post success toast. Tab will remain open.");
        clearInterval(checkInterval);
        resolve(false);
      }
    }, 500);
  });
}

// Function to increment daily POST stats (separate from replies)
function incrementDailyPostStats() {
  chrome.storage.local.get(['daily-post-stats', 'stats-reset-hour']).then((res) => {
    const resetHour = res['stats-reset-hour'] || 0;

    const now = new Date();
    if (now.getHours() < resetHour) {
      now.setDate(now.getDate() - 1);
    }
    const logicDateKey = `${now.toDateString()}_${resetHour}`;

    let stats = res['daily-post-stats'] || { date: logicDateKey, count: 0 };

    if (stats.date !== logicDateKey) {
      stats = { date: logicDateKey, count: 1 };
    } else {
      stats.count = (stats.count || 0) + 1;
    }

    chrome.storage.local.set({ 'daily-post-stats': stats });
    console.log("[TweetAssist] Daily Post Stats incremented. New count:", stats.count);
  });
}

// Auto-Send Logic
async function attemptAutoSend() {
  console.log("Auto-Send: Starting...");
  // Wait specifically for the button
  const btn = await waitForElement('[data-testid="tweetButton"]');
  console.log("Auto-Send: Button found in DOM");

  // Wait a tiny bit to ensure listeners are bound
  setTimeout(() => {
    console.log("Auto-Send: Clicking button robustly...");
    btn.click();

    const events = ['mousedown', 'mouseup', 'click'];
    events.forEach(eventType => {
      const event = new MouseEvent(eventType, {
        view: window,
        bubbles: true,
        cancelable: true,
        buttons: 1
      });
      btn.dispatchEvent(event);
    });
  }, 500);
}

chrome.storage.local.get(['automatic-window-close', 'auto-send']).then((result) => {
  // Handle Auto-Send
  if (result['auto-send']) {
    attemptAutoSend();
  }

  // ALWAYS watch for post success (to track stats), but conditionally close window inside the function
  // We call this regardless of auto-send setting, so manual posts in this window are also tracked.
  waitForPostSuccessAndClose();
});
