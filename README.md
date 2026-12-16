# Veyraq for Windows

<p align="center">
  <img src="src/Veyraq/Assets/icon.png" width="84" alt="Veyraq logo" />
</p>

<p align="center">
  <a href="https://github.com/AbdulTafeem/Veyraq-Windows/releases"><img src="https://img.shields.io/badge/Version-v0.4.3-17181c?style=for-the-badge" alt="Version" /></a>
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-2997ff?style=for-the-badge" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/.NET-10-512bd4?style=for-the-badge" alt=".NET 10" />
  <img src="https://img.shields.io/badge/WinUI-3-0078d4?style=for-the-badge" alt="WinUI 3" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-e05d44?style=for-the-badge" alt="GPL-3.0 License" /></a>
</p>

**Veyraq** is a native Windows desktop music and video client built with **WinUI 3** and **.NET 10**, designed around a minimalist **Listening Room** experience â€” combining a tactile vinyl shelf and interactive wall view with 120fps Pro-Motion word-by-word lyrics.

- **Zero ads & no API keys required** â€” stream music and video directly with optional YouTube Music sign-in.
- **Listening Room Interface** â€” browse your collection across **Wall**, **Shelf**, **Library**, **Queue**, and **Lyrics** views with interactive sleeve unfolding and spinning vinyl playback.
- **120fps Pro-Motion Word-by-Word Lyrics** â€” syllable-accurate synced lyrics with beat-accurate clock interpolation, depth blur, and karaoke sweep.

## Screenshot

<p align="center">
  <img src="Screenshots/veyraq-listening-room.jpg" alt="Veyraq Music â€” Listening Room" width="100%" />
</p>

## Installation

1. Open the **[Releases](https://github.com/AbdulTafeem/Veyraq-Windows/releases)** page and download the latest Windows installer (`Veyraq-Setup-win-x64.exe`) or portable archive (`Veyraq-win-x64-Portable.zip`).
2. If you choose the portable build, unzip it anywhere and launch **`Veyraq.exe`**.
3. If Windows SmartScreen prompts on an unsigned build, select **More info â†’ Run anyway**.

## Features

### Listening & Playback
- **Wall & Shelf Views**: Pull records directly off your curated shelf onto the listening wall with animated sleeve unfolding, vinyl playback, and live waveform scrubbing.
- **120fps Synced Lyrics**: Real-time word-by-word lyrics from YouLyPlus, BetterLyrics, and LRCLIB with smooth Pro-Motion spring scrolling and shareable lyric cards.
- **Audio & Video Streaming**: Seamless switching between high-efficiency audio streams and video playback, with gapless transitions, crossfade (1â€“12s), and loudness normalization.
- **Queue & Mood Discovery**: Instant mood filters (`Chill`, `Acoustic`, `Ambient`, `Late Night`, `Indie`, `Focus`), taste-locked radio autoplay, shuffle, repeat, and sleep timer.

### Your Library & Desktop Integration
- **Offline Downloads**: Save individual tracks, albums, or entire playlists locally for offline listening.
- **Library & Stats**: Unified Liked Songs, saved albums, playlists, listening history, and play statistics.
- **Native Windows Shell**: System Media Transport Controls (SMTC), mini player window, system tray controls, and Discord Rich Presence.

## Building from Source

Requires **Windows 10/11**, the **.NET 10 SDK**, and the **Windows App SDK** workload â€” build `Veyraq.slnx` in `Release` configuration using `dotnet build`.

## License

Released under the **[GNU General Public License v3.0](LICENSE)**.
Made by **Tafeem**.
