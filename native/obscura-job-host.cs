// AgentLazo optional Windows job host. Fixed local child command, no shell.
// Build with .NET Framework x64 csc; no package dependencies.
using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class ObscuraJobHost
{
    const uint WAIT_OBJECT_0=0, WAIT_TIMEOUT=258, HOST_TIMEOUT_MS=90000;
    const uint SYNCHRONIZE=0x00100000, PROCESS_QUERY_LIMITED_INFORMATION=0x1000;
    const uint CREATE_SUSPENDED=0x4, CREATE_NO_WINDOW=0x08000000, EXTENDED_STARTUPINFO_PRESENT=0x00080000;
    const uint STARTF_USESTDHANDLES=0x100, DUPLICATE_SAME_ACCESS=2, HANDLE_FLAG_INHERIT=1;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE=0x2000, FILE_TYPE_PIPE=3, TH32CS_SNAPPROCESS=2;
    const int JobObjectBasicAccountingInformation=1, JobObjectExtendedLimitInformation=9;
    static readonly IntPtr InvalidHandle=new IntPtr(-1);

    [StructLayout(LayoutKind.Sequential)] struct BASIC_LIMITS {
        public long PerProcessUserTimeLimit,PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize,MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass,SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)] struct IO_COUNTERS {
        public ulong ReadOperationCount,WriteOperationCount,OtherOperationCount,ReadTransferCount,WriteTransferCount,OtherTransferCount;
    }
    [StructLayout(LayoutKind.Sequential)] struct EXTENDED_LIMITS {
        public BASIC_LIMITS BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit,JobMemoryLimit,PeakProcessMemoryUsed,PeakJobMemoryUsed;
    }
    [StructLayout(LayoutKind.Sequential)] struct ACCOUNTING {
        public long TotalUserTime,TotalKernelTime,ThisPeriodTotalUserTime,ThisPeriodTotalKernelTime;
        public uint TotalPageFaultCount,TotalProcesses,ActiveProcesses,TotalTerminatedProcesses;
    }
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct STARTUPINFO {
        public uint cb;
        public IntPtr lpReserved,lpDesktop,lpTitle;
        public uint dwX,dwY,dwXSize,dwYSize,dwXCountChars,dwYCountChars,dwFillAttribute,dwFlags;
        public ushort wShowWindow,cbReserved2;
        public IntPtr lpReserved2,hStdInput,hStdOutput,hStdError;
    }
    [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess,hThread; public uint dwProcessId,dwThreadId; }
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct PROCESSENTRY32 {
        public uint dwSize,cntUsage,th32ProcessID;
        public UIntPtr th32DefaultHeapID;
        public uint th32ModuleID,cntThreads,th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string szExeFile;
    }
    [StructLayout(LayoutKind.Sequential)] struct FILETIME { public uint low,high; public ulong Value { get { return ((ulong)high<<32)|low; } } }

    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,uint processId);
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags,uint processId);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool Process32FirstW(IntPtr snapshot,ref PROCESSENTRY32 entry);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool Process32NextW(IntPtr snapshot,ref PROCESSENTRY32 entry);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessTimes(IntPtr process,out FILETIME creation,out FILETIME exit,out FILETIME kernel,out FILETIME user);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObjectW(IntPtr attributes,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetHandleInformation(IntPtr handle,out uint flags);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int infoClass,ref EXTENDED_LIMITS info,uint len);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int infoClass,out ACCOUNTING info,uint len,IntPtr returnLen);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool result);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint exitCode);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint exitCode);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint exitCode);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForMultipleObjects(uint count,IntPtr[] handles,bool all,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint GetFileType(IntPtr handle);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool DuplicateHandle(IntPtr sourceProcess,IntPtr source,IntPtr targetProcess,out IntPtr target,uint access,bool inherit,uint options);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,uint flags,ref IntPtr size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,UIntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcessW(string application,StringBuilder commandLine,IntPtr processAttributes,IntPtr threadAttributes,bool inheritHandles,uint flags,IntPtr environment,string currentDirectory,ref STARTUPINFOEX startup,out PROCESS_INFORMATION process);

    static bool ValidHandle(IntPtr h) { return h!=IntPtr.Zero&&h!=InvalidHandle; }
    static void Check(bool value) { if(!value)throw new InvalidOperationException(); }
    static void Close(ref IntPtr handle) { if(ValidHandle(handle))CloseHandle(handle);handle=IntPtr.Zero; }
    static bool ParentMatches(uint parent) {
        IntPtr snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
        if(!ValidHandle(snapshot))return false;
        try {
            PROCESSENTRY32 e=new PROCESSENTRY32();e.dwSize=(uint)Marshal.SizeOf(typeof(PROCESSENTRY32));
            if(!Process32FirstW(snapshot,ref e))return false;
            uint self=GetCurrentProcessId();
            do { if(e.th32ProcessID==self)return e.th32ParentProcessID==parent; } while(Process32NextW(snapshot,ref e));
            return false;
        } finally { CloseHandle(snapshot); }
    }
    static bool OlderParent(IntPtr parent) {
        FILETIME p,e,k,u,s;
        return GetProcessTimes(parent,out p,out e,out k,out u)&&GetProcessTimes(GetCurrentProcess(),out s,out e,out k,out u)&&p.Value<s.Value;
    }
    static bool SafeExe(string exe) {
        if(String.IsNullOrEmpty(exe)||exe.Length>1024||exe.Length<4||!Char.IsLetter(exe[0])||exe[0]>127||exe[1]!=':'||exe[2]!='\\'||exe.IndexOfAny(new char[]{'"','<','>','|','?','*','/'})>=0||exe.IndexOf(':',2)>=0)return false;
        foreach(char c in exe)if(Char.IsControl(c))return false;
        if(!String.Equals(Path.GetFullPath(exe),exe,StringComparison.OrdinalIgnoreCase)||!String.Equals(Path.GetFileName(exe),"obscura.exe",StringComparison.OrdinalIgnoreCase))return false;
        foreach(string segment in exe.Substring(3).Split('\\'))if(String.IsNullOrEmpty(segment)||segment.EndsWith(".")||segment.EndsWith(" "))return false;
        if(!File.Exists(exe))return false;
        string current=exe;
        do {
            FileAttributes a=File.GetAttributes(current);
            if((a&FileAttributes.ReparsePoint)!=0)return false;
            current=Path.GetDirectoryName(current);
        } while(!String.IsNullOrEmpty(current));
        return true;
    }
    static IntPtr DuplicatePipe(int which) {
        IntPtr h=GetStdHandle(which),d;
        Check(ValidHandle(h)&&GetFileType(h)==FILE_TYPE_PIPE);
        Check(DuplicateHandle(GetCurrentProcess(),h,GetCurrentProcess(),out d,0,true,DUPLICATE_SAME_ACCESS)&&ValidHandle(d));
        return d;
    }
    static bool CountActive(IntPtr job,out uint count) {
        ACCOUNTING a;count=0;
        if(!QueryInformationJobObject(job,JobObjectBasicAccountingInformation,out a,(uint)Marshal.SizeOf(typeof(ACCOUNTING)),IntPtr.Zero))return false;
        count=a.ActiveProcesses;return true;
    }
    static bool KillAndVerify(IntPtr job) {
        if(!ValidHandle(job))return false;
        bool requested=TerminateJobObject(job,1);
        for(int i=0;i<100;i++) {
            uint count;if(!CountActive(job,out count))return false;
            if(count==0)return true;
            if(!requested)return false;
            Thread.Sleep(50);
        }
        return false;
    }
    static int Run(string[] args) {
        uint parentPid;
        if(IntPtr.Size!=8||args.Length!=4||args[0]!="--parent-pid"||args[2]!="--exe"||!UInt32.TryParse(args[1],NumberStyles.None,CultureInfo.InvariantCulture,out parentPid)||parentPid==0||parentPid==GetCurrentProcessId()||parentPid.ToString(CultureInfo.InvariantCulture)!=args[1]||!SafeExe(args[3]))return 1;
        IntPtr parent=IntPtr.Zero,job=IntPtr.Zero,attr=IntPtr.Zero,jobAttr=IntPtr.Zero,list=IntPtr.Zero;
        IntPtr[] stdio=new IntPtr[3];PROCESS_INFORMATION child=new PROCESS_INFORMATION();
        bool listReady=false,assigned=false,verifiedEmpty=false;
        try {
            Check(ParentMatches(parentPid));parent=OpenProcess(SYNCHRONIZE|PROCESS_QUERY_LIMITED_INFORMATION,false,parentPid);
            Check(ValidHandle(parent)&&OlderParent(parent)&&WaitForSingleObject(parent,0)==WAIT_TIMEOUT);
            job=CreateJobObjectW(IntPtr.Zero,null);Check(ValidHandle(job));
            uint jobFlags;Check(SetHandleInformation(job,HANDLE_FLAG_INHERIT,0)&&GetHandleInformation(job,out jobFlags)&&(jobFlags&HANDLE_FLAG_INHERIT)==0);
            EXTENDED_LIMITS limit=new EXTENDED_LIMITS();limit.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            Check(SetInformationJobObject(job,JobObjectExtendedLimitInformation,ref limit,(uint)Marshal.SizeOf(typeof(EXTENDED_LIMITS))));

            stdio[0]=DuplicatePipe(-10);stdio[1]=DuplicatePipe(-11);stdio[2]=DuplicatePipe(-12);
            // Explicit handle allowlist: no job/parent handle or other inheritable handle can cross into child.
            IntPtr size=IntPtr.Zero;
            Check(!InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size)&&size.ToInt64()>0&&size.ToInt64()<=1024*1024);
            list=Marshal.AllocHGlobal(size);Check(InitializeProcThreadAttributeList(list,2,0,ref size));listReady=true;
            attr=Marshal.AllocHGlobal(IntPtr.Size*3);Marshal.Copy(stdio,0,attr,3);
            Check(UpdateProcThreadAttribute(list,0,new UIntPtr(0x00020002),attr,new IntPtr(IntPtr.Size*3),IntPtr.Zero,IntPtr.Zero));
            // Windows 10+ PROC_THREAD_ATTRIBUTE_JOB_LIST: creation and job
            // assignment are atomic. AssignProcessToJobObject after creation
            // alone would leave an unassigned suspended orphan if this host
            // were killed in that small window. No non-atomic fallback.
            jobAttr=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobAttr,job);
            Check(UpdateProcThreadAttribute(list,0,new UIntPtr(0x0002000d),jobAttr,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero));
            STARTUPINFOEX sinfo=new STARTUPINFOEX();sinfo.StartupInfo.cb=(uint)Marshal.SizeOf(typeof(STARTUPINFOEX));sinfo.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
            sinfo.StartupInfo.hStdInput=stdio[0];sinfo.StartupInfo.hStdOutput=stdio[1];sinfo.StartupInfo.hStdError=stdio[2];sinfo.lpAttributeList=list;
            string exe=args[3];
            // Hold the executable against writes/deletions while Windows creates its image; parent runtime independently verifies bytes.
            using(FileStream held=new FileStream(exe,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                Check(SafeExe(exe)&&WaitForSingleObject(parent,0)==WAIT_TIMEOUT);
                // Atomic job assignment at creation closes the abrupt-host-death gap
                // between CreateProcess and AssignProcessToJobObject. No fallback.
                Check(CreateProcessW(exe,new StringBuilder("\""+exe+"\" mcp"),IntPtr.Zero,IntPtr.Zero,true,CREATE_SUSPENDED|CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,IntPtr.Zero,null,ref sinfo,out child));
                Check(ValidHandle(child.hProcess)&&ValidHandle(child.hThread)&&child.dwProcessId!=0);
                bool inJob;Check(IsProcessInJob(child.hProcess,job,out inJob)&&inJob);assigned=true;
                Check(WaitForSingleObject(parent,0)==WAIT_TIMEOUT&&ResumeThread(child.hThread)==1);
            }
            // Close helper-owned duplicate stdio copies now; worker owns only the copies inherited through STARTUPINFOEX.
            for(int i=0;i<stdio.Length;i++)Close(ref stdio[i]);Close(ref child.hThread);
            // Independent hard bound even if the caller's event loop stalls.
            uint waited=WaitForMultipleObjects(2,new IntPtr[]{parent,child.hProcess},false,HOST_TIMEOUT_MS);
            if(waited!=WAIT_OBJECT_0+1)return 1; // parent death, timeout or wait failure
            uint exitCode=0,active=0;
            Check(GetExitCodeProcess(child.hProcess,out exitCode));
            Close(ref child.hProcess); // root exit was observed; release its process-object reference before accounting
            Check(CountActive(job,out active));
            if(active!=0){verifiedEmpty=KillAndVerify(job);return 1;}
            verifiedEmpty=true;
            return exitCode==0&&WaitForSingleObject(parent,0)==WAIT_TIMEOUT?0:1;
        } finally {
            if(ValidHandle(child.hProcess)&&!assigned){TerminateProcess(child.hProcess,1);WaitForSingleObject(child.hProcess,5000);}
            if(assigned&&!verifiedEmpty)KillAndVerify(job);
            // Noninherited last job handle closure is the kernel kill fallback,
            // including abrupt helper termination or failure to query accounting.
            Close(ref job);Close(ref child.hThread);Close(ref child.hProcess);Close(ref parent);
            for(int i=0;i<stdio.Length;i++)Close(ref stdio[i]);
            if(listReady)DeleteProcThreadAttributeList(list);if(ValidHandle(list))Marshal.FreeHGlobal(list);if(ValidHandle(attr))Marshal.FreeHGlobal(attr);if(ValidHandle(jobAttr))Marshal.FreeHGlobal(jobAttr);
        }
    }
    public static int Main(string[] args) {
        int rc=1;try{rc=Run(args);}catch{}
        if(rc!=0){try{Console.Error.WriteLine("AgentLazo: browser process not verified.");}catch{}}
        return rc;
    }
}
