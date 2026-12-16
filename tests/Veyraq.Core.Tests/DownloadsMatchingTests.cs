using Veyraq.Core;
using Veyraq.Core.Storage;
using Xunit;

namespace Veyraq.Core.Tests;

public sealed class DownloadsMatchingTests
{
    private static Song MakeSong(string title, string artistLine) =>
        new("dQw4w9WgXcQ", title, artistLine, [], null, 200, null, false, 2024);

    [Fact]
    public void MatchLosslessResult_ReturnsNull_WhenNoTitleMatches_InsteadOfFallingBackToFirstResult()
    {
        var results = new[]
        {
            new LosslessTrack { Id = "1", Title = "Completely Different Song", Artist = "Someone Else", Duration = 200 },
            new LosslessTrack { Id = "2", Title = "Another Unrelated Track", Artist = "Another Artist", Duration = 190 },
        };

        var match = Downloads.MatchLosslessResult(results, MakeSong("Midnight Rain", "Taylor Swift"));
        Assert.Null(match);
    }

    [Fact]
    public void MatchLosslessResult_EmptyArtistInResult_DoesNotBeatRealArtistMatch()
    {
        var results = new[]
        {
            new LosslessTrack { Id = "1", Title = "Blinding Lights", Artist = "", Duration = 200 },
            new LosslessTrack { Id = "2", Title = "Blinding Lights (Live)", Artist = "The Weeknd", Duration = 205 },
        };

        var match = Downloads.MatchLosslessResult(results, MakeSong("Blinding Lights", "The Weeknd"));
        Assert.NotNull(match);
        Assert.Equal("2", match!.Id);
    }

    [Fact]
    public void MatchLosslessResult_HandlesEmptySongArtistLine_WithoutFalseArtistMatch()
    {
        var results = new[]
        {
            new LosslessTrack { Id = "1", Title = "Intro", Artist = "Artist A", Duration = 60 },
            new LosslessTrack { Id = "2", Title = "Intro", Artist = "Artist B", Duration = 65 },
        };

        var match = Downloads.MatchLosslessResult(results, MakeSong("Intro", ""));
        Assert.NotNull(match);
        Assert.Equal("1", match!.Id);
    }
}