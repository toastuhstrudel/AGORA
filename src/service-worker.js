
// Open dashboard when extension icon is clicked
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/dashboard.html') });
});

// Handle messages from dashboard
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'start-auto-scrape') {
    // Open X.com in a new WINDOW (popup) to avoid background tab throttling
    chrome.windows.create({
      url: 'https://x.com/home',
      type: 'popup',
      state: 'normal',
      width: 800,
      height: 600,
      focused: false
    }, (window) => {
      const tab = window.tabs[0];
      const windowId = window.id;

      // Store ID in local storage to survive SW restarts
      chrome.storage.local.set({
        'auto-scrape-window-id': windowId,
        'auto-scrape-tab-id': tab.id
      });

      // Wait for page to load, then send message to start scraping
      chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
        if (tabId === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);

          // Small delay to ensure content script is ready
          setTimeout(() => {
            chrome.tabs.sendMessage(tab.id, {
              action: 'start-auto-scrape',
              count: message.count || 12
            });
          }, 1500);
        }
      });
    });
    sendResponse({ success: true });
  }

  if (message.action === 'auto-scrape-done') {
    // Retrieve window ID from storage and close it
    chrome.storage.local.get(['auto-scrape-window-id'], (result) => {
      const windowId = result['auto-scrape-window-id'];
      if (windowId) {
        chrome.windows.remove(windowId).catch(err => console.log('Window close error:', err));
        chrome.storage.local.remove(['auto-scrape-window-id', 'auto-scrape-tab-id']);
      }
    });

    // Notify dashboard
    chrome.runtime.sendMessage({ action: 'auto-scrape-complete' });
  }

  // Handle opening compose window for posting
  if (message.action === 'open-compose-window') {
    const composeUrl = message.url || 'https://x.com/compose/post';
    chrome.tabs.create({
      url: composeUrl,
      active: true
    }, (tab) => {
      // Wait for page to fully load, then inject the post content
      chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
        if (tabId === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);

          // Small delay to ensure the compose modal is ready
          setTimeout(() => {
            chrome.tabs.sendMessage(tab.id, { action: 'inject-post-content' });
          }, 1500);
        }
      });
    });
    sendResponse({ success: true });
  }

  // Handle scheduling a post with alarm
  if (message.action === 'schedule-post-alarm') {
    const alarmName = `scheduled-post-${message.postId}`;
    const scheduledTime = message.scheduledTime;

    // Create alarm - chrome.alarms uses minutes from now or a timestamp
    chrome.alarms.create(alarmName, {
      when: scheduledTime
    });

    console.log(`[TweetAssist] Alarm created: ${alarmName} for ${new Date(scheduledTime).toLocaleString()}`);
    sendResponse({ success: true });
  }


  // Handle canceling a scheduled post alarm
  if (message.action === 'cancel-post-alarm') {
    const alarmName = `scheduled-post-${message.postId}`;
    chrome.alarms.clear(alarmName);
    console.log(`[TweetAssist] Alarm canceled: ${alarmName}`);
    sendResponse({ success: true });
  }

  // Handle scheduling a Gemini media generation job
  if (message.action === 'schedule-gemini-alarm') {
    const alarmName = `scheduled-gemini-${message.jobId}`;
    chrome.alarms.create(alarmName, { when: message.scheduledTime });
    console.log(`[TweetAssist] Gemini alarm created: ${alarmName} for ${new Date(message.scheduledTime).toLocaleString()}`);
    sendResponse({ success: true });
  }

  // Handle immediate Gemini media generation job
  if (message.action === 'start-gemini-job') {
    startGeminiMediaJob(message, 'dashboard')
      .then(result => sendResponse({ success: true, ...result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async
  }

  // Handle canceling a scheduled Gemini job
  if (message.action === 'cancel-gemini-alarm') {
    const alarmName = `scheduled-gemini-${message.jobId}`;
    chrome.alarms.clear(alarmName);
    console.log(`[TweetAssist] Gemini alarm canceled: ${alarmName}`);
    sendResponse({ success: true });
  }

  // Handle closing a tab (since window.close() is restricted for content scripts)
  if (message.action === 'close-tab') {
    if (sender.tab && sender.tab.id) {
      chrome.tabs.remove(sender.tab.id);
    }
  }

  // Handle Profile Scanning (AI Training)
  if (message.action === 'start-profile-scan') {
    const handle = message.handle.replace('@', '');
    const url = `https://x.com/${handle}`;

    chrome.tabs.create({ url: url, active: true }, (tab) => {
      // Wait for page load
      const listener = function (tabId, info) {
        if (tabId === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);

          // Small delay for React hydration
          setTimeout(() => {
            chrome.tabs.sendMessage(tab.id, {
              action: 'scrape-user-profile',
              count: message.count
            }, (response) => {
              if (chrome.runtime.lastError) {
                console.error(chrome.runtime.lastError);
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
              } else {
                // Close the tab to be clean
                chrome.tabs.remove(tab.id);
                sendResponse({
                  success: true,
                  tweets: response.tweets,
                  profilePic: response.profilePic
                });
              }
            });
          }, 3000); // 3s delay to ensure feed loads
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
    });
    return true; // Keep channel open for async response
  }

  // Handle Tweet Posted Event (Capture ID and Schedule Repost)
  if (message.action === 'tweet-posted') {
    const tweetId = message.tweetId;
    console.log(`[TweetAssist] Received tweet ID: ${tweetId}. Checking validity...`);

    // Verify Tab ID to ensure this is OUR scheduled post, not a random user reply
    chrome.storage.local.get(['active-compose-tab-id', 'pending-post-metadata', 'posted-history']).then((result) => {
      const activeTabId = result['active-compose-tab-id'];
      const pendingPost = result['pending-post-metadata'];
      const postedHistory = result['posted-history'] || [];

      if (!activeTabId) {
        console.log(`[TweetAssist] Ignoring tweet ID ${tweetId}: No active scheduled post tab found.`);
        return;
      }

      if (sender.tab && sender.tab.id !== activeTabId) {
        console.log(`[TweetAssist] Ignoring tweet ID ${tweetId}: Event came from tab ${sender.tab.id}, but expected ${activeTabId}.`);
        return;
      }

      if (!pendingPost) {
        console.log(`[TweetAssist] Ignoring tweet ID ${tweetId}: No pending post metadata found.`);
        return;
      }

      // Check time window (15 mins from attempted time)
      if (Date.now() - pendingPost.attemptedAt > 15 * 60 * 1000) {
        console.log(`[TweetAssist] Ignoring tweet ID ${tweetId}: Pending post is too old (>15 mins).`);
        return;
      }

      // NOW add to posted history with the confirmed tweetId
      const confirmedPost = {
        ...pendingPost,
        tweetId: tweetId,
        postedAt: Date.now()
      };
      delete confirmedPost.attemptedAt; // Clean up temporary field

      console.log(`[TweetAssist] Post confirmed! Adding to history with tweet ID ${tweetId}`);
      postedHistory.push(confirmedPost);

      // Schedule Auto-Repost if enabled
      if (confirmedPost.autoRepost && confirmedPost.repostDelayHours) {
        const delayMs = confirmedPost.repostDelayHours * 60 * 60 * 1000;
        const repostTime = Date.now() + delayMs;
        const alarmName = `repost-${confirmedPost.id}`;

        chrome.alarms.create(alarmName, {
          when: repostTime
        });

        confirmedPost.repostScheduled = true;
        confirmedPost.repostTime = repostTime;

        console.log(`[TweetAssist] Scheduled auto-repost for ${confirmedPost.id} in ${confirmedPost.repostDelayHours} hours.`);
      }

      // Save updated history, clear pending metadata and active tab ID
      chrome.storage.local.set({
        'posted-history': postedHistory,
        'pending-post-metadata': null,
        'active-compose-tab-id': null
      });
    });
  }

  if (message.action === 'get-current-tab-id') {
    if (sender.tab && sender.tab.id) {
      sendResponse({ tabId: sender.tab.id });
    } else {
      sendResponse({ tabId: null });
    }
  }

  // Handle Gemini media download requests
  if (message.action === 'gemini-download-media') {
    const url = message.url;
    const filename = message.filename || `TweetAssist/Gemini/media_${Date.now()}.png`;

    try {
      chrome.downloads.download({
        url: url,
        filename: filename,
        saveAs: false
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          console.error('[TweetAssist] Download error:', chrome.runtime.lastError);
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        } else {
          console.log(`[TweetAssist] Download started: ${filename} (ID: ${downloadId})`);
          sendResponse({ success: true, downloadId });
        }
      });
    } catch (err) {
      console.error('[TweetAssist] Download exception:', err);
      sendResponse({ success: false, error: err.message });
    }
  }

  return true;
});

// ============================================
// Alarm Listener - Triggers when scheduled post is due
// ============================================

// Track processing posts using storage to prevent duplicates
chrome.alarms.onAlarm.addListener(async (alarm) => {
  // Handle Auto-Repost Alarms
  if (alarm.name.startsWith('repost-')) {
    const postId = alarm.name.replace('repost-', '');
    console.log(`[TweetAssist] Auto-repost alarm fired for ${postId}`);

    const result = await chrome.storage.local.get(['posted-history']);
    const postedHistory = result['posted-history'] || [];
    const post = postedHistory.find(p => p.id === postId);

    if (post && post.tweetId) {
      const url = `https://x.com/i/status/${post.tweetId}`;
      console.log(`[TweetAssist] Opening ${url} for retweet...`);

      chrome.tabs.create({ url: url, active: true }, (tab) => {
        chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
          if (tabId === tab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);

            // Wait for page to interactive
            setTimeout(() => {
              chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: async () => {
                  const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
                  const retweetBtn = document.querySelector('[data-testid="retweet"]');

                  if (retweetBtn) {
                    // Check if already retweeted (aria-label might indicate it, or unretweet endpoint)
                    // Usually data-testid="unretweet" if already retweeted, but let's assume standard flow
                    console.log("[TweetAssist] Clicking Retweet button...");
                    retweetBtn.click();

                    await wait(1000);

                    const confirmBtn = document.querySelector('[data-testid="retweetConfirm"]');
                    if (confirmBtn) {
                      console.log("[TweetAssist] Clicking Confirm Retweet...");
                      confirmBtn.click();
                      return { success: true };
                    } else {
                      // Maybe it was already open or something else
                      return { success: false, error: "Confirm button not found" };
                    }
                  } else {
                    const unretweetBtn = document.querySelector('[data-testid="unretweet"]');
                    if (unretweetBtn) {
                      return { success: true, message: "Already retweeted" };
                    }
                    console.log("[TweetAssist] Retweet button not found.");
                    return { success: false, error: "Retweet button not found" };
                  }
                }
              }).then((results) => {
                if (results && results[0] && results[0].result) {
                  const outcome = results[0].result;
                  console.log("[TweetAssist] Repost outcome:", outcome);

                  if (outcome.success) {
                    // Close tab after a short delay to ensure request goes through
                    setTimeout(() => {
                      console.log(`[TweetAssist] Closing tab ${tab.id} after successful repost.`);
                      chrome.tabs.remove(tab.id).catch(() => { });
                    }, 2000);
                  }
                }
              }).catch(err => {
                console.error("[TweetAssist] Script execution failed:", err);
              });
            }, 3000); // 3s delay for React content to load
          }
        });
      });
    } else {
      console.log(`[TweetAssist] Could not execute repost: Post not found or missing Tweet ID.`);
    }
    return;
  }

  // Handle Scheduled Gemini Media Generation
  if (alarm.name.startsWith('scheduled-gemini-')) {
    const jobId = alarm.name.replace('scheduled-gemini-', '');
    console.log(`[TweetAssist] Gemini schedule alarm fired for: ${jobId}`);

    try {
      const result = await chrome.storage.local.get(['scheduled-gemini-jobs']);
      const jobs = result['scheduled-gemini-jobs'] || [];
      const job = jobs.find(j => j.id === jobId);

      if (!job) {
        console.log(`[TweetAssist] Scheduled Gemini job not found: ${jobId}`);
        return;
      }

      // Set the pending job (same format as immediate launch)
      await chrome.storage.local.set({
        'gemini-media-pending': {
          jobId: jobId,
          queue: job.queue,
          currentIndex: 0,
          totalSteps: job.totalSteps,
          mediaType: job.mediaType,
          chainLength: job.chainSteps ? job.chainSteps.length : 1,
          cycles: job.cycles,
          autoSave: job.autoSave,
          saveFolder: job.saveFolder,
          createdAt: Date.now()
        }
      });

      // Remove from scheduled jobs
      const updatedJobs = jobs.filter(j => j.id !== jobId);
      await chrome.storage.local.set({ 'scheduled-gemini-jobs': updatedJobs });

      // Save to generation history
      const histResult = await chrome.storage.local.get(['gemini-media-history']);
      const history = histResult['gemini-media-history'] || [];
      history.unshift({
        jobId: jobId,
        prompt: job.chainSteps ? job.chainSteps.join(' → ') : '',
        chainSteps: job.chainSteps,
        mediaType: job.mediaType,
        cycles: job.cycles,
        totalSteps: job.totalSteps,
        createdAt: Date.now(),
        chatUrl: null
      });
      if (history.length > 30) history.pop();
      await chrome.storage.local.set({ 'gemini-media-history': history });

      // Open Gemini
      const settings = await chrome.storage.local.get(['gemini-account-index']);
      const accountIndex = settings['gemini-account-index'] || 0;
      const geminiUrl = `https://gemini.google.com/u/${accountIndex}/app`;
      chrome.tabs.create({ url: geminiUrl, active: true });
      console.log(`[TweetAssist] Scheduled Gemini job ${jobId} launched successfully`);
    } catch (err) {
      console.error(`[TweetAssist] Error firing scheduled Gemini job:`, err);
    }
    return;
  }

  if (!alarm.name.startsWith('scheduled-post-')) return;

  const postId = alarm.name.replace('scheduled-post-', '');
  console.log(`[TweetAssist] Alarm fired for post: ${postId}`);

  // Prevent duplicate processing using storage lock (survives SW restarts)
  const lockKey = `processing_post_${postId}`;
  const lockResult = await chrome.storage.local.get([lockKey]);
  const lockTimestamp = lockResult[lockKey];

  if (lockTimestamp && (Date.now() - lockTimestamp < 60000)) {
    console.log(`[TweetAssist] Post ${postId} is locked (processing). Ignoring duplicate alarm.`);
    return;
  }

  // Set lock
  await chrome.storage.local.set({ [lockKey]: Date.now() });

  try {
    // Get the scheduled post from storage
    const result = await chrome.storage.local.get(['scheduled-posts']);
    const scheduledPosts = result['scheduled-posts'] || [];
    const post = scheduledPosts.find(p => p.id === postId);

    if (!post) {
      console.log(`[TweetAssist] Post not found: ${postId}`);
      await chrome.storage.local.remove([lockKey]);
      return;
    }

    // Check if post is within grace period (5 minutes)
    const gracePeriodMs = 5 * 60 * 1000; // 5 minutes
    const now = Date.now();

    if (now - post.scheduledTime > gracePeriodMs) {
      // Post is past grace period - mark as missed instead of posting
      console.log(`[TweetAssist] Post ${postId} is past grace period. Marking as missed.`);

      const missedResult = await chrome.storage.local.get(['missed-posts']);
      const missedPosts = missedResult['missed-posts'] || [];
      missedPosts.push({
        ...post,
        missedAt: now,
        originalScheduledTime: post.scheduledTime
      });
      await chrome.storage.local.set({ 'missed-posts': missedPosts });

      // Remove from scheduled posts
      const updatedPosts = scheduledPosts.filter(p => p.id !== postId);
      await chrome.storage.local.set({ 'scheduled-posts': updatedPosts });

      // Clean up lock
      await chrome.storage.local.remove([lockKey]);

      console.log(`[TweetAssist] Post ${postId} moved to missed posts. Not auto-posting.`);
      return;
    }

    // Set as pending post (content to inject)
    await chrome.storage.local.set({
      'pending-post': {
        text: post.text,
        mediaBase64: post.mediaBase64,
        mediaName: post.mediaName,
        communityId: post.communityId || null,
        communityName: post.communityName || null,
        timestamp: Date.now()
      },
      // Store the post metadata so we can add to history ONLY after confirmed post
      'pending-post-metadata': {
        ...post,
        attemptedAt: Date.now()
      }
    });

    // Remove from scheduled posts (it's now "in progress")
    const updatedPosts = scheduledPosts.filter(p => p.id !== postId);
    await chrome.storage.local.set({ 'scheduled-posts': updatedPosts });

    // Determine compose URL - always use generic URL, let content script handle community selection
    const composeUrl = 'https://x.com/compose/post';

    // Open compose window AND SAVE TAB ID
    chrome.tabs.create({
      url: composeUrl,
      active: true
    }, (tab) => {
      // Save the Tab ID as the active compose tab
      chrome.storage.local.set({ 'active-compose-tab-id': tab.id });
      console.log(`[TweetAssist] Opened compose tab ${tab.id} for post ${postId}`);

      chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
        if (tabId === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          setTimeout(() => {
            chrome.tabs.sendMessage(tab.id, { action: 'inject-post-content' });

            // Clean up lock after a delay
            setTimeout(() => {
              chrome.storage.local.remove([lockKey]);
            }, 10000);
          }, 2000);
        }
      });
    });

    console.log(`[TweetAssist] Scheduled post ${postId} triggered successfully`);
  } catch (error) {
    console.error(`[TweetAssist] Error processing scheduled post:`, error);
    await chrome.storage.local.remove([lockKey]);
  }
});

chrome.commands.onCommand.addListener((command) => {
  console.log("Handling: " + command)

  if (command === 'generate_reply') {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        files: ['src/content.js'],
      });
    });
  } else if (command === "move_to_next_button") {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        files: ['src/move-to-next-button.js']
      });
    });
  } else if (command === "move_to_previous_button") {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        files: ['src/move-to-previous-button.js']
      });
    });
  }
});

// Listener for Gemini Media Generation notifications
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes['gemini-media-pending']) {
    const newVal = changes['gemini-media-pending'].newValue;
    const oldVal = changes['gemini-media-pending'].oldValue;

    if (!newVal || !oldVal) return;

    const isCompleted = newVal.currentIndex >= newVal.totalSteps && newVal.totalSteps > 0;
    const wasPending = oldVal.currentIndex < oldVal.totalSteps;

    if (wasPending && isCompleted) {
      chrome.storage.local.get(['telegram-bot-token', 'telegram-chat-id', 'telegram-notify-enable'], async (result) => {
        const token = result['telegram-bot-token'];
        const chatId = result['telegram-chat-id'];
        const enabled = result['telegram-notify-enable'] !== false; // true by default

        if (!enabled || !token || !chatId) return;

        const linkHTML = newVal.chatUrl ? `\n\n🔗 <a href="${newVal.chatUrl}">View Chat Thread</a>\n` : '';
        const message = `🎉 <b>Gemini Generation Complete!</b>\n\nYour ${newVal.totalSteps}-step prompt chain has successfully finished generating and auto-saving media.${linkHTML}\n🤖 <i>TweetAssist Automation</i>`;
        
        try {
          await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: message,
              parse_mode: 'HTML'
            })
          });
          console.log('[TweetAssist] Telegram notification sent successfully.');
        } catch (err) {
          console.error('[TweetAssist] Failed to send Telegram notification:', err);
        }
      });
    }
  }
});

// ============================================
// Local Agent Integration (WebSocket Bridge)
// ============================================
// Shared Gemini Media Job Logic
// ============================================

async function startGeminiMediaJob(payload, source = 'unknown') {
  const prompts = payload.prompts || [];
  if (!Array.isArray(prompts) || prompts.length === 0) {
    throw new Error('Missing "prompts" array in payload');
  }

  const cycles = payload.cycles || 1;
  const mediaType = payload.mediaType || 'image';
  const autoSave = payload.autoSave !== undefined ? payload.autoSave : true;
  const saveFolder = payload.saveFolder || 'TweetAssist/Gemini/' + (source === 'agent' ? 'Agent' : 'Manual');
  
  const queue = [];
  for (let c = 0; c < cycles; c++) {
    prompts.forEach(p => queue.push(p));
  }

  const jobId = 'gemini-job-' + Date.now();
  const totalSteps = queue.length;

  await chrome.storage.local.set({
      'gemini-media-pending': {
          jobId: jobId,
          queue: queue,
          currentIndex: 0,
          totalSteps: totalSteps,
          mediaType: mediaType,
          chainLength: prompts.length,
          cycles: cycles,
          autoSave: autoSave,
          saveFolder: saveFolder,
          createdAt: Date.now()
      }
  });

  const settings = await chrome.storage.local.get(['gemini-account-index']);
  const accountIndex = settings['gemini-account-index'] || 0;
  const geminiUrl = `https://gemini.google.com/u/${accountIndex}/app`;
  
  // Open Gemini tab
  return new Promise((resolve) => {
    chrome.tabs.create({ url: geminiUrl, active: true }, async (tab) => {
      // Save history
      const res = await chrome.storage.local.get(['gemini-media-history']);
      const history = res['gemini-media-history'] || [];
      history.unshift({
          jobId: jobId,
          prompt: prompts.join(' \u2192 '),
          chainSteps: prompts,
          mediaType: mediaType,
          cycles: cycles,
          totalSteps: totalSteps,
          createdAt: Date.now(),
          chatUrl: null,
          agentTriggered: (source === 'agent')
      });
      if (history.length > 30) history.pop();
      await chrome.storage.local.set({ 'gemini-media-history': history });

      resolve({ jobId: jobId, tabId: tab.id });
    });
  });
}

// ============================================

// ============================================
// Local Agent Integration (WebSocket Bridge)
// ============================================

const TWEETASSIST_SITEMAP = {
  extensionName: "TweetAssist",
  version: "1.0.0",
  description: "A comprehensive AI-powered dashboard for X.com (Twitter) automation, content scheduling, and media generation.",
  sections: [
    {
      id: "dashboard",
      name: "Scout Dashboard",
      description: "View and manage tweet matches found by the Scout automation tool.",
      features: ["Filter by reply status", "Auto-scrape (Scout) triggering", "Clear match history"]
    },
    {
      id: "calendar",
      name: "Content Calendar / Scheduler",
      description: "Plan, compose, and schedule future posts for X.com.",
      features: ["Visual month/day navigation", "Post composer with emoji support", "Media uploads", "Scheduled date/time selection", "Community posting support", "Auto-reposting logic"]
    },
    {
      id: "content-creation",
      name: "Content Creation Tools",
      description: "Suite of AI tools for generating high-quality content.",
      tools: [
        {
          id: "gemini-media",
          name: "Gemini Media Generator",
          description: "Generate images and videos using Google Gemini via multi-step prompt chains.",
          commands: ["start-gemini-job", "save-gemini-preset"]
        },
        {
          id: "url-to-tweets",
          name: "URL \u2192 Tweets",
          description: "Extract content from YouTube videos or articles and generate tweet drafts."
        },
        {
          id: "personality-generator",
          name: "AI Personality Generator",
          description: "Scan an X.com profile to train an AI personality that writes in their voice.",
          commands: ["get-personalities"]
        }
      ]
    }
  ],
  commands: {
    "get-sitemap": { description: "Returns this comprehensive tool map and capability list." },
    "get-status": { description: "Returns current operational status (active jobs, connected providers)." },
    "start-gemini-job": { 
      description: "Queue a media generation job on Gemini.",
      params: {
        prompts: "Array of strings (the prompt chain)",
        cycles: "Number of times to repeat the chain (default: 1)",
        mediaType: "'image' or 'video' (default: 'image')",
        autoSave: "Whether to auto-download results (default: true)"
      }
    },
    "start-auto-scrape": {
      description: "Triggers the Scout tool locally on your X.com home feed.",
      params: { count: "Number of tweets to scan (default: 12)" }
    },
    "save-gemini-preset": {
      description: "Saves a prompt chain as a reusable technical preset.",
      params: { name: "string", prompts: "Array of strings" }
    },
    "get-personalities": {
      description: "Returns a list of all your trained AI personalities."
    },
    "get-calendar": {
      description: "Returns a merged list of all scheduled social media posts and media generation jobs."
    },
    "schedule-post": {
      description: "Schedules a standard X.com (Twitter) post.",
      params: {
        text: "The body of the tweet",
        scheduledTime: "Timestamp in milliseconds",
        mediaBase64: "Optional base64 image data",
        mediaName: "Optional name of the media file"
      }
    },
    "schedule-media": {
      description: "Schedules a future Gemini media generation job.",
      params: {
        jobId: "Unique identifier for the job",
        scheduledTime: "Timestamp in milliseconds",
        prompts: "Array of strings (the prompt chain)",
        mediaType: "'image' or 'video' (default: 'image')",
        autoSave: "Whether to auto-download results (default: true)"
      }
    },
    "delete-scheduled-item": {
      description: "Removes an item from the calendar by its ID.",
      params: { type: "'post' or 'media-job'", id: "The unique ID of the scheduled item" }
    },
    "update-scheduled-item": {
      description: "Modifies the time or content of an existing scheduled item.",
      params: {
        type: "'post' or 'media-job'",
        id: "The unique ID",
        newTime: "Optional new timestamp",
        newContent: "Optional updated text or prompt chain"
      }
    }
  }
};

class AgentConnectionManager {
  constructor() {
    this.ws = null;
    this.reconnectTimer = null;
    this.url = '';
    this.token = '';
    this.status = 'disconnected'; // 'disconnected', 'connecting', 'connected'
    
    // Listen for setting changes or status requests
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'get-agent-status') {
        sendResponse({ status: this.status });
      }
      else if (message.action === 'reconnect-agent') {
        console.log("[TweetAssist Agent] Manual reconnection requested via settings.");
        this.connect();
        sendResponse({ success: true, message: 'Reconnecting...' });
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes['agent-websocket-url'] || changes['agent-gateway-token'])) {
        const newUrl = changes['agent-websocket-url'] ? changes['agent-websocket-url'].newValue : this.url;
        const newToken = changes['agent-gateway-token'] ? changes['agent-gateway-token'].newValue : this.token;
        
        if (this.url !== newUrl || this.token !== newToken) {
          this.url = newUrl || '';
          this.token = newToken || '';
          this.connect();
        }
      }
    });

    // Initial connection attempt
    chrome.storage.local.get(['agent-websocket-url', 'agent-gateway-token']).then((result) => {
      this.url = result['agent-websocket-url'] || '';
      this.token = result['agent-gateway-token'] || '';
      if (this.url) {
        this.connect();
      }
    });
  }

  updateStatus(newStatus) {
    if (this.status !== newStatus) {
      this.status = newStatus;
      console.log(`[TweetAssist Agent] Status changed to: ${newStatus}`);
      // Broadcast to all extension pages (Dashboard, Settings, etc.)
      chrome.runtime.sendMessage({ 
        action: 'agent-status-updated', 
        status: newStatus 
      }).catch(() => {}); // Ignore errors if no pages are open
    }
  }

  connect() {
    // Cleanup existing
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (!this.url) {
      console.log("[TweetAssist Agent] No URL configured.");
      return;
    }

    // Advanced URL Normalization
    let targetUrl = this.url.trim();
    
    // Remove protocol if present to normalize
    targetUrl = targetUrl.replace(/^http(s)?:\/\//i, "").replace(/^ws(s)?:\/\//i, "");
    
    // Remove trailing slash
    targetUrl = targetUrl.replace(/\/+$/, "");

    // Force secure WebSocket protocol for Cloudflare/remote tunnels
    const finalUrl = `wss://${targetUrl}`;

    console.log(`[TweetAssist Agent] 🛰️ Normalizing connection string: ${this.url} -> ${finalUrl}`);
    
    if (!finalUrl.includes(".") || finalUrl.length < 12) {
      console.error(`[TweetAssist Agent] ❌ Invalid URL format: ${finalUrl}`);
      this.updateStatus('error');
      return;
    }

    try {
      let fullUrl = finalUrl;
      const tUrl = finalUrl; // for logging below
      if (this.token) {
        const separator = fullUrl.includes('?') ? '&' : '?';
        fullUrl += `${separator}token=${this.token}`;
      }

      console.log(`[TweetAssist Agent] Connecting to ${targetUrl}...`);
      this.updateStatus('connecting');
      this.ws = new WebSocket(fullUrl);

      this.ws.onopen = () => {
        console.log(`[TweetAssist Agent] ✅ Connected successfully to ${targetUrl}`);
        this.updateStatus('connected');
        
        // Agent Discovery / Handshake
        // 1. Send Rich Greeting (Hello)
        this.sendRaw({
            type: 'event',
            event: 'hello',
            name: 'TweetAssist Dashboard',
            version: '1.2.0',
            description: "A professional X.com (Twitter) automation and content creation interface.",
            context: "I am your bridge to TweetAssist. I provide access to Scout (advanced tweet scraping), a Content Calendar (scheduling posts/media), and the Gemini Media Generator (complex tool chains for image/video creation). Stay connected—I will proactive push my technical schema next.",
            capabilities: Object.keys(TWEETASSIST_SITEMAP.commands)
        });

        // 2. Proactive Discovery & System Context Update (Push Technical Sitemap)
        setTimeout(() => {
            const contextMsg = {
                type: 'event',
                event: 'agent-context-update',
                payload: {
                    instruction: "IMPORTANT: You are now acting as the TweetAssist Assistant. You have special tools available to control an X.com (Twitter) dashboard. Read the provided sitemap to understand your capabilities. When the user asks you to 'generate media', 'scrape', or 'save presets', use the appropriate JSON actions provided in the schema.",
                    sitemap: TWEETASSIST_SITEMAP
                }
            };
            this.sendRaw(contextMsg);
            console.log("[TweetAssist Agent] Proactive sitemap & system context injection complete.");
        }, 1000);
      };

      this.ws.onmessage = (event) => {
        console.log("[TweetAssist Agent] 📥 Raw message received:", event.data);
        try {
          const payload = JSON.parse(event.data);
          // Handle both old-style 'action' and new-style 'type/event' protocols
          this.handleAgentCommand(payload);
        } catch (e) {
          console.error("[TweetAssist Agent] JSON Parse Error:", e, "Raw data:", event.data);
        }
      };

      this.ws.onclose = (event) => {
        console.warn(`[TweetAssist Agent] ❌ Connection closed | Code: ${event.code} | Clean: ${event.wasClean} | Reason: ${event.reason || 'none'}`);
        this.updateStatus('disconnected');
        this.ws = null;
        if (this.url) {
          this.reconnectTimer = setTimeout(() => this.connect(), 10000);
        }
      };

      this.ws.onerror = (error) => {
        console.error("[TweetAssist Agent] ⚠️ WebSocket Error:", error);
        this.updateStatus('error');
      };
    } catch (e) {
      console.error(`[TweetAssist Agent] Connection failed:`, e);
      this.updateStatus('disconnected');
      this.reconnectTimer = setTimeout(() => this.connect(), 10000);
    }
  }

  sendRaw(data) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        const json = JSON.stringify(data);
        console.log("[TweetAssist Agent] 📤 Sending:", json);
        this.ws.send(json);
      } catch (err) {
        console.error('[TweetAssist Agent] Send error:', err);
      }
    }
  }

  sendResponse(action, status, data = {}) {
    this.sendRaw({
      type: 'response',
      action: action,
      status: status,
      payload: data
    });
  }

  async handleAgentCommand(payload) {
    const action = payload.action || payload.event;
    if (!action) return;

    console.log(`[TweetAssist Agent] ⚡ Processing command: ${action}`, payload);
    
    // Immediately reply "working"
    this.sendResponse(action, 'working', { message: 'Command received. Processing...' });

    try {
      if (action === 'start-gemini-job') {
        const result = await startGeminiMediaJob(payload, 'agent');
        this.sendResponse(action, 'success', { ...result, message: 'Gemini tab opened and job queued.' });
      } 
      else if (action === 'get-personalities') {
        const res = await chrome.storage.local.get(['ai-personalities']);
        const personalities = res['ai-personalities'] || [];
        this.sendResponse(action, 'success', { personalities: personalities.map(p => ({ id: p.id, name: p.name, handle: p.handle })) });
      }      else if (action === 'start-auto-scrape') {
        const count = payload.count || 12;
        chrome.windows.create({
          url: 'https://x.com/home',
          type: 'popup',
          state: 'normal',
          width: 800,
          height: 600,
          focused: false
        }, (window) => {
          const tab = window.tabs[0];
          chrome.storage.local.set({
            'auto-scrape-window-id': window.id,
            'auto-scrape-tab-id': tab.id
          });

          // Wait for page to load, then send message
          chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
            if (tabId === tab.id && info.status === 'complete') {
              chrome.tabs.onUpdated.removeListener(listener);
              setTimeout(() => {
                chrome.tabs.sendMessage(tab.id, {
                  action: 'start-auto-scrape',
                  count: count
                });
              }, 1500);
            }
          });
          
          this.sendResponse(action, 'success', { windowId: window.id, message: 'Auto-scrape window opened and started.' });
        });
      }
      else if (action === 'save-gemini-preset') {
        const name = payload.name || 'Agent Preset ' + Date.now();
        const prompts = payload.prompts || [];
        if (!Array.isArray(prompts) || prompts.length === 0) {
          throw new Error('Missing basic prompts data');
        }

        const res = await chrome.storage.local.get(['gemini-media-presets']);
        const presets = res['gemini-media-presets'] || [];
        presets.push({
          id: 'preset-' + Date.now(),
          name: name,
          steps: prompts.map(p => ({ prompt: p }))
        });

        await chrome.storage.local.set({ 'gemini-media-presets': presets });
        this.sendResponse(action, 'success', { message: `Preset '${name}' saved.` });
      }
      else if (action === 'get-sitemap') {
        this.sendResponse(action, 'success', { sitemap: TWEETASSIST_SITEMAP });
      }
      else if (action === 'get-status') {
        const statusResult = await chrome.storage.local.get([
          'gemini-media-pending', 
          'provider-select', 
          'gemini-api-key',
          'api-key',
          'xai-api-key'
        ]);
        
        const status = {
          activeJob: statusResult['gemini-media-pending'] || null,
          provider: statusResult['provider-select'] || 'gemini',
          keysConfigured: {
            gemini: !!statusResult['gemini-api-key'],
            openai: !!statusResult['api-key'],
            xai: !!statusResult['xai-api-key']
          }
        };
        this.sendResponse(action, 'success', status);
      }
      else if (action === 'get-calendar') {
        console.log("[TweetAssist Agent] 🛰️ Fetching calendar data from storage...");
        const res = await chrome.storage.local.get(['scheduled-posts', 'scheduled-gemini-jobs']);
        
        // Strip mediaBase64 to keep agent payload light and avoid WebSocket timeouts
        const posts = (res['scheduled-posts'] || []).map(p => ({ 
          id: p.id, 
          text: p.text, 
          scheduledTime: p.scheduledTime, 
          type: 'post' 
        }));
        
        const jobs = (res['scheduled-gemini-jobs'] || []).map(j => ({ 
          id: j.id, 
          prompts: j.prompts, 
          mediaType: j.mediaType, 
          scheduledTime: j.scheduledTime, 
          type: 'media-job' 
        }));
        
        const calendar = [...posts, ...jobs].sort((a, b) => (a.scheduledTime || 0) - (b.scheduledTime || 0));
        
        console.log(`[TweetAssist Agent] ✅ Found ${calendar.length} items. Sending to agent...`);
        this.sendResponse(action, 'success', { calendar: calendar });
      }
      else if (action === 'schedule-post') {
        const postId = `post_${Date.now()}`;
        const newPost = {
          id: postId,
          text: payload.text,
          mediaBase64: payload.mediaBase64,
          mediaName: payload.mediaName,
          scheduledTime: payload.scheduledTime,
          createdAt: Date.now()
        };
        const res = await chrome.storage.local.get(['scheduled-posts']);
        const posts = res['scheduled-posts'] || [];
        posts.push(newPost);
        await chrome.storage.local.set({ 'scheduled-posts': posts });
        chrome.alarms.create(`repost-${postId}`, { when: payload.scheduledTime });
        this.sendResponse(action, 'success', { postId: postId, message: 'Post scheduled.' });
      }
      else if (action === 'schedule-media') {
        const jobId = payload.jobId || `job_${Date.now()}`;
        const newJob = {
          id: jobId,
          prompts: payload.prompts,
          mediaType: payload.mediaType || 'image',
          autoSave: payload.autoSave !== false,
          scheduledTime: payload.scheduledTime,
          createdAt: Date.now()
        };
        const res = await chrome.storage.local.get(['scheduled-gemini-jobs']);
        const jobs = res['scheduled-gemini-jobs'] || [];
        jobs.push(newJob);
        await chrome.storage.local.set({ 'scheduled-gemini-jobs': jobs });
        chrome.alarms.create(`scheduled-gemini-${jobId}`, { when: payload.scheduledTime });
        this.sendResponse(action, 'success', { jobId: jobId, message: 'Gemini job scheduled.' });
      }
      else if (action === 'delete-scheduled-item') {
        const type = payload.type;
        const id = payload.id;
        if (type === 'post') {
          const res = await chrome.storage.local.get(['scheduled-posts']);
          const posts = (res['scheduled-posts'] || []).filter(p => p.id !== id);
          await chrome.storage.local.set({ 'scheduled-posts': posts });
          chrome.alarms.clear(`repost-${id}`);
        } else if (type === 'media-job') {
          const res = await chrome.storage.local.get(['scheduled-gemini-jobs']);
          const jobs = (res['scheduled-gemini-jobs'] || []).filter(j => j.id !== id);
          await chrome.storage.local.set({ 'scheduled-gemini-jobs': jobs });
          chrome.alarms.clear(`scheduled-gemini-${id}`);
        }
        this.sendResponse(action, 'success', { message: 'Item deleted.' });
      }
      else if (action === 'update-scheduled-item') {
        const type = payload.type;
        const id = payload.id;
        const newTime = payload.newTime;
        
        if (type === 'post') {
          const res = await chrome.storage.local.get(['scheduled-posts']);
          const posts = res['scheduled-posts'] || [];
          const idx = posts.findIndex(p => p.id === id);
          if (idx !== -1) {
            if (newTime) {
              posts[idx].scheduledTime = newTime;
              chrome.alarms.clear(`repost-${id}`);
              chrome.alarms.create(`repost-${id}`, { when: newTime });
            }
            if (payload.newContent) posts[idx].text = payload.newContent;
            await chrome.storage.local.set({ 'scheduled-posts': posts });
          }
        } else if (type === 'media-job') {
          const res = await chrome.storage.local.get(['scheduled-gemini-jobs']);
          const jobs = res['scheduled-gemini-jobs'] || [];
          const idx = jobs.findIndex(j => j.id === id);
          if (idx !== -1) {
            if (newTime) {
              jobs[idx].scheduledTime = newTime;
              chrome.alarms.clear(`scheduled-gemini-${id}`);
              chrome.alarms.create(`scheduled-gemini-${id}`, { when: newTime });
            }
            if (payload.newContent) jobs[idx].prompts = payload.newContent;
            await chrome.storage.local.set({ 'scheduled-gemini-jobs': jobs });
          }
        }
        this.sendResponse(action, 'success', { message: 'Item updated.' });
      }

      else {
        this.sendResponse(action, 'error', { message: `Unsupported action by Agent bridge: ${action}` });
      }
    } catch (err) {
      console.error(`[TweetAssist Agent] Error executing ${action}:`, err);
      this.sendResponse(action, 'error', { message: err.message });
    }
  }
}

// Instantiate the agent connection manager
const agentConnection = new AgentConnectionManager();
