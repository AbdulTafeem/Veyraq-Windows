using System;
using System.Runtime.InteropServices;

namespace Veyraq.Interop;

/// <summary>
/// Holds a process-wide Windows kernel Power Availability Request while audio is playing,
/// preventing both Modern Standby (S0ix) laptops and desktop PCs from entering idle sleep
/// mid-song, regardless of which thread triggers playback state transitions.
/// </summary>
internal static class SystemSleepGuard
{
    private const uint PowerRequestContextVersion = 0;
    private const uint PowerRequestContextSimpleString = 0x00000001;

    private enum PowerRequestType
    {
        PowerRequestDisplayRequired = 0,
        PowerRequestSystemRequired = 1,
        PowerRequestAwayModeRequired = 2,
        PowerRequestExecutionRequired = 3,
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ReasonContext
    {
        public uint Version;
        public uint Flags;
        [MarshalAs(UnmanagedType.LPWStr)]
        public string SimpleReasonString;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr PowerCreateRequest(ref ReasonContext context);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PowerSetRequest(IntPtr powerRequest, PowerRequestType requestType);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PowerClearRequest(IntPtr powerRequest, PowerRequestType requestType);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr hObject);

    [Flags]
    private enum ExecutionState : uint
    {
        EsContinuous = 0x80000000,
        EsSystemRequired = 0x00000001,
    }

    [DllImport("kernel32.dll", SetLastError = false)]
    private static extern ExecutionState SetThreadExecutionState(ExecutionState esFlags);

    private static readonly object Sync = new();
    private static IntPtr _requestHandle = IntPtr.Zero;
    private static bool _active;

    private static IntPtr EnsureHandle()
    {
        if (_requestHandle != IntPtr.Zero && _requestHandle != new IntPtr(-1))
        {
            return _requestHandle;
        }

        var ctx = new ReasonContext
        {
            Version = PowerRequestContextVersion,
            Flags = PowerRequestContextSimpleString,
            SimpleReasonString = "Veyraq Music is playing audio",
        };
        _requestHandle = PowerCreateRequest(ref ctx);
        return _requestHandle;
    }

    public static void SetActive(bool preventSleep)
    {
        lock (Sync)
        {
            if (_active == preventSleep)
            {
                return;
            }

            try
            {
                var handle = EnsureHandle();
                if (handle != IntPtr.Zero && handle != new IntPtr(-1))
                {
                    if (preventSleep)
                    {
                        PowerSetRequest(handle, PowerRequestType.PowerRequestSystemRequired);
                        PowerSetRequest(handle, PowerRequestType.PowerRequestExecutionRequired);
                    }
                    else
                    {
                        PowerClearRequest(handle, PowerRequestType.PowerRequestExecutionRequired);
                        PowerClearRequest(handle, PowerRequestType.PowerRequestSystemRequired);
                    }
                }

                SetThreadExecutionState(preventSleep
                    ? ExecutionState.EsContinuous | ExecutionState.EsSystemRequired
                    : ExecutionState.EsContinuous);

                _active = preventSleep;
            }
            catch
            {
                // Non-fatal in sandboxed environments
            }
        }
    }

    public static void Dispose()
    {
        lock (Sync)
        {
            SetActive(false);
            if (_requestHandle != IntPtr.Zero && _requestHandle != new IntPtr(-1))
            {
                try { CloseHandle(_requestHandle); } catch { }
                _requestHandle = IntPtr.Zero;
            }
        }
    }
}