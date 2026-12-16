using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Veyraq.Core.Updates;

namespace Veyraq.Services;

public static class AppUpdater
{
    public static Version CurrentVersion
    {
        get
        {
            var ver = Assembly.GetExecutingAssembly().GetName().Version;
            return ver is null ? new Version(0, 4, 1) : new Version(ver.Major, ver.Minor, Math.Max(0, ver.Build));
        }
    }

    public static string CurrentVersionString => $"{CurrentVersion.Major}.{CurrentVersion.Minor}.{CurrentVersion.Build}";

    public static string CurrentVersionLabel => $"v{CurrentVersionString}";

    public static async Task<ReleaseUpdateInfo?> CheckForUpdateAsync(CancellationToken ct = default)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"Veyraq-Windows-Updater/{CurrentVersionString}");
            http.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");

            var json = await http.GetStringAsync(ReleaseUpdater.ReleasesApiUrl, ct);
            return ReleaseUpdater.FindNewerRelease(json, CurrentVersion, RuntimeInformation.ProcessArchitecture);
        }
        catch
        {
            return null;
        }
    }

    public static async Task PromptAndInstallAsync(XamlRoot xamlRoot, ReleaseUpdateInfo update)
    {
        var checksumNote = update.ChecksumAsset is not null
            ? "\n\nSHA-256 integrity verification is enabled."
            : "\n\nNote: This release does not include SHA256SUMS.txt, so automatic install is blocked for safety.";

        var summary = string.IsNullOrWhiteSpace(update.Notes)
            ? $"Veyraq {update.TagName} ({update.PackageAsset.Name}) is ready.{checksumNote}"
            : $"Veyraq {update.TagName} is ready.\n\n{(update.Notes.Length > 300 ? update.Notes[..300] + "..." : update.Notes)}{checksumNote}";

        var dialog = new ContentDialog
        {
            Title = $"Update Available ({update.TagName})",
            Content = summary,
            PrimaryButtonText = update.ChecksumAsset is not null ? "Verify & Install" : "Open Release Page",
            CloseButtonText = "Later",
            DefaultButton = ContentDialogButton.Primary,
            XamlRoot = xamlRoot,
        };

        if (await dialog.ShowAsync() != ContentDialogResult.Primary)
            return;

        if (update.ChecksumAsset is null)
        {
            Process.Start(new ProcessStartInfo(update.ReleasePageUrl) { UseShellExecute = true });
            return;
        }

        await DownloadVerifyAndApplyAsync(xamlRoot, update);
    }

    private static async Task DownloadVerifyAndApplyAsync(XamlRoot xamlRoot, ReleaseUpdateInfo update)
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "VeyraqUpdate_" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(tempRoot);

        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"Veyraq-Windows-Updater/{CurrentVersionString}");

            var checksumText = await http.GetStringAsync(update.ChecksumAsset!.DownloadUrl);
            var expectedSha256 = ReleaseUpdater.ExtractExpectedSha256(checksumText, update.PackageAsset.Name)
                ?? throw new InvalidOperationException($"SHA-256 entry for {update.PackageAsset.Name} was not found in {update.ChecksumAsset.Name}.");

            var bytes = await http.GetByteArrayAsync(update.PackageAsset.DownloadUrl);
            if (!ReleaseUpdater.VerifySha256(bytes, expectedSha256))
            {
                throw new InvalidOperationException("SHA-256 checksum verification failed. The downloaded file may be corrupted or tampered with.");
            }

            var packagePath = Path.Combine(tempRoot, update.PackageAsset.Name);
            await File.WriteAllBytesAsync(packagePath, bytes);

            if (update.PackageAsset.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = packagePath,
                    Arguments = "/SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS",
                    UseShellExecute = true,
                });
                Application.Current.Exit();
                return;
            }

            var extractDir = Path.Combine(tempRoot, "extracted");
            ZipFile.ExtractToDirectory(packagePath, extractDir, overwriteFiles: true);

            var exeMatch = Directory.GetFiles(extractDir, "Veyraq.exe", SearchOption.AllDirectories).FirstOrDefault();
            var sourceDir = exeMatch is not null ? Path.GetDirectoryName(exeMatch)! : extractDir;
            var targetDir = AppContext.BaseDirectory.TrimEnd('\\', '/');
            var backupDir = Path.Combine(tempRoot, "backup");
            var exePath = Path.Combine(targetDir, "Veyraq.exe");
            var logPath = Path.Combine(targetDir, "updater-error.log");
            var pid = Environment.ProcessId;

            var psSource = EscapePsSingleQuoted(sourceDir);
            var psTarget = EscapePsSingleQuoted(targetDir);
            var psBackup = EscapePsSingleQuoted(backupDir);
            var psExe = EscapePsSingleQuoted(exePath);
            var psTemp = EscapePsSingleQuoted(tempRoot);
            var psLog = EscapePsSingleQuoted(logPath);

            var scriptPath = Path.Combine(tempRoot, "apply_update.ps1");
            var psScript = $@"
$ErrorActionPreference = 'Stop'
$sourceDir = '{psSource}'
$targetDir = '{psTarget}'
$backupDir = '{psBackup}'
$exePath = '{psExe}'
$tempRoot = '{psTemp}'
$logPath = '{psLog}'

Wait-Process -Id {pid} -Timeout 15 -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 600

$backedUp = $false
try {{
    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
    Get-ChildItem -LiteralPath $targetDir -Force | ForEach-Object {{
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $backupDir $_.Name) -Recurse -Force
    }}
    $backedUp = $true

    Get-ChildItem -LiteralPath $sourceDir -Force | ForEach-Object {{
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $targetDir $_.Name) -Recurse -Force
    }}
}}
catch {{
    $errMsg = ""[$(Get-Date -Format 'o')] Portable update failed: $($_.Exception.Message)""
    try {{
        Add-Content -LiteralPath $logPath -Value $errMsg -Encoding UTF8
    }}
    catch {{
        try {{ Add-Content -LiteralPath (Join-Path $env:TEMP 'veyraq-updater-error.log') -Value $errMsg -Encoding UTF8 }} catch {{}}
    }}

    if ($backedUp -and (Test-Path -LiteralPath $backupDir)) {{
        try {{
            Get-ChildItem -LiteralPath $backupDir -Force | ForEach-Object {{
                Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $targetDir $_.Name) -Recurse -Force
            }}
        }}
        catch {{
        }}
    }}
}}
finally {{
    try {{
        if (Test-Path -LiteralPath $exePath) {{
            Start-Process -FilePath $exePath
        }}
    }}
    catch {{
    }}
    try {{
        if (Test-Path -LiteralPath $tempRoot) {{
            Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
        }}
    }}
    catch {{
    }}
}}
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
            try { Directory.Delete(tempRoot, recursive: true); } catch { }
            var errDialog = new ContentDialog
            {
                Title = "Update Verification Failed",
                Content = $"Update aborted safely: {ex.Message}",
                CloseButtonText = "OK",
                XamlRoot = xamlRoot,
            };
            await errDialog.ShowAsync();
        }
    }

    private static string EscapePsSingleQuoted(string value) => value.Replace("'", "''");
}