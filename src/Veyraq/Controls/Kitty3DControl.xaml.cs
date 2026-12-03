using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Veyraq.Controls;

public sealed partial class Kitty3DControl : UserControl
{
    public double TiltAngle
    {
        get => RootTilt.Angle;
        set => RootTilt.Angle = value;
    }

    public Kitty3DControl()
    {
        InitializeComponent();
        Loaded += (_, _) => KittyLifeStory.Begin();
        Unloaded += (_, _) => KittyLifeStory.Stop();
    }
}