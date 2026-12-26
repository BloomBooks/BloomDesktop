using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Bloom.Utils
{
    /// <summary>
    /// A Windows job object: a group of processes, and of all those that they start, with limits of its own. See
    /// https://learn.microsoft.com/windows/win32/procthread/job-objects. The job lasts as long as this object is not
    /// disposed, and Windows closes it when Bloom ends, in whatever way that happens.
    /// </summary>
    internal sealed class WindowsJob : IDisposable
    {
        /// <summary>Processes that a member starts are not members.</summary>
        public const uint kLimitSilentBreakawayOk = 0x1000;

        /// <summary>The members end when the job is closed.</summary>
        public const uint kLimitKillOnJobClose = 0x2000;

        private const int kExtendedLimitInformation = 9;

        /// <summary>For the Windows calls about jobs that this class does not make.</summary>
        public IntPtr Handle { get; private set; }

        /// <summary>Make a job that has no members yet.</summary>
        /// <param name="limitFlags">one or more of the limits above</param>
        public WindowsJob(uint limitFlags)
        {
            Handle = CreateJobObject(IntPtr.Zero, null);
            ThrowIfFailed(Handle != IntPtr.Zero);
            // Windows accepts these flags only in the extended form of the limits.
            var limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION
            {
                BasicLimitInformation = new JOBOBJECT_BASIC_LIMIT_INFORMATION
                {
                    LimitFlags = limitFlags,
                },
            };
            ThrowIfFailed(
                SetInformationJobObject(
                    Handle,
                    kExtendedLimitInformation,
                    ref limits,
                    (uint)Marshal.SizeOf(limits)
                )
            );
        }

        /// <summary>Put a process in the job. It cannot leave.</summary>
        public void Add(Process process) =>
            ThrowIfFailed(AssignProcessToJobObject(Handle, process.Handle));

        /// <summary>Whether a process is in the job.</summary>
        public bool Contains(Process process)
        {
            ThrowIfFailed(IsProcessInJob(process.Handle, Handle, out var isIn));
            return isIn;
        }

        /// <summary>Close the job.</summary>
        public void Dispose()
        {
            if (Handle == IntPtr.Zero)
                return;
            CloseHandle(Handle);
            Handle = IntPtr.Zero;
        }

        /// <summary>Throw the error of the Windows call that just failed, if it did.</summary>
        public static void ThrowIfFailed(bool succeeded)
        {
            if (!succeeded)
                throw new Win32Exception(Marshal.GetLastWin32Error());
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;

            // IO_COUNTERS: six 64-bit counts, unused here.
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateJobObject(IntPtr jobAttributes, string name);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(
            IntPtr job,
            int infoClass,
            ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info,
            uint infoLength
        );

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool isIn);

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);
    }
}
