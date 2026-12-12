# Veyraq WebView2 Bridge Contract

All messages between the Record Wall WebView2 UI (`https://veyraq.app/`) and the native C# host use JSON via `window.chrome.webview.postMessage(...)` and `CoreWebView2.PostWebMessageAsJson(...)`.

## Security & Validation Rules
- Maximum incoming payload size: 8,192 bytes UTF-8.
- Top-level JSON object must contain a string `"type"` matching the allowlist below.
- String inputs (`query`, `trackId`) are trimmed, length-bounded, and passed only as typed arguments to `EngineHost.Music`, `PlaybackService.Instance`, `LyricsService`, and `App.Library`. No message text is ever executed or evaluated.

## UI -> App Messages

| `type` | Allowed Fields | Engine / Service Action |
| :--- | :--- | :--- |
| `search` | `query` (string, max 120 chars) | `EngineHost.Music.SearchAsync(query)` |
| `play` | `trackId` (string, max 64 chars) | `PlaybackService.Instance.PlayNowAsync(...)` or `PlayLinkedSongAsync(trackId)` |
| `pause` | none | `PlaybackService.Instance.Pause()` |
| `resume` | none | `PlaybackService.Instance.Play()` |
| `next` | none | `PlaybackService.Instance.NextAsync()` |
| `previous` | none | `PlaybackService.Instance.PreviousAsync()` |
| `seek` | `seconds` (number >= 0) | `PlaybackService.Instance.SeekSeconds(seconds)` |
| `setVolume` | `volume` (number 0..100) | `PlaybackService.Instance.SetVolumePercent(volume)` & `App.SetVolume(volume)` |
| `like` | `trackId` (optional string) | `App.Library.ToggleLike(song)` |
| `getQueue` | none | Emits `queue` snapshot from `PlaybackService.Instance.Queue` |
| `getLibrary` | none | Emits `library` snapshot from `App.Library` (`Liked`, `Recent`) |
| `getLyrics` | none | Fetches synced/plain lyrics via `LyricsService.For(currentSong)` |

## App -> UI Messages

| `type` | Payload Fields | Trigger |
| :--- | :--- | :--- |
| `searchResults` | `query`, `tracks` (`id`, `title`, `artist`, `album`, `year`, `duration`, `coverUrl`, `liked`) | Completion of `search` |
| `nowPlaying` | `track` (`id`, `title`, `artist`, `album`, `year`, `duration`, `coverUrl`, `liked`) or `null` | `PlaybackService.TrackChanged` / `Library.Changed` |
| `playbackState` | `isPlaying` (bool), `isLoading` (bool), `volume` (0..100) | `PlaybackService.PlayStateChanged` |
| `progress` | `position` (seconds), `duration` (seconds) | `PlaybackService.PositionTick` |
| `queue` | `items` (list of track DTOs), `currentIndex` (int or null) | `PlaybackService.QueueChanged` or `getQueue` |
| `library` | `liked` (list), `recent` (list) | `App.Library.Changed` or `getLibrary` |
| `lyrics` | `trackId`, `isSynced` (bool), `lines` (`time`, `text`) | `PlaybackService.TrackChanged` or `getLyrics` |
| `error` | `code` (string), `message` (string) | Validation failure or engine exception |