namespace Veyraq.Core;

/// <summary>
/// Where Veyraq keeps its state: settings, library, caches, downloaded audio.
/// <c>VEYRAQ_DATA</c> (or legacy <c>KODA_DATA</c>) points it somewhere else.
/// </summary>
public static class DataPaths
{
    public static string Root =>
        Environment.GetEnvironmentVariable("VEYRAQ_DATA") is { Length: > 0 } env ? env :
        Environment.GetEnvironmentVariable("KODA_DATA") is { Length: > 0 } legacyEnv ? legacyEnv :
        DefaultRoot;

    public static string DefaultRoot
    {
        get
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var target = Path.Combine(localAppData, "Veyraq");
            var legacy = Path.Combine(localAppData, "Koda");
            MigrateLegacyRootIfNeeded(legacy, target);
            return target;
        }
    }

    public static string EngineDirectory => Path.Combine(Root, "engine");

    public static string FlacDirectory => Path.Combine(Root, "flac");

    private static void MigrateLegacyRootIfNeeded(string legacyDir, string targetDir)
    {
        try
        {
            if (Directory.Exists(legacyDir) && !Directory.Exists(targetDir))
            {
                Directory.CreateDirectory(targetDir);
                foreach (var dir in Directory.GetDirectories(legacyDir, "*", SearchOption.AllDirectories))
                {
                    Directory.CreateDirectory(dir.Replace(legacyDir, targetDir));
                }
                foreach (var file in Directory.GetFiles(legacyDir, "*", SearchOption.AllDirectories))
                {
                    var dest = file.Replace(legacyDir, targetDir);
                    if (!File.Exists(dest))
                    {
                        File.Copy(file, dest, overwrite: false);
                    }
                }
            }
        }
        catch
        {
            // Keep startup resilient if legacy folder is locked
        }
    }
}