using Veyraq.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
using Windows.UI;

namespace Veyraq.Helpers;

/// <summary>
/// The shell's own chrome: applies Light/Dark or Baby Pink Kitty Mode by Avnisha across the entire app.
/// </summary>
public static class ShellChrome
{
    public static void ApplyTheme()
    {
        if (App.Shell?.Content is not FrameworkElement content)
        {
            return;
        }

        if (App.Settings.KittyMode)
        {
            content.RequestedTheme = ElementTheme.Light;
            ApplyKittyPalette(true);
        }
        else
        {
            content.RequestedTheme = App.Settings.Theme switch
            {
                Theme.Light => ElementTheme.Light,
                Theme.Dark => ElementTheme.Dark,
                _ => ElementTheme.Default,
            };
            ApplyKittyPalette(false);
        }

        App.Shell?.ApplyKittyThemeState(App.Settings.KittyMode);
    }

    private static void ApplyKittyPalette(bool kitty)
    {
        var res = Application.Current.Resources;
        if (kitty)
        {
            res["SystemAccentColor"] = Color.FromArgb(0xFF, 0xFF, 0x4D, 0x94);
            res["SystemAccentColorLight1"] = Color.FromArgb(0xFF, 0xFF, 0x85, 0xB8);
            res["SystemAccentColorLight2"] = Color.FromArgb(0xFF, 0xFF, 0xB3, 0xD6);
            res["SystemAccentColorDark1"] = Color.FromArgb(0xFF, 0xDB, 0x27, 0x77);
            res["VeyraqGlassDockBackground"] = new SolidColorBrush(Color.FromArgb(0xEC, 0xFF, 0xDC, 0xEC));
            res["VeyraqGlassCardBackground"] = new SolidColorBrush(Color.FromArgb(0xE6, 0xFF, 0xE6, 0xF2));
            res["VeyraqGlassRimBrush"] = new SolidColorBrush(Color.FromArgb(0x88, 0xFF, 0x5C, 0x9E));
        }
        else
        {
            res["SystemAccentColor"] = Color.FromArgb(0xFF, 0xB8, 0xD4, 0xFF);
            res["SystemAccentColorLight1"] = Color.FromArgb(0xFF, 0xD0, 0xBC, 0xFF);
            res["SystemAccentColorLight2"] = Color.FromArgb(0xFF, 0xDC, 0xE9, 0xFF);
            res["SystemAccentColorDark1"] = Color.FromArgb(0xFF, 0x8E, 0xB6, 0xF5);
            res["VeyraqGlassDockBackground"] = new SolidColorBrush(Color.FromArgb(0xCC, 0x16, 0x1B, 0x26));
            res["VeyraqGlassCardBackground"] = new SolidColorBrush(Color.FromArgb(0xB8, 0x1E, 0x1E, 0x24));
            res["VeyraqGlassRimBrush"] = new SolidColorBrush(Color.FromArgb(0x33, 0xB8, 0xD4, 0xFF));
        }
    }
}