// RR-LH-001 I12S. Strict classic ZIP validation with bounded EOCD archive comments.
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Text;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
public static class RRBundleNative {
    const long MiB=1024L*1024L, MaxZip=512*MiB, MaxTotal=1536*MiB, MaxEntry=512*MiB;
    const int MaxMembers=4096;
    const string Target="Installers/GoogleChromeStandaloneEnterprise64.msi";
    class Row { public string Name; public bool Dir; public ushort Flags,Method; public uint Crc,Compressed,Size,Offset; public long End; }
    public class Result { public string Selected, Sha256; public long Bytes, ArchiveBytes, ExpandedDeclared; public int Members; public string[] Entries; }
    static void Need(bool ok,string msg){if(!ok)throw new InvalidDataException(msg);}
    static byte[] Read(BinaryReader r,int n){var b=r.ReadBytes(n);Need(b.Length==n,"ZIP truncated");return b;}
    static void Seek(Stream s,long p){Need(p>=0&&p<=s.Length,"ZIP offset");s.Position=p;}
    static string Name(byte[] b){Need(b.Length>0&&b.Length<=240,"ZIP name length");foreach(byte x in b)Need(x>=32&&x<127,"ZIP non-ASCII name");return Encoding.ASCII.GetString(b);}
    static void PathOk(string name){
        Need(!name.StartsWith("/")&&!name.Contains("\\")&&!name.Contains(":"),"ZIP absolute or alternate path");
        string core=name.EndsWith("/")?name.Substring(0,name.Length-1):name;
        foreach(string seg in core.Split('/')){
            Need(seg.Length>0&&seg!="."&&seg!=".."&&!seg.EndsWith(".")&&!seg.EndsWith(" ")&&seg.IndexOfAny(new[]{'<','>','"','|','?','*'})<0,"ZIP unsafe segment");
            Need(!Regex.IsMatch(seg.Split('.')[0],@"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant),"ZIP reserved device name");
        }
    }
    static void Extras(byte[] b){int p=0;var ids=new HashSet<int>();while(p<b.Length){Need(p+4<=b.Length,"ZIP extra bounds");int id=b[p]|b[p+1]<<8,n=b[p+2]|b[p+3]<<8;p+=4;Need(ids.Add(id)&&p+n<=b.Length&&(id==0x5455||id==0x000a),"ZIP unsupported extra field");p+=n;}}
    static readonly uint[] CrcTable=BuildCrcTable();
    static uint[] BuildCrcTable(){var t=new uint[256];for(uint i=0;i<256;i++){uint c=i;for(int j=0;j<8;j++)c=(c>>1)^((c&1)!=0?0xedb88320u:0u);t[i]=c;}return t;}
    static uint Update(uint c,byte[] b,int n){for(int i=0;i<n;i++)c=(c>>8)^CrcTable[(c^b[i])&255];return c;}
    // Only the classic terminal EOCD (22 fixed bytes plus 0..65535 opaque comment bytes).
    // Never interpret comment bytes as text, log them, or allow a second parser to select a later signature.
    public class EndRecord { public long Offset, CentralOffset, CentralSize; public int Members, CommentBytes, TailBytes, Signatures; }
    static ushort U16(byte[] b,int p){return (ushort)(b[p]|b[p+1]<<8);}
    static uint U32(byte[] b,int p){return (uint)b[p]|(uint)b[p+1]<<8|(uint)b[p+2]<<16|(uint)b[p+3]<<24;}
    static EndRecord LocateEnd(Stream fs,BinaryReader r){
        Need(fs.Length>=22&&fs.Length<=MaxZip,"ZIP physical size");
        int n=(int)Math.Min(fs.Length,22L+65535L);long start=fs.Length-n;
        Seek(fs,start);byte[] tail=Read(r,n);int chosen=-1,terminal=0,signatures=0,last=-1;
        for(int i=0;i<=n-4;i++){
            if(U32(tail,i)!=0x06054b50u)continue;
            signatures++;last=i;
            if(i<=n-22&&i+22+U16(tail,i+20)==n){chosen=i;terminal++;}
        }
        Need(terminal==1,"ZIP EOCD terminal candidate count: "+terminal+"; tail signatures: "+signatures);
        Need(last==chosen,"ZIP EOCD later signature ambiguity");
        int count=U16(tail,chosen+8);long cdSize=U32(tail,chosen+12),cdOffset=U32(tail,chosen+16),end=start+chosen;
        Need(U16(tail,chosen+4)==0&&U16(tail,chosen+6)==0,"ZIP multidisk");
        Need(U16(tail,chosen+10)==count&&count>0&&count<=MaxMembers,"ZIP member count");
        Need(cdOffset>0&&cdSize<=16*MiB&&cdSize>=46L*count&&cdOffset+cdSize==end,"ZIP central bounds");
        return new EndRecord{Offset=end,CentralOffset=cdOffset,CentralSize=cdSize,Members=count,CommentBytes=U16(tail,chosen+20),TailBytes=n,Signatures=signatures};
    }
    public static EndRecord InspectEndRecord(string archive){
        using(var fs=new FileStream(archive,FileMode.Open,FileAccess.Read,FileShare.Read))using(var r=new BinaryReader(fs,Encoding.ASCII,true))return LocateEnd(fs,r);
    }
    public static Result InspectAndSelect(string archive,string output){
        using(var fs=new FileStream(archive,FileMode.Open,FileAccess.Read,FileShare.Read))using(var r=new BinaryReader(fs,Encoding.ASCII,true)){
            var eocd=LocateEnd(fs,r);int count=eocd.Members;long cdSize=eocd.CentralSize,cdOffset=eocd.CentralOffset;
            Seek(fs,cdOffset);var rows=new List<Row>();var names=new Dictionary<string,bool>(StringComparer.OrdinalIgnoreCase);var prefixes=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);long total=0;Row selected=null;int candidateCount=0;
            for(int i=0;i<count;i++){
                Need(fs.Position+46<=cdOffset+cdSize&&r.ReadUInt32()==0x02014b50,"ZIP central signature");
                ushort made=r.ReadUInt16(),version=r.ReadUInt16(),flags=r.ReadUInt16(),method=r.ReadUInt16();r.ReadUInt16();r.ReadUInt16();
                uint crc=r.ReadUInt32(),cs=r.ReadUInt32(),us=r.ReadUInt32();int nl=r.ReadUInt16(),xl=r.ReadUInt16(),cl=r.ReadUInt16();ushort disk=r.ReadUInt16();r.ReadUInt16();uint attrs=r.ReadUInt32(),off=r.ReadUInt32();
                Need(version<=20&&disk==0&&cl==0&&(flags&~0x080e)==0&&(method==0||method==8)&&(method==8||(flags&6)==0),"ZIP unsupported compression, flags or format");
                Need(fs.Position+nl+xl+cl<=cdOffset+cdSize&&xl<=4096,"ZIP central entry bounds");string name=Name(Read(r,nl));Extras(Read(r,xl));Read(r,cl);PathOk(name);bool dir=name.EndsWith("/");
                uint type=(attrs>>16)&0xf000;Need((made>>8==0||made>>8==3||made>>8==10||made>>8==19)&& (attrs&0x440)==0,"ZIP unsupported host or reparse/device attributes");
                Need(type==0||type==(dir?0x4000u:0x8000u),"ZIP link or special file");Need((attrs&0x10)==0||dir,"ZIP directory mismatch");
                Need(!dir||(us==0&&crc==0),"ZIP directory data");Need(cs<=MaxZip&&us<=MaxEntry&&(method!=0||cs==us)&&(us==0||cs>0)&&us<=Math.Max(1024L,1000L*cs),"ZIP member limits");
                total+=us;Need(total<=MaxTotal,"ZIP total expansion cap");string key=dir?name.Substring(0,name.Length-1):name;Need(!names.ContainsKey(key),"ZIP duplicate or case collision");names.Add(key,dir);string prefix=key;while(prefix.Length>0){string spelling;if(prefixes.TryGetValue(prefix,out spelling))Need(spelling==prefix,"ZIP parent case collision");else prefixes.Add(prefix,prefix);int slash=prefix.LastIndexOf('/');if(slash<0)break;prefix=prefix.Substring(0,slash);}
                var row=new Row{Name=name,Dir=dir,Flags=flags,Method=method,Crc=crc,Compressed=cs,Size=us,Offset=off};rows.Add(row);
                if(!dir&&String.Equals(key.Substring(key.LastIndexOf('/')+1),"GoogleChromeStandaloneEnterprise64.msi",StringComparison.OrdinalIgnoreCase)){candidateCount++;if(String.Equals(name,Target,StringComparison.OrdinalIgnoreCase))selected=row;}
            }
            Need(fs.Position==cdOffset+cdSize&&candidateCount==1&&selected!=null&&selected.Size>=8,"ZIP unique designated MSI required");
            foreach(var pair in names){string k=pair.Key;while(k.Contains("/")){k=k.Substring(0,k.LastIndexOf('/'));bool d;if(names.TryGetValue(k,out d))Need(d,"ZIP file used as parent");}}
            // Bind each local header, name, flags, CRC, sizes and optional descriptor to central metadata.
            rows.Sort((a,b)=>a.Offset.CompareTo(b.Offset));long next=0;
            foreach(var e in rows){Need(e.Offset==next&&next+30<=cdOffset,"ZIP gap, overlap or prefix");Seek(fs,e.Offset);Need(r.ReadUInt32()==0x04034b50&&r.ReadUInt16()<=20,"ZIP local header");Need(r.ReadUInt16()==e.Flags&&r.ReadUInt16()==e.Method,"ZIP local flags/method mismatch");r.ReadUInt16();r.ReadUInt16();uint crc=r.ReadUInt32(),cs=r.ReadUInt32(),us=r.ReadUInt32();int nl=r.ReadUInt16(),xl=r.ReadUInt16();Need(fs.Position+nl+xl<=cdOffset&&xl<=4096,"ZIP local bounds");Need(Name(Read(r,nl))==e.Name,"ZIP local name mismatch");Extras(Read(r,xl));bool dd=(e.Flags&8)!=0;
                Need(dd?((crc==0||crc==e.Crc)&&(cs==0||cs==e.Compressed)&&(us==0||us==e.Size)):(crc==e.Crc&&cs==e.Compressed&&us==e.Size),"ZIP local size/CRC mismatch");
                long end=fs.Position+e.Compressed;Need(end<=cdOffset,"ZIP compressed range");Seek(fs,end);
                if(dd){Need(end+12<=cdOffset,"ZIP descriptor bounds");uint dc=r.ReadUInt32();if(dc==0x08074b50){Need(end+16<=cdOffset,"ZIP descriptor bounds");dc=r.ReadUInt32();}Need(dc==e.Crc&&r.ReadUInt32()==e.Compressed&&r.ReadUInt32()==e.Size,"ZIP descriptor mismatch");}
                e.End=fs.Position;next=e.End;
            }
            Need(next==cdOffset,"ZIP unexpected pre-central bytes");
            Seek(fs,0);using(var zip=new ZipArchive(fs,ZipArchiveMode.Read,true)){
                Need(zip.Entries.Count==count,"ZIP parser count disagreement");var byName=new Dictionary<string,Row>(StringComparer.Ordinal);foreach(var e in rows)byName.Add(e.Name,e);ZipArchiveEntry target=null;
                foreach(var entry in zip.Entries){Row e;Need(byName.TryGetValue(entry.FullName,out e)&&entry.Length==e.Size&&entry.CompressedLength==e.Compressed,"ZIP parser metadata disagreement");byName.Remove(entry.FullName);if(e==selected)target=entry;}
                Need(byName.Count==0&&target!=null,"ZIP parser selection disagreement");
                // Never use archive-provided paths as output. Only this one MSI is decompressed.
                long size=0;uint crc=0xffffffffu;string hash;using(var input=target.Open())using(var dst=new FileStream(output,FileMode.CreateNew,FileAccess.Write,FileShare.None))using(var h=IncrementalHash.CreateHash(HashAlgorithmName.SHA256)){
                    var buf=new byte[65536];int n;while((n=input.Read(buf,0,buf.Length))>0){size+=n;Need(size<=selected.Size&&size<=MaxEntry,"ZIP selected expansion cap");crc=Update(crc,buf,n);h.AppendData(buf,0,n);dst.Write(buf,0,n);}Need(size==selected.Size&&(crc^0xffffffffu)==selected.Crc,"ZIP selected CRC/length mismatch");hash=Convert.ToHexString(h.GetHashAndReset()).ToLowerInvariant();
                }
                return new Result{Selected=selected.Name,Sha256=hash,Bytes=size,ArchiveBytes=fs.Length,ExpandedDeclared=total,Members=count,Entries=rows.ConvertAll(x=>x.Name).ToArray()};
            }
        }
    }
    static void Fixture(string zip,string[] names,bool deflate,bool link){
        using(var stream=new FileStream(zip,FileMode.CreateNew,FileAccess.Write,FileShare.None))using(var z=new ZipArchive(stream,ZipArchiveMode.Create)){
            foreach(string name in names){var e=z.CreateEntry(name,deflate?CompressionLevel.Optimal:CompressionLevel.NoCompression);e.ExternalAttributes=link&&name==Target?unchecked((int)0xa0000000):0;using(var dst=e.Open()){byte[] b=Encoding.ASCII.GetBytes("Synthetic fixture only: no software or MSI payload.");dst.Write(b,0,b.Length);}}
        }
    }
    static byte[] Comment(byte[] clean,byte[] comment){
        Need(comment.Length<=65535,"Synthetic comment limit");var b=new byte[clean.Length+comment.Length];Array.Copy(clean,b,clean.Length);b[clean.Length-2]=(byte)comment.Length;b[clean.Length-1]=(byte)(comment.Length>>8);Array.Copy(comment,0,b,clean.Length,comment.Length);return b;
    }
    public static int EocdSelfTest(string scratch){
        var expected=Encoding.ASCII.GetBytes("Synthetic fixture only: no software or MSI payload.");string expectedHash=Convert.ToHexString(SHA256.HashData(expected)).ToLowerInvariant();int passed=0;
        for(int i=0;i<16;i++){
            string zip=Path.Combine(scratch,"eocd-"+i+".zip"),output=Path.Combine(scratch,"eocd-"+i+".data");
            try{
                Fixture(zip,new[]{Target,"Documentation/Readme.txt"},i==2,false);byte[] clean=File.ReadAllBytes(zip),b=clean;int end=clean.Length-22,commentBytes=0;string reason=null;
                switch(i){
                    case 0:break;
                    case 1:b=Comment(clean,Encoding.ASCII.GetBytes("Synthetic archive comment"));commentBytes=b.Length-clean.Length;break;
                    case 2:b=Comment(clean,new byte[]{0,255,1,128,13,10});commentBytes=6;break;
                    case 3:b=Comment(clean,new byte[65535]);commentBytes=65535;break;
                    case 4:b[end]=0;reason="ZIP EOCD terminal candidate count:";break;
                    case 5:b=Comment(clean,new byte[9]);b[end+20]=8;reason="ZIP EOCD terminal candidate count:";break;
                    case 6:b=Comment(clean,new byte[9]);b[end+20]=10;reason="ZIP EOCD terminal candidate count:";break;
                    case 7:Array.Resize(ref b,b.Length+1);reason="ZIP EOCD terminal candidate count:";break;
                    case 8:b=Comment(clean,new byte[9]);Array.Resize(ref b,b.Length-1);reason="ZIP EOCD terminal candidate count:";break;
                    case 9:b=Comment(clean,new byte[]{0x50,0x4b,0x05,0x06});reason="ZIP EOCD later signature ambiguity";break;
                    case 10:var fake=new byte[22];fake[0]=0x50;fake[1]=0x4b;fake[2]=0x05;fake[3]=0x06;b=Comment(clean,fake);reason="ZIP EOCD terminal candidate count: 2";break;
                    case 11:b[end+4]=1;reason="ZIP multidisk";break;
                    case 12:b[end+10]^=1;reason="ZIP member count";break;
                    case 13:for(int j=16;j<20;j++)b[end+j]=255;reason="ZIP central bounds";break;
                    case 14:b[end+12]^=1;reason="ZIP central bounds";break;
                    case 15:for(int j=16;j<20;j++)b[end+j]=0;reason="ZIP central bounds";break;
                }
                File.WriteAllBytes(zip,b);
                if(reason==null){var e=InspectEndRecord(zip);Need(e.Offset==end&&e.CommentBytes==commentBytes&&e.Members==2,"EOCD positive structure");var result=InspectAndSelect(zip,output);Need(result.Selected==Target&&result.Sha256==expectedHash&&result.Bytes==expected.Length&&result.Members==2,"EOCD positive selected bytes");}
                else{bool rejected=false;try{InspectAndSelect(zip,output);}catch(InvalidDataException ex){rejected=ex.Message.StartsWith(reason,StringComparison.Ordinal);}Need(rejected&&!File.Exists(output),"EOCD negative control "+i);}
                passed++;
            }finally{if(File.Exists(output))File.Delete(output);if(File.Exists(zip))File.Delete(zip);}
        }
        return passed;
    }
    public static int SelfTest(string scratch){
        var expected=Encoding.ASCII.GetBytes("Synthetic fixture only: no software or MSI payload.");string expectedHash=Convert.ToHexString(SHA256.HashData(expected)).ToLowerInvariant();int passed=0;
        for(int i=0;i<10;i++){
            string zip=Path.Combine(scratch,"fixture-"+i+".zip"),output=Path.Combine(scratch,"fixture-"+i+".data");
            try{
                string[] names;
                switch(i){case 2:names=new[]{"Readme.txt"};break;case 3:names=new[]{Target,"Other/GoogleChromeStandaloneEnterprise64.msi"};break;case 4:names=new[]{Target,"../outside.txt"};break;case 5:names=new[]{Target};break;case 6:names=new[]{Target,"Docs/Readme.txt","docs/README2.txt"};break;case 7:names=new[]{Target,"Installers"};break;default:names=new[]{Target,"Documentation/Readme.txt"};break;}
                Fixture(zip,names,i==1,i==5);
                if(i==8){var bytes=File.ReadAllBytes(zip);int localName=bytes[26]|bytes[27]<<8,localExtra=bytes[28]|bytes[29]<<8;bytes[30+localName+localExtra]^=1;File.WriteAllBytes(zip,bytes);}
                if(i==9){using(var f=new FileStream(zip,FileMode.Append))f.WriteByte(0);}
                if(i<2){var result=InspectAndSelect(zip,output);Need(result.Selected==Target&&result.Sha256==expectedHash&&result.Bytes==expected.Length&&result.Members==2,"Native ZIP positive control");}
                else{bool rejected=false;try{InspectAndSelect(zip,output);}catch(InvalidDataException){rejected=true;}catch(EndOfStreamException){rejected=true;}Need(rejected,"Native ZIP negative control "+i);}
                passed++;
            }finally{if(File.Exists(output))File.Delete(output);if(File.Exists(zip))File.Delete(zip);}
        }
        return passed;
    }
}
