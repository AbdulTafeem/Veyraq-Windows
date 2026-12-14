using System;
using System.IO;
using Veyraq.Services;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;

namespace Veyraq.Pages;

/// <summary>
/// Full-window WebView2 host for the Veyraq Record Wall UI, served offline
/// from Assets\wwwroot via a virtual host mapping and connected to Koda's engine via VeyraqWebBridge.
/// </summary>
public sealed partial class VeyraqWallPage : Page
{
    public const string VirtualHostName = "veyraq.app";
    private bool _initialized;
    private VeyraqWebBridge? _bridge;

    public VeyraqWallPage()
    {
        InitializeComponent();
        Loaded += OnLoaded;
        Unloaded += OnUnloaded;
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
            var envOptions = new CoreWebView2EnvironmentOptions
            {
                AdditionalBrowserArguments = "--enable-gpu-rasterization --enable-zero-copy --enable-smooth-scrolling"
            };
            var env = await CoreWebView2Environment.CreateWithOptionsAsync(null, null, envOptions);
            await WallWebView.EnsureCoreWebView2Async(env);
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

            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var externalUri) &&
                    (externalUri.Scheme == Uri.UriSchemeHttp || externalUri.Scheme == Uri.UriSchemeHttps))
                {
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(externalUri.AbsoluteUri) { UseShellExecute = true });
                }
            };

            _bridge = new VeyraqWebBridge(core, DispatcherQueue.GetForCurrentThread());
            WallWebView.NavigationCompleted += (_, _) => _bridge?.SendInitialState();

            WallWebView.Source = new Uri($"https://{VirtualHostName}/index.html");
        }
        catch (Exception error)
        {
            App.WriteError("VeyraqWallPage WebView2 init failed", error);
        }
    }

    private void OnUnloaded(object sender, RoutedEventArgs e)
    {
        _bridge?.Dispose();
        _bridge = null;
    }
}