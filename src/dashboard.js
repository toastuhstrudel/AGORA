// Tweet Assist Dashboard JavaScript

document.addEventListener('DOMContentLoaded', function () {

    // ============================================
    // Navigation
    // ============================================

    const navItems = document.querySelectorAll('.nav-item[data-section]');
    const sections = document.querySelectorAll('.content-section');

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const sectionId = item.dataset.section;

            // Update nav active state
            document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
            item.classList.add('active');

            // Show corresponding section
            sections.forEach(section => {
                section.classList.remove('active');
                if (section.id === `section-${sectionId}`) {
                    section.classList.add('active');
                }
            });
        });
    });

    // Explicitly handle Launch X button
    document.getElementById('nav-open-x')?.addEventListener('click', (e) => {
        e.preventDefault();
        chrome.tabs.create({ url: 'https://x.com/home' });
    });

    // ============================================
    // Tool Launcher Navigation
    // ============================================

    const toolLauncher = document.getElementById('tool-launcher');
    const toolWorkspace = document.getElementById('tool-workspace');
    const backToLauncherBtn = document.getElementById('back-to-launcher');
    const activeToolName = document.getElementById('active-tool-name');

    const toolNames = {
        'personality-generator': 'AI Personality Generator',
        'url-to-tweets': 'URL → Tweets',
        'gemini-media': 'Gemini Media Generator',
        'thread-composer': 'Thread Composer'
    };

    // Tool card click handlers
    if (toolLauncher && toolWorkspace) {
        toolLauncher.querySelectorAll('.tool-card:not(.coming-soon)').forEach(card => {
            card.addEventListener('click', () => {
                const toolId = card.dataset.tool;

                // Update title
                if (activeToolName && toolNames[toolId]) {
                    activeToolName.textContent = toolNames[toolId];
                }

                // Hide all tool contents, show the selected one
                document.querySelectorAll('.tool-content').forEach(tc => tc.classList.add('hidden'));
                const toolContent = document.getElementById(`tool-${toolId}`);
                if (toolContent) {
                    toolContent.classList.remove('hidden');
                }

                // Show workspace, hide launcher
                toolLauncher.classList.add('hidden');
                toolWorkspace.classList.remove('hidden');
            });
        });
    }

    // Back button
    if (backToLauncherBtn && toolLauncher && toolWorkspace) {
        backToLauncherBtn.addEventListener('click', () => {
            toolWorkspace.classList.add('hidden');
            toolLauncher.classList.remove('hidden');
            // Hide all tool contents
            document.querySelectorAll('.tool-content').forEach(tc => tc.classList.add('hidden'));
        });
    }

    // ============================================
    // Stats Loading
    // ============================================

    function loadStats() {
        chrome.storage.local.get(['daily-stats', 'stats-reset-hour', 'scout-match-count']).then((result) => {
            const resetHour = result['stats-reset-hour'] || 0;
            const now = new Date();
            if (now.getHours() < resetHour) {
                now.setDate(now.getDate() - 1);
            }
            const logicDateKey = `${now.toDateString()}_${resetHour}`;

            const stats = result['daily-stats'];
            let count = 0;
            if (stats && stats.date === logicDateKey) {
                count = stats.count || 0;
            }

            document.getElementById('replies-today').textContent = count;
            document.getElementById('matches-found').textContent = result['scout-match-count'] || 0;
        });
    }

    loadStats();

    // Listen for stats changes
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local') {
            if (changes['daily-stats'] || changes['scout-match-count']) {
                loadStats();
            }
            if (changes['scout-matched-tweets'] || changes['scout-replied-tweets']) {
                loadMatchedTweets();
            }
        }
    });

    // ============================================
    // Auto Scrape Button
    // ============================================

    const autoScrapeBtn = document.getElementById('auto-scrape-btn');

    autoScrapeBtn.addEventListener('click', async () => {
        // Disable button and show loading state
        autoScrapeBtn.disabled = true;
        autoScrapeBtn.classList.add('scraping');
        autoScrapeBtn.textContent = 'Scouting...';

        try {
            // Send message to service worker to start auto-scrape
            await chrome.runtime.sendMessage({ action: 'start-auto-scrape', count: 12 });
        } catch (err) {
            console.error('Auto-scrape error:', err);
        }
    });

    // Listen for scrape complete message
    chrome.runtime.onMessage.addListener((message) => {
        if (message.action === 'auto-scrape-complete') {
            autoScrapeBtn.disabled = false;
            autoScrapeBtn.classList.remove('scraping');
            autoScrapeBtn.textContent = 'Auto Scout';
            loadMatchedTweets();
        }
    });

    // ============================================
    // System Prompt Management
    // ============================================

    const gptQueryInput = document.getElementById('gpt-query');
    const promptSelect = document.getElementById('prompt-select');
    const savePromptBtn = document.getElementById('save-prompt-btn');
    const deletePromptBtn = document.getElementById('delete-prompt-btn');

    function loadPrompts() {
        chrome.storage.local.get(['saved-prompts', 'selected-prompt-id', 'gpt-query']).then(res => {
            const prompts = res['saved-prompts'] || [];
            const selectedId = res['selected-prompt-id'] || 'custom';

            // Clear options except first
            while (promptSelect.options.length > 1) {
                promptSelect.remove(1);
            }

            prompts.forEach((p, index) => {
                const option = document.createElement('option');
                option.value = index;
                option.text = p.name;
                promptSelect.appendChild(option);
            });

            promptSelect.value = selectedId;

            // Load the query text
            if (gptQueryInput) {
                gptQueryInput.value = res['gpt-query'] || "You are a ghostwriter and reply to the user's tweets by talking directly to the person, you must keep it short, exclude hashtags.";
            }
        });
    }

    loadPrompts();

    if (gptQueryInput) {
        gptQueryInput.addEventListener('input', function () {
            chrome.storage.local.set({ 'gpt-query': gptQueryInput.value });
            promptSelect.value = 'custom';
            chrome.storage.local.set({ 'selected-prompt-id': 'custom' });
        });
    }

    promptSelect.addEventListener('change', () => {
        const selected = promptSelect.value;
        chrome.storage.local.set({ 'selected-prompt-id': selected });

        if (selected === 'custom') return;

        chrome.storage.local.get(['saved-prompts']).then(res => {
            const prompts = res['saved-prompts'] || [];
            const index = parseInt(selected);
            if (prompts[index]) {
                gptQueryInput.value = prompts[index].content;
                chrome.storage.local.set({ 'gpt-query': prompts[index].content });
            }
        });
    });

    savePromptBtn.addEventListener('click', () => {
        const content = gptQueryInput.value;
        if (!content.trim()) return alert("Prompt cannot be empty");

        const name = prompt("Enter a name for this prompt:");
        if (!name) return;

        chrome.storage.local.get(['saved-prompts']).then(res => {
            const prompts = res['saved-prompts'] || [];
            prompts.push({ name: name, content: content });
            chrome.storage.local.set({
                'saved-prompts': prompts,
                'selected-prompt-id': prompts.length - 1
            }, () => {
                loadPrompts();
                setTimeout(() => promptSelect.value = prompts.length - 1, 50);
            });
        });
    });

    deletePromptBtn.addEventListener('click', () => {
        const selected = promptSelect.value;
        if (selected === 'custom') return alert("Cannot delete 'Custom' slot.");

        if (confirm("Delete this prompt preset?")) {
            chrome.storage.local.get(['saved-prompts']).then(res => {
                const prompts = res['saved-prompts'] || [];
                const index = parseInt(selected);
                if (index >= 0 && index < prompts.length) {
                    prompts.splice(index, 1);
                    chrome.storage.local.set({
                        'saved-prompts': prompts,
                        'selected-prompt-id': 'custom'
                    }, loadPrompts);
                }
            });
        }
    });

    // ============================================
    // Behavior Toggles
    // ============================================

    const windowCloseCheckbox = document.getElementById('window-close');
    const autoSendCheckbox = document.getElementById('auto-send');

    chrome.storage.local.get(['automatic-window-close', 'auto-send']).then((result) => {
        if (windowCloseCheckbox) {
            windowCloseCheckbox.checked = result['automatic-window-close'] !== false;
        }
        if (autoSendCheckbox) {
            autoSendCheckbox.checked = result['auto-send'] || false;
        }
    });

    windowCloseCheckbox?.addEventListener('change', () => {
        chrome.storage.local.set({ 'automatic-window-close': windowCloseCheckbox.checked });
    });

    autoSendCheckbox?.addEventListener('change', () => {
        chrome.storage.local.set({ 'auto-send': autoSendCheckbox.checked });
    });

    // ============================================
    // AI Provider Settings
    // ============================================

    const providerSelect = document.getElementById('provider-select');
    const quickProviderSelect = document.getElementById('quick-provider-select');
    const openaiConfig = document.getElementById('openai-config');
    const geminiConfig = document.getElementById('gemini-config');
    const xaiConfig = document.getElementById('xai-config');
    const modelsSelect = document.getElementById('models-select');

    function updateProviderUI() {
        const provider = providerSelect.value;

        openaiConfig.classList.add('hidden');
        geminiConfig.classList.add('hidden');
        xaiConfig.classList.add('hidden');

        if (provider === 'gemini') {
            geminiConfig.classList.remove('hidden');
        } else if (provider === 'openai') {
            openaiConfig.classList.remove('hidden');
        } else if (provider === 'xai') {
            xaiConfig.classList.remove('hidden');
        }

        loadModels();
    }

    function handleProviderChange(value) {
        chrome.storage.local.set({ 'selected-provider': value });
        providerSelect.value = value;
        if (quickProviderSelect) quickProviderSelect.value = value;
        updateProviderUI();
    }

    providerSelect.addEventListener('change', (e) => handleProviderChange(e.target.value));

    if (quickProviderSelect) {
        quickProviderSelect.addEventListener('change', (e) => handleProviderChange(e.target.value));
    }

    // Initialize provider selection
    chrome.storage.local.get(['selected-provider']).then((result) => {
        if (result['selected-provider']) {
            providerSelect.value = result['selected-provider'];
            if (quickProviderSelect) quickProviderSelect.value = result['selected-provider'];
            updateProviderUI();
        }
    });

    function loadModels() {
        const provider = providerSelect.value;
        modelsSelect.innerHTML = '';

        if (provider === 'xai') {
            const xaiModels = [
                { id: 'grok-4-1-fast-reasoning', name: 'Grok 4.1 Fast (Reasoning)' },
                { id: 'grok-4-1-fast-non-reasoning', name: 'Grok 4.1 Fast (Non-Reasoning)' },
                { id: 'grok-4-fast-reasoning', name: 'Grok 4 Fast (Reasoning)' },
                { id: 'grok-4-fast-non-reasoning', name: 'Grok 4 Fast (Non-Reasoning)' },
                { id: 'grok-4-0709', name: 'Grok 4 (0709)' },
                { id: 'grok-code-fast-1', name: 'Grok Code Fast' },
                { id: 'grok-3', name: 'Grok 3' },
                { id: 'grok-3-mini', name: 'Grok 3 Mini' },
                { id: 'grok-2-vision-1212', name: 'Grok 2 Vision' }
            ];

            chrome.storage.local.get(['xai-model']).then((res) => {
                const currentModel = res['xai-model'] || 'grok-4-1-fast-non-reasoning';
                xaiModels.forEach(m => {
                    const option = document.createElement('option');
                    option.value = m.id;
                    option.text = m.name;
                    if (m.id === currentModel) option.selected = true;
                    modelsSelect.appendChild(option);
                });
            });
        } else if (provider === 'gemini') {
            const geminiModels = [
                { id: 'gemini-pro-latest', name: 'Gemini Pro Latest (Auto-update)' },
                { id: 'gemini-flash-latest', name: 'Gemini Flash Latest (Auto-update)' },
                { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro' },
                { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash' },
                { id: 'gemini-3.1-flash-lite-preview', name: 'Gemini 3.1 Flash-Lite' },
                { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
                { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
                { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite' }
            ];

            chrome.storage.local.get(['gemini-model']).then((res) => {
                const currentModel = res['gemini-model'] || 'gemini-3.1-pro-preview';
                geminiModels.forEach(m => {
                    const option = document.createElement('option');
                    option.value = m.id;
                    option.text = m.name;
                    if (m.id === currentModel) option.selected = true;
                    modelsSelect.appendChild(option);
                });
            });
        } else if (provider === 'openai') {
            const openaiModels = [
                { id: 'gpt-4o', name: 'GPT-4o' },
                { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
                { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' },
                { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo' }
            ];

            chrome.storage.local.get(['openai-model']).then((res) => {
                const currentModel = res['openai-model'] || 'gpt-3.5-turbo';
                openaiModels.forEach(m => {
                    const option = document.createElement('option');
                    option.value = m.id;
                    option.text = m.name;
                    if (m.id === currentModel) option.selected = true;
                    modelsSelect.appendChild(option);
                });
            });
        }
    }

    // Load saved provider
    chrome.storage.local.get(['ai-provider', 'open-ai-key', 'gemini-api-key', 'xai-api-key', 'gemini-account-index']).then((result) => {
        document.getElementById('api-key').value = result['open-ai-key'] || '';
        document.getElementById('gemini-api-key').value = result['gemini-api-key'] || '';
        document.getElementById('xai-api-key').value = result['xai-api-key'] || '';
        
        const accountIndexInput = document.getElementById('gemini-account-index');
        if (accountIndexInput) {
            accountIndexInput.value = result['gemini-account-index'] || 0;
        }

        providerSelect.value = result['ai-provider'] || 'gemini';
        updateProviderUI();
    });

    providerSelect.addEventListener('change', () => {
        chrome.storage.local.set({ 'ai-provider': providerSelect.value });
        updateProviderUI();
    });

    modelsSelect.addEventListener('change', () => {
        const provider = providerSelect.value;
        const modelKey = provider === 'openai' ? 'openai-model' :
            provider === 'xai' ? 'xai-model' : 'gemini-model';
        chrome.storage.local.set({ [modelKey]: modelsSelect.value });
    });

    // API Key handlers
    document.getElementById('api-key').addEventListener('change', (e) => {
        chrome.storage.local.set({ 'open-ai-key': e.target.value });
    });

    document.getElementById('gemini-api-key').addEventListener('change', (e) => {
        chrome.storage.local.set({ 'gemini-api-key': e.target.value });
    });

    document.getElementById('xai-api-key').addEventListener('change', (e) => {
        chrome.storage.local.set({ 'xai-api-key': e.target.value });
    });

    const geminiAccountIndex = document.getElementById('gemini-account-index');
    if (geminiAccountIndex) {
        geminiAccountIndex.addEventListener('change', (e) => {
            chrome.storage.local.set({ 'gemini-account-index': parseInt(e.target.value) || 0 });
        });
    }

    // Validate buttons
    document.getElementById('validate-button').addEventListener('click', () => {
        const input = document.getElementById('api-key');
        // Simple validation feedback
        input.style.borderColor = input.value ? 'var(--accent-green)' : 'var(--accent-red)';
    });

    document.getElementById('validate-gemini-button').addEventListener('click', () => {
        const input = document.getElementById('gemini-api-key');
        input.style.borderColor = input.value ? 'var(--accent-green)' : 'var(--accent-red)';
    });

    document.getElementById('validate-xai-button').addEventListener('click', () => {
        const input = document.getElementById('xai-api-key');
        input.style.borderColor = input.value ? 'var(--accent-green)' : 'var(--accent-red)';
    });

    // Show/hide API key toggles
    document.getElementById('show-api-key').addEventListener('change', (e) => {
        document.getElementById('api-key').type = e.target.checked ? 'text' : 'password';
    });

    document.getElementById('show-gemini-api-key').addEventListener('change', (e) => {
        document.getElementById('gemini-api-key').type = e.target.checked ? 'text' : 'password';
    });

    document.getElementById('show-xai-api-key').addEventListener('change', (e) => {
        document.getElementById('xai-api-key').type = e.target.checked ? 'text' : 'password';
    });

    // ============================================
    // Stats Reset Hour
    // ============================================

    const resetHourInput = document.getElementById('reset-hour');

    chrome.storage.local.get(['stats-reset-hour']).then((result) => {
        resetHourInput.value = result['stats-reset-hour'] || 0;
    });

    resetHourInput.addEventListener('change', () => {
        let val = parseInt(resetHourInput.value);
        if (val < 0) val = 0;
        if (val > 23) val = 23;
        resetHourInput.value = val;
        chrome.storage.local.set({ 'stats-reset-hour': val });
    });

    // ============================================
    // Scout Settings
    // ============================================

    const scrollSpeedSelect = document.getElementById('scroll-speed');
    const pauseOnMatchCheckbox = document.getElementById('pause-on-match');
    const autoGenerateCheckbox = document.getElementById('auto-generate');
    const highlightMatchesCheckbox = document.getElementById('highlight-matches');
    const soundNotificationCheckbox = document.getElementById('sound-notification');

    chrome.storage.local.get([
        'scout-scroll-speed',
        'scout-pause-on-match',
        'scout-auto-generate',
        'scout-highlight-matches',
        'scout-sound-notification'
    ]).then((result) => {
        scrollSpeedSelect.value = result['scout-scroll-speed'] || 'medium';
        pauseOnMatchCheckbox.checked = result['scout-pause-on-match'] !== false;
        autoGenerateCheckbox.checked = result['scout-auto-generate'] || false;
        highlightMatchesCheckbox.checked = result['scout-highlight-matches'] !== false;
        soundNotificationCheckbox.checked = result['scout-sound-notification'] || false;
    });

    function saveScoutSettings() {
        chrome.storage.local.set({
            'scout-scroll-speed': scrollSpeedSelect.value,
            'scout-pause-on-match': pauseOnMatchCheckbox.checked,
            'scout-auto-generate': autoGenerateCheckbox.checked,
            'scout-highlight-matches': highlightMatchesCheckbox.checked,
            'scout-sound-notification': soundNotificationCheckbox.checked
        });
    }

    scrollSpeedSelect.addEventListener('change', saveScoutSettings);
    pauseOnMatchCheckbox.addEventListener('change', saveScoutSettings);
    autoGenerateCheckbox.addEventListener('change', saveScoutSettings);
    highlightMatchesCheckbox.addEventListener('change', saveScoutSettings);
    soundNotificationCheckbox.addEventListener('change', saveScoutSettings);

    // ============================================
    // Matched Tweets Grid
    // ============================================

    const tweetsGrid = document.getElementById('tweets-grid');
    const emptyState = document.getElementById('empty-state');
    const gridActions = document.getElementById('grid-actions');
    const clearMatchesBtn = document.getElementById('clear-matches-btn');
    const filterStatus = document.getElementById('filter-status');

    // Filter change event
    filterStatus.addEventListener('change', loadMatchedTweets);

    async function loadMatchedTweets() {
        const result = await chrome.storage.local.get(['scout-matched-tweets', 'scout-replied-tweets']);
        let tweets = result['scout-matched-tweets'] || [];
        const repliedTweets = new Set(result['scout-replied-tweets'] || []);

        // Apply filter
        const filter = filterStatus.value;
        if (filter === 'replied') {
            tweets = tweets.filter(t => repliedTweets.has(t.id));
        } else if (filter === 'not-replied') {
            tweets = tweets.filter(t => !repliedTweets.has(t.id));
        }

        if (tweets.length === 0) {
            emptyState.classList.remove('hidden');
            tweetsGrid.innerHTML = '';
            gridActions.classList.add('hidden');
            return;
        }

        emptyState.classList.add('hidden');
        gridActions.classList.remove('hidden');

        // Create Twitter-style embed cards
        tweetsGrid.innerHTML = tweets.map(tweet => {
            const isReplied = repliedTweets.has(tweet.id);

            // Build media HTML
            let mediaHtml = '';
            if (tweet.mediaUrls && tweet.mediaUrls.length > 0) {
                const mediaItems = tweet.mediaUrls.map(media => `
                    <div class="media-item ${media.type}">
                        <img src="${media.url}" alt="${media.type}" loading="lazy" />
                        ${media.type === 'video' ? '<div class="video-overlay">▶</div>' : ''}
                    </div>
                `).join('');
                mediaHtml = `<div class="tweet-media-grid media-count-${tweet.mediaUrls.length}">${mediaItems}</div>`;
            }

            // Get first letter of handle for avatar
            const initial = (tweet.handle || 'U').charAt(0).toUpperCase();

            // Replied badge HTML
            const repliedBadge = isReplied ? '<div class="tweet-replied-badge">✓ Replied</div>' : '';

            return `
                <div class="tweet-embed-card ${isReplied ? 'is-replied' : ''}" data-id="${tweet.id}">
                    <div class="tweet-card-inner">
                        <div class="tweet-embed-header">
                            <div class="tweet-avatar">${initial}</div>
                            <div class="tweet-user-info">
                                <div class="tweet-display-name">${tweet.handle || 'Unknown'}</div>
                                <div class="tweet-handle-row">
                                    <a href="https://x.com/${tweet.handle}" target="_blank">@${tweet.handle}</a>
                                    <span>·</span>
                                    <span>${tweet.age || ''}</span>
                                </div>
                            </div>
                            ${repliedBadge}
                            <div class="tweet-x-logo">𝕏</div>
                        </div>
                        <div class="tweet-content">
                            <p class="tweet-text-full">${escapeHtml(tweet.text || '')}</p>
                            ${tweet.quotedTweet ? `
                            <div class="quoted-tweet-card">
                                <div class="quoted-header">
                                    <div class="quoted-avatar">${(tweet.quotedTweet.handle || 'U').charAt(0).toUpperCase()}</div>
                                    <div class="quoted-info">
                                        <span class="quoted-handle">@${tweet.quotedTweet.handle}</span>
                                    </div>
                                </div>
                                <div class="quoted-text">${escapeHtml(tweet.quotedTweet.text || '')}</div>
                            </div>
                            ` : ''}
                            ${mediaHtml}
                        </div>
                        <div class="tweet-stats-row">
                            ${tweet.views ? `<span>${tweet.views.toLocaleString()} views</span>` : ''}
                        </div>
                        <div class="tweet-actions-row">
                            <a href="https://x.com/${tweet.handle}/status/${tweet.id}" target="_blank" class="tweet-action-btn view">
                                View on X
                            </a>
                            <button class="tweet-action-btn remove" data-remove-id="${tweet.id}">
                                Remove
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        // Add remove button handlers
        document.querySelectorAll('.tweet-action-btn.remove').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.removeId;
                const result = await chrome.storage.local.get(['scout-matched-tweets']);
                const tweets = (result['scout-matched-tweets'] || []).filter(t => t.id !== id);
                await chrome.storage.local.set({ 'scout-matched-tweets': tweets });
                loadMatchedTweets();
            });
        });
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    loadMatchedTweets();

    clearMatchesBtn.addEventListener('click', () => {
        if (confirm('Clear all matched tweets?')) {
            chrome.storage.local.set({ 'scout-matched-tweets': [] });
            loadMatchedTweets();
        }
    });

    // ============================================
    // Calendar Post Composer
    // ============================================

    const composerTextarea = document.querySelector('.composer-textarea');
    const charCountSpan = document.getElementById('char-count');
    const mediaUploadZone = document.getElementById('media-upload-zone');
    const mediaInput = document.getElementById('media-input');
    const schedulePostBtn = document.getElementById('schedule-post-btn');
    const newPostBtn = document.getElementById('new-post-btn');

    // Character counter
    if (composerTextarea && charCountSpan) {
        composerTextarea.addEventListener('input', () => {
            charCountSpan.textContent = composerTextarea.value.length;
        });
    }

    // ============================================
    // Emoji Picker
    // ============================================

    const emojiPickerBtn = document.getElementById('emoji-picker-btn');
    const emojiPickerPanel = document.getElementById('emoji-picker-panel');

    if (emojiPickerBtn && emojiPickerPanel && composerTextarea) {
        // Toggle panel
        emojiPickerBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            emojiPickerPanel.classList.toggle('hidden');
        });

        // Insert emoji on click
        emojiPickerPanel.querySelectorAll('.emoji-item').forEach(item => {
            item.addEventListener('click', () => {
                const emoji = item.textContent;
                const cursorPos = composerTextarea.selectionStart;
                const textBefore = composerTextarea.value.substring(0, cursorPos);
                const textAfter = composerTextarea.value.substring(cursorPos);

                composerTextarea.value = textBefore + emoji + textAfter;
                composerTextarea.focus();
                composerTextarea.selectionStart = composerTextarea.selectionEnd = cursorPos + emoji.length;

                // Update char count
                charCountSpan.textContent = composerTextarea.value.length;
            });
        });

        // Close panel when clicking outside
        document.addEventListener('click', (e) => {
            if (!emojiPickerPanel.contains(e.target) && e.target !== emojiPickerBtn) {
                emojiPickerPanel.classList.add('hidden');
            }
        });
    }

    // Media upload handling
    let pendingMediaBase64 = null;
    let pendingMediaName = null;

    if (mediaUploadZone && mediaInput) {
        // Click to upload
        mediaUploadZone.addEventListener('click', () => {
            mediaInput.click();
        });

        // Drag and drop
        mediaUploadZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            mediaUploadZone.classList.add('drag-over');
        });

        mediaUploadZone.addEventListener('dragleave', () => {
            mediaUploadZone.classList.remove('drag-over');
        });

        mediaUploadZone.addEventListener('drop', (e) => {
            e.preventDefault();
            mediaUploadZone.classList.remove('drag-over');
            const file = e.dataTransfer.files[0];
            if (file && (file.type.startsWith('image/') || file.type.startsWith('video/'))) {
                handleMediaFile(file);
            }
        });

        // File input change
        mediaInput.addEventListener('change', () => {
            const file = mediaInput.files[0];
            if (file) {
                handleMediaFile(file);
            }
        });
    }

    function handleMediaFile(file) {
        if (file.size > 100 * 1024 * 1024) { // 100MB limit
            showToast('File is too large (max 100MB)', 'error');
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            pendingMediaBase64 = reader.result;
            pendingMediaName = file.name;

            let previewHtml = '';
            if (file.type.startsWith('video/')) {
                previewHtml = `
                    <video src="${reader.result}" controls style="max-width: 100%; max-height: 200px; border-radius: 8px;"></video>
                 `;
            } else {
                previewHtml = `
                    <img src="${reader.result}" alt="Preview" style="max-width: 100%; max-height: 200px; border-radius: 8px; object-fit: contain;">
                 `;
            }

            // Show preview
            mediaUploadZone.innerHTML = `
                <div class="media-preview">
                    ${previewHtml}
                    <div class="media-preview-name">${file.name}</div>
                    <button class="remove-media-btn" type="button">✕ Remove</button>
                </div>
            `;

            // Add remove handler
            mediaUploadZone.querySelector('.remove-media-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                clearMediaUpload();
            });
        };
        reader.readAsDataURL(file);
    }

    function clearMediaUpload() {
        pendingMediaBase64 = null;
        pendingMediaName = null;
        mediaUploadZone.innerHTML = `
            <div class="upload-placeholder">
                <span class="upload-icon">🖼️</span>
                <span>Drop media or click to upload</span>
                <span class="upload-hint">Images or Videos up to 100MB</span>
            </div>
        `;
    }

    // Schedule Post button
    if (schedulePostBtn) {
        schedulePostBtn.addEventListener('click', async () => {
            const tweetText = composerTextarea?.value?.trim() || '';
            const scheduleDateInput = document.getElementById('schedule-date');
            const scheduleTimeInput = document.getElementById('schedule-time');

            if (!tweetText && !pendingMediaBase64) {
                alert('Please add some text or an image to post.');
                return;
            }

            // Get scheduled date/time
            const scheduleDate = scheduleDateInput?.value;
            const scheduleTime = scheduleTimeInput?.value;

            if (!scheduleDate || !scheduleTime) {
                alert('Please select a date and time for your scheduled post.');
                return;
            }

            // Parse the scheduled time
            const scheduledDateTime = new Date(`${scheduleDate}T${scheduleTime}`);
            const now = new Date();

            if (scheduledDateTime <= now) {
                alert('Please select a future date and time.');
                return;
            }

            // Create unique post ID
            const postId = `post_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

            // Build post object
            const newPost = {
                id: postId,
                text: tweetText,
                mediaBase64: pendingMediaBase64,
                mediaName: pendingMediaName,
                scheduledTime: scheduledDateTime.getTime(),
                createdAt: Date.now()
            };

            // Get existing scheduled posts and add new one
            const result = await chrome.storage.local.get(['scheduled-posts']);
            const scheduledPosts = result['scheduled-posts'] || [];
            scheduledPosts.push(newPost);
            await chrome.storage.local.set({ 'scheduled-posts': scheduledPosts });

            // Send message to service worker to create alarm
            chrome.runtime.sendMessage({
                action: 'schedule-post-alarm',
                postId: postId,
                scheduledTime: scheduledDateTime.getTime()
            });

            // Clear the form
            if (composerTextarea) composerTextarea.value = '';
            if (charCountSpan) charCountSpan.textContent = '0';
            if (scheduleDateInput) scheduleDateInput.value = '';
            if (scheduleTimeInput) scheduleTimeInput.value = '';
            clearMediaUpload();

            // Refresh the scheduled posts display
            loadScheduledPosts();

            // Update calendar highlights
            highlightDaysWithPosts();

            schedulePostBtn.textContent = '✅ Scheduled!';
            setTimeout(() => {
                schedulePostBtn.innerHTML = '<span>📅</span> Schedule Post';
            }, 2000);
        });
    }

    // New Post button (scrolls to composer or focuses textarea)
    if (newPostBtn && composerTextarea) {
        newPostBtn.addEventListener('click', () => {
            composerTextarea.focus();
            composerTextarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    }

    // ============================================
    // Load and Display Scheduled Posts
    // ============================================

    async function loadScheduledPosts() {
        const postsList = document.querySelector('.posts-list');
        if (!postsList) return;

        const result = await chrome.storage.local.get(['scheduled-posts']);
        const scheduledPosts = result['scheduled-posts'] || [];

        // Sort by scheduled time (soonest first)
        scheduledPosts.sort((a, b) => a.scheduledTime - b.scheduledTime);

        // Filter out past posts (cleanup)
        const now = Date.now();
        const futurePosts = scheduledPosts.filter(p => p.scheduledTime > now);

        if (futurePosts.length === 0) {
            postsList.innerHTML = `
                <div class="empty-posts">
                    <p>No scheduled posts yet. Create one above!</p>
                </div>
            `;
            return;
        }

        // Limit to next 5 posts
        const displayPosts = futurePosts.slice(0, 5);

        postsList.innerHTML = displayPosts.map(post => {
            const dateObj = new Date(post.scheduledTime);
            const dateStr = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            const timeStr = dateObj.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
            const hasMedia = post.mediaBase64 ? '<div class="post-media-preview">🖼️ 1 image attached</div>' : '';

            return `
                <div class="scheduled-post-card" data-post-id="${post.id}">
                    <div class="post-time">
                        <span class="post-date">${dateStr}</span>
                        <span class="post-hour">${timeStr}</span>
                    </div>
                    <div class="post-content">
                        <p>${escapeHtml(post.text || '').substring(0, 100)}${post.text?.length > 100 ? '...' : ''}</p>
                        ${hasMedia}
                    </div>
                    <div class="post-actions">
                        <button class="icon-btn post-now-btn" title="Post Now">🚀</button>
                        <button class="icon-btn danger delete-post-btn" title="Delete">🗑️</button>
                    </div>
                </div>
            `;
        }).join('');

        // Add event listeners for post actions
        postsList.querySelectorAll('.delete-post-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const card = e.target.closest('.scheduled-post-card');
                const postId = card.dataset.postId;

                showConfirm('Delete Post', 'Are you sure you want to delete this scheduled post?', async () => {
                    await deleteScheduledPost(postId);
                    loadScheduledPosts();
                });
            });
        });

        postsList.querySelectorAll('.post-now-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const card = e.target.closest('.scheduled-post-card');
                const postId = card.dataset.postId;
                await postNow(postId);
            });
        });
    }

    async function deleteScheduledPost(postId) {
        const result = await chrome.storage.local.get(['scheduled-posts']);
        let scheduledPosts = result['scheduled-posts'] || [];
        scheduledPosts = scheduledPosts.filter(p => p.id !== postId);
        await chrome.storage.local.set({ 'scheduled-posts': scheduledPosts });

        // Also clear the alarm
        chrome.runtime.sendMessage({ action: 'cancel-post-alarm', postId: postId });
    }

    async function postNow(postId) {
        const result = await chrome.storage.local.get(['scheduled-posts']);
        const scheduledPosts = result['scheduled-posts'] || [];
        const post = scheduledPosts.find(p => p.id === postId);

        if (!post) {
            alert('Post not found.');
            return;
        }

        // Store as pending post and open compose
        await chrome.storage.local.set({
            'pending-post': {
                text: post.text,
                mediaBase64: post.mediaBase64,
                mediaName: post.mediaName,
                timestamp: Date.now()
            }
        });

        // Add to posted history BEFORE removing
        const historyResult = await chrome.storage.local.get(['posted-history']);
        const postedHistory = historyResult['posted-history'] || [];
        postedHistory.push({
            ...post,
            postedAt: Date.now()
        });
        await chrome.storage.local.set({ 'posted-history': postedHistory });

        // Remove from scheduled posts
        await deleteScheduledPost(postId);
        loadScheduledPosts();
        loadPostedHistory();

        // Open compose window
        chrome.runtime.sendMessage({ action: 'open-compose-window' });
    }

    // ============================================
    // Load and Display Posted History (filtered by date)
    // ============================================

    let selectedDate = null;

    async function loadPostedHistory(filterDate = null) {
        const historySection = document.querySelector('.posted-history');
        const historyList = document.querySelector('.history-list');
        if (!historyList || !historySection) return;

        // Hide if no date selected
        if (!filterDate) {
            historySection.style.display = 'none';
            return;
        }

        historySection.style.display = 'block';

        const result = await chrome.storage.local.get(['posted-history', 'scheduled-posts']);
        const postedHistory = result['posted-history'] || [];
        const scheduledPosts = result['scheduled-posts'] || [];

        // Filter posted history by selected date
        const filteredPosted = postedHistory.filter(post => {
            const postDate = new Date(post.postedAt);
            return postDate.toDateString() === filterDate.toDateString();
        });

        // Filter scheduled posts by selected date
        const filteredScheduled = scheduledPosts.filter(post => {
            const postDate = new Date(post.scheduledTime);
            return postDate.toDateString() === filterDate.toDateString();
        });

        // Update header with selected date
        const header = historySection.querySelector('.upcoming-header');
        if (header) {
            const dateStr = filterDate.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
            header.textContent = `📜 Posts on ${dateStr}`;
        }

        // Combine and sort by time
        const allPosts = [];

        // Add scheduled posts with a type marker
        filteredScheduled.forEach(post => {
            allPosts.push({ ...post, _type: 'scheduled', _time: post.scheduledTime });
        });

        // Add posted history with a type marker
        filteredPosted.forEach(post => {
            allPosts.push({ ...post, _type: 'posted', _time: post.postedAt });
        });

        // Sort by time (earliest first)
        allPosts.sort((a, b) => a._time - b._time);

        if (allPosts.length === 0) {
            historyList.innerHTML = `
                <div class="empty-posts">
                    <p>No posts on this day.</p>
                </div>
            `;
            return;
        }

        historyList.innerHTML = allPosts.map(post => {
            const dateObj = new Date(post._time);
            const timeStr = dateObj.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
            const hasMedia = post.mediaBase64 ? '<div class="post-media-preview">🖼️ 1 media attached</div>' : '';

            if (post._type === 'scheduled') {
                // Scheduled post card
                return `
                    <div class="scheduled-post-card" data-post-id="${post.id}">
                        <div class="post-time">
                            <span class="post-hour">${timeStr}</span>
                            <span class="scheduled-badge">⏰ Scheduled</span>
                        </div>
                        <div class="post-content">
                            <p>${escapeHtml(post.text || '').substring(0, 100)}${post.text?.length > 100 ? '...' : ''}</p>
                            ${hasMedia}
                        </div>
                        <div class="post-actions">
                            <button class="icon-btn post-now-btn" title="Post Now">🚀</button>
                            <button class="icon-btn danger delete-post-btn" title="Delete">🗑️</button>
                        </div>
                    </div>
                `;
            } else {
                // Posted history card
                return `
                    <div class="scheduled-post-card posted" data-post-id="${post.id}">
                        <div class="post-time">
                            <span class="post-hour">${timeStr}</span>
                        </div>
                        <div class="post-content">
                            <p>${escapeHtml(post.text || '').substring(0, 100)}${post.text?.length > 100 ? '...' : ''}</p>
                            ${hasMedia}
                        </div>
                        <div class="post-actions">
                            <span class="posted-badge">✅ Posted</span>
                            <button class="icon-btn danger delete-history-btn" title="Remove from history">🗑️</button>
                        </div>
                    </div>
                `;
            }
        }).join('');

        // Add delete handlers for posted history
        historyList.querySelectorAll('.delete-history-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const card = e.target.closest('.scheduled-post-card');
                const postId = card.dataset.postId;
                showConfirm('Remove from History', 'Remove this post from history?', async () => {
                    const result = await chrome.storage.local.get(['posted-history']);
                    let history = result['posted-history'] || [];
                    history = history.filter(p => p.id !== postId);
                    await chrome.storage.local.set({ 'posted-history': history });
                    loadPostedHistory(selectedDate);
                });
            });
        });

        // Add delete handlers for scheduled posts
        historyList.querySelectorAll('.delete-post-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const card = e.target.closest('.scheduled-post-card');
                const postId = card.dataset.postId;
                showConfirm('Delete Post', 'Delete this scheduled post?', async () => {
                    await deleteScheduledPost(postId);
                    loadPostedHistory(selectedDate);
                    loadScheduledPosts();
                    highlightDaysWithPosts();
                });
            });
        });

        // Add post-now handlers for scheduled posts
        historyList.querySelectorAll('.post-now-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const card = e.target.closest('.scheduled-post-card');
                const postId = card.dataset.postId;
                await postNow(postId);
            });
        });
    }

    // ============================================
    // Calendar Day Click Handlers
    // ============================================

    function setupCalendarDayClicks() {
        const calendarDays = document.querySelectorAll('.calendar-day:not(.other-month)');

        calendarDays.forEach(day => {
            day.addEventListener('click', () => {
                // Remove selection from other days
                document.querySelectorAll('.calendar-day').forEach(d => d.classList.remove('selected'));

                // Select this day
                day.classList.add('selected');

                // Get the day number
                const dayNumber = parseInt(day.querySelector('.day-number')?.textContent || '1');

                // Get current month/year from the title
                const monthTitle = document.getElementById('calendar-month-title')?.textContent || 'January 2026';
                const [monthName, yearStr] = monthTitle.split(' ');
                const year = parseInt(yearStr);
                const monthIndex = new Date(`${monthName} 1, ${year}`).getMonth();

                // Create date object for selected day
                selectedDate = new Date(year, monthIndex, dayNumber);

                // POPULATE COMPOSER DATE
                // Format: YYYY-MM-DD
                const yyyy = year;
                const mm = String(monthIndex + 1).padStart(2, '0');
                const dd = String(dayNumber).padStart(2, '0');
                const dateStr = `${yyyy}-${mm}-${dd}`;

                const dateInput = document.getElementById('schedule-date');
                if (dateInput) {
                    dateInput.value = dateStr;
                }

                // Load history for that date
                loadPostedHistory(selectedDate);
            });
        });
    }

    // ============================================
    // Highlight Days with Posts (dynamic)
    // ============================================

    async function highlightDaysWithPosts() {
        const result = await chrome.storage.local.get(['scheduled-posts', 'posted-history']);
        const scheduledPosts = result['scheduled-posts'] || [];
        const postedHistory = result['posted-history'] || [];

        // Get current month/year from calendar title
        const monthTitle = document.getElementById('calendar-month-title')?.textContent || 'January 2026';
        const [monthName, yearStr] = monthTitle.split(' ');
        const year = parseInt(yearStr);
        const monthIndex = new Date(`${monthName} 1, ${year}`).getMonth();

        // Count posts per day
        const postsPerDay = {};

        // Check scheduled posts
        scheduledPosts.forEach(post => {
            const date = new Date(post.scheduledTime);
            if (date.getMonth() === monthIndex && date.getFullYear() === year) {
                const day = date.getDate();
                postsPerDay[day] = (postsPerDay[day] || 0) + 1;
            }
        });

        // Check posted history
        postedHistory.forEach(post => {
            const date = new Date(post.postedAt);
            if (date.getMonth() === monthIndex && date.getFullYear() === year) {
                const day = date.getDate();
                postsPerDay[day] = (postsPerDay[day] || 0) + 1;
            }
        });

        // Update calendar days
        const calendarDays = document.querySelectorAll('.calendar-day:not(.other-month)');
        calendarDays.forEach(dayEl => {
            const dayNumber = parseInt(dayEl.querySelector('.day-number')?.textContent || '0');

            // Remove existing indicators
            dayEl.classList.remove('has-posts');
            const existingIndicator = dayEl.querySelector('.day-posts');
            if (existingIndicator) existingIndicator.remove();

            // Add if has posts
            if (postsPerDay[dayNumber]) {
                dayEl.classList.add('has-posts');
                const count = postsPerDay[dayNumber];
                const indicator = document.createElement('div');
                indicator.className = 'day-posts';
                indicator.innerHTML = `<div class="post-indicator">🐦 ${count} post${count > 1 ? 's' : ''}</div>`;
                dayEl.appendChild(indicator);
            }
        });
    }

    // Load scheduled posts on page load
    loadScheduledPosts();

    // Setup calendar day click handlers
    setupCalendarDayClicks();

    // Hide history by default (no date selected)
    loadPostedHistory(null);

    // Highlight days with posts
    highlightDaysWithPosts();

    // Mark today on the calendar
    markTodayOnCalendar();

    // ============================================
    // Mark Today on Calendar (dynamic)
    // ============================================

    function markTodayOnCalendar() {
        const today = new Date();
        const todayDay = today.getDate();
        const todayMonth = today.getMonth();
        const todayYear = today.getFullYear();

        // Get current calendar month/year
        const monthTitle = document.getElementById('calendar-month-title')?.textContent || 'January 2026';
        const [monthName, yearStr] = monthTitle.split(' ');
        const calendarYear = parseInt(yearStr);
        const calendarMonth = new Date(`${monthName} 1, ${calendarYear}`).getMonth();

        // Only mark if viewing current month
        if (calendarMonth !== todayMonth || calendarYear !== todayYear) {
            return;
        }

        // Find and mark today's day
        const calendarDays = document.querySelectorAll('.calendar-day:not(.other-month)');
        calendarDays.forEach(dayEl => {
            const dayNumber = parseInt(dayEl.querySelector('.day-number')?.textContent || '0');

            // Remove existing today markers
            dayEl.classList.remove('today');
            const existingLabel = dayEl.querySelector('.today-label');
            if (existingLabel) existingLabel.remove();

            // Add today marker
            if (dayNumber === todayDay) {
                dayEl.classList.add('today');
                const label = document.createElement('div');
                label.className = 'today-label';
                label.textContent = 'Today';
                dayEl.appendChild(label);
            }
        });
    }

    // ============================================    // Calendar Navigation
    function setupCalendarNavigation() {
        const prevBtn = document.getElementById('prev-month');
        const nextBtn = document.getElementById('next-month');
        const monthTitle = document.getElementById('calendar-month-title');

        if (prevBtn && nextBtn && monthTitle) {
            prevBtn.addEventListener('click', () => changeMonth(-1));
            nextBtn.addEventListener('click', () => changeMonth(1));
        }
    }

    function changeMonth(delta) {
        const monthTitle = document.getElementById('calendar-month-title');
        const [monthName, yearStr] = monthTitle.textContent.split(' ');
        const currentData = new Date(`${monthName} 1, ${yearStr}`);

        currentData.setMonth(currentData.getMonth() + delta);

        const newMonthName = currentData.toLocaleString('default', { month: 'long' });
        const newYear = currentData.getFullYear();

        monthTitle.textContent = `${newMonthName} ${newYear}`;

        // Re-render logic would go here, usually by updating the grid
        // Since the grid is static/server-side or client-side rendered, 
        // we need a renderCalendarGrid(date) function. 
        // The current code SEEMS to rely on existing grid.
        // I will assume I need to implement a basic `renderCalendarGrid` or assume it exists.
        // Actually, looking at the code, there IS NO grid renderer visible yet.
        // The user says "nav arrows... move to next month".
        // I must implement `renderCalendarGrid` to redraw `.calendar-grid` days.

        renderCalendarGrid(currentData);
        highlightDaysWithPosts();
        markTodayOnCalendar();
    }

    // Basic Calendar Renderer (since it seems missing or hidden)
    function renderCalendarGrid(date) {
        const grid = document.querySelector('.calendar-grid');
        grid.innerHTML = ''; // Clear

        const year = date.getFullYear();
        const month = date.getMonth();

        const firstDay = new Date(year, month, 1);
        const lastDay = new Date(year, month + 1, 0);

        const daysInMonth = lastDay.getDate();
        const startDayOfWeek = firstDay.getDay(); // 0 = Sunday

        // Previous month filler
        const prevMonthLastDay = new Date(year, month, 0).getDate();
        for (let i = startDayOfWeek - 1; i >= 0; i--) {
            const d = prevMonthLastDay - i;
            grid.innerHTML += `<div class="calendar-day other-month"><span class="day-number">${d}</span></div>`;
        }

        // Current month
        for (let i = 1; i <= daysInMonth; i++) {
            grid.innerHTML += `
                <div class="calendar-day">
                    <span class="day-number">${i}</span>
                </div>
            `;
        }

        // Next month filler
        const totalSlots = grid.children.length;
        const remaining = 42 - totalSlots; // 6 rows of 7
        for (let i = 1; i <= remaining; i++) {
            grid.innerHTML += `<div class="calendar-day other-month"><span class="day-number">${i}</span></div>`;
        }

        // Re-attach listeners
        setupCalendarDayClicks();
    }

    setupCalendarNavigation();

    // Missed Posts Management
    // ============================================

    async function loadMissedPosts() {
        const missedSection = document.getElementById('missed-posts-section');
        const missedList = document.querySelector('.missed-posts-list');
        if (!missedSection || !missedList) return;

        const result = await chrome.storage.local.get(['missed-posts']);
        const missedPosts = result['missed-posts'] || [];

        // Hide section if no missed posts
        if (missedPosts.length === 0) {
            missedSection.style.display = 'none';
            return;
        }

        missedSection.style.display = 'block';

        // Sort by missed time (most recent first)
        missedPosts.sort((a, b) => b.missedAt - a.missedAt);

        missedList.innerHTML = missedPosts.map(post => {
            const originalDate = new Date(post.originalScheduledTime || post.scheduledTime);
            const dateStr = originalDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            const timeStr = originalDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
            const hasMedia = post.mediaBase64 ? '<div class="post-media-preview">🖼️ 1 image attached</div>' : '';

            return `
                <div class="scheduled-post-card missed" data-post-id="${post.id}">
                    <div class="post-time">
                        <span class="post-date">${dateStr}</span>
                        <span class="post-hour">${timeStr}</span>
                        <span class="missed-badge">⚠️ Missed</span>
                    </div>
                    <div class="post-content">
                        <p>${escapeHtml(post.text || '').substring(0, 100)}${post.text?.length > 100 ? '...' : ''}</p>
                        ${hasMedia}
                    </div>
                    <div class="post-actions">
                        <button class="reschedule-btn" data-post-id="${post.id}" title="Reschedule">
                            🔄 Reschedule
                        </button>
                        <button class="icon-btn danger delete-missed-btn" title="Delete">🗑️</button>
                    </div>
                </div>
            `;
        }).join('');

        // Add event listeners
        missedList.querySelectorAll('.reschedule-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const postId = e.target.closest('.reschedule-btn').dataset.postId;
                openRescheduleModal(postId);
            });
        });

        missedList.querySelectorAll('.delete-missed-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const card = e.target.closest('.scheduled-post-card');
                const postId = card.dataset.postId;
                if (confirm('Delete this missed post?')) {
                    await deleteMissedPost(postId);
                    loadMissedPosts();
                }
            });
        });
    }

    async function deleteMissedPost(postId) {
        const result = await chrome.storage.local.get(['missed-posts']);
        let missedPosts = result['missed-posts'] || [];
        missedPosts = missedPosts.filter(p => p.id !== postId);
        await chrome.storage.local.set({ 'missed-posts': missedPosts });
    }

    function openRescheduleModal(postId) {
        // Create modal overlay
        const overlay = document.createElement('div');
        overlay.className = 'reschedule-modal-overlay';
        overlay.innerHTML = `
            <div class="reschedule-modal">
                <h3>📅 Reschedule Post</h3>
                <div class="form-group">
                    <label>New Date</label>
                    <input type="date" id="reschedule-date" class="schedule-date">
                </div>
                <div class="form-group">
                    <label>New Time</label>
                    <input type="time" id="reschedule-time" class="schedule-time">
                </div>
                <div class="reschedule-modal-actions">
                    <button class="btn-secondary" id="cancel-reschedule">Cancel</button>
                    <button class="btn-primary" id="confirm-reschedule">Reschedule</button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        // Set default values to tomorrow at 9am
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(9, 0, 0, 0);

        const dateInput = overlay.querySelector('#reschedule-date');
        const timeInput = overlay.querySelector('#reschedule-time');

        dateInput.value = tomorrow.toISOString().split('T')[0];
        timeInput.value = '09:00';

        // Event listeners
        overlay.querySelector('#cancel-reschedule').addEventListener('click', () => {
            overlay.remove();
        });

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        });

        overlay.querySelector('#confirm-reschedule').addEventListener('click', async () => {
            const newDate = dateInput.value;
            const newTime = timeInput.value;

            if (!newDate || !newTime) {
                alert('Please select a date and time.');
                return;
            }

            const newDateTime = new Date(`${newDate}T${newTime}`);
            const now = new Date();

            if (newDateTime <= now) {
                alert('Please select a future date and time.');
                return;
            }

            await reschedulePost(postId, newDateTime.getTime());
            overlay.remove();
        });
    }

    async function reschedulePost(postId, newScheduledTime) {
        // Get the missed post
        const result = await chrome.storage.local.get(['missed-posts', 'scheduled-posts']);
        const missedPosts = result['missed-posts'] || [];
        const scheduledPosts = result['scheduled-posts'] || [];

        const post = missedPosts.find(p => p.id === postId);
        if (!post) {
            alert('Post not found.');
            return;
        }

        // Create new post ID to avoid conflicts
        const newPostId = `post_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // Create new scheduled post
        const newPost = {
            id: newPostId,
            text: post.text,
            mediaBase64: post.mediaBase64,
            mediaName: post.mediaName,
            scheduledTime: newScheduledTime,
            createdAt: Date.now()
        };

        // Add to scheduled posts
        scheduledPosts.push(newPost);
        await chrome.storage.local.set({ 'scheduled-posts': scheduledPosts });

        // Remove from missed posts
        const updatedMissedPosts = missedPosts.filter(p => p.id !== postId);
        await chrome.storage.local.set({ 'missed-posts': updatedMissedPosts });

        // Create alarm for new post
        chrome.runtime.sendMessage({
            action: 'schedule-post-alarm',
            postId: newPostId,
            scheduledTime: newScheduledTime
        });

        // Refresh displays
        loadScheduledPosts();
        loadMissedPosts();
        highlightDaysWithPosts();

        // Show confirmation
        const dateStr = new Date(newScheduledTime).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
        });
        alert(`Post rescheduled for ${dateStr}`);
    }

    // Load missed posts on page load
    loadMissedPosts();

    // ============================================
    // AI Personality Manager
    // ============================================

    const personalitiesList = document.getElementById('personalities-list');
    const newPersonaHandleInput = document.getElementById('new-persona-handle');
    const startScanBtn = document.getElementById('start-scan-btn');
    const scanProgress = document.getElementById('scan-progress');
    const scanStatusText = document.getElementById('scan-status-text');
    const refreshPersonalitiesBtn = document.getElementById('refresh-personalities-btn');

    // Load Personalities
    async function loadPersonalities() {
        const result = await chrome.storage.local.get(['ai-personalities']);
        const personalities = result['ai-personalities'] || [];
        renderPersonalities(personalities);
        updateGeneratorDropdown(personalities);
    }

    function renderPersonalities(personalities) {
        if (!personalitiesList) return;

        if (personalities.length === 0) {
            personalitiesList.innerHTML = '<div class="empty-personalities">No personalities yet. Create one below!</div>';
            return;
        }

        personalitiesList.innerHTML = personalities.map(p => {
            let iconHtml;
            if (p.profilePic) {
                iconHtml = `<img src="${p.profilePic}" alt="${p.name}" class="personality-icon-img">`;
            } else {
                const letter = p.name.replace('@', '').charAt(0).toUpperCase();
                iconHtml = `<div class="personality-icon-letter">${letter}</div>`;
            }

            return `
            <div class="personality-item" data-id="${p.id}">
                <div class="personality-icon">${iconHtml}</div>
                <div class="personality-info">
                    <div class="personality-name">${p.name}</div>
                    <div class="personality-meta">${p.tweetCount} tweets • ${new Date(p.createdAt).toLocaleDateString()}</div>
                </div>
                <button class="icon-btn danger delete-persona-btn" title="Delete">🗑️</button>
            </div>
        `;
        }).join('');

        // Add delete listeners
        personalitiesList.querySelectorAll('.delete-persona-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.closest('.personality-item').dataset.id;
                showConfirm('Delete Personality', 'Are you sure you want to delete this AI personality?', async () => {
                    await deletePersonality(id);
                });
            });
        });
    }

    function updateGeneratorDropdown(personalities) {
        const select = document.getElementById('generator-persona-select');
        if (!select) return;

        // Keep default option
        const defaultOption = select.options[0];
        select.innerHTML = '';
        select.appendChild(defaultOption);

        personalities.forEach(p => {
            const option = document.createElement('option');
            option.value = p.id;
            option.text = p.name;
            select.appendChild(option);
        });

        // Enable/disable generator button
        const generateBtn = document.getElementById('generate-tweets-btn');
        if (generateBtn) {
            // Check if valid options exist
            select.addEventListener('change', () => {
                generateBtn.disabled = !select.value;
            });
        }
    }

    async function deletePersonality(id) {
        const result = await chrome.storage.local.get(['ai-personalities']);
        let personalities = result['ai-personalities'] || [];
        personalities = personalities.filter(p => p.id !== id);
        await chrome.storage.local.set({ 'ai-personalities': personalities });
        loadPersonalities();
    }

    // Handle Profile Scan
    if (startScanBtn) {
        startScanBtn.addEventListener('click', async () => {
            const handleRaw = newPersonaHandleInput.value.trim();
            if (!handleRaw) {
                alert('Please enter a Twitter handle or URL.');
                return;
            }

            // Extract handle from URL if needed
            let handle = handleRaw;
            if (handle.includes('x.com/') || handle.includes('twitter.com/')) {
                handle = handle.split('/').pop().split('?')[0];
            }
            if (handle.startsWith('@')) handle = handle.substring(1);

            const scanDepth = document.querySelector('input[name="scan-depth"]:checked').value;

            // UI Loading State
            startScanBtn.disabled = true;
            scanProgress.classList.remove('hidden');
            scanStatusText.textContent = `Opening @${handle}...`;

            try {
                // message service worker
                const response = await chrome.runtime.sendMessage({
                    action: 'start-profile-scan',
                    handle: handle,
                    count: parseInt(scanDepth)
                });

                if (response && response.success && response.tweets && response.tweets.length > 0) {
                    scanStatusText.textContent = 'Training AI...';

                    // Create new personality
                    const newPersona = {
                        id: `ai_${Date.now()}`,
                        name: `@${handle}`,
                        handle: handle,
                        tweets: response.tweets,
                        profilePic: response.profilePic,
                        tweetCount: response.tweets.length,
                        createdAt: Date.now()
                    };

                    // Save
                    const result = await chrome.storage.local.get(['ai-personalities']);
                    const personalities = result['ai-personalities'] || [];
                    personalities.push(newPersona);
                    await chrome.storage.local.set({ 'ai-personalities': personalities });

                    // Reset UI
                    scanStatusText.textContent = 'Success!';
                    setTimeout(() => {
                        scanProgress.classList.add('hidden');
                        startScanBtn.disabled = false;
                        newPersonaHandleInput.value = '';
                        loadPersonalities();
                        showToast(`Successfully created personality for @${handle} with ${response.tweets.length} tweets.`, 'success');
                    }, 1000);

                } else {
                    throw new Error(response.error || 'No tweets found or scan failed.');
                }

            } catch (err) {
                console.error(err);
                showToast('Scan failed: ' + err.message, 'error');
                startScanBtn.disabled = false;
                scanProgress.classList.add('hidden');
            }
        });
    }

    if (refreshPersonalitiesBtn) {
        refreshPersonalitiesBtn.addEventListener('click', loadPersonalities);
    }

    // ============================================
    // AI Tweet Generator
    // ============================================

    const generateTweetsBtn = document.getElementById('generate-tweets-btn');
    const generatorTopic = document.getElementById('generator-topic');
    const generatorVibe = document.getElementById('generator-vibe');
    const generatorPersonaSelect = document.getElementById('generator-persona-select');
    const generatedResults = document.getElementById('generated-results');
    const generatedCardsContainer = document.getElementById('generated-cards-container');

    // Load Generated Drafts on Init
    loadGeneratedDrafts();

    async function loadGeneratedDrafts() {
        const result = await chrome.storage.local.get(['generated-drafts']);
        const drafts = result['generated-drafts'] || [];
        if (drafts.length > 0) {
            generatedResults.classList.remove('hidden');
            renderGeneratedDrafts(drafts);
        }
    }

    // Helper to render drafts
    function renderGeneratedDrafts(drafts) {
        generatedCardsContainer.className = 'tweets-grid';

        // Render draft cards
        generatedCardsContainer.innerHTML = drafts.map(draft => {
            const color = getColorForString(draft.personaHandle || 'unknown');
            const scheduledClass = draft.scheduled ? 'is-scheduled' : '';
            return `
                <div class="generated-card ${scheduledClass}" data-id="${draft.id}">
                    <button class="delete-generated-btn" title="Delete Draft">×</button>
                    <div class="generated-persona-badge" style="background: ${color}">
                        ${draft.personaHandle || '@Unknown'}
                    </div>
                    ${draft.scheduled ? '<div class="scheduled-badge">Scheduled</div>' : ''}

                    <textarea class="generated-content-edit" spellcheck="false">${escapeHtml(draft.text)}</textarea>

                    <div class="generated-card-actions">
                        <button class="btn-primary small schedule-generated-btn">
                            📅 Schedule
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        // Attach Listeners
        generatedCardsContainer.querySelectorAll('.generated-card').forEach(card => {
            const id = card.dataset.id;
            const textarea = card.querySelector('.generated-content-edit');

            // Save on Edit (Debounced)
            textarea.addEventListener('input', () => {
                updateDraftText(id, textarea.value);
            });

            // Schedule
            card.querySelector('.schedule-generated-btn').addEventListener('click', () => {
                scheduleDraft(id, textarea.value);
            });

            // Delete
            card.querySelector('.delete-generated-btn').addEventListener('click', () => {
                showConfirm('Delete Content', 'Are you sure you want to delete this generated tweet?', async () => {
                    await deleteDraft(id);
                });
            });
        });
    }

    // Storage Actions
    async function updateDraftText(id, newText) {
        const result = await chrome.storage.local.get(['generated-drafts']);
        const drafts = result['generated-drafts'] || [];
        const index = drafts.findIndex(d => d.id === id);
        if (index !== -1) {
            drafts[index].text = newText;
            await chrome.storage.local.set({ 'generated-drafts': drafts });
        }
    }

    async function deleteDraft(id) {
        const result = await chrome.storage.local.get(['generated-drafts']);
        let drafts = result['generated-drafts'] || [];
        drafts = drafts.filter(d => d.id !== id);
        await chrome.storage.local.set({ 'generated-drafts': drafts });

        // UI Update
        const card = document.querySelector(`.generated-card[data-id="${id}"]`);
        if (card) {
            card.style.opacity = '0';
            setTimeout(() => card.remove(), 300);
        }
        if (drafts.length === 0) generatedResults.classList.add('hidden');
    }

    function scheduleDraft(id, text) {
        // Mark as scheduled in storage
        chrome.storage.local.get(['generated-drafts']).then(async (result) => {
            const drafts = result['generated-drafts'] || [];
            const index = drafts.findIndex(d => d.id === id);
            if (index !== -1) {
                drafts[index].scheduled = true;
                await chrome.storage.local.set({ 'generated-drafts': drafts });

                // Update UI visually
                const card = document.querySelector(`.generated-card[data-id="${id}"]`);
                if (card) {
                    card.classList.add('is-scheduled');
                    if (!card.querySelector('.scheduled-badge')) {
                        const badge = document.createElement('div');
                        badge.className = 'scheduled-badge';
                        badge.textContent = 'Scheduled';
                        card.insertBefore(badge, card.querySelector('.generated-content-edit'));
                    }
                }
            }
        });

        // Use existing navigation logic
        document.querySelector('.nav-item[data-section="calendar"]').click();
        const composer = document.querySelector('.composer-textarea');
        if (composer) {
            composer.value = text;
            composer.dispatchEvent(new Event('input', { bubbles: true }));
            composer.focus();
        }
    }

    // Color Hash
    function getColorForString(str) {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = str.charCodeAt(i) + ((hash << 5) - hash);
        }
        const c = (hash & 0x00FFFFFF).toString(16).toUpperCase();
        return '#' + "00000".substring(0, 6 - c.length) + c;
    }

    // Modal Helper
    function showConfirm(title, message, onConfirm) {
        const modal = document.getElementById('confirm-modal');
        if (!modal) {
            if (confirm(message)) onConfirm(); // Fallback
            return;
        }

        const titleEl = document.getElementById('confirm-title');
        const msgEl = document.getElementById('confirm-message');
        const okBtn = document.getElementById('confirm-ok-btn');
        const cancelBtn = document.getElementById('confirm-cancel-btn');

        titleEl.textContent = title;
        msgEl.textContent = message;

        const close = () => {
            modal.classList.add('hidden');
            okBtn.onclick = null;
            cancelBtn.onclick = null;
        };

        modal.classList.remove('hidden');

        okBtn.onclick = () => {
            onConfirm();
            close();
        };

        cancelBtn.onclick = close;

        // Close on outside click
        modal.onclick = (e) => {
            if (e.target === modal) close();
        };
    }

    if (generateTweetsBtn) {
        generateTweetsBtn.addEventListener('click', async () => {
            const personaId = generatorPersonaSelect.value;
            const topic = generatorTopic.value.trim();
            const vibe = generatorVibe.value;

            if (!personaId || !topic) {
                showToast('Please select a personality and enter a topic.', 'error');
                return;
            }

            // Loading state
            generateTweetsBtn.disabled = true;
            generateTweetsBtn.innerHTML = '<span class="spinner-small"></span> Generating...';
            // Don't hide results, just append/prepend later

            try {
                // Get personality data
                const result = await chrome.storage.local.get(['ai-personalities']);
                const personalities = result['ai-personalities'] || [];
                const persona = personalities.find(p => p.id === personaId);

                if (!persona) throw new Error('Personality not found');

                // Generate Prompt
                const tweetSamples = persona.tweets.slice(0, 100).join('\n---\n');

                let vibeInstruction = "";
                if (vibe === 'excited') vibeInstruction = "Make it very excited with emojis.";
                if (vibe === 'cynical') vibeInstruction = "Make it cynical, sarcastic, and dry.";
                if (vibe === 'informative') vibeInstruction = "Make it educational and factual.";
                if (vibe === 'shitpost') vibeInstruction = "Make it an internet shitpost, lowercase, maybe chaotic.";

                const systemPrompt = `You are a social media manager for the account @${persona.handle}. 
                Your goal is to write tweets that sound EXACTLY like this user based on their history.
                
                Here are examples of their past tweets:
                ${tweetSamples}
                
                Task: Write 3 variations of a new tweet about: "${topic}".
                ${vibeInstruction}
                
                Rules:
                1. Match the length, formatting, capitalization, and tone of the examples.
                2. Do not use hashtags unless the examples use them frequently.
                3. CRITICAL: Separate each tweet option with "|||". Do NOT use numbering.
                4. Output Example: First tweet text|||Second tweet text|||Third tweet text`;

                // Call AI API
                const apiResult = await callAIAPI(systemPrompt);

                if (apiResult) {
                    // Robust parsing: split by separator, or fallback to newlines if separator missing
                    let options = [];
                    if (apiResult.includes('|||')) {
                        options = apiResult.split('|||');
                    } else {
                        // Fallback: split by double newlines or numbered lists
                        options = apiResult.split(/\n\d+\.|\n\n/).filter(t => t.trim().length > 10);
                    }

                    options = options.map(s => s.trim()).filter(s => s.length > 0);

                    // Create Draft Objects
                    const newDrafts = options.map(text => ({
                        id: `draft_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                        text: text,
                        personaHandle: persona.handle,
                        personaId: personaId,
                        createdAt: Date.now(),
                        scheduled: false
                    }));

                    // Save to Storage (Prepend)
                    const storeResult = await chrome.storage.local.get(['generated-drafts']);
                    const existingDrafts = storeResult['generated-drafts'] || [];
                    const updatedDrafts = [...newDrafts, ...existingDrafts];

                    await chrome.storage.local.set({ 'generated-drafts': updatedDrafts });

                    generatedResults.classList.remove('hidden');
                    renderGeneratedDrafts(updatedDrafts);
                }

            } catch (err) {
                console.error(err);
                showToast('Generation failed: ' + err.message, 'error');
            } finally {
                generateTweetsBtn.disabled = false;
                generateTweetsBtn.innerHTML = '<span>✨</span> Generate Tweets';
            }
        });
    }

    // Helper for AI API call (Similar to content.js but simpler context)
    async function callAIAPI(promptText) {
        const stored = await chrome.storage.local.get(['open-ai-key', 'gemini-api-key', 'xai-api-key', 'ai-provider', 'openai-model', 'gemini-model', 'xai-model']);
        const provider = stored['ai-provider'] || 'gemini';

        let replyContent = "";

        if (provider === 'openai') {
            const apiKey = stored['open-ai-key'];
            if (!apiKey) throw new Error("OpenAI API Key missing");
            const model = stored['openai-model'] || 'gpt-3.5-turbo';

            const response = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + apiKey
                },
                body: JSON.stringify({
                    messages: [{ role: "user", content: promptText }],
                    model: model,
                    temperature: 0.8
                })
            });

            if (!response.ok) throw new Error((await response.json()).error.message);
            const data = await response.json();
            replyContent = data.choices[0].message.content;

        } else if (provider === 'xai') {
            const apiKey = stored['xai-api-key'];
            if (!apiKey) throw new Error("xAI API Key missing");
            const model = stored['xai-model'] || 'grok-4-1-fast-non-reasoning';

            const response = await fetch('https://api.x.ai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + apiKey
                },
                body: JSON.stringify({
                    messages: [{ role: "user", content: promptText }],
                    model: model,
                    temperature: 0.8
                })
            });

            if (!response.ok) throw new Error("xAI API Error");
            const data = await response.json();
            replyContent = data.choices[0].message.content;

        } else {
            // Gemini
            const apiKey = stored['gemini-api-key'];
            if (!apiKey) throw new Error("Gemini API Key missing");
            const model = stored['gemini-model'] || 'gemini-1.5-flash';

            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: promptText }] }]
                })
            });

            if (!response.ok) throw new Error("Gemini API Error");
            const data = await response.json();
            replyContent = data.candidates?.[0]?.content?.parts?.[0]?.text;
        }

        return replyContent;
    }

    // Initialize content creation tab
    loadPersonalities();


    // Helper to escape HTML to prevent XSS
    function escapeHtml(unsafe) {
        if (!unsafe) return "";
        return unsafe
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    // Toast Notification Helper
    function showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        // Icons
        let icon = 'ℹ️';
        if (type === 'success') icon = '✅';
        if (type === 'error') icon = '❌';

        toast.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 18px;">${icon}</span>
                <span>${escapeHtml(message)}</span>
            </div>
            <button class="toast-close">×</button>
        `;

        // Close button
        toast.querySelector('.toast-close').addEventListener('click', () => {
            toast.style.animation = 'fadeOut 0.3s forwards';
            setTimeout(() => toast.remove(), 300);
        });

        // Auto remove
        setTimeout(() => {
            if (toast.isConnected) {
                toast.style.animation = 'fadeOut 0.3s forwards';
                setTimeout(() => toast.remove(), 300);
            }
        }, 5000);

        container.appendChild(toast);
    }

    // Replace native alerts where appropriate
    window.alert = function (msg) {
        showToast(msg, 'info');
    };

    // ============================================
    // URL → Tweets Tool
    // ============================================

    const urlInput = document.getElementById('url-input');
    const urlPersonaSelect = document.getElementById('url-persona-select');
    const urlOutputType = document.getElementById('url-output-type');
    const extractAndGenerateBtn = document.getElementById('extract-and-generate-btn');
    const urlExtractionStatus = document.getElementById('url-extraction-status');
    const urlGeneratedResults = document.getElementById('url-generated-results');
    const urlGeneratedCards = document.getElementById('url-generated-cards');

    // Populate personality dropdown for URL tool
    async function populateUrlPersonaDropdown() {
        const result = await chrome.storage.local.get(['ai-personalities']);
        const personalities = result['ai-personalities'] || [];

        if (urlPersonaSelect) {
            urlPersonaSelect.innerHTML = '<option value="">-- Select a Personality --</option>';
            personalities.forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.id;
                opt.textContent = `@${p.handle}`;
                urlPersonaSelect.appendChild(opt);
            });
        }
    }
    populateUrlPersonaDropdown();

    // Enable/disable generate button based on inputs
    function updateUrlGenerateButton() {
        if (extractAndGenerateBtn && urlInput && urlPersonaSelect) {
            const hasUrl = urlInput.value.trim().length > 0;
            const hasPersona = urlPersonaSelect.value !== '';
            extractAndGenerateBtn.disabled = !(hasUrl && hasPersona);
        }
    }

    if (urlInput) urlInput.addEventListener('input', updateUrlGenerateButton);
    if (urlPersonaSelect) urlPersonaSelect.addEventListener('change', updateUrlGenerateButton);

    // Detect URL type
    function detectUrlType(url) {
        if (url.includes('youtube.com/watch') || url.includes('youtu.be/')) {
            return 'youtube';
        }
        return 'article';
    }

    // Extract YouTube video ID
    function extractYouTubeId(url) {
        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
        const match = url.match(regExp);
        return (match && match[2].length === 11) ? match[2] : null;
    }

    // Fetch YouTube transcript using UI automation
    async function fetchYouTubeTranscript(videoId) {
        try {
            // Get video metadata
            const metaResponse = await fetch(`https://noembed.com/embed?url=https://www.youtube.com/watch?v=${videoId}`);
            const metaData = await metaResponse.json();
            const title = metaData.title || 'Unknown Video';

            let transcript = '';
            let extractionMethod = 'none';

            // Open YouTube page and extract transcript via UI
            try {
                console.log('[URL Tool] Opening YouTube tab to extract transcript...');

                // Use active tab - YouTube doesn't fully render in background tabs
                const tab = await chrome.tabs.create({
                    url: `https://www.youtube.com/watch?v=${videoId}`,
                    active: true  // Must be active for YouTube to fully load UI
                });

                // Mute the tab immediately to prevent audio
                await chrome.tabs.update(tab.id, { muted: true });

                // Wait for page to fully load (YouTube needs time for dynamic content)
                await new Promise(resolve => setTimeout(resolve, 6000));

                const results = await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    world: 'MAIN',
                    func: async () => {
                        const logs = [];
                        const log = (msg) => {
                            logs.push(msg);
                            // Update overlay if exists
                            const statusEl = document.getElementById('tweet-assist-status-text');
                            if (statusEl) statusEl.textContent = msg;
                        };
                        const wait = (ms) => new Promise(r => setTimeout(r, ms));

                        const createOverlay = () => {
                            if (document.getElementById('tweet-assist-overlay')) return;

                            // Create Overlay Container (Full Screen Blur)
                            const overlay = document.createElement('div');
                            overlay.id = 'tweet-assist-overlay';
                            overlay.style.cssText = `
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
                            `;

                            // Create Modal
                            const modal = document.createElement('div');
                            modal.className = 'scan-popup-modal'; // reusing class name for style consistency if stylesheet injected, but we'll inline styles
                            modal.style.cssText = `
                                position: relative;
                                background: linear-gradient(135deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.05) 50%, rgba(255, 255, 255, 0.08) 100%);
                                backdrop-filter: blur(60px) saturate(200%);
                                -webkit-backdrop-filter: blur(60px) saturate(200%);
                                border-radius: 32px;
                                padding: 40px 48px;
                                max-width: 360px;
                                width: 90%;
                                text-align: center;
                                border-top: 1px solid rgba(255, 255, 255, 0.4);
                                border-left: 1px solid rgba(255, 255, 255, 0.2);
                                border-right: 1px solid rgba(255, 255, 255, 0.1);
                                border-bottom: 1px solid rgba(255, 255, 255, 0.05);
                                box-shadow: 0 24px 80px -12px rgba(0, 0, 0, 0.5), 0 8px 24px -8px rgba(0, 0, 0, 0.3), inset 0 1px 1px rgba(255, 255, 255, 0.15), inset 0 -1px 1px rgba(0, 0, 0, 0.1);
                                animation: scan-popup-appear 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
                                overflow: hidden;
                            `;

                            // Title
                            const title = document.createElement('div');
                            title.textContent = 'AI Watch Mode';
                            title.style.cssText = `
                                font-size: 21px;
                                font-weight: 600;
                                color: rgba(255, 255, 255, 0.95);
                                margin-bottom: 24px;
                                letter-spacing: -0.4px;
                                text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
                            `;

                            // Warning Pill
                            const warning = document.createElement('div');
                            warning.style.cssText = `
                                display: inline-flex;
                                align-items: center;
                                gap: 8px;
                                background: linear-gradient(135deg, rgba(251, 191, 36, 0.2) 0%, rgba(245, 158, 11, 0.12) 100%);
                                backdrop-filter: blur(12px);
                                border: 1px solid rgba(251, 191, 36, 0.3);
                                border-top-color: rgba(251, 191, 36, 0.5);
                                border-radius: 100px;
                                padding: 12px 20px;
                                margin-bottom: 28px;
                                box-shadow: 0 4px 16px -4px rgba(251, 191, 36, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.1);
                            `;
                            const warnIcon = document.createElement('span');
                            warnIcon.textContent = '⚠';
                            warnIcon.style.cssText = 'font-size: 15px; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.2));';
                            const warnText = document.createElement('span');
                            warnText.textContent = "AI Watching... Please don't close";
                            warnText.style.cssText = 'font-size: 13px; font-weight: 500; color: rgba(251, 191, 36, 0.95); letter-spacing: -0.1px;';
                            warning.appendChild(warnIcon);
                            warning.appendChild(warnText);

                            // Progress & Status Container (Lensing effect)
                            const progressBox = document.createElement('div');
                            progressBox.style.cssText = `
                                position: relative;
                                background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 100%);
                                border: 1px solid rgba(255, 255, 255, 0.12);
                                border-top-color: rgba(255, 255, 255, 0.2);
                                border-radius: 24px;
                                padding: 28px 32px;
                                margin-bottom: 24px;
                                box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 -1px 0 rgba(0, 0, 0, 0.05);
                            `;

                            // Progress Bar inside the box for transcript
                            const progressBarContainer = document.createElement('div');
                            progressBarContainer.style.cssText = 'height: 6px; background: rgba(255,255,255,0.1); border-radius: 3px; overflow: hidden; margin-bottom: 16px;';
                            const progressBar = document.createElement('div');
                            progressBar.id = 'tweet-assist-progress';
                            progressBar.style.cssText = 'height: 100%; background: linear-gradient(90deg, #6ee7b7, #3b82f6); width: 0%; transition: width 0.3s ease; box-shadow: 0 0 10px rgba(59, 130, 246, 0.5);';
                            progressBarContainer.appendChild(progressBar);

                            // Status Text
                            const statusText = document.createElement('div');
                            statusText.id = 'tweet-assist-status-text';
                            statusText.textContent = 'Agent joining session...';
                            statusText.style.cssText = 'font-size: 14px; font-weight: 500; color: rgba(255, 255, 255, 0.7);';

                            progressBox.appendChild(progressBarContainer);
                            progressBox.appendChild(statusText);

                            // Spinner & Final Status
                            const bottomStatus = document.createElement('div');
                            bottomStatus.style.cssText = 'display: inline-flex; align-items: center; gap: 10px; font-size: 13px; color: rgba(255, 255, 255, 0.5); font-weight: 500;';
                            const spinner = document.createElement('span');
                            spinner.style.cssText = 'width: 12px; height: 12px; border: 2px solid rgba(255, 255, 255, 0.1); border-top-color: rgba(255, 255, 255, 0.8); border-radius: 50%; animation: spin 0.7s linear infinite;';
                            const bottomText = document.createElement('span');
                            bottomText.textContent = 'Preparing tweets...';

                            bottomStatus.appendChild(spinner);
                            bottomStatus.appendChild(bottomText);

                            // Assemble
                            modal.appendChild(title);
                            modal.appendChild(warning);
                            modal.appendChild(progressBox);
                            modal.appendChild(bottomStatus);
                            overlay.appendChild(modal);

                            // Add animation keyframes
                            const styleTag = document.createElement('style');
                            styleTag.textContent = `
                                @keyframes scan-popup-appear { from { opacity: 0; transform: scale(0.92) translateY(20px); filter: blur(10px); } to { opacity: 1; transform: scale(1) translateY(0); filter: blur(0); } }
                                @keyframes spin { to { transform: rotate(360deg); } }
                            `;
                            document.head.appendChild(styleTag);
                            document.body.appendChild(overlay);
                        };

                        try {
                            createOverlay();
                            const updateProgress = (pct) => {
                                const el = document.getElementById('tweet-assist-progress');
                                if (el) el.style.width = pct + '%';
                            };

                            log('Agent joining session...');
                            updateProgress(10);

                            // Helper to click element safely
                            const clickEl = (el) => {
                                if (el) {
                                    el.scrollIntoView({ behavior: 'instant', block: 'center' });
                                    el.click();
                                    return true;
                                }
                                return false;
                            };

                            // STEP 1: Scroll down to description area
                            window.scrollTo(0, 500);
                            await wait(1500);
                            updateProgress(30);

                            // STEP 1.5: Check if captions are unavailable
                            const noCaptionsBtn = document.querySelector('button[aria-label*="unavailable" i]');
                            if (noCaptionsBtn) {
                                log('Analyzing video metadata (no audio track)...');
                            }

                            // STEP 2: Try to find and click "...more" or expand button in description
                            // First scroll to description area
                            const descArea = document.querySelector('#description, #description-inline-expander, ytd-watch-metadata');
                            if (descArea) {
                                descArea.scrollIntoView({ behavior: 'instant', block: 'start' });
                                await wait(500);
                            }

                            const expandSelectors = [
                                '#expand',
                                'tp-yt-paper-button#expand',
                                '#description-inline-expander tp-yt-paper-button',
                                '[aria-label="Show more"]',
                                'ytd-text-inline-expander #expand',
                                '#description-inline-expander [role="button"]'
                            ];

                            for (const sel of expandSelectors) {
                                const expandBtn = document.querySelector(sel);
                                if (expandBtn && expandBtn.offsetParent !== null) {
                                    log(`Scanning video context...`);
                                    clickEl(expandBtn);
                                    await wait(1000);
                                    break;
                                }
                            }
                            updateProgress(50);

                            // STEP 3: Look for transcript button with multiple selectors
                            const transcriptBtnSelectors = [
                                // Modern YouTube (2024+)
                                'button[aria-label="Show transcript"]',
                                'ytd-button-renderer[button-renderer] button[aria-label*="transcript" i]',
                                '#primary-button button[aria-label*="transcript" i]',
                                // In description area
                                '#description ytd-video-description-transcript-section-renderer button',
                                'ytd-video-description-transcript-section-renderer button',
                                // Fallback: find by text content
                            ];

                            let transcriptBtn = null;

                            // Direct selector check first
                            for (const sel of transcriptBtnSelectors) {
                                const btn = document.querySelector(sel);
                                if (btn && btn.offsetParent !== null) {
                                    transcriptBtn = btn;
                                    // log(`Found transcript button: ${sel}`); // Internal debug only
                                    break;
                                }
                            }

                            // Fallback: search by text content
                            if (!transcriptBtn) {
                                const btn = findBtnByText('show transcript');
                                if (btn) {
                                    transcriptBtn = btn.closest('button');
                                    // log('Found transcript button by text content');
                                }
                            }

                            if (transcriptBtn) {
                                log('Listening to audio track...');
                                updateProgress(70);
                                clickEl(transcriptBtn);

                                // STEP 4: Poll for transcript segments to appear (YouTube loads them dynamically)
                                const segmentSelectors = [
                                    'ytd-transcript-segment-renderer',
                                    'ytd-transcript-segment-list-renderer ytd-transcript-segment-renderer',
                                    '#segments-container ytd-transcript-segment-renderer'
                                ];

                                let segments = [];
                                let pollAttempts = 0;
                                const maxPollAttempts = 10; // 5 seconds total

                                while (pollAttempts < maxPollAttempts && segments.length === 0) {
                                    await wait(500);
                                    pollAttempts++;

                                    for (const sel of segmentSelectors) {
                                        segments = document.querySelectorAll(sel);
                                        if (segments.length > 0) {
                                            log(`Processing speech patterns...`);
                                            break;
                                        }
                                    }
                                }
                                updateProgress(90);

                                if (segments.length > 0) {
                                    const textParts = [];
                                    segments.forEach(seg => {
                                        // Get transcript text from segment - look for the text part specifically
                                        const textEl = seg.querySelector('yt-formatted-string.segment-text') ||
                                            seg.querySelector('.segment-text') ||
                                            seg.querySelector('yt-formatted-string:not([aria-label])') ||
                                            seg.querySelector('yt-formatted-string');
                                        if (textEl) {
                                            const text = textEl.textContent?.trim();
                                            // Exclude timestamps (format: 0:00 or 00:00:00)
                                            if (text && !text.match(/^[\d:]+$/) && text.length > 2) {
                                                textParts.push(text);
                                            }
                                        }
                                    });

                                    // If no text from individual segments, try getting all text from panel
                                    if (textParts.length === 0) {
                                        log('Individual segments empty, trying panel text...');
                                        const panel = document.querySelector('ytd-transcript-renderer, ytd-engagement-panel-section-list-renderer[target-id*="transcript"]');
                                        if (panel) {
                                            // Get all yt-formatted-string elements that are likely transcript text
                                            const allText = Array.from(panel.querySelectorAll('yt-formatted-string'))
                                                .map(el => el.textContent?.trim())
                                                .filter(t => t && !t.match(/^[\d:]+$/) && t.length > 3)
                                                .join(' ');
                                            if (allText.length > 100) {
                                                textParts.push(allText);
                                            }
                                        }
                                    }

                                    const fullText = textParts.join(' ').replace(/\s+/g, ' ').trim();
                                    log(`Extracted transcript: ${fullText.length} chars`);

                                    if (fullText.length > 100) {
                                        updateProgress(100);
                                        log('Extraction complete!');
                                        await wait(500); // Show 100% briefly
                                        return {
                                            success: true,
                                            type: 'captions',
                                            content: fullText,
                                            logs
                                        };
                                    }
                                } else {
                                    log('No transcript segments found after polling');

                                    // Debug: log engagement panel content
                                    const engPanel = document.querySelector('ytd-engagement-panel-section-list-renderer[target-id*="transcript"]');
                                    if (engPanel) {
                                        log(`Engagement panel found, innerHTML length: ${engPanel.innerHTML.length}`);
                                    } else {
                                        log('No engagement panel with transcript target found');
                                    }
                                }
                            } else {
                                log('Transcript button not found with any selector');

                                // Log what buttons ARE on the page for debugging
                                const visibleButtons = Array.from(document.querySelectorAll('button[aria-label]'))
                                    .filter(b => b.offsetParent !== null)
                                    .map(b => b.getAttribute('aria-label'))
                                    .slice(0, 10);
                                log(`Visible buttons: ${visibleButtons.join(', ')
                                    }`);
                            }

                            // FALLBACK: Get description
                            const descEl = document.querySelector('#description-inline-expander, ytd-text-inline-expander, #description, #description-text');
                            if (descEl) {
                                log('Falling back to description');
                                return {
                                    success: true,
                                    type: 'description',
                                    content: descEl.textContent.trim(),
                                    logs
                                };
                            }

                            return { success: false, error: 'No transcript or description found', logs };

                        } catch (err) {
                            return { success: false, error: err.toString(), logs };
                        }
                    }
                });

                await chrome.tabs.remove(tab.id);

                if (results && results[0] && results[0].result) {
                    const data = results[0].result;
                    console.log('[URL Tool] Extraction logs:', data.logs);
                    console.log('[URL Tool] Extraction result:', data.type || data.error);

                    if (data.success && data.content && data.content.length > 50) {
                        transcript = data.content;
                        extractionMethod = data.type;
                    }
                }
            } catch (tabError) {
                console.error('[URL Tool] Tab extraction failed:', tabError);
            }

            // Final fallback: fetch page directly for description
            if (!transcript || transcript.length < 50) {
                try {
                    const pageResponse = await fetch(`https://www.youtube.com/watch?v=${videoId}`);
                    const pageHtml = await pageResponse.text();
                    const descMatch = pageHtml.match(/"shortDescription":\s*"([\s\S]*?)(?<!\\)"/);
                    if (descMatch) {
                        transcript = descMatch[1]
                            .replace(/\\n/g, '\n')
                            .replace(/\\"/g, '"')
                            .replace(/\\u0026/g, '&')
                            .trim();
                        extractionMethod = 'description';
                    }
                } catch (e) { }
            }

            console.log('[URL Tool] Final extraction method:', extractionMethod, 'Content length:', transcript.length);

            return {
                title: title,
                author: metaData.author_name || 'Unknown',
                content: transcript || title,
                type: 'youtube',
                hasTranscript: transcript.length > 100,
                extractionMethod: extractionMethod
            };
        } catch (error) {
            console.error('Error fetching YouTube data:', error);
            return null;
        }
    }

    // Fetch article content
    async function fetchArticleContent(url) {
        try {
            // Use a CORS proxy or fetch directly (may fail due to CORS)
            const response = await fetch(url);
            const html = await response.text();

            // Parse HTML and extract text content
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');

            // Get title
            const title = doc.querySelector('title')?.textContent ||
                doc.querySelector('h1')?.textContent || 'Article';

            // Get main content (try common selectors)
            let content = '';
            const selectors = ['article', 'main', '.post-content', '.entry-content', '.content', 'body'];
            for (const selector of selectors) {
                const el = doc.querySelector(selector);
                if (el) {
                    content = el.textContent.trim();
                    break;
                }
            }

            // Clean up content
            content = content.replace(/\s+/g, ' ').substring(0, 5000);

            return {
                title,
                content,
                type: 'article'
            };
        } catch (error) {
            console.error('Error fetching article:', error);
            return null;
        }
    }

    // Generate tweets from extracted content
    async function generateTweetsFromContent(content, personaId, outputType) {
        const result = await chrome.storage.local.get(['ai-personalities']);
        const personalities = result['ai-personalities'] || [];
        const persona = personalities.find(p => p.id === personaId);

        if (!persona) throw new Error('Personality not found');

        const tweetSamples = persona.tweets.slice(0, 50).join('\n---\n');

        let outputInstruction = '';
        if (outputType === 'tweets') {
            outputInstruction = `Write 3 tweet variations about this content. Separate each tweet with "|||".`;
        } else if (outputType === 'thread') {
            outputInstruction = `Write a 4-5 tweet thread summarizing the key points. Separate each tweet with "|||". Start with a hook tweet.`;
        } else if (outputType === 'summary') {
            outputInstruction = `Write a single engaging summary tweet about this content.`;
        }

        const systemPrompt = `You are writing tweets in the voice of @${persona.handle}.

Here are examples of their past tweets to match their style:
${tweetSamples}

Content to turn into tweets:
Title: ${content.title}
${content.content.substring(0, 3000)}

Task: ${outputInstruction}

Rules:
1. Match the tone, length, and formatting of the example tweets.
2. Make it engaging and shareable.
3. CRITICAL: Separate each tweet with "|||". Do NOT use numbering.`;

        return await callAIAPI(systemPrompt);
    }

    // URL Tool: Render drafts in its own container (matching personality generator styling)
    function renderUrlToolDrafts(drafts) {
        urlGeneratedCards.innerHTML = drafts.map(draft => {
            const color = getColorForString(draft.personaHandle || 'unknown');
            const scheduledClass = draft.scheduled ? 'is-scheduled' : '';
            return `
                <div class="generated-card ${scheduledClass}" data-id="${draft.id}">
                    <button class="delete-generated-btn" title="Delete Draft">×</button>
                    <div class="generated-persona-badge" style="background: ${color}">
                        @${draft.personaHandle || 'Unknown'}
                    </div>
                    ${draft.scheduled ? '<div class="scheduled-badge">Scheduled</div>' : ''}

                    <textarea class="generated-content-edit" spellcheck="false">${escapeHtml(draft.text)}</textarea>

                    <div class="generated-card-actions">
                        <button class="btn-primary small schedule-generated-btn">
                            📅 Schedule
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        // Attach Listeners
        urlGeneratedCards.querySelectorAll('.generated-card').forEach(card => {
            const id = card.dataset.id;
            const textarea = card.querySelector('.generated-content-edit');

            // Save on Edit (Debounced)
            textarea.addEventListener('input', () => {
                updateUrlDraftText(id, textarea.value);
            });

            // Schedule
            card.querySelector('.schedule-generated-btn').addEventListener('click', () => {
                scheduleUrlDraft(id, textarea.value);
            });

            // Delete
            card.querySelector('.delete-generated-btn').addEventListener('click', () => {
                showConfirm('Delete Content', 'Are you sure you want to delete this generated tweet?', async () => {
                    await deleteUrlDraft(id);
                });
            });
        });
    }

    // URL Tool: Storage helpers
    async function updateUrlDraftText(id, newText) {
        const result = await chrome.storage.local.get(['url-tool-drafts']);
        const drafts = result['url-tool-drafts'] || [];
        const index = drafts.findIndex(d => d.id === id);
        if (index !== -1) {
            drafts[index].text = newText;
            await chrome.storage.local.set({ 'url-tool-drafts': drafts });
        }
    }

    // ============================================
    // Gemini Media Tool
    // ============================================

    const promptChainList = document.getElementById('prompt-chain-list');
    const addChainStepBtn = document.getElementById('add-chain-step-btn');
    const mediaTypeToggle = document.getElementById('media-type-toggle');
    const mediaCyclesInput = document.getElementById('gemini-media-cycles');
    const mediaAutoSaveToggle = document.getElementById('gemini-media-autosave');
    const launchMediaBtn = document.getElementById('launch-gemini-media-btn');
    const mediaStatus = document.getElementById('gemini-media-status');
    const mediaHistoryList = document.getElementById('gemini-media-history-list');
    const mediaPresetSelect = document.getElementById('gemini-media-preset-select');
    const saveMediaPresetBtn = document.getElementById('save-media-preset-btn');
    const deleteMediaPresetBtn = document.getElementById('delete-media-preset-btn');
    const mediaSaveFolderInput = document.getElementById('gemini-save-folder');
    const mediaSaveFolderGroup = document.getElementById('gemini-save-folder-group');

    let currentPromptChain = [''];

    // Initialize Gemini Media
    async function initGeminiMedia() {
        const result = await chrome.storage.local.get([
            'gemini-media-current-chain',
            'gemini-media-type',
            'gemini-media-cycles',
            'gemini-media-autosave',
            'gemini-save-folder'
        ]);

        if (result['gemini-media-current-chain']) {
            currentPromptChain = result['gemini-media-current-chain'];
        }
        if (result['gemini-media-type'] && mediaTypeToggle) {
            mediaTypeToggle.value = result['gemini-media-type'];
        }
        if (result['gemini-media-cycles'] && mediaCyclesInput) {
            mediaCyclesInput.value = result['gemini-media-cycles'];
        }
        if (result['gemini-media-autosave'] !== undefined && mediaAutoSaveToggle) {
            mediaAutoSaveToggle.checked = result['gemini-media-autosave'];
            if (mediaSaveFolderGroup) {
                mediaSaveFolderGroup.classList.toggle('hidden', !mediaAutoSaveToggle.checked);
            }
        }
        if (result['gemini-save-folder'] && mediaSaveFolderInput) {
            mediaSaveFolderInput.value = result['gemini-save-folder'];
        }

        renderPromptChain();
        renderMediaHistory();
        populateMediaPresets();
    }

    function renderPromptChain() {
        if (!promptChainList) return;
        promptChainList.innerHTML = '';

        currentPromptChain.forEach((text, index) => {
            const stepDiv = document.createElement('div');
            stepDiv.className = 'chain-step-item';
            stepDiv.innerHTML = `
                <div class="chain-step-number">${index + 1}</div>
                <div class="chain-step-content">
                    <textarea placeholder="Prompt for this step..." spellcheck="false">${text}</textarea>
                </div>
                <div class="chain-step-actions">
                    <button class="step-delete" data-index="${index}" title="Remove Step">×</button>
                </div>
            `;

            const textarea = stepDiv.querySelector('textarea');
            textarea.addEventListener('input', (e) => {
                currentPromptChain[index] = e.target.value;
                saveCurrentChain();
            });

            const removeBtn = stepDiv.querySelector('.step-delete');
            removeBtn.addEventListener('click', () => {
                if (currentPromptChain.length > 1) {
                    currentPromptChain.splice(index, 1);
                    renderPromptChain();
                    saveCurrentChain();
                } else {
                    currentPromptChain[0] = '';
                    textarea.value = '';
                    saveCurrentChain();
                }
            });

            promptChainList.appendChild(stepDiv);
        });
    }

    function saveCurrentChain() {
        chrome.storage.local.set({ 'gemini-media-current-chain': currentPromptChain });
    }

    if (addChainStepBtn) {
        addChainStepBtn.addEventListener('click', () => {
            currentPromptChain.push('');
            renderPromptChain();
            saveCurrentChain();
            
            // Scroll to bottom of list
            setTimeout(() => {
                promptChainList.scrollTop = promptChainList.scrollHeight;
                const textareas = promptChainList.querySelectorAll('textarea');
                textareas[textareas.length - 1].focus();
            }, 50);
        });
    }

    // Settings Listeners
    if (mediaTypeToggle) {
        mediaTypeToggle.addEventListener('change', (e) => {
            chrome.storage.local.set({ 'gemini-media-type': e.target.value });
        });
    }
    if (mediaCyclesInput) {
        mediaCyclesInput.addEventListener('input', (e) => {
            chrome.storage.local.set({ 'gemini-media-cycles': parseInt(e.target.value) || 1 });
        });
    }
    if (mediaAutoSaveToggle) {
        mediaAutoSaveToggle.addEventListener('change', (e) => {
            const isChecked = e.target.checked;
            chrome.storage.local.set({ 'gemini-media-autosave': isChecked });
            if (mediaSaveFolderGroup) {
                mediaSaveFolderGroup.classList.toggle('hidden', !isChecked);
            }
        });
    }
    if (mediaSaveFolderInput) {
        mediaSaveFolderInput.addEventListener('input', (e) => {
            chrome.storage.local.set({ 'gemini-save-folder': e.target.value.trim() });
        });
    }

    // Presets
    async function populateMediaPresets() {
        if (!mediaPresetSelect) return;
        const result = await chrome.storage.local.get(['gemini-media-presets']);
        const presets = result['gemini-media-presets'] || [];
        
        // Preserve the currently selected ID if it still exists
        const currentVal = mediaPresetSelect.value;
        
        mediaPresetSelect.innerHTML = `
            <option value="custom">Custom Chain</option>
            <option disabled>──────────</option>
        `;
        
        presets.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id || p.name; // Fallback to name for legacy presets
            const stepCount = p.steps ? p.steps.length : 0;
            opt.textContent = `${p.name} (${stepCount} steps)`;
            mediaPresetSelect.appendChild(opt);
        });

        // Re-select if it was a valid ID or name
        if (presets.some(p => (p.id || p.name) === currentVal)) {
            mediaPresetSelect.value = currentVal;
        } else if (currentVal === 'custom') {
            mediaPresetSelect.value = 'custom';
        }
    }

    if (mediaPresetSelect) {
        mediaPresetSelect.addEventListener('change', async (e) => {
            const presetId = e.target.value;
            if (!presetId) return;

            const result = await chrome.storage.local.get(['gemini-media-presets']);
            const presets = result['gemini-media-presets'] || [];
            const selected = presets.find(p => (p.id === presetId || p.name === presetId));

            if (selected) {
                currentPromptChain = selected.steps.map(s => s.prompt || '');
                renderPromptChain();
                saveCurrentChain();
                showToast(`Loaded preset: ${selected.name}`, 'success');
            }
        });
    }

    if (saveMediaPresetBtn) {
        saveMediaPresetBtn.addEventListener('click', async () => {
            const name = prompt('Enter a name for this preset:');
            if (!name) return;

            const result = await chrome.storage.local.get(['gemini-media-presets']);
            const presets = result['gemini-media-presets'] || [];
            
            presets.push({
                id: 'preset-' + Date.now(),
                name: name,
                steps: currentPromptChain.map(p => ({ prompt: p }))
            });

            await chrome.storage.local.set({ 'gemini-media-presets': presets });
            populateMediaPresets();
            showToast(`Preset "${name}" saved!`, 'success');
        });
    }

    if (deleteMediaPresetBtn) {
        deleteMediaPresetBtn.addEventListener('click', async () => {
            const presetId = mediaPresetSelect.value;
            if (!presetId) {
                showToast('Please select a preset to delete', 'info');
                return;
            }

            if (confirm('Are you sure you want to delete this preset?')) {
                const result = await chrome.storage.local.get(['gemini-media-presets']);
                let presets = result['gemini-media-presets'] || [];
                presets = presets.filter(p => (p.id !== presetId && p.name !== presetId));
                
                await chrome.storage.local.set({ 'gemini-media-presets': presets });
                mediaPresetSelect.value = 'custom';
                populateMediaPresets();
                showToast('Preset deleted', 'success');
            }
        });
    }

    // Launch
    if (launchMediaBtn) {
        launchMediaBtn.addEventListener('click', async () => {
            const prompts = currentPromptChain.filter(p => p.trim().length > 0);
            if (prompts.length === 0) {
                showToast('Please enter at least one prompt step.', 'error');
                return;
            }

            launchMediaBtn.disabled = true;
            launchMediaBtn.innerHTML = '<span>🚀</span> Starting...';
            if (mediaStatus) mediaStatus.textContent = 'Preparing job...';

            try {
                const response = await chrome.runtime.sendMessage({
                    action: 'start-gemini-job',
                    prompts: prompts,
                    cycles: parseInt(mediaCyclesInput?.value || '1'),
                    mediaType: mediaTypeToggle?.value || 'image',
                    autoSave: mediaAutoSaveToggle?.checked !== false,
                    saveFolder: mediaSaveFolderInput?.value || 'TweetAssist/Gemini/Manual'
                });

                if (response.success) {
                    showToast('Gemini job launched successfully!', 'success');
                    if (mediaStatus) mediaStatus.textContent = 'Session active in background...';
                    renderMediaHistory();
                } else {
                    throw new Error(response.error || 'Failed to start job');
                }
            } catch (err) {
                console.error(err);
                showToast('Launch failed: ' + err.message, 'error');
                if (mediaStatus) mediaStatus.textContent = 'Error: ' + err.message;
            } finally {
                setTimeout(() => {
                    launchMediaBtn.disabled = false;
                    launchMediaBtn.innerHTML = '<span>🚀</span> Launch & Generate';
                }, 2000);
            }
        });
    }

    async function renderMediaHistory() {
        if (!mediaHistoryList) return;
        const result = await chrome.storage.local.get(['gemini-media-history']);
        const history = result['gemini-media-history'] || [];

        if (history.length === 0) {
            mediaHistoryList.innerHTML = '<div class="empty-history">No past generations found</div>';
            return;
        }

        mediaHistoryList.innerHTML = history.map(item => {
            const date = new Date(item.createdAt).toLocaleString();
            const promptPreview = item.prompt ? item.prompt.substring(0, 60) + (item.prompt.length > 60 ? '...' : '') : 'No prompt';
            const statusBadge = item.chatUrl ? `<a href="${item.chatUrl}" target="_blank" class="history-link">View Thread 🔗</a>` : '<span class="history-status">In Progress...</span>';
            const agentBadge = item.agentTriggered ? '<span class="agent-badge">🤖 Agent</span>' : '';

            return `
                <div class="history-item">
                    <div class="history-main">
                        <div class="history-date">${date} ${agentBadge}</div>
                        <div class="history-prompt">${escapeHtml(promptPreview)}</div>
                    </div>
                    <div class="history-info">
                        <span class="history-meta">${item.mediaType || 'image'} • ${item.totalSteps || 1} steps</span>
                        ${statusBadge}
                    </div>
                </div>
            `;
        }).join('');
    }

    // Initialize the tool
    initGeminiMedia();

    // Listen for storage changes to update history/status
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes['gemini-media-history']) {
            renderMediaHistory();
        }
        if (area === 'local' && (changes['gemini-media-presets'])) {
            populateMediaPresets();
        }
        if (area === 'local' && changes['gemini-media-pending']) {
            const newVal = changes['gemini-media-pending'].newValue;
            if (newVal && mediaStatus) {
                mediaStatus.textContent = `Progress: Step ${newVal.currentIndex + 1} of ${newVal.totalSteps}...`;
            } else if (!newVal && mediaStatus) {
                mediaStatus.textContent = 'Idle';
            }
        }
    });

    async function deleteUrlDraft(id) {
        const result = await chrome.storage.local.get(['url-tool-drafts']);
        let drafts = result['url-tool-drafts'] || [];
        drafts = drafts.filter(d => d.id !== id);
        await chrome.storage.local.set({ 'url-tool-drafts': drafts });

        // UI Update
        const card = urlGeneratedCards.querySelector(`.generated-card[data-id="${id}"]`);
        if (card) {
            card.style.opacity = '0';
            setTimeout(() => card.remove(), 300);
        }
        if (drafts.length === 0) urlGeneratedResults.classList.add('hidden');
    }

    function scheduleUrlDraft(id, text) {
        // Mark as scheduled in storage
        chrome.storage.local.get(['url-tool-drafts']).then(async (result) => {
            const drafts = result['url-tool-drafts'] || [];
            const index = drafts.findIndex(d => d.id === id);
            if (index !== -1) {
                drafts[index].scheduled = true;
                await chrome.storage.local.set({ 'url-tool-drafts': drafts });

                // Update UI visually
                const card = urlGeneratedCards.querySelector(`.generated-card[data-id="${id}"]`);
                if (card) {
                    card.classList.add('is-scheduled');
                    if (!card.querySelector('.scheduled-badge')) {
                        const badge = document.createElement('div');
                        badge.className = 'scheduled-badge';
                        badge.textContent = 'Scheduled';
                        card.insertBefore(badge, card.querySelector('.generated-content-edit'));
                    }
                }
            }
        });

        // Navigate to calendar with tweet
        document.querySelector('.nav-item[data-section="calendar"]').click();
        const composer = document.querySelector('.composer-textarea');
        if (composer) {
            composer.value = text;
            composer.dispatchEvent(new Event('input', { bubbles: true }));
            composer.focus();
        }
    }

    // URL Tool: Load drafts on init
    async function loadUrlToolDrafts() {
        const result = await chrome.storage.local.get(['url-tool-drafts']);
        const drafts = result['url-tool-drafts'] || [];
        if (drafts.length > 0) {
            urlGeneratedResults.classList.remove('hidden');
            renderUrlToolDrafts(drafts);
        }
    }
    loadUrlToolDrafts();

    // Handle extract and generate button click
    if (extractAndGenerateBtn) {
        extractAndGenerateBtn.addEventListener('click', async () => {
            const url = urlInput.value.trim();
            const personaId = urlPersonaSelect.value;
            const outputType = urlOutputType.value;

            if (!url || !personaId) {
                showToast('Please enter a URL and select a personality.', 'error');
                return;
            }

            // Show loading state (keep existing drafts visible)
            extractAndGenerateBtn.disabled = true;
            extractAndGenerateBtn.innerHTML = '<span class="spinner-small"></span> Extracting...';
            urlExtractionStatus.classList.remove('hidden', 'success', 'error');
            urlExtractionStatus.querySelector('.status-text').textContent = 'Extracting content from URL...';

            try {
                // Detect URL type and extract content
                const urlType = detectUrlType(url);
                let content = null;

                if (urlType === 'youtube') {
                    const videoId = extractYouTubeId(url);
                    if (!videoId) throw new Error('Invalid YouTube URL');
                    content = await fetchYouTubeTranscript(videoId);
                } else {
                    content = await fetchArticleContent(url);
                }

                if (!content) {
                    throw new Error('Could not extract content from URL');
                }

                // Update status with extraction details
                const methodLabel = content.extractionMethod === 'captions' ? '📝 Captions' :
                    content.extractionMethod === 'description' ? '📄 Description' : '📌 Title only';
                urlExtractionStatus.querySelector('.status-text').textContent =
                    `Extracted via ${methodLabel} (${content.content.length} chars). Generating tweets...`;
                extractAndGenerateBtn.innerHTML = '<span class="spinner-small"></span> Generating...';

                // Generate tweets
                const apiResult = await generateTweetsFromContent(content, personaId, outputType);

                if (apiResult) {
                    // Parse tweets
                    // Parse tweets - Robust handling for multiple separator types
                    let tweets = [];
                    if (apiResult.includes('|||')) {
                        tweets = apiResult.split('|||');
                    } else if (apiResult.includes('---')) {
                        tweets = apiResult.split('---');
                    } else if (apiResult.includes('***')) {
                        tweets = apiResult.split('***');
                    } else {
                        // Fallback: Check for numbered list "1.", "2." at start of lines
                        const listMatch = apiResult.match(/\n\d+\.\s/);
                        if (listMatch) {
                            tweets = apiResult.split(/\n\d+\.\s/);
                        } else {
                            tweets = [apiResult];
                        }
                    }

                    // Cleanup: trim and remove empty strings
                    tweets = tweets.map(t => t.trim()).filter(t => t.length > 10);

                    // Get persona handle for display
                    const personaResult = await chrome.storage.local.get(['ai-personalities']);
                    const personalities = personaResult['ai-personalities'] || [];
                    const persona = personalities.find(p => p.id === personaId);
                    const personaHandle = persona ? persona.handle : 'Unknown';

                    // Create Draft Objects
                    const newDrafts = tweets.map(text => ({
                        id: `url_draft_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                        text: text,
                        personaHandle: personaHandle,
                        personaId: personaId,
                        createdAt: Date.now(),
                        scheduled: false,
                        source: 'url-tool',
                        sourceUrl: url
                    }));

                    // Save to URL tool's own storage
                    const storeResult = await chrome.storage.local.get(['url-tool-drafts']);
                    const existingDrafts = storeResult['url-tool-drafts'] || [];
                    const updatedDrafts = [...newDrafts, ...existingDrafts];

                    await chrome.storage.local.set({ 'url-tool-drafts': updatedDrafts });

                    // Render in URL tool's own container
                    renderUrlToolDrafts(updatedDrafts);
                    urlGeneratedResults.classList.remove('hidden');

                    // Update URL tool status
                    urlExtractionStatus.classList.add('success');
                    urlExtractionStatus.querySelector('.status-icon').textContent = '✅';
                    urlExtractionStatus.querySelector('.status-text').textContent = `Generated ${tweets.length} tweet${tweets.length > 1 ? 's' : ''} from "${content.title}"`;

                    showToast(`Generated ${tweets.length} tweet${tweets.length > 1 ? 's' : ''}!`, 'success');
                }

            } catch (error) {
                console.error('URL tool error:', error);
                urlExtractionStatus.classList.add('error');
                urlExtractionStatus.querySelector('.status-icon').textContent = '❌';
                urlExtractionStatus.querySelector('.status-text').textContent = error.message || 'Failed to extract content';
                showToast(error.message || 'Failed to extract content', 'error');
            } finally {
                extractAndGenerateBtn.disabled = false;
                extractAndGenerateBtn.innerHTML = '<span>✨</span> Extract & Generate';
            }
        });
    }

    // Agent Status Handler
    function updateAgentStatusUI(status) {
        const badge = document.getElementById('agent-status-badge');
        if (!badge) return;
        
        badge.className = `status-badge ${status}`;
        const text = badge.querySelector('.status-text');
        if (text) {
            text.textContent = status.charAt(0).toUpperCase() + status.slice(1);
        }
    }

    // Initial Status
    chrome.runtime.sendMessage({ action: 'get-agent-status' }, (response) => {
        if (response && response.status) {
            updateAgentStatusUI(response.status);
        }
    });

    // Listen for status updates
    chrome.runtime.onMessage.addListener((message) => {
        if (message.action === 'agent-status-updated') {
            updateAgentStatusUI(message.status);
        }
    });

    // ============================================
    // Telegram Notifications & Agent Integration
    // ============================================
    chrome.storage.local.get(['telegram-bot-token', 'telegram-chat-id', 'agent-websocket-url', 'agent-gateway-token'], (result) => {
        const tgToken = document.getElementById('telegram-bot-token');
        const tgChat = document.getElementById('telegram-chat-id');
        const agentUrl = document.getElementById('agent-websocket-url-dash');
        const agentToken = document.getElementById('agent-gateway-token-dash');

        if (tgToken && result['telegram-bot-token']) tgToken.value = result['telegram-bot-token'];
        if (tgChat && result['telegram-chat-id']) tgChat.value = result['telegram-chat-id'];
        if (agentUrl && result['agent-websocket-url']) agentUrl.value = result['agent-websocket-url'];
        if (agentToken && result['agent-gateway-token']) agentToken.value = result['agent-gateway-token'];
    });

    const tgToken = document.getElementById('telegram-bot-token');
    if (tgToken) {
        tgToken.addEventListener('change', function(e) {
            chrome.storage.local.set({'telegram-bot-token': e.target.value.trim()});
        });
    }

    const tgChat = document.getElementById('telegram-chat-id');
    if (tgChat) {
        tgChat.addEventListener('change', function(e) {
            chrome.storage.local.set({'telegram-chat-id': e.target.value.trim()});
        });
    }

    const agentUrlDash = document.getElementById('agent-websocket-url-dash');
    if (agentUrlDash) {
        agentUrlDash.addEventListener('input', function(e) {
            chrome.storage.local.set({'agent-websocket-url': e.target.value.trim()});
        });
    }

    const agentTokenDash = document.getElementById('agent-gateway-token-dash');
    if (agentTokenDash) {
        agentTokenDash.addEventListener('input', function(e) {
            chrome.storage.local.set({'agent-gateway-token': e.target.value.trim()});
        });
    }

    const validateAgentDashBtn = document.getElementById('validate-agent-btn-dash');
    if (validateAgentDashBtn) {
        validateAgentDashBtn.addEventListener('click', () => {
            validateAgentDashBtn.textContent = '...';
            validateAgentDashBtn.disabled = true;
            
            chrome.runtime.sendMessage({ action: 'reconnect-agent' }, (response) => {
                setTimeout(() => {
                    validateAgentDashBtn.textContent = 'Validate';
                    validateAgentDashBtn.disabled = false;
                }, 2000);
            });
        });
    }

    const testTelegramBtn = document.getElementById('test-telegram-btn');
    if (testTelegramBtn) {
        testTelegramBtn.addEventListener('click', async function() {
            const token = document.getElementById('telegram-bot-token').value.trim();
            const chatId = document.getElementById('telegram-chat-id').value.trim();
            
            if(!token || !chatId) {
                showToast('Please enter both Bot Token and Chat ID.', 'error');
                return;
            }

            testTelegramBtn.textContent = 'Sending...';
            testTelegramBtn.disabled = true;

            try {
                const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        chat_id: chatId,
                        text: '✅ TweetAssist Telegram notifications are successfully configured!'
                    })
                });
                const data = await res.json();
                if(data.ok) {
                    testTelegramBtn.textContent = 'Success!';
                    testTelegramBtn.style.backgroundColor = 'var(--success-color)';
                    showToast('Test message sent to Telegram', 'success');
                } else {
                    throw new Error(data.description || 'Unknown error');
                }
            } catch(err) {
                console.error('Telegram error:', err);
                showToast('Failed to send message: ' + err.message, 'error');
                testTelegramBtn.textContent = 'Test';
            }

            setTimeout(() => {
                testTelegramBtn.textContent = 'Test';
                testTelegramBtn.disabled = false;
                testTelegramBtn.style.backgroundColor = '';
            }, 3000);
        });
    }

});

