using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Veyraq.Services;

public sealed record AppUpdateInfo(string TagName, Version Version, string DownloadUrl, string Notes);

public static class AppUpdater
{
    private const string ReleasesApi = "https://api.github.com/repos/AbdulTafeem/Veyraq-Windows/releases";

    public static Version CurrentVersion
    {
        get
        {
            var ver = Assembly.GetExecutingAssembly().GetName().Version;
            return ver is null ? new Version(0, 3, 0) : new Version(ver.Major, ver.Minor, Math.Max(0, ver.Build));
        }
    }

    public static string CurrentVersionLabel => $"v{CurrentVersion.Major}.{CurrentVersion.Minor}.{CurrentVersion.Build}-beta";

    public static async Task<AppUpdateInfo?> CheckForUpdateAsync()
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("Veyraq-Windows-Updater/0.3.0");
            http.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");

            var json = await http.GetStringAsync(ReleasesApi);
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return null;

            foreach (var rel in doc.RootElement.EnumerateArray())
            {
                if (rel.TryGetProperty("draft", out var draft) && draft.GetBoolean()) continue;

                var tag = rel.TryGetProperty("tag_name", out var tagEl) ? tagEl.GetString() ?? "" : "";
                var notes = rel.TryGetProperty("body", out var bodyEl) ? bodyEl.GetString() ?? "" : "";

                if (!rel.TryGetProperty("assets", out var assets) || assets.ValueKind != JsonValueKind.Array)
                    continue;

                string? winZipUrl = null;
                foreach (var asset in assets.EnumerateArray())
                {
                    var name = asset.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
                    var url = asset.TryGetProperty("browser_download_url", out var uEl) ? uEl.GetString() ?? "" : "";
                    if (name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) &&
                        !string.IsNullOrWhiteSpace(url))
                    {
                        winZipUrl = url;
                        break;
                    }
                }

                if (winZipUrl is null) continue;

                var parsed = ParseVersion(tag);
                if (parsed is not null && parsed > CurrentVersion)
                {
                    return new AppUpdateInfo(tag, parsed, winZipUrl, notes);
                }
            }
        }
        catch
        {
            // Ignore transient offline/rate-limit errors
        }

        return null;
    }

    public static async Task PromptAndInstallAsync(XamlRoot xamlRoot, AppUpdateInfo update)
    {
        var summary = string.IsNullOrWhiteSpace(update.Notes)
            ? $"Veyraq {update.TagName} for Windows is ready. The app will download the update and restart automatically."
            : $"Veyraq {update.TagName} is ready.\n\n{(update.Notes.Length > 340 ? update.Notes[..340] + "..." : update.Notes)}";

        var dialog = new ContentDialog
        {
            Title = $"Update Available ({update.TagName})",
            Content = summary,
            PrimaryButtonText = "Download & Restart",
            CloseButtonText = "Later",
            DefaultButton = ContentDialogButton.Primary,
            XamlRoot = xamlRoot,
        };

        if (await dialog.ShowAsync() != ContentDialogResult.Primary)
            return;

        await DownloadAndApplyAsync(xamlRoot, update);
    }

    private static async Task DownloadAndApplyAsync(XamlRoot xamlRoot, AppUpdateInfo update)
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "VeyraqUpdate_" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(tempRoot);
        var zipPath = Path.Combine(tempRoot, "update.zip");
        var extractDir = Path.Combine(tempRoot, "extracted");

        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("Veyraq-Windows-Updater/0.3.0");

            var bytes = await http.GetByteArrayAsync(update.DownloadUrl);
            await File.WriteAllBytesAsync(zipPath, bytes);
            ZipFile.ExtractToDirectory(zipPath, extractDir, overwriteFiles: true);

            var exeMatch = Directory.GetFiles(extractDir, "Veyraq.exe", SearchOption.AllDirectories).FirstOrDefault();
            var sourceDir = exeMatch is not null ? Path.GetDirectoryName(exeMatch)! : extractDir;
            var targetDir = AppContext.BaseDirectory.TrimEnd('\\', '/');
            var pid = Environment.ProcessId;

            var scriptPath = Path.Combine(tempRoot, "apply_update.ps1");
            var psScript = $@"
$ErrorActionPreference = 'SilentlyContinue'
Wait-Process -Id {pid} -Timeout 15
Start-Sleep -Milliseconds 600
Copy-Item -Path '{sourceDir}\*' -Destination '{targetDir}' -Recurse -Force
Start-Process -FilePath '{Path.Combine(targetDir, "Veyraq.exe")}'
Remove-Item -Path '{tempRoot}' -Recurse -Force
";
            await File.WriteAllTextAsync(scriptPath, psScript);

            Process.Start(new ProcessStartInfo
            {
                FileName = "powershell.exe",
                Arguments = $"-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"{scriptPath}\"",
                UseShellExecute = false,
                CreateNoWindow = true,
            });

            Application.Current.Exit();
        }
        catch (Exception ex)
        {
            var errDialog = new ContentDialog
            {
                Title = "Update Failed",
                Content = $"Could not install update automatically: {ex.Message}",
                CloseButtonText = "OK",
                XamlRoot = xamlRoot,
            };
            await errDialog.ShowAsync();
        }
    }

    private static Version? ParseVersion(string tag)
    {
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
}