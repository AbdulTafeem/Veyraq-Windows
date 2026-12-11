using System;
using System.IO;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;

namespace Koda.Pages;

/// <summary>
/// Full-window WebView2 host for the Veyraq Record Wall UI, served offline
/// from Assets\wwwroot via a virtual host mapping.
/// </summary>
public sealed partial class VeyraqWallPage : Page
{
    public const string VirtualHostName = "veyraq.app";
    private bool _initialized;

    public VeyraqWallPage()
    {
        InitializeComponent();
        Loaded += OnLoaded;
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        if (_initialized)
        {
            return;
        }

        _initialized = true;

        try
        {
            await WallWebView.EnsureCoreWebView2Async();
            var core = WallWebView.CoreWebView2;

            var wwwroot = Path.Combine(AppContext.BaseDirectory, "Assets", "wwwroot");
            Directory.CreateDirectory(wwwroot);

            core.SetVirtualHostNameToFolderMapping(
                VirtualHostName,
                wwwroot,
                CoreWebView2HostResourceAccessKind.Allow);

            var settings = core.Settings;
            settings.AreDefaultContextMenusEnabled = false;
            settings.IsZoomControlEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
#if DEBUG
            settings.AreDevToolsEnabled = true;
#else
            settings.AreDevToolsEnabled = false;
#endif

            WallWebView.Source = new Uri($"https://{VirtualHostName}/index.html");
        }
        catch (Exception error)
        {
            App.WriteError("VeyraqWallPage WebView2 init failed", error);
        }
    }
}