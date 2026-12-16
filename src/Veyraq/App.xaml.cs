using System;
using System.IO;
using Microsoft.UI.Xaml;

namespace Veyraq;

/// <summary>
/// The app: where the data lives, what the listener has chosen, and the window.
///
/// The settings live in the engine (<see cref="Veyraq.Core.Settings"/>) so the engine
/// can read them too - the lyrics services, the cache limit, the history. The shell
/// only writes them.
/// </summary>
public partial class App : Application
{
    public static MainWindow? Shell { get; private set; }

    /// <summary>Where the app keeps its state: the engine's path, one source of truth.</summary>
    public static string DataDirectory { get; } = Veyraq.Core.DataPaths.Root;

    /// <summary>The audio byte store under the data root's audio folder - the CachingLoader
    /// transport keeps every byte that streams through, so a song played before starts from the file.</summary>
    public static Veyraq.Core.Storage.AudioStore AudioStore { get; } =
        new(Path.Combine(DataDirectory, "audio"))
        {
            // How much is kept for songs played from the network is the listener's choice.
            CacheLimit = (long)Veyraq.Core.Settings.Current.CacheLimit,
        };

    /// <summary>Songs the listener downloaded, and the work of fetching them, two at a time.</summary>
    public static Veyraq.Core.Storage.Downloads Downloads { get; } = new(
        AudioStore,
        (id, cancellation) => Veyraq.Services.EngineHost.Music.StreamAsync(id, cancellation),
        id => Veyraq.Services.EngineHost.Music.StreamFailedAsync(id));

    /// <summary>Scrobbling to Last.fm: the queue in the data root, the sign-in in the Windows
    /// Credential Manager, so neither a copied data folder nor a backup carries the account.</summary>
    public static Veyraq.Core.LastFm.LastFm LastFm { get; } =
        new(DataDirectory, new Veyraq.Interop.CredentialStore("Koda/Last.fm"));

    /// <summary>The playing song on the listener's Discord profile.</summary>
    public static Veyraq.Core.Discord.DiscordPresence Discord { get; } = new();

    /// <summary>Likes, saved collections, history, stats: library.json in the data root.</summary>
    public static Veyraq.Core.Library Library { get; } = new(Veyraq.Services.Profiles.ActiveFolder);

    /// <summary>The YouTube Music account: the session in the Windows Credential Manager, and
    /// the library's sync with it.</summary>
    public static Veyraq.Core.YouTubeAccount Account => Veyraq.Services.EngineHost.Account;

    /// <summary>Close-to-tray: shipped ON; the settings file holds the listener's choice.</summary>
    public static bool CloseToTray => Veyraq.Core.Settings.Current.CloseToTray;

    /// <summary>App volume 0..100, remembered across launches with the shell settings.</summary>
    public static double Volume => Veyraq.Core.Settings.Current.Volume;

    public static Veyraq.Core.Song[] MixSongs { get; set; } = [];

    /// <summary>The listener's settings.</summary>
    public static Veyraq.Core.Settings Settings => Veyraq.Core.Settings.Current;

    public App()
    {
        // Before any window exists: the shell reads the app identity when the
        // media card binds, and an unnamed card says "Unknown app".
        Veyraq.Interop.AppIdentity.Register();

        InitializeComponent();

        // The toast channel registers before any activation is read: a notification
        // clicked while Koda was closed arrives through NotificationInvoked.
        Veyraq.Interop.Notifications.Initialize();

        // A crash leaves its real reason in the crash log (the Windows event log only shows 0xc000027b).
        UnhandledException += (_, e) => WriteCrash($"{e.Message}\n{e.Exception}");
        DebugSettings.XamlResourceReferenceFailed += (_, e) => WriteCrash($"resource: {e.Message}");
        DebugSettings.BindingFailed += (_, e) => System.Diagnostics.Debug.WriteLine(e.Message);
    }

    /// <summary>The window is going away: stop pointing the shell at it, so a closed
    /// window is not kept alive by the app.</summary>
    internal static void ForgetShell(MainWindow window)
    {
        if (ReferenceEquals(Shell, window))
        {
            Shell = null;
        }
    }

    public static void SetCloseToTray(bool value) =>
        Settings.Update(s => s.CloseToTray = value);

    public static void SetVolume(double value) =>
        Settings.Update(s => s.Volume = Math.Clamp(value, 0, 100));

    private static void WriteCrash(string text)
    {
        try
        {
            File.AppendAllText(Path.Combine(DataDirectory, "crash.txt"), $"--- {DateTime.Now:yyyy-MM-dd HH:mm:ss}\n{text}\n");
        }
        catch (Exception)
        {
            // Nothing more to do while going down.
        }
    }

    /// <summary>A failure the shell caught and carried on from: the page, the file, the reason.</summary>
    internal static void WriteError(string source, Exception error) => WriteCrash($"{source}\n{error}");

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        // Shell integration that must exist before the first window: the Run entry
        // follows the listener's setting, and koda:// links point at this build.
        Veyraq.Interop.Startup.Sync();
        Veyraq.Interop.ProtocolActivation.Register();

        Shell = new MainWindow();
        Shell.Activate();
        Veyraq.Helpers.ShellChrome.ApplyTheme();

        // Migrate any legacy plaintext lossless server secret / URL token into Windows Credential Manager.
        Settings.AttachLosslessSecrets(
            new Veyraq.Interop.CredentialStore("Koda/LosslessServer"),
            new Veyraq.Interop.CredentialStore("Koda/LosslessServerToken"));

        // Downloads the last session left unfinished carry on, now the window is up.
        Downloads.Start();

        // Last.fm hears what plays: a play is announced when its sound starts and queued once
        // enough of it was heard. Pausing listening history pauses scrobbling too.
        var playback = Veyraq.Playback.PlaybackService.Instance;
        playback.ItemStarted += item => LastFm.Started(item.Id, item.Song);
        playback.ItemHeard += (item, seconds) => LastFm.Heard(seconds, item.Id, item.Song);
        LastFm.IsPaused = !Settings.SavesListeningHistory;
        Settings.Changed += settings => LastFm.IsPaused = !settings.SavesListeningHistory;
        LastFm.SyncSoon();

        // The YouTube Music account: the saved session signs requests, the library follows the
        // account, and a play heard for a while goes to the account's YouTube history.
        var account = Veyraq.Services.EngineHost.Account;
        playback.ItemHeard += (item, seconds) =>
            account.ItemHeard(item.Id, item.Song.Id, item.Song.Duration, seconds);
        account.Changed += () => Shell?.DispatcherQueue.TryEnqueue(Veyraq.Services.Profiles.FollowAccount);
        account.Start();
        Veyraq.Services.Profiles.FollowAccount();

        // The Discord card follows what plays; it only shows while the listener has it on and
        // listening history is on.
        void ShareOnDiscord() => Discord.Update(
            Settings.SharesOnDiscord && Settings.SavesListeningHistory,
            playback.CurrentSong is { } song
                ? Veyraq.Core.Discord.DiscordNowPlaying.Of(song, playback.DurationSeconds, playback.PositionSeconds, playback.IsPlaying)
                : null);
        playback.TrackChanged += ShareOnDiscord;
        playback.PlayStateChanged += ShareOnDiscord;
        playback.PositionTick += ShareOnDiscord;
        Settings.Changed += _ => ShareOnDiscord();
        ShareOnDiscord();

        // A cold koda:// launch or a Jump List task carries its argument on this
        // process's command line.
        if (Veyraq.Interop.SingleInstance.StartupArguments.Count > 0)
        {
            HandleArguments(Shell, Veyraq.Interop.SingleInstance.StartupArguments);
        }

        // A second launch (taskbar, Start, Search, koda://) is redirected here by
        // Program/SingleInstance: show the window the listener already has. The
        // callback arrives on a pool thread, so everything UI happens on ours.
        var dispatcher = Microsoft.UI.Dispatching.DispatcherQueue.GetForCurrentThread();
        Veyraq.Interop.SingleInstance.SetHandler(() => dispatcher.TryEnqueue(() =>
        {
            Shell?.ShowFromTray();
            var pending = Veyraq.Interop.SingleInstance.TakePendingArguments();
            if (pending.Length > 0 && Shell is { } shell)
            {
                HandleArguments(shell, pending);
            }
        }));
    }

    /// <summary>Shell activations that arrive as arguments: Jump List tasks and koda:// links.</summary>
    private static void HandleArguments(MainWindow shell, System.Collections.Generic.IReadOnlyList<string> args)
    {
        Veyraq.Interop.JumpList.Handle(shell, args);
        Veyraq.Interop.ProtocolActivation.Handle(shell, args);
    }
}
