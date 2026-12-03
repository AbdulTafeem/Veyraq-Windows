using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;
using Veyraq.Core;
using Veyraq.Helpers;
using Veyraq.Playback;
using Veyraq.Services;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Navigation;
using Microsoft.UI.Xaml.Shapes;
using Windows.UI;

namespace Veyraq.Pages;

public sealed partial class NowPlayingPage : Page
{
    private enum StageMode
    {
        Studio,
        Sing,
        Queue
    }

    private StageMode _mode = StageMode.Studio;
    private string _lyricStyleName = "Stack";
    private string _fontPresetName = "Studio Sans";

    private PlaybackService Playback => PlaybackService.Instance;
    private readonly ObservableCollection<QueueItem> _upcoming = [];
    private string? _paletteFor;
    private Color _songAccent = Color.FromArgb(0xFF, 0xB8, 0xD4, 0xFF);
    private Color _songSecondary = Color.FromArgb(0xFF, 0xD0, 0xBC, 0xFF);
    private bool _scrubbing;
    private bool _dragging;
    private QueueItem? _dragged;
    private int _dragFrom;
    private Song[]? _cleared;
    private readonly DispatcherTimer _undoTimer = new() { Interval = TimeSpan.FromSeconds(6) };
    private ScrollViewer? _queueScroller;

    private LyricsPanel? _lyrics;
    private Lyrics? _currentLyrics;
    private string? _lyricsFor;
    private int _lastFocusedLineIdx = -2;
    private double _currentSongOffset;
    private bool _forceStageRefresh;
    private Color _cachedWaveAccentColor;
    private SolidColorBrush _cachedWaveAccentBrush = new(Color.FromArgb(0xFF, 0xB8, 0xD4, 0xFF));
    private readonly SolidColorBrush _cachedWaveInactiveBrush = new(Color.FromArgb(0x3D, 0xFF, 0xFF, 0xFF));
    private Color _cachedLyricAccentColor;
    private SolidColorBrush _cachedLyricAccentBrush = new(Color.FromArgb(0xFF, 0xB8, 0xD4, 0xFF));
    private readonly SolidColorBrush _cachedLyricWhiteBrush = new(Colors.White);
    private readonly SolidColorBrush _cachedLyricDimStandardBrush = new(Color.FromArgb(0x68, 0xFF, 0xFF, 0xFF));
    private readonly SolidColorBrush _cachedLyricDimSpotlightBrush = new(Color.FromArgb(0x38, 0xFF, 0xFF, 0xFF));
    private readonly List<(TextBlock Block, double Start, double End, bool IsAccent)> _focusedWordBlocks = [];

    // 52-bar animated waveform + 60fps stage lyrics timer
    private readonly List<Rectangle> _waveRects = [];
    private readonly List<double> _waveBaseHeights = [];
    private readonly DispatcherTimer _waveTimer = new() { Interval = TimeSpan.FromMilliseconds(33) };
    private double _wavePhase;

    // Auto-hide chrome when idle during playback
    private DateTime _lastActivity = DateTime.UtcNow;
    private bool _chromeVisible = true;
    private bool _flyoutOpen;

    public NowPlayingPage()
    {
        InitializeComponent();
        UpNext.ItemsSource = _upcoming;
        UpNext.ContextRequested += OnUpNextContext;

        var escape = new KeyboardAccelerator { Key = Windows.System.VirtualKey.Escape };
        escape.Invoked += (_, args) =>
        {
            Close();
            args.Handled = true;
        };
        KeyboardAccelerators.Add(escape);

        BuildWaveformBars();
                _waveTimer.Tick += (_, _) =>
        {
            var playing = Playback.IsPlaying;
            if (!playing && !_scrubbing && !_forceStageRefresh)
            {
                UpdateIdleChrome();
                return;
            }

            _forceStageRefresh = false;
            if (playing) _wavePhase += 0.22;
            var dur = Playback.DurationSeconds;
            var pos = Playback.PositionSeconds;
            RenderWaveform(dur > 0 ? pos / dur : 0);
            UpdateFocusedStageLyrics(pos);
            UpdateIdleChrome();
        };

        _undoTimer.Tick += (_, _) =>
        {
            _undoTimer.Stop();
            _cleared = null;
            RenderQueueHeader();
        };

        _lyrics = new LyricsPanel(LyricsScroll, LyricsLines, DispatcherQueue);
        _lyrics.Seek = seconds => Playback.SeekSeconds(seconds);
        _lyrics.Share = (lines, index) =>
        {
            if (Playback.CurrentSong is { } song) _ = LyricsShare.ShowAsync(song, lines, index);
        };
        _lyrics.PositionSource = () => Playback.PositionSeconds;
        LyricsScroll.PointerPressed += (_, _) => _lyrics.UserScrolled = true;
        LyricsScroll.PointerWheelChanged += (_, _) => _lyrics.UserScrolled = true;
    }

    private Color ActiveThemeAccent =>
        App.Settings.KittyMode
            ? Color.FromArgb(0xFF, 0xFF, 0x70, 0xAD)
            : _songAccent;

        private static Color BoostVibrancy(Color c)
    {
        var max = Math.Max(c.R, Math.Max(c.G, c.B));
        var min = Math.Min(c.R, Math.Min(c.G, c.B));
        var luma = (0.299 * c.R + 0.587 * c.G + 0.114 * c.B) / 255.0;
        if (max - min < 26 && luma < 0.45)
        {
            return Color.FromArgb(0xFF, 0x7C, 0xC4, 0xFF);
        }

        var lift = luma < 0.58 ? (0.64 / Math.Max(0.18, luma)) : 1.08;
        byte Scale(byte v) => (byte)Math.Clamp((int)Math.Round(v * lift + 28), 95, 255);
        return Color.FromArgb(0xFF, Scale(c.R), Scale(c.G), Scale(c.B));
    }

    private FontFamily ActiveLyricFontFamily => _fontPresetName switch
    {
        "Editorial" => new FontFamily("Georgia"),
        "Studio Mono" => new FontFamily("Cascadia Code"),
        "Calligraphy" => new FontFamily("Gabriola"),
        _ => new FontFamily("Segoe UI Variable Display"),
    };

    private void OnRootPointerActivity(object sender, PointerRoutedEventArgs e)
    {
        _lastActivity = DateTime.UtcNow;
        if (!_chromeVisible)
        {
            SetChromeVisibility(true);
        }
    }

    private void UpdateIdleChrome()
    {
        var shouldShow = _flyoutOpen || _mode != StageMode.Studio || !Playback.IsPlaying || (DateTime.UtcNow - _lastActivity).TotalSeconds < 3.2;
        if (shouldShow != _chromeVisible)
        {
            SetChromeVisibility(shouldShow);
        }
    }

    private void SetChromeVisibility(bool visible)
    {
        _chromeVisible = visible;
        TopChromeBar.Opacity = visible ? 1.0 : 0.0;
        TopChromeBar.IsHitTestVisible = visible;
        StudioDock.Opacity = visible ? 1.0 : 0.0;
        StudioDock.IsHitTestVisible = visible;
        IdleWatermark.Opacity = visible ? 0.0 : 0.92;
    }

    private void BuildWaveformBars()
    {
        WaveformBars.Children.Clear();
        _waveRects.Clear();
        _waveBaseHeights.Clear();
        const int count = 52;
        for (var i = 0; i < count; i++)
        {
            var baseRatio = 0.26 + 0.74 * Math.Abs(Math.Sin(i * 0.55 + 0.8));
            _waveBaseHeights.Add(baseRatio);
            var bar = new Rectangle
            {
                Width = 2.2,
                Height = Math.Max(4, 24 * baseRatio),
                RadiusX = 1.1,
                RadiusY = 1.1,
                Fill = new SolidColorBrush(Color.FromArgb(0x45, 0xFF, 0xFF, 0xFF)),
                VerticalAlignment = VerticalAlignment.Center
            };
            _waveRects.Add(bar);
            WaveformBars.Children.Add(bar);
        }
    }

        private void RenderWaveform(double progress)
    {
        var clamped = Math.Clamp(progress, 0, 1);
        var activeColor = ActiveThemeAccent;
        if (_cachedWaveAccentColor != activeColor)
        {
            _cachedWaveAccentColor = activeColor;
            _cachedWaveAccentBrush = new SolidColorBrush(activeColor);
        }

        var playing = Playback.IsPlaying;
        for (var i = 0; i < _waveRects.Count; i++)
        {
            var ratio = (double)i / _waveRects.Count;
            var active = ratio <= clamped;
            var boost = playing && active ? (0.82 + 0.18 * Math.Sin(_wavePhase + i * 0.42)) : 1.0;
            _waveRects[i].Height = Math.Clamp(24 * _waveBaseHeights[i] * boost, 4, 25);
            _waveRects[i].Fill = active ? _cachedWaveAccentBrush : _cachedWaveInactiveBrush;
        }
    }

    private void SeekFromWaveform(double x)
    {
        var duration = Playback.DurationSeconds;
        if (duration <= 0 || WaveformHost.ActualWidth <= 0) return;
        var ratio = Math.Clamp(x / WaveformHost.ActualWidth, 0, 1);
        var target = ratio * duration;
        UpdateTimes(target);
        RenderWaveform(ratio);
        Playback.SeekSeconds(target);
    }

    private void OnWaveformPointerPressed(object sender, PointerRoutedEventArgs e)
    {
        _scrubbing = true;
        WaveformHost.CapturePointer(e.Pointer);
        SeekFromWaveform(e.GetCurrentPoint(WaveformHost).Position.X);
    }

    private void OnWaveformPointerMoved(object sender, PointerRoutedEventArgs e)
    {
        if (!_scrubbing) return;
        SeekFromWaveform(e.GetCurrentPoint(WaveformHost).Position.X);
    }

    private void OnWaveformPointerReleased(object sender, PointerRoutedEventArgs e)
    {
        if (!_scrubbing) return;
        _scrubbing = false;
        WaveformHost.ReleasePointerCapture(e.Pointer);
    }

    protected override void OnNavigatedTo(NavigationEventArgs args)
    {
        base.OnNavigatedTo(args);
        _mode = args.Parameter is "queue" ? StageMode.Queue : StageMode.Studio;
        _lastActivity = DateTime.UtcNow;

        Playback.TrackChanged += OnTrackChanged;
        Playback.QueueChanged += OnQueueChanged;
        Playback.PlayStateChanged += OnPlayStateChanged;
        Playback.PositionTick += OnPositionTick;
        Playback.SleepChanged += OnSleepChanged;
        App.Library.Changed += OnLibraryChanged;
        App.Settings.Changed += OnSettingsChanged;
        EnergySaver.Changed += OnEnergySaverChanged;

        UpdateSleepPill();
        ApplyKittyVisuals();
        RenderTrack();
        RenderQueue();
        RenderPlayState();
        ApplyStageMode();
        _lyrics?.PlayEntrance();
        _waveTimer.Start();
    }

    protected override void OnNavigatedFrom(NavigationEventArgs args)
    {
        base.OnNavigatedFrom(args);
        Playback.TrackChanged -= OnTrackChanged;
        Playback.QueueChanged -= OnQueueChanged;
        Playback.PlayStateChanged -= OnPlayStateChanged;
        Playback.PositionTick -= OnPositionTick;
        Playback.SleepChanged -= OnSleepChanged;
        App.Library.Changed -= OnLibraryChanged;
        App.Settings.Changed -= OnSettingsChanged;
        EnergySaver.Changed -= OnEnergySaverChanged;
        _lyrics?.Pause();
        _waveTimer.Stop();
        Drift.Stop();
        KittyBob.Stop();
    }

    private void OnTrackChanged() => DispatcherQueue.TryEnqueue(RenderTrack);
    private void OnQueueChanged() => DispatcherQueue.TryEnqueue(RenderQueue);
    private void OnPlayStateChanged() => DispatcherQueue.TryEnqueue(RenderPlayState);
    private void OnLibraryChanged() => DispatcherQueue.TryEnqueue(UpdateLike);
    private void OnSettingsChanged(Settings _) => DispatcherQueue.TryEnqueue(ApplyKittyVisuals);
    private void OnSleepChanged() => DispatcherQueue.TryEnqueue(UpdateSleepPill);
    private void OnEnergySaverChanged() => DispatcherQueue.TryEnqueue(RenderPlayState);

    private void OnKittyModeToggleClick(object sender, RoutedEventArgs e)
    {
        App.Settings.Update(s => s.KittyMode = !s.KittyMode);
        ShellChrome.ApplyTheme();
        ApplyKittyVisuals();
    }

        private void SyncBackdropTint()
    {
        var kitty = App.Settings.KittyMode;
        var primary = kitty ? Color.FromArgb(0xFF, 0xFF, 0x4D, 0x94) : _songAccent;
        var secondary = kitty ? Color.FromArgb(0xFF, 0xC0, 0x26, 0xD3) : _songSecondary;

        Mesh.Background = new SolidColorBrush(kitty
            ? Color.FromArgb(0xFF, 0x1A, 0x0C, 0x16)
            : Color.FromArgb(0xFF,
                (byte)Math.Clamp(14 + primary.R / 10, 14, 46),
                (byte)Math.Clamp(14 + primary.G / 10, 14, 46),
                (byte)Math.Clamp(16 + primary.B / 10, 16, 50)));

        AnimateColor(BlobAColor, Color.FromArgb(0xD8, primary.R, primary.G, primary.B));
        AnimateColor(BlobAFade, Color.FromArgb(0x00, primary.R, primary.G, primary.B));
        AnimateColor(BlobBColor, Color.FromArgb(0xC4, secondary.R, secondary.G, secondary.B));
        AnimateColor(BlobBFade, Color.FromArgb(0x00, secondary.R, secondary.G, secondary.B));

        Fade(BlobA, kitty ? 0.72 : 0.68);
        Fade(BlobB, kitty ? 0.62 : 0.58);
        KittyPinkWash.Visibility = Visibility.Visible;
        Fade(KittyPinkWash, kitty ? 0.85 : 0.0);
    }

    private static void AnimateColor(GradientStop stop, Color to)
    {
        var anim = new Microsoft.UI.Xaml.Media.Animation.ColorAnimation
        {
            To = to,
            Duration = TimeSpan.FromMilliseconds(550),
            EasingFunction = new Microsoft.UI.Xaml.Media.Animation.CubicEase { EasingMode = Microsoft.UI.Xaml.Media.Animation.EasingMode.EaseOut }
        };
        Microsoft.UI.Xaml.Media.Animation.Storyboard.SetTarget(anim, stop);
        Microsoft.UI.Xaml.Media.Animation.Storyboard.SetTargetProperty(anim, "Color");
        var sb = new Microsoft.UI.Xaml.Media.Animation.Storyboard();
        sb.Children.Add(anim);
        sb.Begin();
    }

    private void ApplyKittyVisuals()
    {
        var kitty = App.Settings.KittyMode;
        var accent = ActiveThemeAccent;
        KittyOverlay.Visibility = kitty ? Visibility.Visible : Visibility.Collapsed;
        SyncBackdropTint();
        KittyToggleText.Text = kitty ? "Kitty Mode by Avnisha: ON" : "Kitty Mode by Avnisha: OFF";
        KittyTogglePill.Background = new SolidColorBrush(kitty
            ? Color.FromArgb(0xCC, 0xFF, 0x4D, 0x94)
            : Color.FromArgb(0x59, 0x14, 0x16, 0x1E));
        StageRimBorder.BorderBrush = new SolidColorBrush(kitty
            ? Color.FromArgb(0xAA, 0xFF, 0x85, 0xB8)
            : Color.FromArgb(0x33, accent.R, accent.G, accent.B));
        StudioDock.BorderBrush = new SolidColorBrush(kitty
            ? Color.FromArgb(0x99, 0xFF, 0x85, 0xB8)
            : Color.FromArgb(0x45, accent.R, accent.G, accent.B));
        WatermarkDash.Fill = new SolidColorBrush(accent);
        OffsetValueText.Foreground = new SolidColorBrush(accent);

        if (_lyrics is not null)
        {
            _lyrics.AccentColor = accent;
        }

        _lastFocusedLineIdx = -2; _forceStageRefresh = true;
        UpdateFocusedStageLyrics(Playback.PositionSeconds);

        if (kitty) KittyBob.Begin();
        else KittyBob.Stop();
    }

    private void OnStylePresetClick(object sender, RoutedEventArgs e)
    {
        var menu = new MenuFlyout();
        string[] styles = ["Stack", "Spotlight", "Poster", "Ribbon Ink", "Kinetic"];
        foreach (var st in styles)
        {
            var item = new ToggleMenuFlyoutItem { Text = $"Style: {st}", IsChecked = _lyricStyleName == st };
            var chosen = st;
            item.Click += (_, _) =>
            {
                _lyricStyleName = chosen;
                StylePresetLabel.Text = "${_lyricStyleName} • ${_fontPresetName}";
                _lastFocusedLineIdx = -2; _forceStageRefresh = true;
                UpdateFocusedStageLyrics(Playback.PositionSeconds);
                _lastFocusedLineIdx = -2; _forceStageRefresh = true;
                UpdateFocusedStageLyrics(Playback.PositionSeconds);
            };
            menu.Items.Add(item);
        }

        menu.Items.Add(new MenuFlyoutSeparator());
        string[] fonts = ["Studio Sans", "Editorial", "Studio Mono", "Calligraphy"];
        foreach (var fp in fonts)
        {
            var item = new ToggleMenuFlyoutItem { Text = $"Font: {fp}", IsChecked = _fontPresetName == fp };
            var chosen = fp;
            item.Click += (_, _) =>
            {
                _fontPresetName = chosen;
                StylePresetLabel.Text = "${_lyricStyleName} • ${_fontPresetName}";
                _lastFocusedLineIdx = -2; _forceStageRefresh = true;
                UpdateFocusedStageLyrics(Playback.PositionSeconds);
                _lastFocusedLineIdx = -2; _forceStageRefresh = true;
                UpdateFocusedStageLyrics(Playback.PositionSeconds);
            };
            menu.Items.Add(item);
        }

        _flyoutOpen = true;
        menu.Closed += (_, _) => { _flyoutOpen = false; _lastActivity = DateTime.UtcNow; };
        menu.ShowAt(StylePresetBtn);
    }

    private void RenderTrack()
    {
        var song = Playback.CurrentSong;
        Idle.Visibility = song is null ? Visibility.Visible : Visibility.Collapsed;
        Layout.Visibility = song is null ? Visibility.Collapsed : Visibility.Visible;
        if (song is null)
        {
            return;
        }

        TitleText.Text = song.Title;
        DockTitleText.Text = song.Title;
        DockArtistText.Text = song.ArtistLine;
        WatermarkTitle.Text = song.Title.ToUpperInvariant();
        WatermarkArtist.Text = $"•  {song.ArtistLine}";
        ArtistLink.Content = song.ArtistLine;
        ArtistLink.IsEnabled = song.Artists.Any(a => a.Id is not null);
        Art.SetSource(Cover, song.Artwork);
        Art.SetSource(CompactCoverImage, song.Artwork);
        Art.SetSource(BackdropArt, song.Artwork);
        FailureBanner.Visibility = Visibility.Collapsed;
        _lastFocusedLineIdx = -2; _forceStageRefresh = true;
        UpdateLike();
        UpdateOffsetDisplay();
        OnPositionTick();
        _ = PaintAsync(song);
        _ = LoadLyricsAsync(song);
    }

    private async System.Threading.Tasks.Task LoadLyricsAsync(Song song)
    {
        if (_lyricsFor == song.Id)
        {
            return;
        }

        _lyricsFor = song.Id;
        _currentLyrics = null;
        _lastFocusedLineIdx = -2; _forceStageRefresh = true;
        PrevLyricText.Text = "";
        NextLyricText.Text = "";
        ActiveWordsHost.Children.Clear();
        ActiveFallbackText.Visibility = Visibility.Visible;
        ActiveFallbackText.Text = "Syncing lyrics...";
        _lyrics?.Load(null);

        Lyrics? lyrics;
        try
        {
            lyrics = await LyricsService.For(song);
        }
        catch (Exception)
        {
            lyrics = null;
        }

        if (_lyricsFor != song.Id)
        {
            return;
        }

        _currentLyrics = lyrics;
        _lyrics?.Load(lyrics);
        _currentSongOffset = App.Library.LyricsOffset(song.Id);
        var offset = _currentSongOffset;
        if (_lyrics is not null) _lyrics.Offset = offset;
        UpdateOffsetDisplay();
        if (lyrics is null)
        {
            ActiveWordsHost.Children.Clear();
            ActiveFallbackText.Visibility = Visibility.Visible;
            ActiveFallbackText.Text = "No synced lyrics available for this track.";
            return;
        }

        ActiveFallbackText.Visibility = Visibility.Collapsed;
        _lyrics?.PlayEntrance();
        UpdateFocusedStageLyrics(Playback.PositionSeconds);
    }

        private void UpdateFocusedStageLyrics(double positionSeconds)
    {
        if (_mode != StageMode.Studio || _currentLyrics is not { } lyrics)
        {
            return;
        }

        if (!lyrics.IsSynced || lyrics.Lines.Count == 0)
        {
            ActiveWordsHost.Children.Clear();
            ActiveFallbackText.Visibility = Visibility.Visible;
            ActiveFallbackText.Text = string.IsNullOrWhiteSpace(lyrics.Plain) ? "Instrumental" : lyrics.Plain;
            PrevLyricText.Text = "";
            NextLyricText.Text = "";
            return;
        }

        var songId = Playback.CurrentSong?.Id ?? "";
        var effectiveTime = positionSeconds + 0.15 - _currentSongOffset;
        var idx = Lyrics.IndexOf(effectiveTime, lyrics.Lines) ?? 0;
        idx = Math.Clamp(idx, 0, lyrics.Lines.Count - 1);

        var font = ActiveLyricFontFamily;
        var accent = ActiveThemeAccent;

        var isPoster = _lyricStyleName == "Poster";
        var isSpotlight = _lyricStyleName == "Spotlight";
        var isRibbon = _lyricStyleName == "Ribbon Ink";
        var isKinetic = _lyricStyleName == "Kinetic";

        var activeFontSize = isPoster ? 42.0 : (isRibbon ? 37.0 : 36.0);
        var activeWeight = isRibbon ? FontWeights.Bold : FontWeights.ExtraBold;
        var activeStyle = isRibbon ? Windows.UI.Text.FontStyle.Italic : Windows.UI.Text.FontStyle.Normal;

        if (idx != _lastFocusedLineIdx)
        {
            _lastFocusedLineIdx = idx;
            var maxW = Math.Max(340.0, FocusedStageView.ActualWidth > 40 ? FocusedStageView.ActualWidth - 32 : 660.0);

            PrevLyricText.MaxWidth = maxW;
            NextLyricText.MaxWidth = maxW;
            PrevLyricText.FontFamily = font;
            NextLyricText.FontFamily = font;
            PrevLyricText.Opacity = isSpotlight ? 0.35 : 0.75;
            NextLyricText.Opacity = isSpotlight ? 0.45 : 0.85;
            PrevLyricText.Text = idx > 0 ? lyrics.Lines[idx - 1].Text : "";
            NextLyricText.Text = idx + 1 < lyrics.Lines.Count ? lyrics.Lines[idx + 1].Text : "";

            ActiveFallbackText.Visibility = Visibility.Collapsed;
            ActiveWordsHost.Children.Clear();
            _focusedWordBlocks.Clear();

            var activeLine = lyrics.Lines[idx];
            var lineStart = activeLine.Time;
            var nextStart = idx + 1 < lyrics.Lines.Count ? lyrics.Lines[idx + 1].Time : (activeLine.End ?? lineStart + 3.5);
            var span = Math.Max(0.4, nextStart - lineStart);

            var parts = activeLine.Text.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var hasValidWords = activeLine.Words.Count > 0
                && activeLine.Words[0].Start >= lineStart - 0.6
                && activeLine.Words[^1].End <= nextStart + 1.5
                && activeLine.Words[^1].End > activeLine.Words[0].Start;
            var rawWords = hasValidWords
                ? activeLine.Words.Select(w => (w.Text, w.SpaceAfter, w.Start, w.End)).ToList()
                : parts.Select((t, i) => (t, true, lineStart + span * i / Math.Max(1, parts.Length), lineStart + span * (i + 1) / Math.Max(1, parts.Length))).ToList();

            var row = new StackPanel { Orientation = Orientation.Horizontal };
            ActiveWordsHost.Children.Add(row);
            double usedW = 0;

            for (var w = 0; w < rawWords.Count; w++)
            {
                var (txt, sp, st, en) = rawWords[w];
                var isKey = w >= Math.Max(1, rawWords.Count - 2) || txt.Length >= 7;
                var tb = new TextBlock
                {
                    Text = txt,
                    FontFamily = font,
                    FontSize = activeFontSize,
                    FontWeight = activeWeight,
                    FontStyle = activeStyle,
                    Margin = new Thickness(0, 0, sp ? 11 : 0, 0),
                    RenderTransformOrigin = new Windows.Foundation.Point(0.5, 0.5),
                    RenderTransform = new CompositeTransform(),
                };
                tb.Measure(new Windows.Foundation.Size(double.PositiveInfinity, double.PositiveInfinity));
                var ww = tb.DesiredSize.Width + tb.Margin.Right;
                if (usedW > 0 && usedW + ww > maxW)
                {
                    row = new StackPanel { Orientation = Orientation.Horizontal };
                    ActiveWordsHost.Children.Add(row);
                    usedW = 0;
                }
                row.Children.Add(tb);
                usedW += ww;
                _focusedWordBlocks.Add((tb, st, en, isKey));
            }
        }

        if (_cachedLyricAccentColor != accent)
        {
            _cachedLyricAccentColor = accent;
            _cachedLyricAccentBrush = new SolidColorBrush(accent);
        }
        var accentBrush = _cachedLyricAccentBrush;
        var whiteBrush = _cachedLyricWhiteBrush;
        var dimBrush = isSpotlight ? _cachedLyricDimSpotlightBrush : _cachedLyricDimStandardBrush;

        var popScale = isKinetic ? 1.11 : (isPoster ? 1.04 : 1.06);
        var popLift = isKinetic ? -4.5 : (isRibbon ? -1.5 : -2.5);

        for (var i = 0; i < _focusedWordBlocks.Count; i++)
        {
            var (tb, wStart, wEnd, isKey) = _focusedWordBlocks[i];
            var isSung = effectiveTime >= wEnd;
            var isActive = effectiveTime >= wStart && effectiveTime <= wEnd;

            tb.Foreground = (isActive || isSung)
                ? (isKey ? accentBrush : whiteBrush)
                : dimBrush;

            if (tb.RenderTransform is CompositeTransform ct)
            {
                var targetScale = isActive ? popScale : 1.0;
                var targetY = isActive ? popLift : 0.0;
                ct.ScaleX += (targetScale - ct.ScaleX) * 0.28;
                ct.ScaleY = ct.ScaleX;
                ct.TranslateY += (targetY - ct.TranslateY) * 0.28;
            }
        }
    }

    private void UpdateOffsetDisplay()
    {
        if (Playback.CurrentSong is not { } song)
        {
            OffsetValueText.Text = "0.00s";
            return;
        }

        _currentSongOffset = App.Library.LyricsOffset(song.Id);
        var offset = _currentSongOffset;
        OffsetValueText.Text = offset > 0 ? $"+{offset:F2}s" : $"{offset:F2}s";
    }

    private void OnOffsetResetTapped(object sender, TappedRoutedEventArgs e) { if (Playback.CurrentSong is not { } song) return; App.Library.SetLyricsOffset(0, song.Id); if (_lyrics is not null) _lyrics.Offset = 0; UpdateOffsetDisplay(); _lastFocusedLineIdx = -2; _forceStageRefresh = true; UpdateFocusedStageLyrics(Playback.PositionSeconds); }

    private void OnOffsetMinusClick(object sender, RoutedEventArgs e)
    {
        if (Playback.CurrentSong is not { } song) return;
        var next = Math.Round((App.Library.LyricsOffset(song.Id) - 0.25) * 100) / 100;
        App.Library.SetLyricsOffset(next, song.Id);
        if (_lyrics is not null) _lyrics.Offset = App.Library.LyricsOffset(song.Id);
        UpdateOffsetDisplay();
        _lastFocusedLineIdx = -2; _forceStageRefresh = true;
        UpdateFocusedStageLyrics(Playback.PositionSeconds);
    }

    private void OnOffsetPlusClick(object sender, RoutedEventArgs e)
    {
        if (Playback.CurrentSong is not { } song) return;
        var next = Math.Round((App.Library.LyricsOffset(song.Id) + 0.25) * 100) / 100;
        App.Library.SetLyricsOffset(next, song.Id);
        if (_lyrics is not null) _lyrics.Offset = App.Library.LyricsOffset(song.Id);
        UpdateOffsetDisplay();
        _lastFocusedLineIdx = -2; _forceStageRefresh = true;
        UpdateFocusedStageLyrics(Playback.PositionSeconds);
    }

    private async System.Threading.Tasks.Task PaintAsync(Song song)
    {
        if (_paletteFor == song.Id) return;
        _paletteFor = song.Id;
        Fade(BlobA, 0);
        Fade(BlobB, 0);
        if (await ArtAccent.PaletteAsync(song.Artwork) is not { Length: >= 2 } palette || _paletteFor != song.Id)
        {
            return;
        }

        _songAccent = BoostVibrancy(palette[0]);
        _songSecondary = BoostVibrancy(palette[1]);
        ApplyKittyVisuals();

        SyncBackdropTint();
    }

    private static void Fade(UIElement element, double to)
    {
        var animation = new Microsoft.UI.Xaml.Media.Animation.DoubleAnimation
        {
            To = to,
            Duration = TimeSpan.FromMilliseconds(800),
        };
        Microsoft.UI.Xaml.Media.Animation.Storyboard.SetTarget(animation, element);
        Microsoft.UI.Xaml.Media.Animation.Storyboard.SetTargetProperty(animation, "Opacity");
        var story = new Microsoft.UI.Xaml.Media.Animation.Storyboard();
        story.Children.Add(animation);
        story.Begin();
    }

    private void UpdateLike()
    {
        var liked = Playback.CurrentSong is { } song && App.Library.IsLiked(song);
        LikeIcon.Glyph = liked ? "\uEB52" : "\uEB51";
        LikeIcon.Foreground = new SolidColorBrush(liked ? ActiveThemeAccent : Colors.White);
        var label = liked ? "Remove from Liked" : "Add to Liked";
        ToolTipService.SetToolTip(LikeButton, label);
    }

    private void RenderPlayState()
    {
        var playing = Playback.IsPlaying;
        var loading = Playback.IsLoading;
        PlayIcon.Glyph = playing ? "\uE769" : "\uF5B0";
        PlayIcon.Visibility = loading ? Visibility.Collapsed : Visibility.Visible;
        LoadingRing.IsActive = loading;
        LoadingRing.Visibility = loading ? Visibility.Visible : Visibility.Collapsed;
        ToolTipService.SetToolTip(PlayButton, playing ? "Pause (Space)" : "Play (Space)");

        (playing && !loading ? CoverIn : CoverOut).Begin();
        var animate = new Windows.UI.ViewManagement.UISettings().AnimationsEnabled &&
            Veyraq.Core.Settings.Current.AnimatesPlayerBackground &&
            !EnergySaver.IsOn;
        if (playing && animate) Drift.Begin();
        else Drift.Pause();
    }

    private void OnPositionTick()
    {
        var duration = Playback.DurationSeconds;
        if (_scrubbing || duration <= 0)
        {
            return;
        }

        var pos = Math.Clamp(Playback.PositionSeconds, 0, duration);
        UpdateTimes(pos);
        RenderWaveform(pos / duration);
        _lyrics?.SetPosition(Playback.PositionSeconds);
        _lyrics?.Follow();
    }

    private void UpdateTimes(double position)
    {
        var duration = Playback.DurationSeconds;
        ElapsedText.Text = Format(position);
        RemainingText.Text = "-" + Format(Math.Max(0, duration - position));
    }

    private static string Format(double seconds)
    {
        var total = (long)Math.Floor(Math.Max(0, seconds));
        return total >= 3600 ? $"{total / 3600}:{total % 3600 / 60:D2}:{total % 60:D2}" : $"{total / 60}:{total % 60:D2}";
    }

    private void RenderQueue()
    {
        ShuffleToggle.IsChecked = Playback.Queue.IsShuffled;
        var repeat = Playback.Queue.Repeat;
        RepeatToggle.IsChecked = repeat != RepeatMode.Off;
        RepeatIcon.Glyph = repeat == RepeatMode.One ? "\uE8ED" : "\uE8EE";
        RepeatText.Text = repeat == RepeatMode.One ? "Repeat one" : "Repeat";
        AutoplayToggle.IsChecked = Playback.Autoplay;

        if (!_dragging)
        {
            var upcoming = Playback.Queue.Upcoming;
            var same = upcoming.Count >= _upcoming.Count && _upcoming.Select((item, i) => upcoming[i].Id == item.Id).All(x => x);
            if (same)
            {
                foreach (var item in upcoming.Skip(_upcoming.Count)) _upcoming.Add(item);
            }
            else
            {
                _upcoming.Clear();
                foreach (var item in upcoming) _upcoming.Add(item);
            }
        }

        MoreSkeleton.Content = Playback.IsExtending ? Skeletons.Rows(3) : null;
        EndNote.Visibility = !Playback.Autoplay && Playback.Queue.Repeat == RepeatMode.Off ? Visibility.Visible : Visibility.Collapsed;
        EndNote.Text = _upcoming.Count == 0
            ? "Turn on Autoplay to keep going with songs like this one."
            : "The queue ends here. Autoplay would keep going with songs like the last one.";
        RenderQueueHeader();
    }

    private void RenderQueueHeader()
    {
        UpNextTitle.Text = _upcoming.Count == 0 ? "Nothing up next" : "Up Next";
        UndoLink.Visibility = _cleared is not null ? Visibility.Visible : Visibility.Collapsed;
        ClearLink.Visibility = _cleared is null && _upcoming.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    private void OnUpNextLoaded(object sender, RoutedEventArgs e)
    {
        _queueScroller ??= Descendant<ScrollViewer>(UpNext);
        if (_queueScroller is { } scroller)
        {
            scroller.ViewChanged += (_, _) =>
            {
                if (scroller.ScrollableHeight > 0 && scroller.VerticalOffset > scroller.ScrollableHeight - 400)
                {
                    _ = Playback.LoadMoreAsync();
                }
            };
        }
    }

    private void OnUpNextClick(object sender, ItemClickEventArgs e)
    {
        if (e.ClickedItem is QueueItem item) _ = Playback.JumpAsync(item.Id);
    }

    private void OnUpNextContext(UIElement sender, ContextRequestedEventArgs args)
    {
        if (args.OriginalSource is not FrameworkElement { DataContext: QueueItem item })
        {
            return;
        }

        var menu = SongMenu.Build(item.Song, [.. Playback.Queue.Items.Select(i => i.Song)]);
        var remove = new MenuFlyoutItem { Text = "Remove from queue", Icon = new FontIcon { Glyph = "\uE711" } };
        remove.Click += (_, _) => Playback.Remove(item.Id);
        menu.Items.Insert(0, remove);
        menu.Items.Insert(1, new MenuFlyoutSeparator());
        if (args.TryGetPosition(UpNext, out var at)) menu.ShowAt(UpNext, at);
        else menu.ShowAt(UpNext);
        args.Handled = true;
    }

    private void OnDragStarting(object sender, DragItemsStartingEventArgs e)
    {
        _dragging = true;
        _dragged = e.Items.FirstOrDefault() as QueueItem;
        _dragFrom = _dragged is null ? -1 : _upcoming.IndexOf(_dragged);
    }

    private void OnDragCompleted(ListViewBase sender, DragItemsCompletedEventArgs args)
    {
        _dragging = false;
        if (_dragged is { } item && _dragFrom >= 0 && _upcoming.IndexOf(item) is var to and >= 0 && to != _dragFrom)
        {
            Playback.MoveUpcoming(_dragFrom, to);
        }

        _dragged = null;
        RenderQueue();
    }

    private void OnShuffleClick(object sender, RoutedEventArgs e) => Playback.SetShuffle(ShuffleToggle.IsChecked == true);
    private void OnRepeatClick(object sender, RoutedEventArgs e) => Playback.CycleRepeat();
    private void OnAutoplayClick(object sender, RoutedEventArgs e) => Playback.SetAutoplay(AutoplayToggle.IsChecked == true);

    private void OnClearClick(object sender, RoutedEventArgs e)
    {
        _cleared = [.. Playback.Queue.Upcoming.Select(i => i.Song)];
        Playback.ClearUpcoming();
        _undoTimer.Start();
        RenderQueueHeader();
    }

    private void OnUndoClick(object sender, RoutedEventArgs e)
    {
        if (_cleared is not { } songs) return;
        _undoTimer.Stop();
        _cleared = null;
        Playback.ClearUpcoming();
        Playback.AddToQueue(songs);
    }

    private void OnPlayClick(object sender, RoutedEventArgs e) => Playback.Toggle();
    private void OnPrevClick(object sender, RoutedEventArgs e) => _ = Playback.PreviousAsync();
    private void OnNextClick(object sender, RoutedEventArgs e) => _ = Playback.NextAsync();

    private void OnLikeClick(object sender, RoutedEventArgs e)
    {
        if (Playback.CurrentSong is { } song) App.Library.ToggleLike(song);
    }

    private void OnArtistClick(object sender, RoutedEventArgs e)
    {
        if (Playback.CurrentSong?.Artists.FirstOrDefault(a => a.Id is not null) is { Id: { } id })
        {
            Navigator.Go(typeof(ArtistPage), id);
        }
    }

    private void OnMoreClick(object sender, RoutedEventArgs e)
    {
        if (Playback.CurrentSong is { } song)
        {
            var menu = SongMenu.Build(song, [.. Playback.Queue.Items.Select(i => i.Song)]);
            menu.Items.Insert(0, BuildSleepMenu());
            menu.Items.Insert(1, new MenuFlyoutSeparator());
            _flyoutOpen = true;
            menu.Closed += (_, _) => { _flyoutOpen = false; _lastActivity = DateTime.UtcNow; };
            menu.ShowAt(MoreButton);
        }
    }

    private void OnSleepPillClick(object sender, RoutedEventArgs e)
    {
        var menu = new MenuFlyout();
        AddSleepItems(menu.Items);
        menu.ShowAt(SleepPill);
    }

    private MenuFlyoutSubItem BuildSleepMenu()
    {
        var submenu = new MenuFlyoutSubItem
        {
            Text = "Sleep timer",
            Icon = new FontIcon { Glyph = "\uE708" },
        };
        AddSleepItems(submenu.Items);
        return submenu;
    }

    private void AddSleepItems(IList<MenuFlyoutItemBase> items)
    {
        var off = new ToggleMenuFlyoutItem { Text = "Off", IsChecked = !Playback.IsSleepArmed };
        off.Click += (_, _) => Playback.CancelSleep();
        items.Add(off);
        items.Add(new MenuFlyoutSeparator());

        foreach (var minutes in PlaybackService.SleepPresets)
        {
            var item = new ToggleMenuFlyoutItem { Text = $"{minutes} minutes", IsChecked = Playback.SleepMinutes == minutes };
            var chosen = minutes;
            item.Click += (_, _) => Playback.SleepIn(chosen);
            items.Add(item);
        }

        items.Add(new MenuFlyoutSeparator());
        var end = new ToggleMenuFlyoutItem { Text = "End of song", IsChecked = Playback.SleepAtEnd };
        end.Click += (_, _) =>
        {
            if (Playback.SleepAtEnd) Playback.CancelSleep();
            else Playback.SleepAtEndOfSong();
        };
        items.Add(end);
    }

    private void UpdateSleepPill()
    {
        var label = Playback.SleepLabel;
        SleepPill.Visibility = label is null ? Visibility.Collapsed : Visibility.Visible;
        if (label is not null) SleepPillText.Text = label;
    }

    private void OnMiniClick(object sender, RoutedEventArgs e)
    {
        App.Shell?.ShowMiniPlayer();
        Close();
    }

    private void OnRetryClick(object sender, RoutedEventArgs e) => Playback.Toggle();

    private void OnStudioModeClick(object sender, RoutedEventArgs e)
    {
        _mode = StageMode.Studio;
        ApplyStageMode();
    }

    private void OnSingModeClick(object sender, RoutedEventArgs e)
    {
        _mode = StageMode.Sing;
        ApplyStageMode();
    }

    private void OnQueueToggleClick(object sender, RoutedEventArgs e)
    {
        _mode = _mode == StageMode.Queue ? StageMode.Studio : StageMode.Queue;
        ApplyStageMode();
    }

    private void ApplyStageMode()
    {
        var white = new SolidColorBrush(Colors.White);
        var black = new SolidColorBrush(Colors.Black);
        var clear = new SolidColorBrush(Colors.Transparent);
        var muted = new SolidColorBrush(Color.FromArgb(204, 255, 255, 255));

        StudioModeBtn.Background = _mode == StageMode.Studio ? white : clear;
        StudioModeBtn.Foreground = _mode == StageMode.Studio ? black : muted;

        SingModeBtn.Background = _mode == StageMode.Sing ? white : clear;
        SingModeBtn.Foreground = _mode == StageMode.Sing ? black : muted;

        QueueModeBtn.Background = _mode == StageMode.Queue ? white : clear;
        QueueModeBtn.Foreground = _mode == StageMode.Queue ? black : muted;

        SetChromeVisibility(true);

        if (_mode == StageMode.Sing)
        {
            StudioArtCard.Visibility = Visibility.Collapsed;
            QueuePanel.Visibility = Visibility.Collapsed;
            FocusedStageView.Visibility = Visibility.Collapsed;
            LyricsView.Visibility = Visibility.Visible;
            LyricsColumn.Width = new GridLength(1, GridUnitType.Star);
            ArtColumn.Width = new GridLength(0);
            _lyrics?.PlayEntrance();
            _lyrics?.SetPosition(Playback.PositionSeconds);
            _lyrics?.Follow();
        }
        else if (_mode == StageMode.Queue)
        {
            StudioArtCard.Visibility = Visibility.Collapsed;
            FocusedStageView.Visibility = Visibility.Collapsed;
            LyricsView.Visibility = Visibility.Visible;
            QueuePanel.Visibility = Visibility.Visible;
            LyricsColumn.Width = new GridLength(1.25, GridUnitType.Star);
            ArtColumn.Width = new GridLength(1, GridUnitType.Star);
            _lyrics?.PlayEntrance();
            _lyrics?.SetPosition(Playback.PositionSeconds);
            _lyrics?.Follow();
        }
        else
        {
            QueuePanel.Visibility = Visibility.Collapsed;
            LyricsView.Visibility = Visibility.Collapsed;
            StudioArtCard.Visibility = Visibility.Visible;
            FocusedStageView.Visibility = Visibility.Visible;
            LyricsColumn.Width = new GridLength(1.55, GridUnitType.Star);
            ArtColumn.Width = new GridLength(1, GridUnitType.Star);
            _lastFocusedLineIdx = -2; _forceStageRefresh = true;
            UpdateFocusedStageLyrics(Playback.PositionSeconds);
        }
    }

    private void OnCloseClick(object sender, RoutedEventArgs e) => Close();

    private void Close()
    {
        if (Frame.CanGoBack) Frame.GoBack();
        else Navigator.Go(typeof(HomePage));
    }

    private void OnRootSizeChanged(object sender, SizeChangedEventArgs e)
    {
        var mx = e.NewSize.Width * 0.40;
        var my = e.NewSize.Height * 0.40;
        BlobA.Margin = BlobB.Margin = new Thickness(-mx, -my, -mx, -my);
        // Oversized full-bleed backdrop so blurred edges never show as side strips
        BackdropArt.Margin = new Thickness(0);
        var w = e.NewSize.Width;
        var compact = w < 1020;
        CenterStageGrid.Padding = compact ? new Thickness(24, 0, 24, 0) : new Thickness(54, 0, 54, 0);
        CenterStageGrid.ColumnSpacing = compact ? 24 : 56;
        var coverSize = Math.Clamp(w * 0.24, 190, 310);
        CoverHost.Width = coverSize;
        CoverHost.Height = coverSize;
        StudioDock.MaxWidth = Math.Max(520, w - 48);
        DockTrackInfo.Width = w < 860 ? 116 : 168;
        WaveformHost.Width = w < 860 ? 140 : 220;
    }

    private static T? Descendant<T>(DependencyObject root) where T : DependencyObject
    {
        for (var i = 0; i < VisualTreeHelper.GetChildrenCount(root); i++)
        {
            var child = VisualTreeHelper.GetChild(root, i);
            if (child is T match) return match;
            if (Descendant<T>(child) is { } deeper) return deeper;
        }

        return null;
    }
}