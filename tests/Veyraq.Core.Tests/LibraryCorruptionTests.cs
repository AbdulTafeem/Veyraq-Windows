using Veyraq.Core;
using Xunit;

namespace Veyraq.Core.Tests;

public sealed class LibraryCorruptionTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "veyraq-lib-test-" + Guid.NewGuid().ToString("N"));

    public LibraryCorruptionTests()
    {
        Directory.CreateDirectory(_dir);
    }

    public void Dispose()
    {
        try
        {
            if (Directory.Exists(_dir))
                Directory.Delete(_dir, recursive: true);
        }
        catch
        {
        }
    }

    private static Song SampleSong(string id = "dQw4w9WgXcQ") =>
        new(id, "Test Song", "Test Artist", [], null, 180, null, false, 2024);

    [Fact]
    public void CorruptedLibraryFile_IsPreservedAsTimestampedBadCopy_BeforeNextSave()
    {
        var libraryPath = Path.Combine(_dir, "library.json");
        const string damagedContent = "{ broken-json: [1, 2, ";
        File.WriteAllText(libraryPath, damagedContent);

        var lib = new Library(_dir);
        Assert.Empty(lib.Liked);

        var badFiles = Directory.GetFiles(_dir, "library.json.*.bad");
        Assert.Single(badFiles);
        Assert.Equal(damagedContent, File.ReadAllText(badFiles[0]));

        // Subsequent edit writes a clean library.json while the .bad copy stays intact.
        lib.ToggleLike(SampleSong());
        Assert.Single(lib.Liked);
        Assert.Equal(damagedContent, File.ReadAllText(badFiles[0]));
        Assert.Contains("Test Song", File.ReadAllText(libraryPath));
    }

    [Fact]
    public void CorruptedLibraryFile_WhenBackupCannotBeWritten_DoesNotOverwriteOriginal()
    {
        var libraryPath = Path.Combine(_dir, "library.json");
        const string damagedContent = "{ unrecoverable-damaged-library";
        File.WriteAllText(libraryPath, damagedContent);

        // Lock the directory / make .bad creation fail by placing a read-only lock or denying file creation via open exclusive handles
        // Instead, hold an exclusive lock on library.json so File.Copy cannot read it during Load().
        using var lockStream = new FileStream(libraryPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None);

        var lib = new Library(_dir);
        Assert.Empty(lib.Liked);
        Assert.Empty(Directory.GetFiles(_dir, "library.json.*.bad"));

        // Release read lock; subsequent edits must still NOT overwrite the unpreserved damaged file.
        lockStream.Dispose();
        lib.ToggleLike(SampleSong());
        Assert.Equal(damagedContent, File.ReadAllText(libraryPath));
    }

    [Fact]
    public void CorruptedHistoryFile_IsPreservedAsTimestampedBadCopy_BeforeNextSave()
    {
        var historyPath = Path.Combine(_dir, "history.json");
        const string damagedHistory = "[ { \"id\": \"corrupt-entry\" ";
        File.WriteAllText(historyPath, damagedHistory);

        var prevHistorySetting = Settings.Current.SavesListeningHistory;
        Settings.Current.SavesListeningHistory = true;
        try
        {
            var lib = new Library(_dir);
            Assert.Empty(lib.History);

            var badFiles = Directory.GetFiles(_dir, "history.json.*.bad");
            Assert.Single(badFiles);
            Assert.Equal(damagedHistory, File.ReadAllText(badFiles[0]));

            lib.RecordPlay(SampleSong());
            lib.Flush();

            Assert.Equal(damagedHistory, File.ReadAllText(badFiles[0]));
            Assert.Contains("Test Song", File.ReadAllText(historyPath));
        }
        finally
        {
            Settings.Current.SavesListeningHistory = prevHistorySetting;
        }
    }

    [Fact]
    public void CorruptedHistoryFile_WhenBackupCannotBeWritten_DoesNotOverwriteOriginal()
    {
        var historyPath = Path.Combine(_dir, "history.json");
        const string damagedHistory = "[ corrupt-history-locked";
        File.WriteAllText(historyPath, damagedHistory);

        using var lockStream = new FileStream(historyPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None);

        var prevHistorySetting = Settings.Current.SavesListeningHistory;
        Settings.Current.SavesListeningHistory = true;
        try
        {
            var lib = new Library(_dir);
            Assert.Empty(lib.History);
            Assert.Empty(Directory.GetFiles(_dir, "history.json.*.bad"));

            lockStream.Dispose();
            lib.RecordPlay(SampleSong());
            lib.Flush();

            Assert.Equal(damagedHistory, File.ReadAllText(historyPath));
        }
        finally
        {
            Settings.Current.SavesListeningHistory = prevHistorySetting;
        }
    }
}