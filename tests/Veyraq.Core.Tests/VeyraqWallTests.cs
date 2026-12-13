using System.Text.Json;
using Veyraq.Core;
using Xunit;

namespace Veyraq.Core.Tests;

public sealed class VeyraqWallTests
{
    [Fact]
    public void Artwork_Resized_Upgrades_YtImg_Thumbnails_To_MaxResDefault()
    {
        var art = new Artwork(new Uri("https://i.ytimg.com/vi/5Eqb_-j3FDA/sddefault.jpg"), 640, 480);
        var hd = art.Resized(2160);
        Assert.Equal("https://i.ytimg.com/vi/5Eqb_-j3FDA/maxresdefault.jpg", hd.ToString());
    }

    [Fact]
    public void Artwork_Resized_Caps_GoogleUserContent_At_Safe_1080_Without_Corrupting_Token()
    {
        var art = new Artwork(new Uri("https://lh3.googleusercontent.com/s123opaqueToken=w120-h120-l90-rj"), 120, 120);
        var resized = art.Resized(2160);
        Assert.Equal("https://lh3.googleusercontent.com/s123opaqueToken=w1080-h1080-l90-rj", resized.ToString());
    }

    [Fact]
    public void MoodsJson_Is_Valid_NonEmpty_Array_With_Labels_And_Queries()
    {
        var moodsFile = Path.GetFullPath(Path.Combine(
            AppContext.BaseDirectory, "..", "..", "..", "..", "..",
            "src", "Veyraq", "Assets", "wwwroot", "moods.json"));
        Assert.True(File.Exists(moodsFile), $"Expected moods.json at {moodsFile}");

        using var doc = JsonDocument.Parse(File.ReadAllText(moodsFile));
        Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
        var items = doc.RootElement.EnumerateArray().ToList();
        Assert.True(items.Count >= 4);

        foreach (var item in items)
        {
            var label = item.GetProperty("label").GetString();
            var query = item.GetProperty("query").GetString();
            Assert.False(string.IsNullOrWhiteSpace(label));
            Assert.False(string.IsNullOrWhiteSpace(query));
        }
    }
}