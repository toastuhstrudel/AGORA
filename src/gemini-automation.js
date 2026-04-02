// TweetAssist - Gemini Automation Content Script
// Runs on gemini.google.com to auto-fill prompt chains, submit, detect generated media, and trigger downloads.
// All prompts in the queue are sent sequentially in the SAME chat thread.

(function () {
    'use strict';

    const TAG = '[TweetAssist Gemini]';
    let isProcessing = false;

    // ============================================
    // Utility Helpers
    // ============================================

    function wait(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function log() {
        var args = [TAG];
        for (var i = 0; i < arguments.length; i++) args.push(arguments[i]);
        console.log.apply(console, args);
    }

    // ============================================
    // DOM Query Helpers (Robust)
    // ============================================

    function getPromptInput() {
        return document.querySelector('div.ql-editor.textarea') ||
            document.querySelector('div[aria-label="Enter a prompt for Gemini"]') ||
            document.querySelector('.ql-editor[contenteditable="true"]') ||
            document.querySelector('rich-textarea .ql-editor');
    }

    function getSendButton() {
        var btns = [
            document.querySelector('button[aria-label="Send message"]'),
            document.querySelector('button.send-button'),
            document.querySelector('button[data-at="send"]')
        ];
        for (var i = 0; i < btns.length; i++) {
            if (btns[i] && btns[i].getAttribute('aria-label') !== 'Stop responding') {
                return btns[i];
            }
        }
        return null;
    }

    function getDownloadButtons() {
        return document.querySelectorAll('button[aria-label="Download full size image"]');
    }

    function getLastResponseNode() {
        var nodes = document.querySelectorAll('model-response');
        return nodes.length > 0 ? nodes[nodes.length - 1] : null;
    }

    function getLastResponseSnapshotStr() {
        var last = getLastResponseNode();
        return last ? last.innerHTML.length + '_' + last.textContent.substring(0, 100) : 'none';
    }

    function getPageContentSnapshot() {
        return {
            lastStr: getLastResponseSnapshotStr()
        };
    }

    function isGeminiBusy() {
        // Check for the Stop responding button
        var stopBtn = document.querySelector('button[aria-label="Stop responding"]');
        if (stopBtn) return 'stop-button';

        // Check if any response contains 'Creating your image' text
        var lastNode = getLastResponseNode();
        if (lastNode) {
            var text = lastNode.textContent || '';
            if (text.indexOf('Creating your image') !== -1) return 'creating-image';
            if (text.indexOf('Generating image') !== -1) return 'generating-image';
        }

        return false;
    }

    async function waitUntilIdle(label) {
        var waited = 0;
        while (waited < 300) { // Up to 5 minutes
            var reason = isGeminiBusy();
            if (!reason) return true;
            if (waited % 10 === 0) log('Waiting for Gemini to finish (' + reason + ') before ' + label + '...');
            await wait(1000);
            waited++;
        }
        log('Gave up waiting for idle after 5 min, proceeding with ' + label);
        return false;
    }

    // ============================================
    // Core Steps
    // ============================================

    async function fillPrompt(text) {
        log('Filling prompt:', text.substring(0, 60) + '...');

        var input = null;
        for (var i = 0; i < 30; i++) {
            input = getPromptInput();
            if (input) break;
            await wait(500);
        }

        if (!input) {
            log('ERROR: Prompt input not found after 15s');
            return false;
        }

        input.focus();
        await wait(200);

        // Clear existing content
        input.innerHTML = '';
        await wait(100);

        // Insert text (Quill editor format)
        var p = document.createElement('p');
        p.textContent = text;
        input.appendChild(p);

        // Trigger input events
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));

        await wait(300);
        log('Prompt filled successfully');
        return true;
    }

    async function clickSend(snippetCheck) {
        log('Clicking send button...');
        await wait(500);

        var sendBtn = null;
        for (var i = 0; i < 20; i++) {
            sendBtn = getSendButton();
            if (sendBtn && !sendBtn.disabled) break;
            sendBtn = null;
            await wait(300);
        }

        if (!sendBtn) {
            log('ERROR: Send button not found or disabled');
            return false;
        }

        sendBtn.click();
        log('Send clicked');
        
        // Verify it was consumed
        for (var j = 0; j < 10; j++) {
            await wait(500);
            var input = getPromptInput();
            if (!input || input.textContent.trim() === '') {
                log('Prompt verified as sent (input cleared)');
                return true;
            }
            if (snippetCheck && input.textContent.indexOf(snippetCheck) === -1) {
                log('Prompt verified as sent (content changed)');
                return true;
            }
        }
        
        log('WARNING: Input did not clear after 5s. Click may have failed. Retrying click.');
        sendBtn = getSendButton();
        if (sendBtn && !sendBtn.disabled) sendBtn.click();

        return false;
    }

    async function waitForResponse(snapshotBefore) {
        log('Waiting for Gemini to respond...');
        var prevStr = snapshotBefore ? snapshotBefore.lastStr : 'none';

        // Phase 1: Wait for a NEW response to appear (last node snapshot changes)
        log('Waiting for new response element...');
        var newResponseDetected = false;
        for (var w = 0; w < 60; w++) { // Up to 30s for response to start
            await wait(500);
            var currentStr = getLastResponseSnapshotStr();
            if (currentStr !== prevStr && currentStr !== 'none') {
                log('New response detected! (Signatures differ)');
                newResponseDetected = true;
                break;
            }
        }

        if (!newResponseDetected) {
            log('No new response element appeared after 30s, continuing...');
            return true;
        }

        // Phase 2: Wait for the new response to finish (stabilize)
        await wait(2000); // Give it a moment to start streaming

        var stableCount = 0;
        var lastHTML = '';

        for (var i = 0; i < 300; i++) { // Up to 5 minutes
            await wait(1000);

            var lastResponseNode = getLastResponseNode();
            if (!lastResponseNode) continue;

            // Check if Gemini is still busy (Stop button OR 'Creating your image' text)
            var busyReason = isGeminiBusy();
            if (busyReason) {
                stableCount = 0;
                lastHTML = lastResponseNode.innerHTML;
                if (i % 10 === 0) log('Gemini is busy (' + busyReason + ')... waiting.');
                continue;
            }

            // Check for download buttons in the LATEST node only
            var newDownloadBtns = lastResponseNode.querySelectorAll('button[aria-label="Download full size image"]');
            if (newDownloadBtns.length > 0) {
                log('Download button(s) detected in latest response — complete!');
                await wait(2000); // Extra wait for image to fully render
                return true;
            }

            var currentHTML = lastResponseNode.innerHTML;

            if (currentHTML === lastHTML && currentHTML.length > 50) {
                stableCount++;
                if (stableCount >= 8) {
                    log('Latest response stabilized for 8s — assuming complete');
                    return true;
                }
            } else {
                stableCount = 0;
            }
            lastHTML = currentHTML;
        }

        log('Timeout waiting for response (5 min)');
        return true; // Continue anyway
    }

    async function downloadAnyMedia(jobConfig) {
        // Skip if auto-save is disabled
        if (jobConfig.autoSave === false) {
            log('Auto-save disabled, skipping download');
            return false;
        }

        log('Checking for downloadable media...');
        var folder = jobConfig.saveFolder || 'TweetAssist/Gemini';

        var lastNode = getLastResponseNode();
        if (!lastNode) return false;

        var downloadBtns = lastNode.querySelectorAll('button[aria-label="Download full size image"]');
        if (downloadBtns.length > 0) {
            log('Found ' + downloadBtns.length + ' download button(s), clicking each...');
            for (var i = 0; i < downloadBtns.length; i++) {
                downloadBtns[i].click();
                await wait(1000);
            }
            log('Downloads triggered via Gemini built-in buttons');
            return true;
        }

        // Fallback: find image elements
        var images = document.querySelectorAll('model-response img[src^="blob:"], model-response img[src^="https://"]');
        if (images.length > 0) {
            log('Found ' + images.length + ' image(s), requesting download via service worker...');
            for (var i = 0; i < images.length; i++) {
                try {
                    chrome.runtime.sendMessage({
                        action: 'gemini-download-media',
                        url: images[i].src,
                        filename: folder + '/' + (jobConfig.mediaType || 'image') + '_' + Date.now() + '_' + (i + 1) + '.png'
                    });
                    await wait(500);
                } catch (e) {
                    log('Download message error:', e);
                }
            }
            return true;
        }

        log('No downloadable media found on this step');
        return false;
    }

    // ============================================
    // Main Orchestrator — Queue-Based
    // ============================================

    async function processQueue() {
        if (isProcessing) return;
        isProcessing = true;

        try {
            var result = await chrome.storage.local.get(['gemini-media-pending']);
            var job = result['gemini-media-pending'];

            if (!job || !job.queue || job.currentIndex >= job.totalSteps) {
                log('No pending job or queue complete');
                isProcessing = false;
                return;
            }

            // Safety: skip stale jobs (>30 min old without any progress)
            if (Date.now() - job.createdAt > 30 * 60 * 1000 && job.currentIndex === 0) {
                log('Job is stale (>30 min without progress), skipping');
                isProcessing = false;
                return;
            }

            log('Processing job: ' + job.jobId + ' | Step ' + (job.currentIndex + 1) + '/' + job.totalSteps);

            // Save chat URL on first step
            if (job.currentIndex === 0) {
                await updateHistoryChatUrl(job.jobId, window.location.href);
            }

            // Process each remaining step in sequence, all in the same chat
            var idx = job.currentIndex;
            while (idx < job.totalSteps) {
                var promptText = job.queue[idx];
                log('=== Step ' + (idx + 1) + '/' + job.totalSteps + ' ===');
                log('Prompt: ' + promptText.substring(0, 80));

                // Update storage to reflect current progress
                job.currentIndex = idx;
                await chrome.storage.local.set({ 'gemini-media-pending': job });

                // Wait for Gemini to be fully idle before filling next prompt
                await waitUntilIdle('step ' + (idx + 1));

                // Fill prompt
                var filled = await fillPrompt(promptText);
                if (!filled) {
                    log('Failed to fill prompt at step ' + (idx + 1) + ', retrying in 5s...');
                    await wait(5000);
                    isProcessing = false;
                    return processQueue();
                }

                // Snapshot state BEFORE sending
                var snapshotBefore = getPageContentSnapshot();
                log('Snapshot before send: ' + snapshotBefore.lastStr.substring(0, 30));

                // Submit
                var sent = await clickSend(promptText.substring(0, 15));
                if (!sent) {
                    log('Failed to send at step ' + (idx + 1) + ', retrying in 5s...');
                    await wait(5000);
                    isProcessing = false;
                    return processQueue();
                }

                // Wait for NEW response (comparing against snapshot)
                await waitForResponse(snapshotBefore);

                // Try to download any NEW media that appeared in this response
                await downloadAnyMedia(job);

                // Move to next step
                idx++;

                // Update chat URL (may have changed after first message)
                var currentUrl = window.location.href;
                if (currentUrl.indexOf('/app/') !== -1) {
                   job.chatUrl = currentUrl;
                }
                await updateHistoryChatUrl(job.jobId, currentUrl);

                // Brief pause between steps
                if (idx < job.totalSteps) {
                    log('Pausing before next step...');
                    await wait(2000);
                }
            }

            // All steps done
            log('All ' + job.totalSteps + ' steps complete!');
            job.currentIndex = job.totalSteps;
            
            // Final URL capture - ensure we didn't miss it if it changed at the very end
            var finalUrl = window.location.href;
            if (finalUrl.indexOf('/app/') !== -1) {
                job.chatUrl = finalUrl;
            }
            
            await chrome.storage.local.set({ 'gemini-media-pending': job });

            // Final chat URL update in history
            await updateHistoryChatUrl(job.jobId, finalUrl);

        } catch (err) {
            log('Error in processQueue:', err);
        }

        isProcessing = false;
    }

    async function updateHistoryChatUrl(jobId, chatUrl) {
        try {
            // Check if this is a specific thread URL (has an ID after /app/)
            const isThreadUrl = chatUrl.includes('/app/') && chatUrl.split('/app/')[1].length > 2;

            // Update History
            var res = await chrome.storage.local.get(['gemini-media-history']);
            var history = res['gemini-media-history'] || [];
            var item = null;
            for (var i = 0; i < history.length; i++) {
                if (history[i].jobId === jobId) {
                    item = history[i];
                    break;
                }
            }
            if (item) {
                // If it's a thread URL, always update. 
                // If it's the base URL, only set it if we don't have a better one yet.
                if (isThreadUrl || !item.chatUrl) {
                    item.chatUrl = chatUrl;
                    await chrome.storage.local.set({ 'gemini-media-history': history });
                    log('Updated history with chat URL:', chatUrl);
                }
            }

            // ALSO update the pending job state so Telegram notification gets it
            var pendingRes = await chrome.storage.local.get(['gemini-media-pending']);
            var pendingJob = pendingRes['gemini-media-pending'];
            if (pendingJob && pendingJob.jobId === jobId) {
                // Only update if it's a specific thread URL
                if (isThreadUrl) {
                    pendingJob.chatUrl = chatUrl;
                    await chrome.storage.local.set({ 'gemini-media-pending': pendingJob });
                    log('Updated pending job with chat URL:', chatUrl);
                }
            }
        } catch (e) {
            log('Error updating chat URL:', e);
        }
    }

    // ============================================
    // Initialization
    // ============================================

    async function init() {
        log('Content script loaded on Gemini');

        // Wait for page to fully load
        await wait(2000);

        var result = await chrome.storage.local.get(['gemini-media-pending']);
        var job = result['gemini-media-pending'];

        if (job && job.queue && job.currentIndex < job.totalSteps) {
            log('Found pending job:', job.jobId, '(' + (job.totalSteps - job.currentIndex) + ' steps remaining)');
            await processQueue();
        } else {
            log('No pending job found, idle mode');
        }
    }

    if (document.readyState === 'complete') {
        init();
    } else {
        window.addEventListener('load', init);
    }

})();
