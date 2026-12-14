using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Veyraq.Core.Updates;

namespace Veyraq.Core.Tests;

public sealed class ReleaseUpdaterTests
{
    [Fact]
    public void ParseVersion_Handles_Tags_And_Prerelease_Suffixes()
    {
        Assert.Equal(new Version(0, 4, 1), ReleaseUpdater.ParseVersion("v0.4.2"));
        Assert.Equal(new Version(0, 5, 0), ReleaseUpdater.ParseVersion("v0.5.0-beta.2"));
        Assert.Null(ReleaseUpdater.ParseVersion("nightly"));
    }

    [Fact]
    public void FindNewerRelease_Picks_Highest_NonDraft_And_Matches_Architecture()
    {
        var json = """
        [
          {
            "tag_name": "v0.9.0",
            "draft": true,
            "html_url": "https://github.com/AbdulTafeem/Veyraq-Windows/releases/tag/v0.9.0",
            "assets": [
              { "name": "Veyraq-0.9.0-win-x64-setup.exe", "browser_download_url": "https://example.com/draft.exe", "size": 100 }
            ]
          },
          {
            "tag_name": "v0.4.2",
            "draft": false,
            "body": "Bug fixes",
            "html_url": "https://github.com/AbdulTafeem/Veyraq-Windows/releases/tag/v0.4.2",
            "assets": [
              { "name": "Veyraq-0.4.2-win-arm64-setup.exe", "browser_download_url": "https://example.com/arm64.exe", "size": 200 },
              { "name": "Veyraq-0.4.2-win-x64-setup.exe", "browser_download_url": "https://example.com/x64.exe", "size": 210 },
              { "name": "SHA256SUMS.txt", "browser_download_url": "https://example.com/SHA256SUMS.txt", "size": 64 }
            ]
          }
        ]
        """;

        var update = ReleaseUpdater.FindNewerRelease(json, new Version(0, 4, 1), Architecture.X64);
        Assert.NotNull(update);
        Assert.Equal("v0.4.2", update!.TagName);
        Assert.Equal("Veyraq-0.4.2-win-x64-setup.exe", update.PackageAsset.Name);
        Assert.NotNull(update.ChecksumAsset);
        Assert.Equal("SHA256SUMS.txt", update.ChecksumAsset!.Name);
    }

    [Fact]
    public void FindNewerRelease_Returns_Null_When_Up_To_Date()
    {
        var json = """
        [
          {
            "tag_name": "v0.4.2",
            "draft": false,
            "assets": [
              { "name": "Veyraq-0.4.2-win-x64-setup.exe", "browser_download_url": "https://example.com/x64.exe", "size": 210 }
            ]
          }
        ]
        """;

        Assert.Null(ReleaseUpdater.FindNewerRelease(json, new Version(0, 4, 1), Architecture.X64));
    }

    [Fact]
    public void ExtractExpectedSha256_And_VerifySha256_Detect_Valid_And_Tampered_Payloads()
    {
        var payload = Encoding.UTF8.GetBytes("veyraq-installer-binary-content");
        var validHash = Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant();
        var sums = $"""
        # SHA256SUMS
        0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  other-file.zip
        {validHash} *Veyraq-0.4.2-win-x64-setup.exe
        """;

        var extracted = ReleaseUpdater.ExtractExpectedSha256(sums, "Veyraq-0.4.2-win-x64-setup.exe");
        Assert.Equal(validHash, extracted);
        Assert.True(ReleaseUpdater.VerifySha256(payload, extracted!));

        var tampered = Encoding.UTF8.GetBytes("veyraq-installer-tampered-content");
        Assert.False(ReleaseUpdater.VerifySha256(tampered, extracted!));
    }
}