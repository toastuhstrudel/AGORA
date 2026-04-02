// Queue to manage button injection and avoid race conditions
const processedTweets = new WeakSet();

// Function to extract tweet information
function extractTweetInfo(tweetElement) {
  const userElement = tweetElement.querySelector('[data-testid="User-Name"]');
  const textElement = tweetElement.querySelector('[data-testid="tweetText"]');

  if (!userElement) return null;

  // Get username (handle)
  const links = userElement.querySelectorAll('a');
  let handle = '';
  links.forEach(link => {
    const href = link.getAttribute('href');
    if (href && href.startsWith('/') && !href.includes('/status/')) {
      handle = href.substring(1); // Remove leading /
    }
  });

  if (!handle) {
    // Fallback looking for @ text
    const spans = userElement.querySelectorAll('span');
    for (let span of spans) {
      if (span.innerText.startsWith('@')) {
        handle = span.innerText.substring(1);
        break;
      }
    }
  }


  // Get Tweet ID
  let tweetId = '';
  // Search entire tweet element for status link, not just user block
  const statusLinks = tweetElement.querySelectorAll('a[href*="/status/"]');
  for (const link of statusLinks) {
    const href = link.getAttribute('href');
    const match = href?.match(/\/status\/(\d+)/);
    if (match) {
      tweetId = match[1];
      break;
    }
  }


  // Extract Media Info (Images/GIFs)
  // Extract Media Info (Images/GIFs)
  // Try multiple selectors
  let mediaElements = tweetElement.querySelectorAll('[data-testid="tweetPhoto"] img');
  if (mediaElements.length === 0) {
    // Fallback: finding any image that looks like a tweet content image
    mediaElements = tweetElement.querySelectorAll('img[src*="pbs.twimg.com/media"]');
  }

  const mediaContext = [];
  const imageUrls = [];

  console.log(`[TweetAssist] Scanning tweet ${tweetId} for images. Found candidates: ${mediaElements.length}`);

  mediaElements.forEach(img => {
    // Filter out small icons/avatars (usually 48x48 or smaller) if using broad selector
    // Natural dimensions check is safer if loaded, but width/height attributes might be missing.
    // We'll trust the selector mostly but skip anything clearly tiny if we have dimensions.
    if (img.alt) mediaContext.push(`[Image: ${img.alt}]`);
    if (img.src) imageUrls.push(img.src);
  });

  if (imageUrls.length > 0) {
    console.log(`[TweetAssist] Successfully extracted ${imageUrls.length} valid images.`);
  } else {
    console.log(`[TweetAssist] No images extracted.`);
  }

  // Extract Video Info
  const videoElement = tweetElement.querySelector('[data-testid="videoPlayer"]');
  if (videoElement) {
    // Try to find a meaningful label for the video
    const label = videoElement.getAttribute('aria-label') ||
      (videoElement.querySelector('[aria-label]') ? videoElement.querySelector('[aria-label]').getAttribute('aria-label') : "Video content");
    mediaContext.push(`[Video: ${label}]`);
  }

  // Require either text OR media to proceed
  if (!textElement && mediaContext.length === 0 && imageUrls.length === 0) return null;

  return {
    handle: handle,
    text: textElement ? textElement.innerText : '',
    id: tweetId,
    element: tweetElement,
    mediaContext: mediaContext.join(' '),
    imageUrls: imageUrls
  };
}

// Helper function to increment daily reply stats
function incrementDailyStats() {
  chrome.storage.local.get(['daily-stats', 'stats-reset-hour']).then((res) => {
    const resetHour = res['stats-reset-hour'] || 0;

    const now = new Date();
    if (now.getHours() < resetHour) {
      now.setDate(now.getDate() - 1);
    }
    const logicDateKey = `${now.toDateString()}_${resetHour}`;

    let stats = res['daily-stats'] || { date: logicDateKey, count: 0 };

    if (stats.date !== logicDateKey) {
      stats = { date: logicDateKey, count: 1 };
    } else {
      stats.count = (stats.count || 0) + 1;
    }

    chrome.storage.local.set({ 'daily-stats': stats });
    console.log("[TweetAssist] Stats incremented. New count:", stats.count);
  });
}

async function urlToBase64(url) {
  try {
    const response = await fetch(url);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        // Remove "data:image/jpeg;base64," prefix for API usage usually, 
        // but keep full string for flexibility or strip later
        const base64String = reader.result;
        resolve(base64String);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.error("Failed to convert image to base64", err);
    return null;
  }
}


async function handleGenerateClick(tweetInfo, resultContainer) {
  // Create a visually appealing loading state matching Scout widget style
  resultContainer.innerHTML = `
    <div class="tweet-assist-loading">
      <div class="tweet-assist-loading-spinner"></div>
      <div class="tweet-assist-loading-text">
        <span class="tweet-assist-loading-sparkle">✨</span>
        <span>Generating reply</span>
        <span class="tweet-assist-loading-dots"></span>
      </div>
    </div>
  `;

  // Inject loading styles if not already present
  if (!document.getElementById('tweet-assist-loading-styles')) {
    const style = document.createElement('style');
    style.id = 'tweet-assist-loading-styles';
    style.textContent = `
      .tweet-assist-loading {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 16px;
        background: linear-gradient(135deg, rgba(0, 186, 124, 0.1), rgba(29, 155, 240, 0.1));
        border: 1px solid rgba(29, 155, 240, 0.3);
        border-radius: 12px;
        backdrop-filter: blur(10px);
        animation: tweet-assist-pulse 2s ease-in-out infinite;
      }
      
      @keyframes tweet-assist-pulse {
        0%, 100% { 
          box-shadow: 0 0 0 0 rgba(29, 155, 240, 0.2);
          border-color: rgba(29, 155, 240, 0.3);
        }
        50% { 
          box-shadow: 0 0 20px 0 rgba(29, 155, 240, 0.15);
          border-color: rgba(0, 186, 124, 0.5);
        }
      }
      
      .tweet-assist-loading-spinner {
        width: 24px;
        height: 24px;
        border: 3px solid rgba(29, 155, 240, 0.2);
        border-top: 3px solid #1d9bf0;
        border-right: 3px solid #00ba7c;
        border-radius: 50%;
        animation: tweet-assist-spin 1s linear infinite;
      }
      
      @keyframes tweet-assist-spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      
      .tweet-assist-loading-text {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 14px;
        font-weight: 500;
        color: inherit;
        opacity: 0.9;
      }
      
      .tweet-assist-loading-sparkle {
        animation: tweet-assist-sparkle 1.5s ease-in-out infinite;
      }
      
      @keyframes tweet-assist-sparkle {
        0%, 100% { 
          transform: scale(1) rotate(0deg);
          opacity: 1;
        }
        50% { 
          transform: scale(1.2) rotate(15deg);
          opacity: 0.7;
        }
      }
      
      .tweet-assist-loading-dots::after {
        content: '';
        animation: tweet-assist-dots 1.5s infinite;
      }
      
      @keyframes tweet-assist-dots {
        0% { content: ''; }
        25% { content: '.'; }
        50% { content: '..'; }
        75% { content: '...'; }
        100% { content: ''; }
      }
    `;
    document.head.appendChild(style);
  }

  try {
    const apiKey = await chrome.storage.local.get(['open-ai-key']);
    const geminiApiKey = await chrome.storage.local.get(['gemini-api-key']);
    const xaiApiKey = await chrome.storage.local.get(['xai-api-key']);
    const gptQuery = await chrome.storage.local.get(['gpt-query']);
    const aiProvider = await chrome.storage.local.get(['ai-provider']);

    // Get current user handle to avoid self-reply logic if needed, 
    // but for now we trust the button click context.
    const user = document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
    const userHandle = user ? '@' + user.href.split('/').pop() : 'unknown';

    const provider = aiProvider['ai-provider'] || 'gemini';

    // Get the correct model based on provider
    let selectedModel;
    if (provider === 'openai') {
      const model = await chrome.storage.local.get(['openai-model']);
      selectedModel = model['openai-model'] || 'gpt-3.5-turbo';
    } else if (provider === 'xai') {
      const model = await chrome.storage.local.get(['xai-model']);
      selectedModel = model['xai-model'] || 'grok-4-1-fast-non-reasoning';
    } else {
      const model = await chrome.storage.local.get(['gemini-model']);
      selectedModel = model['gemini-model'] || 'gemini-2.5-flash';
    }

    console.log(`Generating reply for ${tweetInfo.id} using ${provider}/${selectedModel}`);

    let replyContent = "";

    // Prepare image data if any
    let imageParts = [];
    if (tweetInfo.imageUrls && tweetInfo.imageUrls.length > 0) {
      // Only process images if the model likely supports vision (heuristic)
      // Gemini 1.5 Flash supports it. GPT-4 supports it.
      // We'll try to process them.
      for (const url of tweetInfo.imageUrls) {
        console.log(`[TweetAssist] Downloading and converting image: ${url}`);
        const b64 = await urlToBase64(url);
        if (b64) {
          console.log(`[TweetAssist] Image converted (Length: ${b64.length})`);
          imageParts.push(b64);
        }
      }
    }

    if (imageParts.length > 0) {
      console.log(`[TweetAssist] Attaching ${imageParts.length} images to ${provider} request.`);
    }

    if (provider === 'openai') {
      let userMessageContent;

      if (imageParts.length > 0) {
        // Multimodal format
        userMessageContent = [
          { type: "text", text: `${tweetInfo.handle} wrote: "${tweetInfo.text}"` }
        ];
        imageParts.forEach(b64 => {
          userMessageContent.push({
            type: "image_url",
            image_url: {
              "url": b64
            }
          });
        });
      } else {
        // Text only format
        userMessageContent = `${tweetInfo.handle} wrote: "${tweetInfo.text}"${tweetInfo.mediaContext ? `\n\nMedia/Image Context: ${tweetInfo.mediaContext}` : ''}`;
      }

      const body = {
        "messages": [
          { role: "system", 'content': gptQuery['gpt-query'] || "You are a ghostwriter and reply to the user's tweets by talking directly to the person, you must keep it short, exclude hashtags." },
          { role: "user", 'content': userMessageContent }
        ],
        model: selectedModel,
        temperature: 1
      };

      // Newer "o1", "o3" or "o4" models use max_completion_tokens
      // Standard models use max_tokens
      if (selectedModel.startsWith('o')) {
        body.max_completion_tokens = 4096;
      } else {
        body.max_tokens = 4096;
      }

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + apiKey['open-ai-key']
        },
        body: JSON.stringify(body)
      });

      if (!response.ok) throw new Error((await response.json()).error.message);
      const data = await response.json();
      replyContent = data.choices[0].message.content;

    } else if (provider === 'xai') {
      // xAI (Grok) - OpenAI-compatible API
      const xaiKey = xaiApiKey['xai-api-key'];
      if (!xaiKey) throw new Error("xAI API Key missing");

      let userMessageContent;

      // Check if using vision model for image support
      const isVisionModel = selectedModel.includes('vision');

      if (imageParts.length > 0 && isVisionModel) {
        // Multimodal format for Grok Vision
        userMessageContent = [
          { type: "text", text: `${tweetInfo.handle} wrote: "${tweetInfo.text}"` }
        ];
        imageParts.forEach(b64 => {
          userMessageContent.push({
            type: "image_url",
            image_url: {
              "url": b64
            }
          });
        });
      } else {
        // Text only format
        userMessageContent = `${tweetInfo.handle} wrote: "${tweetInfo.text}"${tweetInfo.mediaContext ? `\n\nMedia/Image Context: ${tweetInfo.mediaContext}` : ''}`;
      }

      const body = {
        "messages": [
          { role: "system", content: gptQuery['gpt-query'] || "You are a ghostwriter and reply to the user's tweets by talking directly to the person, you must keep it short, exclude hashtags." },
          { role: "user", content: userMessageContent }
        ],
        model: selectedModel,
        temperature: 1,
        max_tokens: 4096
      };

      const response = await fetch('https://api.x.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + xaiKey
        },
        body: JSON.stringify(body)
      });

      if (!response.ok) throw new Error((await response.json()).error?.message || "xAI API Error");
      const data = await response.json();
      replyContent = data.choices[0].message.content;

    } else {
      // Gemini
      const geminiKey = geminiApiKey['gemini-api-key'];
      if (!geminiKey) throw new Error("Gemini API Key missing");

      const promptText = `${gptQuery['gpt-query'] || "You are a ghostwriter and reply to the user's tweets by talking directly to the person, you must keep it short, exclude hashtags."}
                     
                     User @${tweetInfo.handle} wrote: "${tweetInfo.text}"
                     ${tweetInfo.mediaContext ? `\nMedia/Image Context: ${tweetInfo.mediaContext}` : ''}
                     
                     Reply:`;

      const parts = [{ text: promptText }];

      // Add images for Gemini
      // Gemini expects base64 data without the prefix "data:image/jpeg;base64,"
      imageParts.forEach(b64 => {
        const pureBase64 = b64.split(',')[1];
        // Assuming JPEG/PNG, Gemini manages mime detection usually but we should specify if possible.
        // Twitter images are usually jpg or png.
        let mimeType = "image/jpeg";
        if (b64.startsWith("data:image/png")) mimeType = "image/png";

        parts.push({
          inline_data: {
            mime_type: mimeType,
            data: pureBase64
          }
        });
      });

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${selectedModel}:generateContent?key=${geminiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: parts }]
        })
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error?.message || "Gemini API Error");
      }

      const data = await response.json();
      replyContent = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!replyContent) throw new Error("No response from Gemini");
    }

    // Display Result
    resultContainer.innerHTML = '';

    // Editable Textarea
    const textarea = document.createElement('textarea');
    textarea.value = replyContent;
    textarea.className = 'tweet-assist-edit-area';
    // Style to match Twitter/X input
    textarea.style.cssText = 'display: block; width: 100%; border: 1px solid #333; border-radius: 12px; padding: 10px; font-family: inherit; font-size: 15px; line-height: 20px; background: transparent; color: inherit; resize: vertical; margin-bottom: 8px; min-height: 80px; box-sizing: border-box;';

    // Stop bubbling for the text area
    ['click', 'mousedown', 'mouseup'].forEach(evt => {
      textarea.addEventListener(evt, (e) => e.stopPropagation());
    });

    // Copy to Clipboard Button
    const copyBtn = document.createElement('button');
    copyBtn.textContent = '📋 Copy';
    copyBtn.style.cssText = 'background-color: #333; color: white; padding: 6px 12px; border: none; border-radius: 9999px; font-weight: bold; font-size: 14px; cursor: pointer; display: inline-block; margin-right: 8px;';

    copyBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      navigator.clipboard.writeText(textarea.value);
      copyBtn.textContent = '✅ Copied!';
      setTimeout(() => { copyBtn.textContent = '📋 Copy'; }, 2000);
    };

    // Open Native Reply Button
    const replyBtn = document.createElement('button');
    replyBtn.textContent = '💬 Reply';
    replyBtn.style.cssText = 'background-color: #1d9bf0; color: white; padding: 6px 12px; border: none; border-radius: 9999px; font-weight: bold; font-size: 14px; cursor: pointer; display: inline-block;';

    // Stop bubbling for the buttons
    ['click', 'mousedown', 'mouseup'].forEach(evt => {
      copyBtn.addEventListener(evt, (e) => e.stopPropagation());
      replyBtn.addEventListener(evt, (e) => e.stopPropagation());
    });

    replyBtn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();

      const finalContent = textarea.value;

      // Copy text to clipboard first
      await navigator.clipboard.writeText(finalContent);

      // Find and click the tweet's native reply button
      const tweetElement = resultContainer.closest('[data-testid="tweet"]') ||
        resultContainer.closest('article');

      if (tweetElement) {
        const nativeReplyBtn = tweetElement.querySelector('[data-testid="reply"]');
        if (nativeReplyBtn) {
          nativeReplyBtn.click();

          replyBtn.textContent = '⏳ Opening...';

          // Wait for reply compose box to appear, then paste
          setTimeout(async () => {
            // Find the compose box - Twitter uses a draft editor
            const composeBox = document.querySelector('[data-testid="tweetTextarea_0"]') ||
              document.querySelector('[role="textbox"][data-testid]') ||
              document.querySelector('[contenteditable="true"][role="textbox"]') ||
              document.querySelector('div[data-contents="true"]')?.closest('[contenteditable="true"]');

            if (composeBox) {
              // Focus the compose box
              composeBox.focus();

              // Use DataTransfer to simulate paste (works with React)
              const dataTransfer = new DataTransfer();
              dataTransfer.setData('text/plain', finalContent);

              const pasteEvent = new ClipboardEvent('paste', {
                bubbles: true,
                cancelable: true,
                clipboardData: dataTransfer
              });

              composeBox.dispatchEvent(pasteEvent);

              // If paste didn't work, try direct text insertion
              setTimeout(() => {
                if (!composeBox.textContent || composeBox.textContent.trim().length === 0) {
                  // Fallback: set innerHTML directly for draft-js editors
                  const textSpan = composeBox.querySelector('span[data-text="true"]') || composeBox;
                  if (textSpan) {
                    // For Draft.js editors
                    const selection = window.getSelection();
                    const range = document.createRange();
                    range.selectNodeContents(composeBox);
                    selection.removeAllRanges();
                    selection.addRange(range);
                    document.execCommand('insertText', false, finalContent);
                  }
                }
              }, 100);

              replyBtn.textContent = '✅ Ready to send!';

              // Mark as replied for Scout
              chrome.storage.local.get(['scout-replied-tweets']).then((result) => {
                const storedIds = result['scout-replied-tweets'] || [];
                if (!storedIds.includes(tweetInfo.id)) {
                  storedIds.push(tweetInfo.id);
                  if (storedIds.length > 100) storedIds.shift();
                  chrome.storage.local.set({ 'scout-replied-tweets': storedIds });
                }
              });

              // Check for auto-send setting and click the tweet button
              chrome.storage.local.get(['auto-send']).then((result) => {
                if (result['auto-send']) {
                  setTimeout(() => {
                    const tweetBtn = document.querySelector('[data-testid="tweetButton"]') ||
                      document.querySelector('[data-testid="tweetButtonInline"]');
                    if (tweetBtn && !tweetBtn.disabled) {
                      tweetBtn.click();
                      replyBtn.textContent = '✅ Sent!';

                      // Increment daily stats directly (click listener not reliable for programmatic clicks)
                      incrementDailyStats();

                      // Signal Scout to resume
                      setTimeout(() => {
                        chrome.storage.local.set({ 'scout-resume-scouting': true });
                      }, 1000);
                    }
                  }, 300);
                } else {
                  // Manual send — watch for the post toast to count the reply stat
                  const statsCheckInterval = setInterval(() => {
                    const toasts = document.querySelectorAll('[data-testid="toast"]');
                    for (const toast of toasts) {
                      const text = toast.innerText || "";
                      if (text.includes("Your post was sent") || (text.toLowerCase().includes("sent") && text.toLowerCase().includes("post"))) {
                        clearInterval(statsCheckInterval);
                        incrementDailyStats();
                        console.log("[TweetAssist] Manual reply detected via toast — stats incremented.");
                        return;
                      }
                    }
                  }, 500);
                  // Stop watching after 60 seconds
                  setTimeout(() => clearInterval(statsCheckInterval), 60000);

                  // Signal Scout to resume
                  setTimeout(() => {
                    chrome.storage.local.set({ 'scout-resume-scouting': true });
                  }, 500);
                }
              });

            } else {
              replyBtn.textContent = '📋 Copied (paste with Ctrl+V)';
            }

            setTimeout(() => { replyBtn.textContent = '💬 Reply'; }, 4000);
          }, 800);

          return;
        }
      }

      // Fallback: just copy and notify
      replyBtn.textContent = '📋 Copied!';
      setTimeout(() => { replyBtn.textContent = '💬 Reply'; }, 2000);
    };

    resultContainer.appendChild(textarea);
    resultContainer.appendChild(copyBtn);
    resultContainer.appendChild(replyBtn);

    // Stop propagation on the container itself just in case
    resultContainer.addEventListener('click', (e) => e.stopPropagation());

  } catch (error) {
    console.error(error);
    resultContainer.innerHTML = `<span style="background: rgba(255,0,0,0.1); color: #ff4444; padding: 6px; border-radius: 4px; display: inline-block;">Error: ${error.message}</span>`;
  }
}


function injectButton(tweetElement) {
  if (processedTweets.has(tweetElement)) return;
  processedTweets.add(tweetElement);

  const actionGroup = tweetElement.querySelector('[role="group"]');
  if (!actionGroup) return;

  // Create Container
  const container = document.createElement('div');
  container.className = 'tweet-assist-container';
  container.style.cssText = 'display: flex; align-items: center; margin-right: 12px;';

  // Create Button
  const button = document.createElement('div');
  button.className = 'tweet-assist-button';
  button.setAttribute('role', 'button');
  button.setAttribute('tabindex', '0');
  button.style.cssText = 'cursor: pointer; padding: 8px; border-radius: 50%; transition: background-color 0.2s; display: flex; align-items: center; justify-content: center;';
  button.title = 'Tweet Assist: Draft Reply';

  // Icon (Sparkles)
  button.innerHTML = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="color: #1d9bf0;">
            <path d="M8.5 19H8c-3.31 0-6-2.69-6-6s2.69-6 6-6h.5v2H8c-2.21 0-4 1.79-4 4s1.79 4 4 4h.5v2zm7-10h.5c2.21 0 4 1.79 4 4s-1.79 4-4 4h-.5v2h.5c3.31 0 6-2.69 6-6s-2.69-6-6-6h-.5v2zm-6 3h5v2h-5v-2z"></path>
            <!-- Fallback generic assist icon/magic wand shape if prefered -->
             <path d="M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.58 1.41l9 9c.36.36.86.58 1.41.58.55 0 1.05-.22 1.41-.58l7-7c.37-.36.59-.86.59-1.41 0-.55-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z" style="display:none"></path>
        </svg>
    `;

  // Hover effect
  button.addEventListener('mouseenter', () => { button.style.backgroundColor = 'rgba(29, 155, 240, 0.1)'; });
  button.addEventListener('mouseleave', () => { button.style.backgroundColor = 'transparent'; });

  // Click Handler
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();

    let resultContainer = tweetElement.querySelector('.tweet-assist-result');
    if (!resultContainer) {
      resultContainer = document.createElement('div');
      resultContainer.className = 'tweet-assist-result';
      // Use inherit color to ensure text is visible in dark mode
      resultContainer.style.cssText = 'padding: 12px; border-radius: 8px; margin-top: 8px; width: 100%; color: inherit;';
      // Insert after the action group (which is usually at bottom of tweet)
      actionGroup.parentElement.appendChild(resultContainer);
    }

    const info = extractTweetInfo(tweetElement);
    if (info) {
      handleGenerateClick(info, resultContainer);
    } else {
      console.log("Could not extract tweet info");
    }
  });

  container.appendChild(button);
  actionGroup.appendChild(container); // Append to the action bar
}


// Observer
const observer = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    if (mutation.addedNodes.length) {
      const tweets = document.querySelectorAll('[data-testid="tweet"]');
      tweets.forEach(injectButton);
    }
  }
});

observer.observe(document.body, {
  childList: true,
  subtree: true
});


// Initial check
setTimeout(() => {
  const tweets = document.querySelectorAll('[data-testid="tweet"]');
  tweets.forEach(injectButton);
}, 2000);

// Auto-send logic moved to content-window-exit.js

// ============================================
// Post Composer Injection (for Calendar feature)
// ============================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'inject-post-content') {
    injectPostContent();
    sendResponse({ success: true });
  }
  return true;
});

async function injectPostContent() {
  try {
    // Get pending post from storage
    const result = await chrome.storage.local.get(['pending-post']);
    const pendingPost = result['pending-post'];
    console.log('[TweetAssist V2] Pending post data:', pendingPost); // DEBUG LOG

    if (!pendingPost) {
      console.log('[TweetAssist] No pending post found');
      return;
    }

    // NEW: Handle Community Selection if applicable
    if (pendingPost.communityId && pendingPost.communityName) {
      console.log(`[TweetAssist] Community post detected: ${pendingPost.communityName}`);

      // Wait for compose box first
      await waitForElement('[data-testid="tweetTextarea_0"]', 10000);

      // Attempt to select community
      const success = await selectCommunity(pendingPost.communityName);
      if (!success) {
        console.error('[TweetAssist] Community selection failed. ABORTING post to prevent accidental timeline posting.');
        alert('TweetAssist Error: Could not select the Community. Post aborted to prevent posting to your main timeline.');
        return; // ABORT
      } else {
        console.log('[TweetAssist] Community selected successfully.');
        // Small delay for UI to settle
        await new Promise(r => setTimeout(r, 1000));
      }
    }

    console.log('[TweetAssist] Injecting post content:', pendingPost.text?.substring(0, 50));

    // Wait for compose box to be ready
    await waitForElement('[data-testid="tweetTextarea_0"]', 5000);

    // Find the text input area
    const textArea = document.querySelector('[data-testid="tweetTextarea_0"]');
    if (!textArea) {
      console.log('[TweetAssist] Compose textarea not found');
      return;
    }

    // 1. Inject Media FIRST
    if (pendingPost.mediaBase64) {
      console.log('[TweetAssist] Injecting media first...');
      await injectMediaFile(pendingPost.mediaBase64, pendingPost.mediaName);
      await new Promise(r => setTimeout(r, 2500));
    }

    // 2. Inject Text using DataTransfer paste (from SocialGatheringExtension)
    if (pendingPost.text) {
      console.log('[TweetAssist] Injecting text via DataTransfer paste...');

      // Wait for compose box
      await waitForElement('[data-testid="tweetTextarea_0"]', 5000);

      // Find the DraftJS editor - need to find the CORRECT one in the compose modal
      // The compose modal has: tweetTextarea_0_label > ... > public-DraftEditor-content
      let draftJSEditor = null;

      // Strategy 1: Find within the label container (most specific)
      const labelContainer = document.querySelector('[data-testid="tweetTextarea_0_label"]');
      if (labelContainer) {
        draftJSEditor = labelContainer.querySelector('.public-DraftEditor-content[contenteditable="true"]');
        if (draftJSEditor) console.log('[TweetAssist] Found editor inside tweetTextarea_0_label');
      }

      // Strategy 2: Find within RichTextInputContainer
      if (!draftJSEditor) {
        const richContainer = document.querySelector('[data-testid="tweetTextarea_0RichTextInputContainer"]');
        if (richContainer) {
          draftJSEditor = richContainer.querySelector('.public-DraftEditor-content[contenteditable="true"]');
          if (draftJSEditor) console.log('[TweetAssist] Found editor inside RichTextInputContainer');
        }
      }

      // Strategy 3: Find FIRST visible public-DraftEditor-content
      if (!draftJSEditor) {
        const allEditors = document.querySelectorAll('.public-DraftEditor-content[contenteditable="true"]');
        for (const editor of allEditors) {
          const rect = editor.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            draftJSEditor = editor;
            console.log('[TweetAssist] Found first visible DraftJS editor');
            break;
          }
        }
      }

      // Strategy 4: Simple fallback
      if (!draftJSEditor) {
        draftJSEditor = document.querySelector('.public-DraftEditor-content[contenteditable="true"]');
      }

      if (!draftJSEditor) {
        console.log('[TweetAssist] DraftJS editor not found');
        return;
      }

      console.log('[TweetAssist] Found DraftJS editor');

      // Try methods in order of preference (from SocialGatheringExtension)
      const success = await tryDataTransferPaste(draftJSEditor, pendingPost.text) ||
        await tryCompositionEvents(draftJSEditor, pendingPost.text) ||
        await tryClipboardWithEvents(draftJSEditor, pendingPost.text);

      if (!success) {
        console.log('[TweetAssist] All text injection methods failed');
      } else {
        console.log('[TweetAssist] Text injected successfully');
      }
    }
    console.log('[TweetAssist] Injection complete');

    // 3. Auto-click Post (Wait for button enable)
    await autoClickPostButton();

  } catch (error) {
    console.error('[TweetAssist] Error injecting post:', error);
  }
}

// Method 1: DataTransfer paste (most compatible with DraftJS)
async function tryDataTransferPaste(editor, text) {
  try {
    console.log('[TweetAssist] Trying DataTransfer paste...');

    // Focus the editor
    editor.focus();
    await new Promise(r => setTimeout(r, 200));

    // Convert newlines to HTML for DraftJS to understand
    const htmlText = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');

    // Create DataTransfer object with both plain text and HTML
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', text);
    dataTransfer.setData('text/html', htmlText);

    // Create a proper paste event
    const pasteEvent = new ClipboardEvent('paste', {
      clipboardData: dataTransfer,
      bubbles: true,
      cancelable: true
    });

    // Dispatch the paste event
    editor.dispatchEvent(pasteEvent);

    await new Promise(r => setTimeout(r, 500));

    // Verify the text was pasted
    const currentText = editor.textContent || editor.innerText || '';
    const success = currentText.trim().length > 0 && currentText.includes(text.substring(0, 10));

    console.log(`[TweetAssist] DataTransfer paste: got "${currentText.substring(0, 50)}...", success: ${success}`);
    return success;

  } catch (error) {
    console.log('[TweetAssist] Error in DataTransfer paste:', error);
    return false;
  }
}

// Method 2: Composition events (simulates IME input)
async function tryCompositionEvents(editor, text) {
  try {
    console.log('[TweetAssist] Trying composition events...');

    // Focus the editor
    editor.focus();
    await new Promise(r => setTimeout(r, 200));

    // Start composition
    editor.dispatchEvent(new CompositionEvent('compositionstart', {
      data: '',
      bubbles: true,
      cancelable: true
    }));
    await new Promise(r => setTimeout(r, 50));

    // Update composition
    editor.dispatchEvent(new CompositionEvent('compositionupdate', {
      data: text,
      bubbles: true,
      cancelable: true
    }));
    await new Promise(r => setTimeout(r, 50));

    // End composition
    editor.dispatchEvent(new CompositionEvent('compositionend', {
      data: text,
      bubbles: true,
      cancelable: true
    }));

    // Also dispatch input event
    editor.dispatchEvent(new InputEvent('input', {
      data: text,
      inputType: 'insertCompositionText',
      bubbles: true,
      cancelable: true
    }));

    await new Promise(r => setTimeout(r, 300));

    // Verify
    const currentText = editor.textContent || editor.innerText || '';
    const success = currentText.trim().length > 0;

    console.log(`[TweetAssist] Composition events: got "${currentText.substring(0, 50)}...", success: ${success}`);
    return success;

  } catch (error) {
    console.log('[TweetAssist] Error in composition events:', error);
    return false;
  }
}

// Method 3: Clipboard with proper event sequence
async function tryClipboardWithEvents(editor, text) {
  try {
    console.log('[TweetAssist] Trying clipboard with events...');

    // Focus the editor
    editor.focus();
    await new Promise(r => setTimeout(r, 200));

    // Write to clipboard
    await navigator.clipboard.writeText(text);
    await new Promise(r => setTimeout(r, 100));

    // Create proper clipboard data
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', text);

    // Create beforepaste event
    editor.dispatchEvent(new Event('beforepaste', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 50));

    // Create paste event
    const pasteEvent = new ClipboardEvent('paste', {
      clipboardData: dataTransfer,
      bubbles: true,
      cancelable: true
    });

    editor.dispatchEvent(pasteEvent);
    await new Promise(r => setTimeout(r, 300));

    // Verify
    const currentText = editor.textContent || editor.innerText || '';
    const success = currentText.trim().length > 0;

    console.log(`[TweetAssist] Clipboard with events: got "${currentText.substring(0, 50)}...", success: ${success}`);
    return success;

  } catch (error) {
    console.log('[TweetAssist] Error in clipboard with events:', error);
    return false;
  }
}


async function autoClickPostButton() {
  console.log('[TweetAssist] Waiting for Post button to enable...');

  // Wait up to 120 seconds for the button to be ENABLED (video uploads can take a while)
  let attempts = 0;
  const maxAttempts = 600; // 600 * 200ms = 120 seconds
  let lastLogTime = Date.now();

  while (attempts < maxAttempts) {
    const btn = document.querySelector('[data-testid="tweetButton"]');
    if (btn) {
      const isDisabled = btn.disabled || btn.getAttribute('aria-disabled') === 'true';
      if (!isDisabled) {
        console.log('[TweetAssist] Clicking Post button!');
        btn.click();

        // Also dispatch mouse events for robustness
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

        return true;
      } else {
        // Log progress every 10 seconds
        if (Date.now() - lastLogTime > 10000) {
          console.log(`[TweetAssist] Post button still disabled. Waiting for media upload... (${Math.round(attempts * 0.2)}s elapsed)`);
          lastLogTime = Date.now();
        }
      }
    }
    await new Promise(r => setTimeout(r, 200));
    attempts++;
  }
  console.log('[TweetAssist] Timed out waiting for Post button to enable after 120 seconds');
  return false;
}


function waitForElement(selector, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const element = document.querySelector(selector);
    if (element) {
      resolve(element);
      return;
    }

    const observer = new MutationObserver((mutations, obs) => {
      const el = document.querySelector(selector);
      if (el) {
        obs.disconnect();
        resolve(el);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Element ${selector} not found within ${timeout}ms`));
    }, timeout);
  });
}

async function injectMediaFile(base64Data, fileName) {
  try {
    // Find the file input for media
    const fileInput = document.querySelector('input[type="file"][accept*="image"]');
    if (!fileInput) {
      console.log('[TweetAssist] File input not found, looking for media button...');

      // Try clicking the media button first
      const mediaButton = document.querySelector('[data-testid="fileInput"]')?.parentElement
        || document.querySelector('[aria-label*="media" i]')
        || document.querySelector('[aria-label*="image" i]');

      if (mediaButton) {
        mediaButton.click();
        await new Promise(r => setTimeout(r, 500));
      }
    }

    // Look for file input again
    const input = document.querySelector('input[type="file"][accept*="image"]')
      || document.querySelector('input[type="file"][data-testid="fileInput"]')
      || document.querySelector('input[type="file"]');

    if (!input) {
      console.log('[TweetAssist] Could not find file input for media upload');
      return;
    }

    // Convert base64 to File
    const response = await fetch(base64Data);
    const blob = await response.blob();
    const file = new File([blob], fileName || 'image.png', { type: blob.type });

    // Create a DataTransfer to set files
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    input.files = dataTransfer.files;

    // Trigger change event
    input.dispatchEvent(new Event('change', { bubbles: true }));

    console.log('[TweetAssist] Media file injected');
  } catch (error) {
    console.error('[TweetAssist] Error injecting media:', error);
  }
}

// ============================================
// Profile Scraper (for AI Training)
// ============================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'scrape-user-profile') {
    scrapeUserProfile(message.count).then(data => {
      sendResponse({ success: true, ...data });
    }).catch(err => {
      sendResponse({ success: false, error: err.message });
    });
    return true; // async response
  }
});

async function scrapeUserProfile(targetCount = 10) {
  console.log(`[TweetAssist] Starting profile scrape for ${targetCount} tweets...`);

  // Create and show the scan progress popup overlay
  const overlay = createScanProgressOverlay(targetCount);
  document.body.appendChild(overlay);

  const collectedTweets = new Set();
  const results = [];
  let noNewTweetsCount = 0;
  let profilePicUrl = null;

  // Helper to update progress counter
  function updateProgress(current) {
    const counterEl = overlay.querySelector('.scan-popup-counter');
    if (counterEl) {
      counterEl.textContent = `${current}/${targetCount}`;
    }
    const statusEl = overlay.querySelector('.scan-popup-status');
    if (statusEl) {
      statusEl.textContent = current === 0 ? 'Initializing scan...' : 'Scanning tweets...';
    }
  }

  // Helper to extract text from a tweet element
  function getTweetText(article) {
    const textNode = article.querySelector('[data-testid="tweetText"]');
    return textNode ? textNode.innerText : null;
  }

  // Helper to check if it's a re-post (retweet)
  function isRetweet(article) {
    // Look for "Reposted" label at top of tweet
    const header = article.innerText.split('\n')[0];
    return header.includes('reposted');
  }

  // Attempt to grab profile picture
  function findProfilePic() {
    // Try main profile image (large)
    const mainImg = document.querySelector('a[href*="/photo"] img[src*="profile_images"]');
    if (mainImg) return mainImg.src;

    // Fallback: Try any avatar in the timeline that looks like the user
    // (This is trickier, relying on the first tweet usually being them or pinned)
    const firstAvatar = document.querySelector('article [data-testid="Tweet-User-Avatar"] img');
    if (firstAvatar) return firstAvatar.src;

    return null;
  }

  // Scroll and scrape loop
  while (results.length < targetCount && noNewTweetsCount < 5) {
    // Try to grab profile pic if we haven't yet
    if (!profilePicUrl) profilePicUrl = findProfilePic();

    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    let addedSome = false;

    for (const article of articles) {
      if (results.length >= targetCount) break;

      const text = getTweetText(article);
      // Generate a simple signature to avoid duplicates
      const signature = text ? text.substring(0, 50) : null;

      if (text && signature && !collectedTweets.has(signature)) {
        // Skip simple retweets if possible
        if (isRetweet(article)) continue;

        collectedTweets.add(signature);
        results.push(text);
        addedSome = true;

        // Update progress counter
        updateProgress(results.length);

        // Highlight scanned tweet visually
        article.style.borderLeft = "4px solid #00ba7c";
      }
    }

    if (!addedSome) {
      noNewTweetsCount++;
      // Wait longer if we are hitting end or loading
      await new Promise(r => setTimeout(r, 2000));
    } else {
      noNewTweetsCount = 0;
      await new Promise(r => setTimeout(r, 800)); // Small delay between batches
    }

    // Scroll down
    window.scrollBy(0, 800);
    await new Promise(r => setTimeout(r, 1000));
  }

  console.log(`[TweetAssist] Scrape complete. Collected ${results.length} tweets. Pic: ${profilePicUrl}`);

  // Update overlay to show completion
  const statusEl = overlay.querySelector('.scan-popup-status');
  if (statusEl) {
    statusEl.textContent = 'Scan complete! Closing...';
  }

  // Remove overlay after brief delay
  setTimeout(() => {
    overlay.remove();
  }, 1000);

  return { tweets: results, profilePic: profilePicUrl };
}

// Create the scan progress popup overlay - Liquid Glass style (iOS 26)
function createScanProgressOverlay(targetCount) {
  // Inject styles if not present
  if (!document.getElementById('tweet-assist-scan-popup-styles')) {
    const style = document.createElement('style');
    style.id = 'tweet-assist-scan-popup-styles';
    style.textContent = `
      .scan-popup-overlay {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: radial-gradient(ellipse at center, rgba(0,0,0,0.4) 0%, rgba(0,0,0,0.7) 100%);
        backdrop-filter: blur(24px) saturate(180%);
        -webkit-backdrop-filter: blur(24px) saturate(180%);
        z-index: 999999;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif;
      }

      .scan-popup-modal {
        position: relative;
        background: linear-gradient(
          135deg,
          rgba(255, 255, 255, 0.12) 0%,
          rgba(255, 255, 255, 0.05) 50%,
          rgba(255, 255, 255, 0.08) 100%
        );
        backdrop-filter: blur(60px) saturate(200%);
        -webkit-backdrop-filter: blur(60px) saturate(200%);
        border-radius: 32px;
        padding: 40px 48px;
        max-width: 360px;
        width: 90%;
        text-align: center;

        /* Liquid Glass specular highlight - top edge shine */
        border-top: 1px solid rgba(255, 255, 255, 0.4);
        border-left: 1px solid rgba(255, 255, 255, 0.2);
        border-right: 1px solid rgba(255, 255, 255, 0.1);
        border-bottom: 1px solid rgba(255, 255, 255, 0.05);

        /* Depth shadow */
        box-shadow:
          0 24px 80px -12px rgba(0, 0, 0, 0.5),
          0 8px 24px -8px rgba(0, 0, 0, 0.3),
          inset 0 1px 1px rgba(255, 255, 255, 0.15),
          inset 0 -1px 1px rgba(0, 0, 0, 0.1);

        animation: scan-popup-appear 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
        overflow: hidden;
      }

      /* Specular shine animation */
      .scan-popup-modal::before {
        content: '';
        position: absolute;
        top: 0;
        left: -100%;
        width: 100%;
        height: 100%;
        background: linear-gradient(
          90deg,
          transparent 0%,
          rgba(255, 255, 255, 0.03) 45%,
          rgba(255, 255, 255, 0.08) 50%,
          rgba(255, 255, 255, 0.03) 55%,
          transparent 100%
        );
        animation: scan-popup-shine 3s ease-in-out infinite;
        pointer-events: none;
      }

      @keyframes scan-popup-shine {
        0%, 100% { left: -100%; }
        50% { left: 100%; }
      }

      @keyframes scan-popup-appear {
        from {
          opacity: 0;
          transform: scale(0.92) translateY(20px);
          filter: blur(10px);
        }
        to {
          opacity: 1;
          transform: scale(1) translateY(0);
          filter: blur(0);
        }
      }

      .scan-popup-title {
        font-size: 21px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.95);
        margin-bottom: 24px;
        letter-spacing: -0.4px;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
      }

      /* Warning pill - floating capsule style */
      .scan-popup-warning {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: linear-gradient(
          135deg,
          rgba(251, 191, 36, 0.2) 0%,
          rgba(245, 158, 11, 0.12) 100%
        );
        backdrop-filter: blur(12px);
        border: 1px solid rgba(251, 191, 36, 0.3);
        border-top-color: rgba(251, 191, 36, 0.5);
        border-radius: 100px;
        padding: 12px 20px;
        margin-bottom: 28px;
        box-shadow:
          0 4px 16px -4px rgba(251, 191, 36, 0.2),
          inset 0 1px 0 rgba(255, 255, 255, 0.1);
      }

      .scan-popup-warning-icon {
        font-size: 15px;
        filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.2));
      }

      .scan-popup-warning-text {
        font-size: 13px;
        font-weight: 500;
        color: rgba(251, 191, 36, 0.95);
        letter-spacing: -0.1px;
      }

      /* Counter container - lensing effect */
      .scan-popup-counter-container {
        position: relative;
        background: linear-gradient(
          180deg,
          rgba(255, 255, 255, 0.08) 0%,
          rgba(255, 255, 255, 0.02) 100%
        );
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-top-color: rgba(255, 255, 255, 0.2);
        border-radius: 24px;
        padding: 28px 32px;
        margin-bottom: 24px;
        box-shadow:
          inset 0 1px 0 rgba(255, 255, 255, 0.1),
          inset 0 -1px 0 rgba(0, 0, 0, 0.05);
      }

      .scan-popup-counter {
        font-size: 56px;
        font-weight: 700;
        background: linear-gradient(
          135deg,
          #6ee7b7 0%,
          #3b82f6 50%,
          #8b5cf6 100%
        );
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        background-clip: text;
        letter-spacing: -3px;
        line-height: 1;
        filter: drop-shadow(0 2px 4px rgba(59, 130, 246, 0.3));
      }

      .scan-popup-counter-label {
        font-size: 11px;
        color: rgba(255, 255, 255, 0.45);
        text-transform: uppercase;
        letter-spacing: 2px;
        margin-top: 10px;
        font-weight: 600;
      }

      /* Status - floating pill */
      .scan-popup-status {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        font-size: 14px;
        color: rgba(255, 255, 255, 0.7);
        font-weight: 500;
        background: rgba(255, 255, 255, 0.06);
        padding: 10px 18px;
        border-radius: 100px;
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .scan-popup-spinner {
        width: 16px;
        height: 16px;
        border: 2px solid rgba(255, 255, 255, 0.1);
        border-top-color: rgba(255, 255, 255, 0.8);
        border-radius: 50%;
        animation: scan-popup-spin 0.7s linear infinite;
      }

      @keyframes scan-popup-spin {
        to { transform: rotate(360deg); }
      }
    `;
    document.head.appendChild(style);
  }

  const overlay = document.createElement('div');
  overlay.className = 'scan-popup-overlay';
  overlay.innerHTML = `
    <div class="scan-popup-modal">
      <div class="scan-popup-title">Training AI Personality</div>

      <div class="scan-popup-warning">
        <span class="scan-popup-warning-icon">⚠</span>
        <span class="scan-popup-warning-text">Don't close this tab until complete</span>
      </div>

      <div class="scan-popup-counter-container">
        <div class="scan-popup-counter">0/${targetCount}</div>
        <div class="scan-popup-counter-label">Tweets Collected</div>
      </div>

      <div class="scan-popup-status">
        <span class="scan-popup-spinner"></span>
        <span>Initializing scan...</span>
      </div>
    </div>
  `;

  return overlay;
}

// ============================================
// Auto-Repost Feature: Post Confirmation Spy
// ============================================

// Spy for the "Your post was sent" toast notification to capture ID
const toastObserver = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    if (mutation.addedNodes.length) {
      // Look for the toast container or the toast itself
      // X.com toasts usually have "Your post was sent" or similar text
      // and a "View" link
      const toasts = document.querySelectorAll('[data-testid="toast"]');

      toasts.forEach(toast => {
        if (toast.dataset.processed) return;

        const textContent = toast.innerText || "";
        if (textContent.includes("Your post was sent") || textContent.includes("Your post was sent")) {
          toast.dataset.processed = "true";

          // Find the "View" link which contains the status ID
          const viewLink = toast.querySelector('a[href*="/status/"]');
          if (viewLink) {
            const href = viewLink.getAttribute('href');
            const match = href.match(/\/status\/(\d+)/);

            if (match && match[1]) {
              const tweetId = match[1];
              console.log(`[TweetAssist] Detected new post ID from toast: ${tweetId}`);

              chrome.runtime.sendMessage({
                action: 'tweet-posted',
                tweetId: tweetId,
                timestamp: Date.now()
              });
            }
          }
        }
      });
    }
  }
});

// Start observing the body for added nodes (toasts are usually appended to a layer)
toastObserver.observe(document.body, { childList: true, subtree: true });

// Backup: URL Spy (for manual navigation cases)
let lastUrl = location.href;
const urlSpyObserver = new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    checkIfTweetPosted(url);
  }
});

urlSpyObserver.observe(document, { subtree: true, childList: true });

function checkIfTweetPosted(url) {
  // Regex for x.com/username/status/123456789 (and mobile matches if any)
  // twitter.com is redirected to x.com usually, but safe to match both if needed (or just x.com)
  const match = url.match(/(?:x\.com|twitter\.com)\/[^\/]+\/status\/(\d+)/);
  if (match && match[1]) {
    const tweetId = match[1];

    // Check session storage to avoid duplicate events for the same post visit
    if (!sessionStorage.getItem(`processed_post_${tweetId}`)) {
      console.log(`[TweetAssist] Detected new post URL: ${tweetId}`);

      // Delay to ensure it's stable
      setTimeout(() => {
        chrome.runtime.sendMessage({
          action: 'tweet-posted',
          tweetId: tweetId,
          timestamp: Date.now()
        });
        sessionStorage.setItem(`processed_post_${tweetId}`, 'true');
      }, 2000);
    }
  }
}

urlSpyObserver.observe(document, { subtree: true, childList: true });

function checkIfTweetPosted(url) {
  // Regex for x.com/username/status/123456789 (and mobile matches if any)
  // twitter.com is redirected to x.com usually, but safe to match both if needed (or just x.com)
  const match = url.match(/(?:x\.com|twitter\.com)\/[^\/]+\/status\/(\d+)/);
  if (match && match[1]) {
    const tweetId = match[1];

    // Check session storage to avoid duplicate events for the same post visit
    if (!sessionStorage.getItem(`processed_post_${tweetId}`)) {
      console.log(`[TweetAssist] Detected new post URL: ${tweetId}`);

      // Delay to ensure it's stable
      setTimeout(() => {
        chrome.runtime.sendMessage({
          action: 'tweet-posted',
          tweetId: tweetId,
          timestamp: Date.now()
        });
        sessionStorage.setItem(`processed_post_${tweetId}`, 'true');
      }, 2000);
    }
  }
}

// Helper to select community (V3)
// Helper to select community (V4 - with verification)
async function selectCommunity(communityName) {
  console.log('[TweetAssist V4] Attempting to select community:', communityName);

  // Helper to find element by text content
  const findByText = (selector, text) => {
    return Array.from(document.querySelectorAll(selector))
      .find(el => el.textContent && el.textContent.trim().toLowerCase().includes(text.toLowerCase()));
  };

  try {
    // 1. Find Audience Selector
    const audienceSelectorSelectors = [
      '[data-testid*="audience-selector"]',
      '[aria-haspopup="menu"][role="button"][data-testid*="audience"]',
      '[data-testid="public-audience-selector"]',
      '[aria-label="Choose audience"]'
    ];

    let audienceBtn = null;
    for (const sel of audienceSelectorSelectors) {
      const candidates = document.querySelectorAll(sel);
      for (const candidate of candidates) {
        if (candidate.offsetParent !== null) {
          audienceBtn = candidate;
          break;
        }
      }
      if (audienceBtn) break;
    }

    if (!audienceBtn) {
      audienceBtn = findByText('[role="button"]', 'Everyone') || findByText('[role="button"]', 'Public');
    }

    if (!audienceBtn) {
      console.error('[TweetAssist V4] Audience selector button not found.');
      return false;
    }

    // VERIFICATION: Check current status
    const initialText = audienceBtn.innerText;
    console.log(`[TweetAssist V4] Current audience: "${initialText}"`);

    if (initialText.includes(communityName)) {
      console.log('[TweetAssist V4] Already in correct community.');
      return true;
    }

    console.log('[TweetAssist V4] Clicking audience selector...');
    audienceBtn.click();
    await new Promise(r => setTimeout(r, 1500));

    // 2. Click "Communities" option
    let communitiesOption = null;
    const menuItems = document.querySelectorAll('[role="menuitem"], [data-testid="Dropdown"] div, span');

    for (const item of menuItems) {
      if (item.textContent.trim() === 'Communities') {
        communitiesOption = item.closest('[role="menuitem"]') || item;
        break;
      }
    }

    if (!communitiesOption) {
      communitiesOption = findByText('[role="menuitem"] span', 'Communities') || findByText('span', 'Communities');
    }

    if (communitiesOption) {
      console.log('[TweetAssist V4] Clicking "Communities" option...');
      communitiesOption.click();
      await new Promise(r => setTimeout(r, 2000));
    } else {
      console.warn('[TweetAssist V4] "Communities" option not found. Checking list...');
    }

    // 3. Select the specific community
    const communityItems = document.querySelectorAll('[role="menuitem"], [data-testid="cellInnerDiv"], [data-testid="UserCell"]');
    let targetCommunity = null;

    for (const item of communityItems) {
      // Check for exact(ish) match avoids false positives
      const text = item.innerText || '';
      if (text.toLowerCase().includes(communityName.toLowerCase())) {
        targetCommunity = item;
        break;
      }
    }

    if (targetCommunity) {
      console.log(`[TweetAssist V5] Found community "${communityName}". Attempting enhanced selection...`);

      // Strategy 1: Focus and Dispatch Events on the Menu Item
      targetCommunity.focus();

      const simulateClick = (element) => {
        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(eventType => {
          const event = new MouseEvent(eventType, {
            view: window,
            bubbles: true,
            cancelable: true,
            buttons: 1 // Primary button
          });
          element.dispatchEvent(event);
        });
      };

      simulateClick(targetCommunity);
      await new Promise(r => setTimeout(r, 2000));

      // VERIFICATION LOOP
      // Re-find the button and check text
      let newAudienceBtn = null;
      for (const sel of audienceSelectorSelectors) {
        const candidates = document.querySelectorAll(sel);
        for (const candidate of candidates) {
          if (candidate.offsetParent !== null) {
            newAudienceBtn = candidate;
            break;
          }
        }
        if (newAudienceBtn) break;
      }

      let verified = false;
      if (newAudienceBtn) {
        const finalText = newAudienceBtn.innerText;
        if (finalText.toLowerCase().includes(communityName.toLowerCase())) {
          verified = true;
        }
      }

      // Strategy 2: If failed, try finding the inner text span and clicking that
      if (!verified) {
        console.log(`[TweetAssist V5] Menu item click didn't work. Trying inner text element...`);

        // Find the element with the specific text INSIDE the targetCommunity
        const innerTextEls = Array.from(targetCommunity.querySelectorAll('*'));
        const specificTextEl = innerTextEls.find(el => el.textContent === communityName) ||
          innerTextEls.find(el => el.textContent.includes(communityName));

        if (specificTextEl) {
          console.log(`[TweetAssist V5] Clicking inner text element:`, specificTextEl);
          simulateClick(specificTextEl);
          await new Promise(r => setTimeout(r, 2000));
        }

        // Re-verify
        if (newAudienceBtn) {
          const retryText = newAudienceBtn.innerText;
          if (retryText.toLowerCase().includes(communityName.toLowerCase())) {
            verified = true;
          }
        }
      }

      if (verified) {
        console.log('[TweetAssist V5] VERIFICATION PASSED.');
        return true;
      } else {
        console.error('[TweetAssist V5] VERIFICATION FAILED. Audience did not update after multiple attempts.');
        return false;
      }
    }

    console.warn(`[TweetAssist V4] Community "${communityName}" not found in list.`);
    return false;

  } catch (err) {
    console.error('[TweetAssist V4] Error selecting community:', err);
    return false;
  }
}

// OLD implementation (Renamed)
async function selectCommunity_OLD(communityName) {
  console.log('[TweetAssist V2] Attempting to select community:', communityName);

  // Helper to find element by text content (case insensitiveish)
  const findByText = (selector, text) => {
    return Array.from(document.querySelectorAll(selector))
      .find(el => el.textContent && el.textContent.trim().toLowerCase().includes(text.toLowerCase()));
  };

  try {
    // 1. Click Audience Selector
    // Try multiple strategies to find the button
    const audienceSelectorSelectors = [
      '[data-testid*="audience-selector"]',
      '[aria-haspopup="menu"][role="button"][data-testid*="audience"]',
      '[data-testid="public-audience-selector"]',
      '[aria-label="Choose audience"]'
    ];

    let audienceBtn = null;

    // Strategy A: Selectors
    for (const sel of audienceSelectorSelectors) {
      const candidates = document.querySelectorAll(sel);
      for (const candidate of candidates) {
        if (candidate.offsetParent !== null) { // visible
          audienceBtn = candidate;
          break;
        }
      }
      if (audienceBtn) {
        console.log(`[TweetAssist V3] Found audience button via selector: ${sel}`);
        break;
      }
    }

    // Strategy B: Text Content "Everyone" or "Public"
    if (!audienceBtn) {
      audienceBtn = findByText('[role="button"]', 'Everyone') || findByText('[role="button"]', 'Public');
      if (audienceBtn) console.log(`[TweetAssist V3] Found audience button via text.`);
    }

    if (!audienceBtn) {
      console.error('[TweetAssist V3] Audience selector button not found.');
      return false;
    }

    console.log('[TweetAssist V3] Clicking audience selector...');
    audienceBtn.click();
    await new Promise(r => setTimeout(r, 1500)); // Wait for menu

    // 2. Click "Communities" option
    const menuItems = document.querySelectorAll('[role="menuitem"], [data-testid="Dropdown"] div, span');
    let communitiesOption = null;

    for (const item of menuItems) {
      if (item.textContent.trim() === 'Communities') {
        communitiesOption = item.closest('[role="menuitem"]') || item;
        break;
      }
    }

    if (!communitiesOption) {
      // Try finding "Communities" via text anywhere in menu
      communitiesOption = findByText('[role="menuitem"] span', 'Communities') || findByText('span', 'Communities');
    }

    if (communitiesOption) {
      console.log('[TweetAssist V3] Clicking "Communities" option...');
      communitiesOption.click();
      await new Promise(r => setTimeout(r, 2000)); // Wait for community list
    } else {
      console.warn('[TweetAssist V3] "Communities" option not found. Checking if already in community list or if menu structure changed...');
      // Log menu text for debugging
      const menuText = Array.from(document.querySelectorAll('[role="menu"]')).map(m => m.innerText).join('\n---\n');
      console.log('[TweetAssist V3] Visible Menu Content:', menuText);
    }

    // 3. Select the specific community
    const communityItems = document.querySelectorAll('[role="menuitem"], [data-testid="cellInnerDiv"], [data-testid="UserCell"]');
    let targetCommunity = null;

    // Exact match first
    for (const item of communityItems) {
      if (item.textContent.toLowerCase().includes(communityName.toLowerCase())) {
        targetCommunity = item;
        break;
      }
    }

    if (targetCommunity) {
      console.log(`[TweetAssist V3] Found community "${communityName}". Clicking...`);
      targetCommunity.click();
      await new Promise(r => setTimeout(r, 1000));
      return true;
    }

    console.warn(`[TweetAssist V3] Community "${communityName}" not found in list.`);
    // Log visible items
    const visibleItems = Array.from(communityItems).map(i => i.innerText.substring(0, 20)).join(', ');
    console.log('[TweetAssist V3] Visible Community Items:', visibleItems);

    return false;

  } catch (err) {
    console.error('[TweetAssist V3] Error selecting community:', err);
    return false;
  }
}

// OLD implementation (Renamed)
async function selectCommunity_OLD(communityName) {
  console.log('[TweetAssist V2] Attempting to select community:', communityName);

  // Helper to find element by text content (case insensitiveish)
  const findByText = (selector, text) => {
    return Array.from(document.querySelectorAll(selector))
      .find(el => el.textContent && el.textContent.trim().includes(text));
  };

  try {
    // 1. Click Audience Selector (e.g. "Everyone", "Public")
    // It's usually the button above the text area
    // Selector: Try a few known patterns for the audience selector button
    const audienceSelectorSelectors = [
      '[data-testid*="audience-selector"]',
      '[aria-haspopup="menu"][role="button"]',
      '[data-testid="public-audience-selector"]'
    ];

    let audienceBtn = null;
    for (const sel of audienceSelectorSelectors) {
      const candidates = document.querySelectorAll(sel);
      // Filter for button that is likely the audience selector (often has text "Everyone" or "Circle")
      for (const candidate of candidates) {
        // Ensure it's inside the compose area if possible, or just pick the visible one
        if (candidate.offsetParent !== null) { // visible
          audienceBtn = candidate;
          break;
        }
      }
      if (audienceBtn) break;
    }

    if (!audienceBtn) {
      console.log('[TweetAssist] Audience selector button not found.');
      return false;
    }

    console.log('[TweetAssist] Clicking audience selector...');
    audienceBtn.click();
    await new Promise(r => setTimeout(r, 1500)); // Wait for menu

    // 2. Find and Click "Communities" option in the unknown menu structure
    // We look for any element with text "Communities" in the menu
    const menuItems = document.querySelectorAll('[role="menuitem"], [data-testid="Dropdown"] div, span');
    let communitiesOption = null;

    for (const item of menuItems) {
      if (item.textContent.trim() === 'Communities') {
        // Check if it's clickable or part of a clickable row
        communitiesOption = item.closest('[role="menuitem"]') || item;
        break;
      }
    }

    if (communitiesOption) {
      console.log('[TweetAssist] Clicking "Communities" option...');
      communitiesOption.click();
      await new Promise(r => setTimeout(r, 2000)); // Wait for community list
    } else {
      console.warn('[TweetAssist] "Communities" option not found. Checking if already in community list...');
      // It might be that we are already viewing the community list if the last post was to a community?
      // Or maybe the menu lists communities directly?
    }

    // 3. Select the specific community
    // Search for the community name in the list
    // It could be in a new menu or the same one
    const communityItems = document.querySelectorAll('[role="menuitem"], [data-testid="cellInnerDiv"]');
    let targetCommunity = null;

    for (const item of communityItems) {
      if (item.textContent.includes(communityName)) {
        targetCommunity = item;
        break;
      }
    }

    if (targetCommunity) {
      console.log(`[TweetAssist] Found community "${communityName}". Clicking...`);
      targetCommunity.click();
      await new Promise(r => setTimeout(r, 1000));
      return true;
    }

    console.warn(`[TweetAssist] Community "${communityName}" not found in list.`);
    return false;

  } catch (err) {
    console.error('[TweetAssist] Error selecting community:', err);
    return false;
  }
}