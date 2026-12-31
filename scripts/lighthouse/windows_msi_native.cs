// RR-LH-001-I12J: read-only Windows trust and MSI inspection. No installer session.
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Globalization;

public static class RRMSINative {
    static void Need(bool ok,string msg) { if (!ok) throw new InvalidDataException(msg); }
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct FileInfoW {public uint cb; public IntPtr path,hFile,subject;}
    [StructLayout(LayoutKind.Sequential)] struct TrustData {public uint cb;public IntPtr policy,sip;public uint ui,revocation,choice;public IntPtr file;public uint stateAction;public IntPtr state,url;public uint flags,context;public IntPtr signatureSettings;}
    [StructLayout(LayoutKind.Sequential)] struct SigSettings {public uint cb,index,flags,secondary,verified;public IntPtr policy;}
    [StructLayout(LayoutKind.Sequential)] struct FT {public uint lo,hi;public long Value {get{return unchecked((long)(((ulong)hi<<32)|lo));}}}
    [StructLayout(LayoutKind.Sequential)] struct ProviderPrefix { public uint cb;public IntPtr data;public int opened;public IntPtr hwnd,action,prov;public uint err,regSecurity,regPolicy;public IntPtr funcs;public uint errorCount;public IntPtr errors;public uint stores;public IntPtr storesPtr;public uint encoding;public IntPtr message;public uint signers;public IntPtr signerPtr;}
    [StructLayout(LayoutKind.Sequential)] struct Signer {public uint cb;public FT verifyAsOf;public uint certCount;public IntPtr certs;public uint type;public IntPtr info;public uint error,counterCount;public IntPtr counters,chain;}
    [StructLayout(LayoutKind.Sequential)] struct CertPrefix { public uint cb;public IntPtr cert;public int commercial,trustedRoot,selfSigned,testCert;public uint revoked,confidence,error;}
    [StructLayout(LayoutKind.Sequential)] struct CertContext {public uint encoding;public IntPtr bytes;public uint length;public IntPtr info,store;}
    [DllImport("wintrust.dll",ExactSpelling=true)] static extern int WinVerifyTrust(IntPtr hwnd,ref Guid action,ref TrustData data);
    [DllImport("wintrust.dll",ExactSpelling=true)] static extern IntPtr WTHelperProvDataFromStateData(IntPtr state);
    [DllImport("wintrust.dll",ExactSpelling=true)] static extern IntPtr WTHelperGetProvSignerFromChain(IntPtr data,uint idx,[MarshalAs(UnmanagedType.Bool)]bool counter,uint counterIndex);
    [DllImport("wintrust.dll",ExactSpelling=true)] static extern IntPtr WTHelperGetProvCertFromChain(IntPtr signer,uint idx);
    [DllImport("crypt32.dll",ExactSpelling=true,SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool CryptMsgGetParam(IntPtr message,uint type,uint idx,byte[] data,ref uint size);
    public sealed class TrustResult {public byte[] Cms {get;set;} public byte[][] SignerChain {get;set;} public byte[][] TimestampChain {get;set;} public string VerifyAsOfUtc {get;set;} public uint SecondarySignatures {get;set;} public uint VerifiedIndex {get;set;} }
    static byte[][] Certs(IntPtr p, Signer s) {
        Need(s.error==0 && s.certCount>=2 && s.certCount<=16,"Native signer chain absent or rejected");
        var output=new List<byte[]>();
        for(uint i=0;i<s.certCount;i++) {IntPtr q=WTHelperGetProvCertFromChain(p,i);Need(q!=IntPtr.Zero,"Missing provider certificate");var pc=Marshal.PtrToStructure<CertPrefix>(q);Need(pc.cert!=IntPtr.Zero && pc.testCert==0 && pc.error==0,"Provider certificate rejected");var c=Marshal.PtrToStructure<CertContext>(pc.cert);Need(c.bytes!=IntPtr.Zero && c.length>0 && c.length<=65536,"Certificate size bound");var der=new byte[(int)c.length];Marshal.Copy(c.bytes,der,0,der.Length);output.Add(der);}
        return output.ToArray();
    }
    // A zero WVT return alone is insufficient: require a single embedded signer and timestamp;
    // the caller independently checks CMS, strong digests, timestamp binding and current chains.
    public static TrustResult Verify(string path,IntPtr handle) {
        Need(IntPtr.Size==8 && handle!=IntPtr.Zero,"Unexpected architecture or handle");
        IntPtr name=IntPtr.Zero, fp=IntPtr.Zero, sp=IntPtr.Zero; var action=new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");var d=new TrustData();
        try {
            name=Marshal.StringToCoTaskMemUni(path);fp=Marshal.AllocHGlobal(Marshal.SizeOf<FileInfoW>());sp=Marshal.AllocHGlobal(Marshal.SizeOf<SigSettings>());
            var fi=new FileInfoW{cb=(uint)Marshal.SizeOf<FileInfoW>(),path=name,hFile=handle};Marshal.StructureToPtr(fi,fp,false);
            var ss=new SigSettings{cb=(uint)Marshal.SizeOf<SigSettings>(),index=0,flags=3,secondary=UInt32.MaxValue,verified=UInt32.MaxValue};Marshal.StructureToPtr(ss,sp,false);
            // WTD_UI_NONE, WTD_REVOKE_WHOLECHAIN, WTD_CHOICE_FILE, WTD_STATEACTION_VERIFY;
            // WTD_REVOCATION_CHECK_CHAIN_EXCLUDE_ROOT | WTD_DISABLE_MD2_MD4.
            d=new TrustData{cb=(uint)Marshal.SizeOf<TrustData>(),ui=2,revocation=1,choice=1,file=fp,stateAction=1,flags=0x2080,signatureSettings=sp};
            int status=WinVerifyTrust(new IntPtr(-1),ref action,ref d);Need(status==0,"WinVerifyTrust rejected: 0x"+unchecked((uint)status).ToString("X8"));
            ss=Marshal.PtrToStructure<SigSettings>(sp);Need(ss.secondary==0 && ss.verified==0,"Ambiguous or unsupported secondary signatures");
            Need(d.state!=IntPtr.Zero,"Missing trust state");IntPtr pp=WTHelperProvDataFromStateData(d.state);Need(pp!=IntPtr.Zero,"Missing provider state");var pd=Marshal.PtrToStructure<ProviderPrefix>(pp);Need(pd.signers==1 && pd.message!=IntPtr.Zero,"Missing or ambiguous embedded signer message");
            IntPtr p=WTHelperGetProvSignerFromChain(pp,0,false,0);Need(p!=IntPtr.Zero,"Missing signer");var signer=Marshal.PtrToStructure<Signer>(p);Need(signer.counterCount==1,"Missing or ambiguous timestamp");
            IntPtr cp=WTHelperGetProvSignerFromChain(pp,0,true,0);Need(cp!=IntPtr.Zero,"Missing countersigner");var counter=Marshal.PtrToStructure<Signer>(cp);Need(counter.counterCount==0,"Nested timestamp not supported");
            uint n=0;Need(CryptMsgGetParam(pd.message,29,0,null,ref n) && n>0 && n<=4*1024*1024,"Embedded CMS size unavailable");var cms=new byte[(int)n];Need(CryptMsgGetParam(pd.message,29,0,cms,ref n) && n==cms.Length,"Embedded CMS read mismatch");
            return new TrustResult{Cms=cms,SignerChain=Certs(p,signer),TimestampChain=Certs(cp,counter),VerifyAsOfUtc=DateTime.FromFileTimeUtc(signer.verifyAsOf.Value).ToString("o"),SecondarySignatures=ss.secondary,VerifiedIndex=ss.verified};
        } finally {
            try {if(d.state!=IntPtr.Zero){d.stateAction=2;int close=WinVerifyTrust(new IntPtr(-1),ref action,ref d);Need(close==0,"Trust state cleanup failed");}} finally {if(sp!=IntPtr.Zero)Marshal.FreeHGlobal(sp);if(fp!=IntPtr.Zero)Marshal.FreeHGlobal(fp);if(name!=IntPtr.Zero)Marshal.FreeCoTaskMem(name);}
        }
    }
    // Strict bounded DER reader, used only to identify signed indirect digest and timestamp imprint.
    sealed class Der {readonly byte[] b;int p;public Der(byte[] x){b=x;Need(x.Length<=4*1024*1024,"DER cap");}public bool End {get{return p==b.Length;}}
      public byte[] Read(int tag){Need(p<b.Length && b[p++]==tag && p<b.Length,"Unexpected DER tag");int n=b[p++];if(n>=128){int k=n&127;Need(k>=1&&k<=4&&p+k<=b.Length&&b[p]!=0,"Invalid DER length");long z=0;while(k-->0)z=(z<<8)|b[p++];Need(z>=128&&z<=Int32.MaxValue,"Nonminimal DER length");n=(int)z;}Need(n>=0&&n<=b.Length-p,"DER bounds");byte[] r=new byte[n];Buffer.BlockCopy(b,p,r,0,n);p+=n;return r;}
      public Der Seq(){return new Der(Read(0x30));}public void Finish(){Need(End,"Unexpected DER trailing data");}}
    static string DigestOid(byte[] der){string hex=Convert.ToHexString(der);switch(hex){case "608648016503040201":return "2.16.840.1.101.3.4.2.1";case "608648016503040202":return "2.16.840.1.101.3.4.2.2";case "608648016503040203":return "2.16.840.1.101.3.4.2.3";default:throw new InvalidDataException("Unreviewed digest OID");}}
    static string Alg(Der seq){string oid=DigestOid(seq.Read(6));if(!seq.End)Need(seq.Read(5).Length==0,"Invalid digest parameters");seq.Finish();return oid;}
    public sealed class DigestInfo {public string Oid{get;set;}public byte[] Hash{get;set;}public string TimeUtc{get;set;}}
    static DigestInfo Digest(Der d){string oid=Alg(d.Seq());byte[] hash=d.Read(4);d.Finish();Need(hash.Length==(oid.EndsWith(".1")?32:oid.EndsWith(".2")?48:64),"Digest length mismatch");return new DigestInfo{Oid=oid,Hash=hash};}
    public static DigestInfo IndirectDigest(byte[] b){var outer=new Der(b);var seq=outer.Seq();outer.Finish();seq.Read(0x30);var digest=Digest(seq.Seq());seq.Finish();return digest;}
    public static DigestInfo TimestampImprint(byte[] b){var outer=new Der(b);var seq=outer.Seq();outer.Finish();byte[] v=seq.Read(2);Need(v.Length==1&&v[0]==1,"Unsupported TSTInfo version");seq.Read(6);var digest=Digest(seq.Seq());Need(seq.Read(2).Length>0,"Timestamp serial missing");string stamp=Encoding.ASCII.GetString(seq.Read(0x18));DateTime dt;Need(DateTime.TryParseExact(stamp,new[]{"yyyyMMddHHmmss'Z'","yyyyMMddHHmmss.FFFFFFF'Z'"},CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out dt),"Invalid timestamp time");digest.TimeUtc=dt.ToString("o");return digest;}

    [DllImport("msi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern uint MsiOpenDatabaseW(string path,IntPtr mode,out uint db);
    [DllImport("msi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern uint MsiDatabaseOpenViewW(uint db,string query,out uint view);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiViewExecute(uint view,uint rec);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiViewFetch(uint view,out uint record);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiViewGetColumnInfo(uint view,uint kind,out uint record);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiRecordGetFieldCount(uint record);
    [DllImport("msi.dll",ExactSpelling=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool MsiRecordIsNull(uint record,uint field);
    [DllImport("msi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern uint MsiRecordGetStringW(uint record,uint field,StringBuilder text,ref uint chars);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiRecordDataSize(uint record,uint field);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiRecordReadStream(uint record,uint field,byte[] data,ref uint bytes);
    [DllImport("msi.dll",ExactSpelling=true)] static extern uint MsiCloseHandle(uint handle);
    [DllImport("msi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern uint MsiGetSummaryInformationW(uint db,string path,uint updateCount,out uint summary);
    [DllImport("msi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)] static extern uint MsiSummaryInfoGetPropertyW(uint summary,uint property,out uint type,out int integer,out FT ft,StringBuilder value,ref uint chars);
    static void Check(uint result,string operation){Need(result==0,operation+" MSI error "+result);}
    static string Field(uint r,uint i){var text=new StringBuilder(16385);uint n=(uint)text.Capacity;Check(MsiRecordGetStringW(r,i,text,ref n),"Read field");Need(n<=16384,"Field size cap");return text.ToString();}
    public sealed class StreamInfo {public uint Bytes{get;set;}public string Sha256{get;set;}}
    static StreamInfo Stream(uint r,uint i,ref long budget){uint len=MsiRecordDataSize(r,i);Need(len<=512L*1024*1024 && budget+len<=1024L*1024*1024,"Embedded stream cap");using(var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256)){byte[] b=new byte[65536];long got=0;while(got<len){uint n=(uint)Math.Min(b.Length,len-got);Check(MsiRecordReadStream(r,i,b,ref n),"Read embedded stream");Need(n>0&&n<=len-got,"Stream length mismatch");hash.AppendData(b,0,(int)n);got+=n;}uint tail=1;Check(MsiRecordReadStream(r,i,b,ref tail),"Stream EOF");Need(tail==0,"Unexpected stream tail");budget+=got;return new StreamInfo{Bytes=len,Sha256=Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant()};}}
    public sealed class Table {public string Name{get;set;}public string[] Columns{get;set;}public string[] Types{get;set;}public List<object[]> Rows{get;set;}}
    static Table ReadTable(uint db,string name,ref int rowCount,ref long budget,ref long textBudget){Need(System.Text.RegularExpressions.Regex.IsMatch(name,"^[A-Za-z_][A-Za-z0-9_]{0,63}$"),"Unsupported MSI table identifier");uint view=0,names=0,types=0,record=0;
        try{Check(MsiDatabaseOpenViewW(db,"SELECT * FROM `"+name+"`",out view),"Open read-only view");Check(MsiViewExecute(view,0),"Read SELECT view");Check(MsiViewGetColumnInfo(view,0,out names),"Column names");Check(MsiViewGetColumnInfo(view,1,out types),"Column types");uint fields=MsiRecordGetFieldCount(names);Need(fields>=1&&fields<=64&&fields==MsiRecordGetFieldCount(types),"MSI column bound");var t=new Table{Name=name,Columns=new string[(int)fields],Types=new string[(int)fields],Rows=new List<object[]>()};for(uint i=1;i<=fields;i++){t.Columns[i-1]=Field(names,i);t.Types[i-1]=Field(types,i);Need(System.Text.RegularExpressions.Regex.IsMatch(t.Types[i-1],"^[sSlLiIvV][0-9]+$"),"Unknown MSI column type");}
        for(;;){uint code=MsiViewFetch(view,out record);if(code==259)break;Check(code,"Fetch row");try{Need(++rowCount<=6000,"MSI row cap");Need(MsiRecordGetFieldCount(record)==fields,"MSI row shape");var row=new object[(int)fields];for(uint i=1;i<=fields;i++){if(MsiRecordIsNull(record,i))continue;if(t.Types[i-1].StartsWith("v",StringComparison.OrdinalIgnoreCase)){row[i-1]=Stream(record,i,ref budget);}else{string v=Field(record,i);textBudget+=Encoding.UTF8.GetByteCount(v);Need(textBudget<=2*1024*1024,"MSI text evidence cap");row[i-1]=v;}}t.Rows.Add(row);}finally{MsiCloseHandle(record);record=0;}}
        return t;}finally{if(record!=0)MsiCloseHandle(record);if(types!=0)MsiCloseHandle(types);if(names!=0)MsiCloseHandle(names);if(view!=0)MsiCloseHandle(view);}}
    public sealed class Inventory {public Dictionary<string,string> Summary{get;set;}public List<Table> Tables{get;set;}public long StreamBytes{get;set;}public int RowCount{get;set;}}
    public static Inventory Inspect(string path){uint db=0,summary=0;int rows=0;long budget=0,textBudget=0;try{Check(MsiOpenDatabaseW(path,IntPtr.Zero,out db),"Open MSI read-only");Check(MsiGetSummaryInformationW(db,null,0,out summary),"Summary read-only");var result=new Inventory{Summary=new Dictionary<string,string>(),Tables=new List<Table>()};foreach(uint property in new uint[]{2,3,4,7,9,14,15,19}){var sb=new StringBuilder(16385);uint n=(uint)sb.Capacity,type;int integer;FT ft;Check(MsiSummaryInfoGetPropertyW(summary,property,out type,out integer,out ft,sb,ref n),"Summary property");result.Summary.Add(property.ToString(),type==3||type==2?integer.ToString(CultureInfo.InvariantCulture):sb.ToString());}
        Table tables=ReadTable(db,"_Tables",ref rows,ref budget,ref textBudget);Need(tables.Rows.Count>=1&&tables.Rows.Count<=128&&tables.Columns.Length==1,"MSI table count");result.Tables.Add(tables);var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase){"_Tables"};foreach(var row in tables.Rows){string name=row[0] as string;Need(name!=null&&seen.Add(name),"Duplicate MSI table");result.Tables.Add(ReadTable(db,name,ref rows,ref budget,ref textBudget));}foreach(string special in new[]{"_Streams","_Storages"})if(seen.Add(special))result.Tables.Add(ReadTable(db,special,ref rows,ref budget,ref textBudget));result.RowCount=rows;result.StreamBytes=budget;return result;
        }finally{if(summary!=0)MsiCloseHandle(summary);if(db!=0)MsiCloseHandle(db);}}
}
