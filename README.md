<p align="center">
  <img src="./src/images/XReplyGPT.png" alt="Tweet Assist Logo" width="128" height="128">
</p>

<h1 align="center">Tweet Assist</h1>

<p align="center">
  <strong>AI-powered Twitter/X engagement toolkit for content creators</strong>
</p>

<p align="center">
  <a href="https://github.com/itstoasti/SocialGathering-TweetAssist/blob/main/LICENSE">
    <img alt="License" src="https://img.shields.io/github/license/itstoasti/SocialGathering-TweetAssist">
  </a>
  <img alt="Version" src="https://img.shields.io/badge/version-7.0-blue">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Chrome-green">
</p>

---

## 🚀 Features

### 🤖 AI-Powered Replies
Generate intelligent, context-aware replies using your choice of AI provider:
- **Google Gemini** (1.5 Flash, 1.5 Pro, 2.0 Flash)
- **OpenAI** (GPT-4o, GPT-4o Mini, GPT-4 Turbo, GPT-3.5 Turbo)
- **xAI Grok** (grok-beta, grok-2-latest)

### 🎭 AI Personality Generator
Train AI personas by analyzing real Twitter accounts:
- Scrape tweets from any public profile
- AI learns writing style, tone, and formatting
- Use personas across all content generation tools
- Personalities sync to Scout widget and URL tool

### 🔗 URL to Tweets Tool
Convert any URL into engaging tweet content:
- **YouTube videos**: Extracts transcript via automated UI scraping
- **Articles/blogs**: Fetches and summarizes content
- Generates 3 tweet variations in your trained persona's voice
- Supports all trained AI personalities

### 🔍 Scout Mode
Find high-value tweets to engage with:
- Customizable filters (tweet age, minimum views)
- Auto-scroll through timeline
- Highlight and pause on matches
- Quick reply generation from floating panel
- Trained personalities available in Scout widget

### 📅 Content Calendar
Plan and schedule your posts:
- Compose with character count and emoji picker
- Schedule for specific dates/times
- Media upload (images and videos up to 100MB)
- **Reschedule** any scheduled post
- Missed post detection with reschedule option
- View posts by clicking calendar dates

### 📊 Dashboard
Central hub for all features:
- Quick stats (replies today, matches found)
- Scout match grid with reply status filtering
- AI provider/model configuration
- Custom system prompts with save/load
- Tool launcher for content creation tools

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+L` | Generate AI reply for current tweet |
| `Ctrl+Shift+K` | Toggle Scout On/Off |
| `Ctrl+Shift+N` | Skip to next Scout match |
| `Ctrl+Shift+E` | Cycle to next generated reply |
| `Ctrl+Shift+S` | Cycle to previous generated reply |

---

## 📦 Installation

### From Source
1. Clone this repository:
   ```bash
   git clone https://github.com/itstoasti/SocialGathering-TweetAssist.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer mode** (toggle in top right)
4. Click **Load unpacked** and select the cloned folder
5. The extension icon will appear in your toolbar

---

## 🔧 Setup

1. **Get an API Key** from your preferred AI provider:
   - [Google AI Studio](https://aistudio.google.com/apikey) (Gemini)
   - [OpenAI Platform](https://platform.openai.com/account/api-keys) (GPT)
   - [xAI Console](https://console.x.ai/) (Grok)

2. **Configure the Extension:**
   - Click the extension icon to open the Dashboard
   - Go to **Settings** in the sidebar
   - Select your AI provider and paste your API key
   - Click **Validate** to confirm it works

3. **Train a Personality (Recommended):**
   - Go to **Content Creation** → **AI Personality Generator**
   - Enter a Twitter handle to analyze
   - Click **Scan Profile** to train your first persona

4. **Start Using:**
   - Open [x.com](https://x.com/home)
   - Use `Ctrl+Shift+L` on any tweet to generate a reply
   - Or enable Scout mode to find high-engagement tweets

---

## 📖 How to Use

### Generating Replies
1. Navigate to any tweet on X.com
2. Press `Ctrl+Shift+L` or click the reply button with the AI icon
3. Choose from the generated reply suggestions
4. Click to insert into the reply box

### Training AI Personalities
1. Open Dashboard → Content Creation → AI Personality Generator
2. Enter a Twitter handle (e.g., `@elonmusk`)
3. Click **Scan Profile** — AI analyzes their writing style
4. Use the persona in generators and Scout mode

### URL to Tweets
1. Open Dashboard → Content Creation → URL to Tweets
2. Paste a YouTube video URL or article link
3. Select a trained personality
4. Click **Extract & Generate** — AI creates 3 tweet variations

### Using Scout Mode
1. Configure your system prompt in Dashboard Settings
2. Go to X.com and find the floating Scout panel
3. Set filters (tweet age, minimum views)
4. Click **Start** to begin auto-scrolling
5. Scout pauses on matching tweets for engagement

### Scheduling Posts
1. Open Dashboard → Calendar
2. Click a date on the calendar to select it
3. Compose your tweet and optionally add media
4. Set the time and click **Schedule Post**
5. Use **Reschedule** button to change date/time

---

## 🏗️ Project Structure

```
TweetAssist/
├── manifest.json          # Extension manifest (MV3)
├── src/
│   ├── content.js         # Reply generation on X.com
│   ├── scout-content.js   # Scout mode floating panel
│   ├── service-worker.js  # Background alarms & messaging
│   ├── dashboard.html/js/css  # Main dashboard interface
│   ├── settings.html/js   # Settings page
│   ├── popup.html/js      # Extension popup
│   └── images/            # Extension icons
├── docs/                  # Website/documentation
└── releases/              # Release packages
```

---

## 🤝 Contributing

Contributions are welcome! Feel free to:
- Report bugs via [GitHub Issues](https://github.com/itstoasti/SocialGathering-TweetAssist/issues)
- Submit feature requests
- Open pull requests

---

## 📜 License

This project is proprietary software. All rights reserved. See the [LICENSE](LICENSE) file for details.

---

## ⚠️ Disclaimer

Tweet Assist is an unofficial tool and is not affiliated with X (Twitter). Use responsibly and ensure generated content aligns with X's community guidelines. AI-generated content should be reviewed before posting.

---

<p align="center">
  Made with ❤️ for the X community
</p>
