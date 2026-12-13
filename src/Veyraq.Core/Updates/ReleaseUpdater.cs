using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;

namespace Veyraq.Core.Updates;

public sealed record ReleaseAsset(string Name, string DownloadUrl, long Size);

public sealed record ReleaseUpdateInfo(
    string TagName,
    Version Version,
    ReleaseAsset PackageAsset,
    ReleaseAsset? ChecksumAsset,
    string ReleasePageUrl,
    string Notes);

public static class ReleaseUpdater
{
    public const string ReleasesApiUrl = "https://api.github.com/repos/AbdulTafeem/Veyraq-Windows/releases";
    public const string DefaultReleasePageUrl = "https://github.com/AbdulTafeem/Veyraq-Windows/releases/latest";

    public static Version? ParseVersion(string? tag)
    {
        if (string.IsNullOrWhiteSpace(tag)) return null;
        var clean = tag.Trim();
        var idx = clean.IndexOfAny(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
        if (idx < 0) return null;
        clean = clean[idx..];
        var end = 0;
        while (end < clean.Length && (char.IsDigit(clean[end]) || clean[end] == '.')) end++;
        clean = clean[..end].TrimEnd('.');
        return Version.TryParse(clean, out var v)
            ? new Version(v.Major, v.Minor, Math.Max(0, v.Build))
            : null;
    }

    public static ReleaseUpdateInfo? FindNewerRelease(
        string releasesJson,
        Version currentVersion,
        Architecture targetArch = Architecture.X64)
    {
        using var doc = JsonDocument.Parse(releasesJson);
        if (doc.RootElement.ValueKind != JsonValueKind.Array) return null;

        ReleaseUpdateInfo? best = null;

        foreach (var rel in doc.RootElement.EnumerateArray())
        {
            if (rel.TryGetProperty("draft", out var draft) && draft.GetBoolean()) continue;

            var tag = rel.TryGetProperty("tag_name", out var tagEl) ? tagEl.GetString() ?? "" : "";
            var parsed = ParseVersion(tag);
            if (parsed is null || parsed <= currentVersion) continue;
            if (best is not null && parsed <= best.Version) continue;

            var notes = rel.TryGetProperty("body", out var bodyEl) ? bodyEl.GetString() ?? "" : "";
            var htmlUrl = rel.TryGetProperty("html_url", out var urlEl) ? urlEl.GetString() ?? DefaultReleasePageUrl : DefaultReleasePageUrl;

            if (!rel.TryGetProperty("assets", out var assetsEl) || assetsEl.ValueKind != JsonValueKind.Array)
                continue;

            var assets = new List<ReleaseAsset>();
            foreach (var a in assetsEl.EnumerateArray())
            {
                var name = a.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                var url = a.TryGetProperty("browser_download_url", out var uEl) ? uEl.GetString() ?? "" : "";
                var size = a.TryGetProperty("size", out var sEl) && sEl.TryGetInt64(out var sz) ? sz : 0L;
                if (!string.IsNullOrWhiteSpace(name) &&
                    Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
                    string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                {
                    assets.Add(new ReleaseAsset(name, url, size));
                }
            }

            var package = SelectBestPackageAsset(assets, targetArch);
            if (package is null) continue;

            var checksumAsset = assets.FirstOrDefault(a =>
                string.Equals(a.Name, "SHA256SUMS.txt", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a.Name, package.Name + ".sha256", StringComparison.OrdinalIgnoreCase));

            best = new ReleaseUpdateInfo(tag, parsed, package, checksumAsset, htmlUrl, notes);
        }

        return best;
    }

    public static ReleaseAsset? SelectBestPackageAsset(IReadOnlyList<ReleaseAsset> assets, Architecture arch)
    {
        var archToken = arch == Architecture.Arm64 ? "arm64" : "x64";
        var otherArchToken = arch == Architecture.Arm64 ? "x64" : "arm64";

        bool MatchesArch(ReleaseAsset a) =>
            a.Name.Contains(archToken, StringComparison.OrdinalIgnoreCase) ||
            !a.Name.Contains(otherArchToken, StringComparison.OrdinalIgnoreCase);

        // Prefer signed/hashed Setup .exe first, then portable .zip
        return assets.FirstOrDefault(a => a.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && MatchesArch(a))
            ?? assets.FirstOrDefault(a => a.Name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) && MatchesArch(a));
    }

    public static string? ExtractExpectedSha256(string checksumFileContent, string targetFileName)
    {
        if (string.IsNullOrWhiteSpace(checksumFileContent) || string.IsNullOrWhiteSpace(targetFileName))
            return null;

        var lines = checksumFileContent.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries);
        foreach (var rawLine in lines)
        {
            var line = rawLine.Trim();
            if (line.Length < 64 || line.StartsWith('#')) continue;

            var parts = line.Split([' ', '\t', '*'], StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 0) continue;

            var hash = parts[0].Trim();
            if (hash.Length != 64 || !hash.All(Uri.IsHexDigit)) continue;

            // Single-hash file (<asset>.sha256) or standard "<hash>  <filename>"
            if (parts.Length == 1) return hash.ToLowerInvariant();

            var fileName = Path.GetFileName(parts[^1].Trim());
            if (string.Equals(fileName, targetFileName, StringComparison.OrdinalIgnoreCase))
                return hash.ToLowerInvariant();
        }

        return null;
    }

    public static bool VerifySha256(ReadOnlySpan<byte> data, string expectedHex)
    {
        if (string.IsNullOrWhiteSpace(expectedHex) || expectedHex.Trim().Length != 64)
            return false;

        Span<byte> digest = stackalloc byte[32];
        SHA256.HashData(data, digest);
        var actualHex = Convert.ToHexString(digest).ToLowerInvariant();
        return string.Equals(actualHex, expectedHex.Trim().ToLowerInvariant(), StringComparison.Ordinal);
    }
}