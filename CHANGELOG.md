# Changelog

All notable changes to Tweet Assist are documented here.

---

## [7.1] - 2026-02-09

### Added
- **Community Posting Support**: You can now schedule posts directly to any X Community you belong to!
- **Dashboard Stats**: Added "Posts Today" tracker to the sidebar to monitor your daily automated posts.

### Changed
- **Smart Verification**: Enhanced automation engine with human-like interaction (V5) for maximum reliability.
- **Safety Abort**: Added protection mechanism to prevent accidental timeline posting if community selection fails.

### Fixed
- **Tab Management**: Fixed issue where tabs remained open after scheduled posts.
- **Auto-Repost**: Refined UI alignment for auto-repost toggles.

---

## [7.0] - 2026-02-01

### Added
- **AI Personality Generator**: Train AI personas by scraping real Twitter profiles
- **URL to Tweets Tool**: Convert YouTube videos and articles into tweet variations
- **Reschedule for Scheduled Posts**: Move already-scheduled posts to new dates/times
- **Trained Personalities in Scout Widget**: Use personas from System Prompt dropdown
- **Video Upload Support**: Schedule posts with video attachments (up to 100MB)
- **Emoji Picker**: Quick emoji insertion in post composer
- **Professional Text Buttons**: Replaced emoji buttons with clean text labels

### Changed
- Calendar now auto-refreshes "Posts on [day]" section after scheduling
- URL tool personality dropdown refreshes when switching tools
- Improved tweet parsing with multiple separator detection (`|||`, `---`, `***`, numbered lists)
- Better responsive grid for AI personality cards

### Fixed
- Calendar sync issue where new posts didn't appear until re-clicking day
- Dropdown styling in dark mode (removed white background on optgroups)
- YouTube transcript extraction now uses UI automation for reliability

---

## [6.2] - 2026-01-22

### Added
- Missed posts detection with reschedule modal
- 5-minute grace period for scheduled post alarms
- Posted history section on calendar

### Changed
- Calendar layout with two-column grid for upcoming/history
- Improved alarm management in service worker

---

## [6.1] - 2026-01-16

### Added
- Content Creation section in dashboard sidebar
- Tool launcher grid for content creation tools

### Fixed
- Newline preservation in tweet text injection

---

## [6.0] - 2026-01-13

### Added
- Full content calendar with scheduling
- Media upload support for scheduled posts
- Calendar navigation (prev/next month)
- Day highlighting for days with posts

### Changed
- Dashboard redesigned with liquid glass UI
- Upgraded to Manifest V3

---

## [5.0] - 2025-12-20

### Added
- Scout Mode for finding high-engagement tweets
- Floating Scout panel on X.com
- Auto-scroll with configurable speed
- Tweet age and view count filters
- Match highlighting and pause functionality

---

## [4.0] - 2025-11-15

### Added
- Dashboard interface
- Scout matches grid view
- Reply status filtering
- Custom system prompts with save/load
- Multiple AI provider support (Gemini, OpenAI, xAI)

---

## [3.0] - 2025-10-01

### Added
- xAI Grok integration
- Model selection per provider
- Keyboard shortcuts for reply navigation

---

## [2.0] - 2025-08-15

### Added
- OpenAI GPT support
- Settings page for API configuration
- Reply counter statistics

---

## [1.0] - 2025-07-01

### Initial Release
- AI reply generation with Google Gemini
- Basic Chrome extension structure
- Content script for X.com integration
