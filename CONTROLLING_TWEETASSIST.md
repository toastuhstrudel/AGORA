# TweetAssist Development Bridge

## Overview
This project uses a local WebSocket relay to connect the Chrome extension to an external AI agent. 

## Connection Details
- Local URL: ws://localhost:8080
- Purpose: Internal project communication (IPC).

## Available Actions
The following JSON strings can be sent to the relay to control the dashboard:

1. start-gemini-job: Triggers media generation.
2. start-auto-scrape: Triggers the Scout tool.
3. get-status: Returns current operational state.
4. get-calendar: View all scheduled tweets and media jobs.
5. schedule-post: Add a tweet to the calendar.
6. schedule-media: Schedule a future Gemini media task.
7. delete-scheduled-item: Remove an item by ID.

---

## 📅 Calendar & Scheduling Management
You have full read/write access to the TweetAssist calendar. This allows you to plan campaigns and schedule future content.

### 1. `get-calendar`
- **Description**: Returns all scheduled items (both tweets and Gemini jobs).
- **Use case**: Call this before scheduling to check for current workload or conflicts.

### 2. `schedule-post`
- **Description**: Schedules a standard text/media tweet for the future.
- **Payload**:
```json
{
  "action": "schedule-post",
  "text": "The future of AI is collaborative.",
  "scheduledTime": 1712064000000 
}
```

### 3. `schedule-media`
- **Description**: Schedules a future Gemini media generation job.
- **Payload**:
```json
{
  "action": "schedule-media",
  "prompts": ["A futuristic library", "An AI assistant helping a human"],
  "scheduledTime": 1712071200000
}
```

### 4. `delete-scheduled-item`
- **Description**: Cancels a scheduled task.
- **Params**: `{"type": "post", "id": "post_12345"}`

---

Please use these tools as needed to fulfill user requests related to X.com automation.
