using Veyraq.Core;

namespace Veyraq.Core.Tests;

/// <summary>
/// The settings: what the listener chose, kept in one file, with defaults that hold
/// when the file is missing or damaged.
/// </summary>
public class SettingsTests
{
    [Fact]
    public void ADamagedFileLeavesTheDefaults()
    {
        var file = Path.Combine(Fixtures.Scratch, $"settings-broken-{Guid.NewGuid():N}.json");
        File.WriteAllText(file, "{ this is not json");

        var settings = Settings.Load(file);

        Assert.True(settings.CloseToTray);
        Assert.True(settings.Autoplay);
        Assert.Equal(100, settings.Volume);
        Assert.Equal(3, settings.LyricsSources.Count);
    }

    [Fact]
    public void AMissingFileLeavesTheDefaults()
    {
        var settings = Settings.Load(Path.Combine(Fixtures.Scratch, $"settings-gone-{Guid.NewGuid():N}.json"));

        Assert.True(settings.CloseToTray);
        Assert.Equal(100, settings.Volume);
    }

    [Fact]
    public void LosslessDownloadsHaveNoServerUntilOneIsTypedIn()
    {
        var settings = Settings.Load(Path.Combine(Fixtures.Scratch, $"settings-lossless-{Guid.NewGuid():N}.json"));

        Assert.Null(settings.LosslessServerUrl);
        Assert.Null(settings.LosslessServerSecret);

        // Turned on with nowhere to download from, it stays the ordinary download.
        settings.LosslessDownloads = true;
        Assert.False(settings.UsesLosslessServer);

        settings.LosslessServerUrl = "https://example.com/a/token/";
        Assert.True(settings.UsesLosslessServer);
    }

    [Theory]
    [InlineData("https://example.com/a/token/", true)]
    [InlineData("http://192.168.1.4:8080/a/token", false)]
    [InlineData("  https://example.com/  ", true)]
    [InlineData("example.com/a/token", false)]
    [InlineData("ftp://example.com/", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void ALosslessServerIsAnHttpsAddress(string? url, bool valid) =>
        Assert.Equal(valid, LosslessServer.IsValidUrl(url));

    [Fact]
    public void LegacyPlaintextSecretAndUrlToken_MigrateToSecretStore_AndAreScrubbedFromJson()
    {
        var file = Path.Combine(Fixtures.Scratch, $"settings-migrate-{Guid.NewGuid():N}.json");
        File.WriteAllText(file, """
        {
          "losslessDownloads": true,
          "losslessServerUrl": "https://lossless.example.com/a/my-secret-token/",
          "losslessServerSecret": "my-hmac-secret"
        }
        """);

        var secretStore = new MemorySecretStore();
        var tokenStore = new MemorySecretStore();

        var settings = Settings.Load(file);
        settings.AttachLosslessSecrets(secretStore, tokenStore, file);

        Assert.Equal("my-hmac-secret", secretStore.Read());
        Assert.Equal("my-secret-token", tokenStore.Read());
        Assert.Equal("https://lossless.example.com/a/my-secret-token/", settings.ResolvedLosslessServerUrl);
        Assert.Equal("my-hmac-secret", settings.ResolvedLosslessServerSecret);
        Assert.True(settings.UsesLosslessServer);

        var persistedJson = File.ReadAllText(file);
        Assert.DoesNotContain("my-hmac-secret", persistedJson);
        Assert.DoesNotContain("my-secret-token", persistedJson);
        Assert.Contains("{token}", persistedJson);
    }

    private sealed class MemorySecretStore : ISecretStore
    {
        private string? _value;
        public string? Read() => _value;
        public void Write(string? value) => _value = value;
    }

    [Fact]
    public void TheChoicesSurviveASaveAndLoad()
    {
        var settings = new Settings
        {
            CloseToTray = false,
            Autoplay = false,
            Volume = 42,
            LyricsMotion = false,
            ShowsBackingVocals = false,
            DuetSides = false,
            SavesListeningHistory = false,
            SavesSearchHistory = false,
            Theme = Theme.Dark,
            LyricsFontSize = 26,
            NormalizesVolume = false,
            Crossfades = false,
            CrossfadeSeconds = 9,
            SharesOnDiscord = true,
            CacheLimit = CacheLimit.Large,
            DisabledLyricsSources = [LyricsSource.BetterLyrics],
        };

        var text = System.Text.Json.JsonSerializer.Serialize(settings);
        var back = System.Text.Json.JsonSerializer.Deserialize<Settings>(text);

        Assert.NotNull(back);
        Assert.False(back!.CloseToTray);
        Assert.False(back.Autoplay);
        Assert.Equal(42, back.Volume);
        Assert.False(back.LyricsMotion);
        Assert.False(back.ShowsBackingVocals);
        Assert.False(back.DuetSides);
        Assert.False(back.SavesListeningHistory);
        Assert.False(back.SavesSearchHistory);
        Assert.Equal(Theme.Dark, back.Theme);
        Assert.Equal(26, back.LyricsFontSize);
        Assert.False(back.NormalizesVolume);
        Assert.False(back.Crossfades);
        Assert.Equal(9, back.CrossfadeSeconds);
        Assert.True(back.SharesOnDiscord);
        Assert.Equal(CacheLimit.Large, back.CacheLimit);
        Assert.False(back.IsEnabled(LyricsSource.BetterLyrics));
        Assert.True(back.IsEnabled(LyricsSource.YouLyPlus));
    }

    [Fact]
    public void TheLastServiceCannotBeTurnedOff()
    {
        var settings = new Settings();

        // The lyrics need somewhere to come from.
        settings.SetEnabled(LyricsSource.YouLyPlus, false);
        settings.SetEnabled(LyricsSource.BetterLyrics, false);
        settings.SetEnabled(LyricsSource.Lrclib, false);

        Assert.Single(settings.LyricsSources);
        Assert.True(settings.IsEnabled(LyricsSource.Lrclib));
    }

    [Fact]
    public void TheServicesAreAskedInTheOrderTheyWereSaved()
    {
        var settings = new Settings
        {
            LyricsSourceOrder = [LyricsSource.Lrclib, LyricsSource.YouLyPlus, LyricsSource.BetterLyrics],
            DisabledLyricsSources = [LyricsSource.YouLyPlus],
        };

        Assert.Equal([LyricsSource.Lrclib, LyricsSource.BetterLyrics], settings.LyricsSources);
    }

    [Fact]
    public void AServiceAddedLaterJoinsTheEndOfTheOrder()
    {
        // A file saved before a service existed still asks for it.
        var file = Path.Combine(Fixtures.Scratch, $"settings-order-{Guid.NewGuid():N}.json");
        File.WriteAllText(file, """{ "lyricsSourceOrder": [ "Lrclib" ] }""");

        var settings = Settings.Load(file);

        Assert.Equal(3, settings.LyricsSourceOrder.Count);
        Assert.Equal(LyricsSource.Lrclib, settings.LyricsSourceOrder[0]);
    }

    [Fact]
    public void TheOldLyricsSizeBecomesAPointSize()
    {
        var file = Path.Combine(Fixtures.Scratch, $"settings-old-size-{Guid.NewGuid():N}.json");
        File.WriteAllText(file, """{ "lyricsSize": "Large" }""");

        var settings = Settings.Load(file);

        Assert.Equal(24, settings.LyricsFontSize);
        // The old name reads as nothing, so it is never written back.
        Assert.Null(settings.LegacyLyricsSize);
    }

    [Fact]
    public void AFileWithoutTheNewerChoicesTakesTheirDefaults()
    {
        var file = Path.Combine(Fixtures.Scratch, $"settings-older-{Guid.NewGuid():N}.json");
        File.WriteAllText(file, """{ "volume": 70 }""");

        var settings = Settings.Load(file);

        Assert.Equal(70, settings.Volume);
        Assert.True(settings.NormalizesVolume);
        Assert.True(settings.Crossfades);
        Assert.Equal(5, settings.CrossfadeSeconds);
        Assert.False(settings.SharesOnDiscord);
        Assert.Equal(20, settings.LyricsFontSize);
    }

    [Theory]
    [InlineData(0, 1)]
    [InlineData(40, 12)]
    [InlineData(6.4, 6)]
    [InlineData(double.NaN, 5)]
    public void TheOverlapStaysBetweenOneAndTwelveSeconds(double asked, double kept)
    {
        var settings = new Settings { CrossfadeSeconds = asked };

        Assert.Equal(kept, settings.CrossfadeSeconds);
    }

    [Fact]
    public void SaveTo_WritesAtomically_WithoutLeavingTempFilesBehind()
    {
        var dir = Path.Combine(Fixtures.Scratch, $"settings-atomic-{Guid.NewGuid():N}");
        var file = Path.Combine(dir, "settings.json");

        var settings = new Settings { Volume = 65, Theme = Theme.Dark };
        settings.SaveTo(file);

        settings.Volume = 80;
        settings.SaveTo(file);

        var loaded = Settings.Load(file);
        Assert.Equal(80, loaded.Volume);
        Assert.Equal(Theme.Dark, loaded.Theme);
        Assert.Empty(Directory.GetFiles(dir, "*.tmp"));
    }
}
