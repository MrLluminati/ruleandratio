using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;

// Read-only Win32 observations; never creates processes, accounts or modifies ACLs.
public static class RRInventoryNative {
    [StructLayout(LayoutKind.Sequential)] struct Mapping { public uint Read, Write, Execute, All; }
    [StructLayout(LayoutKind.Sequential)] struct FileInfo {
        public uint Attributes, CreationLow, CreationHigh, AccessLow, AccessHigh, WriteLow, WriteHigh,
            Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
    }
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool DuplicateToken(IntPtr token, int level, out IntPtr duplicate);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool AccessCheck(byte[] descriptor, IntPtr token, uint desired, ref Mapping mapping,
        byte[] privileges, ref uint length, out uint granted, [MarshalAs(UnmanagedType.Bool)] out bool status);
    [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token, int kind, out uint value, uint size, out uint actual);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)] static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileInfo info);
    static Exception Error() { return new Win32Exception(Marshal.GetLastWin32Error()); }
    public static uint TokenValue(int kind) {
        if (kind != 18 && kind != 20) throw new ArgumentException("Only elevation type and elevation supported");
        using (var id=WindowsIdentity.GetCurrent()) {
            uint v,n; if (!GetTokenInformation(id.Token,kind,out v,4,out n) || n!=4) throw Error(); return v;
        }
    }
    public static uint CurrentTokenDacl(byte[] descriptor) {
        using (var id=WindowsIdentity.GetCurrent()) {
            IntPtr duplicate; if (!DuplicateToken(id.Token,2,out duplicate)) throw Error();
            try {
                var map=new Mapping{Read=0x120089,Write=0x120116,Execute=0x1200a0,All=0x1f01ff};
                uint n=4096, granted; bool status; var buffer=new byte[4096];
                if (!AccessCheck(descriptor,duplicate,0x02000000,ref map,buffer,ref n,out granted,out status)) throw Error();
                return status ? granted : 0;
            } finally { CloseHandle(duplicate); }
        }
    }
    public static uint Links(string path) {
        using(var h=CreateFileW(path,0,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
            if(h.IsInvalid) throw Error(); FileInfo i; if(!GetFileInformationByHandle(h,out i)) throw Error();
            if((i.Attributes & 0x400)!=0) throw new InvalidOperationException("Reparse point"); return i.Links;
        }
    }
}
