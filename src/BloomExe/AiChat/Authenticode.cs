using System;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;

namespace Bloom.AiChat
{
    /// <summary>Asks Windows who signed a program or a PowerShell script.</summary>
    internal static class Authenticode
    {
        private static readonly Guid kVerify = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
        private const uint kNoUi = 2;
        private const uint kDoNotCheckRevocation = 0;
        private const uint kChooseFile = 1;
        private const uint kStateVerify = 1;
        private const uint kStateClose = 2;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct FileInfo
        {
            public uint Size;
            public string Path;
            public IntPtr File;
            public IntPtr KnownSubject;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct TrustData
        {
            public uint Size;
            public IntPtr PolicyCallbackData;
            public IntPtr SipClientData;
            public uint UiChoice;
            public uint RevocationChecks;
            public uint UnionChoice;
            public IntPtr FileInfo;
            public uint StateAction;
            public IntPtr StateData;
            public IntPtr UrlReference;
            public uint ProviderFlags;
            public uint UiContext;
            public IntPtr SignatureSettings;
        }

        // The beginning of Windows' CRYPT_PROVIDER_CERT.
        [StructLayout(LayoutKind.Sequential)]
        private struct ProviderCertificate
        {
            public uint Size;
            public IntPtr Certificate;
        }

        [DllImport("wintrust.dll", ExactSpelling = true)]
        private static extern int WinVerifyTrust(
            IntPtr window,
            in Guid action,
            ref TrustData trustData
        );

        [DllImport("wintrust.dll", ExactSpelling = true)]
        private static extern IntPtr WTHelperProvDataFromStateData(IntPtr stateData);

        [DllImport("wintrust.dll", ExactSpelling = true)]
        private static extern IntPtr WTHelperGetProvSignerFromChain(
            IntPtr providerData,
            uint signer,
            bool counterSigner,
            uint counterSignerIndex
        );

        [DllImport("wintrust.dll", ExactSpelling = true)]
        private static extern IntPtr WTHelperGetProvCertFromChain(IntPtr signer, uint certificate);

        /// <summary>
        /// The name of whoever signed the file. Null if it has no signature, or one that Windows does not
        /// trust, such as when the file has changed since.
        /// </summary>
        public static string GetSigner(string path)
        {
            var file = new FileInfo { Size = (uint)Marshal.SizeOf<FileInfo>(), Path = path };
            var filePointer = Marshal.AllocHGlobal(Marshal.SizeOf<FileInfo>());
            Marshal.StructureToPtr(file, filePointer, false);
            var data = new TrustData
            {
                Size = (uint)Marshal.SizeOf<TrustData>(),
                UiChoice = kNoUi,
                RevocationChecks = kDoNotCheckRevocation,
                UnionChoice = kChooseFile,
                FileInfo = filePointer,
                StateAction = kStateVerify,
            };
            try
            {
                if (WinVerifyTrust(IntPtr.Zero, kVerify, ref data) != 0)
                    return null;
                var signer = WTHelperGetProvSignerFromChain(
                    WTHelperProvDataFromStateData(data.StateData),
                    0,
                    false,
                    0
                );
                var certificate = Marshal.PtrToStructure<ProviderCertificate>(
                    WTHelperGetProvCertFromChain(signer, 0)
                );
                using var x509 = new X509Certificate2(certificate.Certificate);
                return x509.GetNameInfo(X509NameType.SimpleName, false);
            }
            finally
            {
                data.StateAction = kStateClose;
                WinVerifyTrust(IntPtr.Zero, kVerify, ref data);
                Marshal.DestroyStructure<FileInfo>(filePointer);
                Marshal.FreeHGlobal(filePointer);
            }
        }
    }
}
