using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Koda.Core;
using Koda.Playback;
using Microsoft.UI.Dispatching;
using Microsoft.Web.WebView2.Core;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;

namespace Koda.Services;

/// <summary>
/// Validated JSON message bridge between the Record Wall WebView2 UI and Koda's engine/playback services.
/// </summary>
public sealed class VeyraqWebBridge : IDisposable
{
    public const int MaxIncomingBytes = 8192;
    public const int MaxQueryLength = 120;
    public const int MaxIdLength = 64;
    private const string LatestReleaseUrl = "https://api.github.com/repos/AbdulTafeem/Veyraq-Windows/releases/latest";
    private const string DefaultReleasePageUrl = "https://github.com/AbdulTafeem/Veyraq-Windows/releases/latest";

    private static readonly HashSet<string> AllowedTypes = new(StringComparer.Ordinal)
    {
        "getInitialShelf",
        "search",
        "play",
        "pause",
        "resume",
        "next",
        "previous",
        "seek",
        "setVolume",
        "like",
        "getQueue",
        "getLibrary",
        "getLyrics",
        "setLyricsOffset",
        "getAlbumDetails",
        "createPlaylist",
        "openPlaylist",
        "queueJump",
        "queueMove",
        "queueRemove",
        "setShuffle",
        "cycleRepeat",
        "checkUpdate",
        "queueClear",
    };

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    private static readonly HttpClient ReleaseHttp = CreateReleaseClient();

    private static HttpClient CreateReleaseClient()
    {
        var client = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(3),
        };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Veyraq-Music");
        client.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
        return client;
    }

    private readonly CoreWebView2 _webView;
    private readonly DispatcherQueue _dispatch;
    private readonly Dictionary<string, Song> _knownSongs = new(StringComparer.Ordinal);
    private readonly Dictionary<string, object> _albumCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, TrackDto[]> _searchCache = new(StringComparer.OrdinalIgnoreCase);
    private CancellationTokenSource? _searchCts;
    private string? _lastLyricsSongId;
    private int _transportSeq;
    private (bool IsPlaying, bool IsLoading, int Volume)? _lastSentPlayState;
    private bool _disposed;

    public VeyraqWebBridge(CoreWebView2 webView, DispatcherQueue dispatch)
    {
        _webView = webView;
        _dispatch = dispatch;

        _webView.WebMessageReceived += OnWebMessageReceived;

        var playback = PlaybackService.Instance;
        playback.TrackChanged += OnTrackChanged;
        playback.PlayStateChanged += OnPlayStateChanged;
        playback.PositionTick += OnPositionTick;
        playback.QueueChanged += OnQueueChanged;
        App.Library.Changed += OnLibraryChanged;
    }

    public void SendInitialState()
    {
        OnTrackChanged();
        OnPlayStateChanged();
        OnPositionTick();
        OnQueueChanged();
        OnLibraryChanged();
    }

    public static bool TryValidateIncoming(string rawJson, out string type, out JsonElement root, out string error)
    {
        type = string.Empty;
        root = default;
        error = string.Empty;

        if (string.IsNullOrWhiteSpace(rawJson))
        {
            error = "Empty message.";
            return false;
        }

        if (Encoding.UTF8.GetByteCount(rawJson) > MaxIncomingBytes)
        {
            error = "Message exceeds maximum allowed size.";
            return false;
        }

        try
        {
            using var doc = JsonDocument.Parse(rawJson);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
            {
                error = "Message root must be a JSON object.";
                return false;
            }

            if (!doc.RootElement.TryGetProperty("type", out var typeProp) || typeProp.ValueKind != JsonValueKind.String)
            {
                error = "Missing string 'type' field.";
                return false;
            }

            var candidate = typeProp.GetString() ?? string.Empty;
            if (!AllowedTypes.Contains(candidate))
            {
                error = $"Unsupported message type '{candidate}'.";
                return false;
            }

            type = candidate;
            root = doc.RootElement.Clone();
            return true;
        }
        catch (JsonException)
        {
            error = "Malformed JSON payload.";
            return false;
        }
    }

    private void OnWebMessageReceived(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        string raw;
        try
        {
            raw = args.WebMessageAsJson;
        }
        catch (Exception)
        {
            SendError("invalid_message", "Could not read web message.");
            return;
        }

        if (!TryValidateIncoming(raw, out var type, out var root, out var validationError))
        {
            SendError("invalid_message", validationError);
            return;
        }

        _ = HandleCommandAsync(type, root);
    }

    private async Task HandleCommandAsync(string type, JsonElement root)
    {
        try
        {
            var playback = PlaybackService.Instance;

            switch (type)
            {
                case "getInitialShelf":
                {
                    await SendPersonalizedShelfAsync();
                    break;
                }

                case "search":
                {
                    if (!TryGetBoundedString(root, "query", MaxQueryLength, out var query) || string.IsNullOrWhiteSpace(query))
                    {
                        SendError("invalid_query", "Search query must be 1..120 characters.");
                        return;
                    }

                    await ExecuteSearchAsync(query.Trim());
                    break;
                }

                case "play":
                {
                    if (!TryGetBoundedString(root, "trackId", MaxIdLength, out var trackId) || string.IsNullOrWhiteSpace(trackId))
                    {
                        SendError("invalid_track", "Missing or invalid trackId.");
                        return;
                    }

                    trackId = trackId.Trim();
                    if (_knownSongs.TryGetValue(trackId, out var song))
                    {
                        var seedArtist = (song.ArtistLine.Split(',')[0] ?? string.Empty).Trim();
                        var immediateContext = _knownSongs.Values
                            .Where(s => !string.IsNullOrWhiteSpace(s.Id) &&
                                        !App.Library.IsUnwanted(s) &&
                                        IsLanguageCompatible(song, s) &&
                                        (s.Id == trackId || (!string.IsNullOrWhiteSpace(seedArtist) &&
                                         string.Equals((s.ArtistLine.Split(',')[0] ?? string.Empty).Trim(), seedArtist, StringComparison.OrdinalIgnoreCase))))
                            .OrderBy(s => s.Id == trackId ? 0 : 1)
                            .Take(12)
                            .ToList();

                        if (immediateContext.Count == 0)
                        {
                            immediateContext.Add(song);
                        }

                        await playback.PlayNowAsync(song, immediateContext);
                        _ = EnrichUpcomingFromTasteRadioAsync(song);
                    }
                    else
                    {
                        await playback.PlayLinkedSongAsync(trackId);
                    }
                    break;
                }

                case "pause":
                {
                    var seq = Interlocked.Increment(ref _transportSeq);
                    if (seq == Volatile.Read(ref _transportSeq))
                    {
                        playback.Pause();
                    }
                    break;
                }

                case "resume":
                {
                    var seq = Interlocked.Increment(ref _transportSeq);
                    if (seq == Volatile.Read(ref _transportSeq))
                    {
                        playback.Play();
                    }
                    break;
                }

                case "next":
                    await playback.NextAsync();
                    break;

                case "previous":
                    await playback.PreviousAsync();
                    break;

                case "seek":
                {
                    if (!root.TryGetProperty("seconds", out var secProp) || secProp.ValueKind != JsonValueKind.Number || !secProp.TryGetDouble(out var seconds) || double.IsNaN(seconds) || double.IsInfinity(seconds) || seconds < 0)
                    {
                        SendError("invalid_seek", "Seek seconds must be a non-negative number.");
                        return;
                    }

                    playback.SeekSeconds(seconds);
                    break;
                }

                case "setVolume":
                {
                    if (!root.TryGetProperty("volume", out var volProp) || volProp.ValueKind != JsonValueKind.Number || !volProp.TryGetDouble(out var volume) || double.IsNaN(volume) || double.IsInfinity(volume))
                    {
                        SendError("invalid_volume", "Volume must be between 0 and 100.");
                        return;
                    }

                    var clamped = Math.Clamp(volume, 0, 100);
                    playback.SetVolumePercent(clamped);
                    App.SetVolume(clamped);
                    OnPlayStateChanged();
                    break;
                }

                case "like":
                {
                    Song? target = null;
                    if (TryGetBoundedString(root, "trackId", MaxIdLength, out var id) && !string.IsNullOrWhiteSpace(id))
                    {
                        _knownSongs.TryGetValue(id.Trim(), out target);
                    }

                    target ??= playback.CurrentSong;
                    if (target is not null)
                    {
                        App.Library.ToggleLike(target);
                        OnTrackChanged();
                    }
                    break;
                }

                case "getQueue":
                    OnQueueChanged();
                    break;

                case "getLibrary":
                    OnLibraryChanged();
                    break;

                case "getLyrics":
                {
                    var current = playback.CurrentSong;
                    if (current is not null)
                    {
                        await FetchAndSendLyricsAsync(current);
                    }
                    break;
                }

                case "getAlbumDetails":
                {
                    TryGetBoundedString(root, "albumId", MaxIdLength, out var rawAlbumId);
                    TryGetBoundedString(root, "trackId", MaxIdLength, out var rawTrackId);
                    var albumId = (rawAlbumId ?? string.Empty).Trim();
                    var trackId = (rawTrackId ?? string.Empty).Trim();

                    Song? knownSong = null;
                    if (!string.IsNullOrEmpty(trackId))
                    {
                        _knownSongs.TryGetValue(trackId, out knownSong);
                    }
                    knownSong ??= playback.CurrentSong;

                    if (string.IsNullOrEmpty(albumId) && knownSong is not null)
                    {
                        albumId = (knownSong.Album?.Id ?? string.Empty).Trim();
                    }

                    if (string.IsNullOrEmpty(albumId) && knownSong is not null)
                    {
                        try
                        {
                            var q = $"{knownSong.Title} {knownSong.ArtistLine}".Trim();
                            var songSearch = await EngineHost.Music.SearchAsync(q, SearchFilter.Songs);
                            var matched = songSearch.TopSongs.Concat(songSearch.Songs)
                                .FirstOrDefault(s => !string.IsNullOrWhiteSpace(s.Album?.Id));
                            if (matched?.Album?.Id is { Length: > 0 } resolvedAid)
                            {
                                albumId = resolvedAid.Trim();
                            }
                        }
                        catch { }
                    }

                    if (string.IsNullOrEmpty(albumId))
                    {
                        PostMessage(new { type = "albumDetails", albumId = string.Empty, trackId, available = false });
                        return;
                    }
                    if (_albumCache.TryGetValue(albumId, out var cached))
                    {
                        PostMessage(cached);
                        return;
                    }
                    try
                    {
                        var page = await EngineHost.Music.AlbumAsync(albumId);
                        foreach (var s in page.Songs)
                        {
                            if (!string.IsNullOrWhiteSpace(s.Id)) _knownSongs[s.Id] = s;
                        }
                        var creditsList = new List<string>(2);
                        if (!string.IsNullOrWhiteSpace(page.DetailLine)) creditsList.Add(page.DetailLine.Trim());
                        if (!string.IsNullOrWhiteSpace(page.Description)) creditsList.Add(page.Description.Trim());
                        var tracks = page.Songs.Select(s => new { id = s.Id, title = s.Title, duration = s.Duration ?? 0 }).ToArray();
                        object payload = new
                        {
                            type = "albumDetails",
                            albumId,
                            trackId,
                            available = tracks.Length > 0,
                            title = page.Album.Title,
                            artist = page.Album.ArtistLine,
                            year = page.Album.Year ?? 0,
                            totalDuration = page.Songs.Sum(s => s.Duration ?? 0),
                            credits = creditsList.Count > 0 ? string.Join(" · ", creditsList) : null,
                            tracks
                        };
                        _albumCache[albumId] = payload;
                        PostMessage(payload);
                    }
                    catch
                    {
                        PostMessage(new { type = "albumDetails", albumId, trackId, available = false });
                    }
                    break;
                }

                case "createPlaylist":
                {
                    if ((!TryGetBoundedString(root, "name", MaxQueryLength, out var rawName) &&
                         !TryGetBoundedString(root, "title", MaxQueryLength, out rawName)) ||
                        string.IsNullOrWhiteSpace(rawName))
                    {
                        SendError("invalid_playlist", "Playlist name is required.");
                        return;
                    }
                    Song[] seed = playback.CurrentSong is { } cur ? [cur] : [];
                    var created = App.Library.CreatePlaylist(rawName.Trim(), seed);
                    OnLibraryChanged();
                    PostMessage(new
                    {
                        type = "playlistTracks",
                        id = created.Id.ToString(),
                        kind = "user",
                        title = created.Name,
                        tracks = created.Songs.Select(s => ToTrackDto(s)).ToArray(),
                    });
                    break;
                }

                case "openPlaylist":
                {
                    if (!TryGetBoundedString(root, "id", MaxIdLength, out var pid) || string.IsNullOrWhiteSpace(pid))
                    {
                        return;
                    }
                    pid = pid.Trim();
                    if (Guid.TryParse(pid, out var guid) && App.Library.UserPlaylist(guid) is { } userPl)
                    {
                        foreach (var s in userPl.Songs)
                        {
                            if (!string.IsNullOrWhiteSpace(s.Id)) _knownSongs[s.Id] = s;
                        }
                        PostMessage(new
                        {
                            type = "playlistTracks",
                            id = pid,
                            kind = "user",
                            title = userPl.Name,
                            tracks = userPl.Songs.Select(s => ToTrackDto(s)).ToArray(),
                        });
                    }
                    else
                    {
                        var page = await EngineHost.Music.PlaylistAsync(pid);
                        foreach (var s in page.Songs)
                        {
                            if (!string.IsNullOrWhiteSpace(s.Id)) _knownSongs[s.Id] = s;
                        }
                        PostMessage(new
                        {
                            type = "playlistTracks",
                            id = pid,
                            kind = "saved",
                            title = page.Playlist.Title,
                            tracks = page.Songs.Select(s => ToTrackDto(s)).ToArray(),
                        });
                    }
                    break;
                }

                case "queueJump":
                {
                    if (TryGetBoundedString(root, "itemId", MaxIdLength, out var itemId) && Guid.TryParse(itemId.Trim(), out var gid))
                    {
                        await playback.JumpAsync(gid);
                    }
                    break;
                }

                case "queueMove":
                {
                    if (root.TryGetProperty("from", out var fromProp) && fromProp.ValueKind == JsonValueKind.Number && fromProp.TryGetInt32(out var fromIdx)
                        && root.TryGetProperty("to", out var toProp) && toProp.ValueKind == JsonValueKind.Number && toProp.TryGetInt32(out var toIdx))
                    {
                        playback.MoveUpcoming(fromIdx, toIdx);
                    }
                    break;
                }

                case "queueRemove":
                {
                    if (TryGetBoundedString(root, "itemId", MaxIdLength, out var itemId) && Guid.TryParse(itemId.Trim(), out var gid))
                    {
                        playback.Remove(gid);
                    }
                    break;
                }

                case "setShuffle":
                {
                    bool enabled = root.TryGetProperty("enabled", out var en) && en.GetBoolean();
                    playback.SetShuffle(enabled);
                    OnQueueChanged();
                    break;
                }

                case "cycleRepeat":
                {
                    playback.CycleRepeat();
                    OnQueueChanged();
                    break;
                }

                case "checkUpdate":
                {
                    await CheckLatestReleaseAsync();
                    break;
                }

                case "queueClear":
                {
                    playback.ClearUpcoming();
                    break;
                }

                case "setLyricsOffset":
                {
                    var current = playback.CurrentSong;
                    if (current is not null && root.TryGetProperty("offset", out var offProp) && offProp.ValueKind == JsonValueKind.Number && offProp.TryGetDouble(out var offset) && !double.IsNaN(offset) && !double.IsInfinity(offset))
                    {
                        App.Library.SetLyricsOffset(Math.Clamp(offset, -30, 30), current.Id);
                        await FetchAndSendLyricsAsync(current);
                    }
                    break;
                }
            }
        }
        catch (Exception error)
        {
            App.WriteError($"VeyraqWebBridge.{type}", error);
            SendError("engine_error", error.Message);
        }
    }

    private async Task CheckLatestReleaseAsync()
    {
        var current = typeof(App).Assembly.GetName().Version?.ToString(3) ?? "0.3.0";
        var latest = current;
        var url = DefaultReleasePageUrl;

        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            using var resp = await ReleaseHttp.GetAsync(LatestReleaseUrl, cts.Token);
            if (resp.IsSuccessStatusCode)
            {
                await using var stream = await resp.Content.ReadAsStreamAsync(cts.Token);
                using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cts.Token);
                var root = doc.RootElement;

                if (root.TryGetProperty("tag_name", out var tagProp) && tagProp.ValueKind == JsonValueKind.String)
                {
                    var tag = (tagProp.GetString() ?? string.Empty).Trim().TrimStart('v', 'V');
                    var cleanTag = tag.Split('-', '+')[0];
                    var cleanCur = current.Split('-', '+')[0];
                    if (Version.TryParse(cleanTag, out var latestVer) && Version.TryParse(cleanCur, out var curVer))
                    {
                        if (latestVer > curVer)
                        {
                            latest = tag;
                        }
                    }
                    else if (!string.IsNullOrWhiteSpace(tag))
                    {
                        latest = tag;
                    }
                }

                if (root.TryGetProperty("html_url", out var urlProp) && urlProp.ValueKind == JsonValueKind.String)
                {
                    var candidateUrl = (urlProp.GetString() ?? string.Empty).Trim();
                    if (Uri.TryCreate(candidateUrl, UriKind.Absolute, out var parsedUri) &&
                        string.Equals(parsedUri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                    {
                        url = candidateUrl;
                    }
                }
            }
        }
        catch
        {
            // Graceful offline/timeout fallback without surfacing an error banner
        }

        PostMessage(new
        {
            type = "updateInfo",
            current,
            latest,
            url,
        });
    }

    public static IReadOnlyList<Song> DeduplicateSongs(IEnumerable<Song> songs, int limit = 44)
    {
        var seenTrackIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenAlbumTitleKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var result = new List<Song>(Math.Min(limit, 44));

        foreach (var song in songs)
        {
            if (song is null)
            {
                continue;
            }

            var trackId = (song.Id ?? string.Empty).Trim();
            var albumId = (song.Album?.Id ?? string.Empty).Trim();
            var title = (song.Title ?? string.Empty).Trim();
            var albumTitleKey = $"{albumId}|{title}";

            if (!string.IsNullOrEmpty(trackId))
            {
                if (!seenTrackIds.Add(trackId))
                {
                    continue;
                }

                if (!string.IsNullOrEmpty(albumId) && !string.IsNullOrEmpty(title) && !seenAlbumTitleKeys.Add(albumTitleKey))
                {
                    continue;
                }
            }
            else
            {
                if (string.IsNullOrEmpty(title) || !seenAlbumTitleKeys.Add(albumTitleKey))
                {
                    continue;
                }
            }

            result.Add(song);
            if (result.Count >= limit)
            {
                break;
            }
        }

        return result;
    }

    public async Task SendPersonalizedShelfAsync()
    {
        try
        {
            var recent = App.Library.Recent.Take(16).ToList();
            var liked = App.Library.Liked.Take(16).ToList();
            var seedTracks = DeduplicateSongs(recent.Concat(liked), 20).ToList();

            var topArtists = seedTracks
                .Select(s => s.ArtistLine.Split(',')[0].Trim())
                .Where(a => !string.IsNullOrWhiteSpace(a))
                .GroupBy(a => a, StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count())
                .Select(g => g.Key)
                .Take(2)
                .ToList();

            var discoveryQuery = topArtists.Count > 0
                ? $"{string.Join(" ", topArtists)} mix"
                : "Arijit Singh Pritam Hindi hit songs";

            var liveSongs = new List<Song>();
            try
            {
                var results = await EngineHost.Music.SearchAsync(discoveryQuery, SearchFilter.All, CancellationToken.None);
                liveSongs.AddRange(results.TopSongs);
                liveSongs.AddRange(results.Songs);
            }
            catch
            {
                try
                {
                    var home = await EngineHost.Music.HomeAsync();
                    foreach (var shelf in home.Shelves)
                    {
                        foreach (var item in shelf.Items)
                        {
                            if (item is MusicItem.SongRecord sr) liveSongs.Add(sr.Value);
                        }
                    }
                }
                catch { }
            }

            var merged = new List<Song>();
            int maxLen = Math.Max(liveSongs.Count, seedTracks.Count);
            for (int i = 0; i < maxLen; i++)
            {
                if (i < liveSongs.Count) merged.Add(liveSongs[i]);
                if (i < seedTracks.Count) merged.Add(seedTracks[i]);
            }

            var finalSongs = DeduplicateSongs(merged, 40);
            foreach (var s in finalSongs)
            {
                if (!string.IsNullOrWhiteSpace(s.Id)) _knownSongs[s.Id] = s;
            }

            PostMessage(new
            {
                type = "initialShelf",
                query = topArtists.Count > 0 ? $"For You · {string.Join(" & ", topArtists)}" : "Trending Now",
                tracks = finalSongs.Select(s => ToTrackDto(s)).ToArray(),
            });
        }
        catch (Exception ex)
        {
            App.WriteError("VeyraqWebBridge.SendPersonalizedShelfAsync", ex);
        }
    }

    public async Task ExecuteSearchAsync(string query)
    {
        _searchCts?.Cancel();
        _searchCts?.Dispose();
        var cts = new CancellationTokenSource();
        _searchCts = cts;

        var cacheKey = query.Trim();
        if (_searchCache.TryGetValue(cacheKey, out var cachedTracks) && cachedTracks.Length > 0)
        {
            PostMessage(new
            {
                type = "searchResults",
                query,
                tracks = cachedTracks,
            });
            return;
        }

        try
        {
            var results = await EngineHost.Music.SearchAsync(query, SearchFilter.All, cts.Token);
            if (cts.IsCancellationRequested)
            {
                return;
            }

            var pool = new List<Song>(results.TopSongs.Concat(results.Songs).Concat(results.Videos));
            if (DeduplicateSongs(pool, 44).Count < 28)
            {
                try
                {
                    var songOnly = await EngineHost.Music.SearchAsync(query, SearchFilter.Songs, cts.Token);
                    pool.AddRange(songOnly.TopSongs);
                    pool.AddRange(songOnly.Songs);
                }
                catch { }
            }
            if (DeduplicateSongs(pool, 44).Count < 28 && results.Albums.Length > 0)
            {
                foreach (var alb in results.Albums.Take(3))
                {
                    if (cts.IsCancellationRequested || string.IsNullOrWhiteSpace(alb.Id)) break;
                    try
                    {
                        var albPage = await EngineHost.Music.AlbumAsync(alb.Id, cts.Token);
                        pool.AddRange(albPage.Songs);
                    }
                    catch { }
                }
            }
            var combined = DeduplicateSongs(pool, 44);

            foreach (var s in combined)
            {
                if (!string.IsNullOrWhiteSpace(s.Id))
                {
                    _knownSongs[s.Id] = s;
                }
            }

            PostMessage(new
            {
                type = "searchResults",
                query,
                tracks = combined.Select(s => ToTrackDto(s)).ToArray(),
            });
        }
        catch (OperationCanceledException)
        {
        }
        catch (Exception error)
        {
            App.WriteError("VeyraqWebBridge.ExecuteSearchAsync", error);
            SendError("search_failed", error.Message);
        }
    }

    private async Task FetchAndSendLyricsAsync(Song song)
    {
        try
        {
            var realDuration = song.Duration is > 0 ? song.Duration : (PlaybackService.Instance.DurationSeconds > 0 ? PlaybackService.Instance.DurationSeconds : null);
            var primarySong = realDuration != song.Duration ? song with { Duration = realDuration } : song;
            var lyrics = await LyricsService.For(primarySong);

            if (lyrics is null)
            {
                var cleanTitle = System.Text.RegularExpressions.Regex.Replace(
                    song.Title,
                    @"\s*[\(\[](?:from|feat\.?|ft\.?|official|lyrical|full\s+song|video|audio)[^\)\]]*[\)\]]\s*$",
                    string.Empty,
                    System.Text.RegularExpressions.RegexOptions.IgnoreCase).Trim();

                if (!string.IsNullOrEmpty(cleanTitle) && cleanTitle != song.Title)
                {
                    lyrics = await LyricsService.For(primarySong with { Title = cleanTitle });
                }
            }
            if (PlaybackService.Instance.CurrentSong?.Id != song.Id)
            {
                return;
            }

            var savedOffset = App.Library.LyricsOffset(song.Id);

            if (lyrics is null)
            {
                PostMessage(new
                {
                    type = "lyrics",
                    trackId = song.Id,
                    isSynced = false,
                    offset = savedOffset,
                    lines = Array.Empty<object>(),
                });
                return;
            }

            if (lyrics.IsSynced)
            {
                PostMessage(new
                {
                    type = "lyrics",
                    trackId = song.Id,
                    isSynced = true,
                    offset = savedOffset,
                    lines = lyrics.Lines.Select(l => new
                    {
                        time = Math.Max(0, l.Time + savedOffset),
                        text = l.Text,
                    }).ToArray(),
                });
            }
            else if (!string.IsNullOrWhiteSpace(lyrics.Plain))
            {
                var plainLines = lyrics.Plain
                    .Split('\n', StringSplitOptions.TrimEntries)
                    .Where(line => line.Length > 0)
                    .Select(line => new { time = -1.0, text = line })
                    .ToArray();

                PostMessage(new
                {
                    type = "lyrics",
                    trackId = song.Id,
                    isSynced = false,
                    offset = savedOffset,
                    lines = plainLines,
                });
            }
        }
        catch (Exception)
        {
        }
    }

    private void OnTrackChanged()
    {
        _ = EmitNowPlayingAsync();
    }

    private async Task EmitNowPlayingAsync()
    {
        var current = PlaybackService.Instance.CurrentSong;
        if (current is null)
        {
            _lastLyricsSongId = null;
            PostMessage(new { type = "nowPlaying", track = (object?)null });
            return;
        }

        _knownSongs[current.Id] = current;
        if (_lastLyricsSongId != current.Id)
        {
            _lastLyricsSongId = current.Id;
            _ = FetchAndSendLyricsAsync(current);
        }

        var thumbUrl = current.Artwork?.Resized(120).ToString() ?? string.Empty;
        var (accent, ambient) = await ExtractPaletteAsync(thumbUrl);

        PostMessage(new
        {
            type = "nowPlaying",
            accentColor = accent,
            ambientColor = ambient,
            track = ToTrackDto(current),
        });
    }

    private void OnPlayStateChanged()
    {
        var playback = PlaybackService.Instance;
        _lastSentPlayState = (playback.IsPlaying, playback.IsLoading, (int)Math.Round(App.Volume));
        PostMessage(new
        {
            type = "playbackState",
            isPlaying = playback.IsPlaying,
            isLoading = playback.IsLoading,
            volume = App.Volume,
        });
    }

    private void OnPositionTick()
    {
        var playback = PlaybackService.Instance;
        PostMessage(new
        {
            type = "progress",
            position = playback.PositionSeconds,
            duration = playback.DurationSeconds,
        });
    }

    private void OnQueueChanged()
    {
        var queue = PlaybackService.Instance.Queue;
        foreach (var item in queue.Items)
        {
            _knownSongs[item.Song.Id] = item.Song;
        }

        PostMessage(new
        {
            type = "queue",
            shuffled = queue.IsShuffled,
            repeat = queue.Repeat.ToString().ToLowerInvariant(),
            currentIndex = queue.CurrentIndex,
            count = queue.Items.Count,
            items = queue.Items.Select((QueueItem i) => ToTrackDto(i.Song, queueItemId: i.Id.ToString())).ToArray(),
        });
    }

    private void OnLibraryChanged()
    {
        var totalLiked = App.Library.Liked.Length;
        var liked = App.Library.Liked.Take(44).ToArray();
        var recent = App.Library.Recent.Take(44).ToArray();
        foreach (var s in liked.Concat(recent))
        {
            _knownSongs[s.Id] = s;
        }

        var userPlaylists = App.Library.UserPlaylists.Select(p => new
        {
            id = p.Id.ToString(),
            kind = "user",
            title = p.Name,
            count = p.Songs.Length,
            coverUrl = p.Songs.FirstOrDefault(s => s.Artwork is not null)?.Artwork?.Resized(544).ToString() ?? string.Empty,
        }).ToArray();

        var savedPlaylists = App.Library.Playlists.Select(p => new
        {
            id = p.Id,
            kind = "saved",
            title = p.Title,
            count = 0,
            coverUrl = p.Artwork?.Resized(544).ToString() ?? string.Empty,
        }).ToArray();

        PostMessage(new
        {
            type = "library",
            likedCount = totalLiked,
            liked = liked.Select(s => ToTrackDto(s)).ToArray(),
            recent = recent.Select(s => ToTrackDto(s)).ToArray(),
            playlists = userPlaylists.Concat(savedPlaylists).ToArray(),
        });
    }

    private static readonly HttpClient ArtHttp = new();
    private static readonly Dictionary<string, (string Accent, string Ambient)> PaletteCache = new(StringComparer.Ordinal);

    private static async Task<(string Accent, string Ambient)> ExtractPaletteAsync(string url)
    {
        if (string.IsNullOrWhiteSpace(url))
        {
            return ("#17181c", "#f5f4f8");
        }

        if (PaletteCache.TryGetValue(url, out var cached))
        {
            return cached;
        }

        try
        {
            var bytes = await ArtHttp.GetByteArrayAsync(url);
            using var stream = new InMemoryRandomAccessStream();
            await stream.WriteAsync(bytes.AsBuffer());
            stream.Seek(0);

            var decoder = await BitmapDecoder.CreateAsync(stream);
            var transform = new BitmapTransform { ScaledWidth = 24, ScaledHeight = 24 };
            var pixelProvider = await decoder.GetPixelDataAsync(
                BitmapPixelFormat.Rgba8,
                BitmapAlphaMode.Premultiplied,
                transform,
                ExifOrientationMode.IgnoreExifOrientation,
                ColorManagementMode.DoNotColorManage);

            var px = pixelProvider.DetachPixelData();
            long rSum = 0, gSum = 0, bSum = 0, weightSum = 0;

            for (int i = 0; i + 3 < px.Length; i += 4)
            {
                byte r = px[i];
                byte g = px[i + 1];
                byte b = px[i + 2];
                int max = Math.Max(r, Math.Max(g, b));
                int min = Math.Min(r, Math.Min(g, b));
                int sat = max == 0 ? 0 : (max - min) * 100 / max;
                int lum = (r * 299 + g * 587 + b * 114) / 1000;
                if (lum < 18 || lum > 242) continue;

                int weight = 1 + (sat / 16);
                rSum += r * weight;
                gSum += g * weight;
                bSum += b * weight;
                weightSum += weight;
            }

            if (weightSum > 0)
            {
                int r = (int)(rSum / weightSum);
                int g = (int)(gSum / weightSum);
                int b = (int)(bSum / weightSum);
                var accent = $"#{r:x2}{g:x2}{b:x2}";
                int ar = (int)(235 * 0.56 + r * 0.44);
                int ag = (int)(235 * 0.56 + g * 0.44);
                int ab = (int)(240 * 0.56 + b * 0.44);
                var ambient = $"#{ar:x2}{ag:x2}{ab:x2}";
                var result = (accent, ambient);
                PaletteCache[url] = result;
                return result;
            }
        }
        catch
        {
        }

        return ("#2d3240", "#ebe9f2");
    }

    private sealed record TrackDto(
        string Id,
        string Title,
        string Artist,
        string AlbumId,
        string Album,
        int Year,
        double Duration,
        string CoverUrl,
        string ThumbUrl,
        string Colour,
        bool Liked,
        string QueueItemId = "");

    private static TrackDto ToTrackDto(Song song, string? colour = null, string queueItemId = "") => new(
        song.Id,
        song.Title,
        song.ArtistLine,
        song.Album?.Id ?? string.Empty,
        song.Album?.Title ?? song.Title,
        song.Year ?? 0,
        song.Duration ?? 0,
        song.Artwork?.Resized(1080).ToString() ?? string.Empty,
        song.Artwork?.Resized(360).ToString() ?? string.Empty,
        colour ?? string.Empty,
        App.Library.IsLiked(song),
        queueItemId);

    private void SendError(string code, string message) => PostMessage(new
    {
        type = "error",
        code,
        message,
    });

    private void PostMessage(object payload)
    {
        if (_disposed)
        {
            return;
        }

        var json = JsonSerializer.Serialize(payload, JsonOptions);
        _dispatch.TryEnqueue(() =>
        {
            if (!_disposed)
            {
                try
                {
                    _webView.PostWebMessageAsJson(json);
                }
                catch (Exception)
                {
                }
            }
        });
    }

    private static bool TryGetBoundedString(JsonElement root, string propertyName, int maxLength, out string value)
    {
        value = string.Empty;
        if (!root.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.String)
        {
            return false;
        }

        var raw = prop.GetString();
        if (raw is null || raw.Length > maxLength)
        {
            return false;
        }

        value = raw;
        return true;
    }

    private static bool ContainsArabicScript(string text)
    {
        foreach (var ch in text)
        {
            if ((ch >= '\u0600' && ch <= '\u06FF') || (ch >= '\u0750' && ch <= '\u077F'))
            {
                return true;
            }
        }
        return false;
    }

    private static bool IsLanguageCompatible(Song seed, Song candidate)
    {
        var seedText = $"{seed.Title} {seed.ArtistLine}";
        var candText = $"{candidate.Title} {candidate.ArtistLine}";
        return ContainsArabicScript(seedText) == ContainsArabicScript(candText);
    }

    private async Task EnrichUpcomingFromTasteRadioAsync(Song seed)
    {
        try
        {
            var playback = PlaybackService.Instance;
            var seedArtist = (seed.ArtistLine.Split(',')[0] ?? string.Empty).Trim();
            var tasteArtists = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (!string.IsNullOrWhiteSpace(seedArtist)) tasteArtists.Add(seedArtist);
            foreach (var h in App.Library.Recent.Take(12).Concat(App.Library.Liked.Take(12)))
            {
                var a = (h.ArtistLine.Split(',')[0] ?? string.Empty).Trim();
                if (!string.IsNullOrWhiteSpace(a)) tasteArtists.Add(a);
            }

            var pool = new List<Song>();
            try
            {
                var radio = await EngineHost.Music.RadioAsync(seed.Id);
                pool.AddRange(radio.Songs);
            }
            catch { }

            if (pool.Count < 8 && !string.IsNullOrWhiteSpace(seedArtist))
            {
                try
                {
                    var artistMix = await EngineHost.Music.SearchAsync($"{seedArtist} hit songs", SearchFilter.Songs, CancellationToken.None);
                    pool.AddRange(artistMix.TopSongs);
                    pool.AddRange(artistMix.Songs);
                }
                catch { }
            }

            var curated = DeduplicateSongs(
                    pool.Where(s => s.Id != seed.Id &&
                                    !string.IsNullOrWhiteSpace(s.Id) &&
                                    !App.Library.IsUnwanted(s) &&
                                    IsLanguageCompatible(seed, s)),
                    30)
                .OrderBy(s =>
                {
                    var a = (s.ArtistLine.Split(',')[0] ?? string.Empty).Trim();
                    if (!string.IsNullOrWhiteSpace(seedArtist) && string.Equals(a, seedArtist, StringComparison.OrdinalIgnoreCase)) return 0;
                    if (tasteArtists.Contains(a)) return 1;
                    return 2;
                })
                .ToList();

            if (curated.Count == 0 || playback.CurrentSong?.Id != seed.Id) return;

            foreach (var s in curated) _knownSongs[s.Id] = s;

            _dispatch.TryEnqueue(() =>
            {
                if (!_disposed && PlaybackService.Instance.CurrentSong?.Id == seed.Id)
                {
                    PlaybackService.Instance.ReplaceUpcoming(curated);
                }
            });
        }
        catch (Exception ex)
        {
            App.WriteError("VeyraqWebBridge.EnrichUpcomingFromTasteRadioAsync", ex);
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _searchCts?.Cancel();
        _searchCts?.Dispose();

        _webView.WebMessageReceived -= OnWebMessageReceived;

        var playback = PlaybackService.Instance;
        playback.TrackChanged -= OnTrackChanged;
        playback.PlayStateChanged -= OnPlayStateChanged;
        playback.PositionTick -= OnPositionTick;
        playback.QueueChanged -= OnQueueChanged;
        App.Library.Changed -= OnLibraryChanged;
    }
}