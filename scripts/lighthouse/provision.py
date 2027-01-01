"""I12A disposable-only privileged orchestrator; never run in local validation.
Called via stdin by the reviewed workflow, after signed-package verification.
No package scripts, package-manager mutations or policy changes.
"""
import hashlib, json, os, pwd, grp, re, shutil, stat, subprocess, sys, tarfile, tempfile, time, signal
from pathlib import Path

BASE = Path('/opt/google'); DEST = BASE/'chrome'; PREFIX = 'opt/google/chrome'
PKG_SHA = '41145cd1d7b45a1e6138cb5dd57af3ceadd500693c011638c9befc8be8cede84'
PKG_SIZE = 151773312
CRITICAL = {'chrome': ('7df67a50442c15712d49a3d39bb9425d9c634cd1cb3f507546de3177807e85c7',311631176,0o755), 'chrome-sandbox': ('7d623d855628ce7b83b23cd1e9274ae29ab8033fb02dfeaf5a55e60f101d88e1',32400,0o4755)}
EXCLUDE = {'cron', 'cron/google-chrome'}
LINKS = {'etc/cron.daily/google-chrome':'/opt/google/chrome/cron/google-chrome','usr/bin/google-chrome-stable':'/opt/google/chrome/google-chrome','usr/share/man/man1/google-chrome.1.gz':'google-chrome-stable.1.gz'}
ACCOUNT = 'rrlhsmoke'
CLEAN_ENV = {'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','LANG':'C','LC_ALL':'C'}
TOOLS = {'readelf':'/usr/bin/readelf','ldconfig':'/sbin/ldconfig','findmnt':'/usr/bin/findmnt','useradd':'/usr/sbin/useradd','runuser':'/usr/sbin/runuser','sudo':'/usr/bin/sudo','systemctl':'/usr/bin/systemctl','dpkg-deb':'/usr/bin/dpkg-deb','fc-list':'/usr/bin/fc-list','dpkg-query':'/usr/bin/dpkg-query'}

def need(x,msg):
    if not x: raise RuntimeError(msg)
def report(kind,data): print('RR_PROVISION '+json.dumps({'kind':kind,'data':data},sort_keys=True,ensure_ascii=True),flush=True)
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def run(cmd,timeout=30,ok=(0,)):
    p=subprocess.run(cmd,env=CLEAN_ENV,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
    need(p.returncode in ok,'command failed: '+Path(cmd[0]).name+' rc='+str(p.returncode))
    return p

def name_of(m):
    n=m.name
    if n in ('.','./'):return '.'
    if n.startswith('./'):n=n[2:]
    n=n.rstrip('/')
    need(n and not n.startswith('/') and all(x not in ('','.','..') for x in n.split('/')) and not any(ord(c)<32 or ord(c)==127 or c=='\\' for c in n),'unsafe member path')
    return n

def scan_tar(t, strict=True):
    """Pure archive validation, no filesystem extraction. Testable with fixtures."""
    seen=set(); chosen={}; links={}; regular=dirs=0
    for i,m in enumerate(t):
        need(i<12000,'member bound'); n=name_of(m); need(n not in seen,'duplicate member'); seen.add(n)
        need(m.uid==m.gid==0,'nonroot archive owner'); need(not getattr(m,'sparse',None),'sparse member')
        if m.isdir() or m.isfile():
            need(not m.mode&0o022,'writable archive member')
            need(not m.mode&0o7000 or n==PREFIX+'/chrome-sandbox' and m.isfile() and m.mode==0o4755,'unexpected special mode')
            if m.isfile():regular+=1
            else:dirs+=1
        elif m.issym():
            need(n in LINKS and m.linkname==LINKS[n],'unapproved symlink'); links[n]=m.linkname
        else:raise RuntimeError('unapproved archive member type')
        if n=='.':need(m.isdir(),'root must be directory');continue
        if not n.startswith(PREFIX+'/'):continue
        rel=n[len(PREFIX)+1:]
        need(m.isdir() or m.isfile(),'nonregular subtree member')
        if rel in EXCLUDE:continue
        need(not rel.startswith('cron/'),'unexpected cron file')
        info={'mode':m.mode,'size':m.size,'type':'dir' if m.isdir() else 'file'}
        if m.isfile():
            need(0<=m.size<=512*1024*1024,'member size bound')
            with t.extractfile(m) as f:info['sha256']=hashlib.file_digest(f,'sha256').hexdigest()
        chosen[rel]=info
    need(sum(v['size'] for v in chosen.values())<=1024*1024*1024,'subtree size bound')
    for rel,info in chosen.items():
        parent=Path(rel).parent.as_posix()
        need(parent=='.' or chosen.get(parent,{}).get('type')=='dir','missing or invalid parent')
    if strict:
        need(len(seen)==286 and regular==259 and dirs==24 and links==LINKS,'accepted full archive counts differ')
        need(EXCLUDE <= {n[len(PREFIX)+1:] for n in seen if n.startswith(PREFIX+'/')},'exclusions absent')
        need(sum(x['type']=='file' for x in chosen.values())==252 and sum(x['type']=='dir' for x in chosen.values())==6,'runtime manifest differs')
        for n,(h,s,m) in CRITICAL.items():need(chosen.get(n)=={'mode':m,'size':s,'type':'file','sha256':h},'critical hash/mode mismatch: '+n)
    return chosen

def safe_node(p, directory=None, owner=0, allow_symlink=False):
    s=p.lstat(); need(s.st_uid==owner and s.st_gid==0,'unexpected ownership: '+str(p))
    if stat.S_ISLNK(s.st_mode):need(allow_symlink,'symlink forbidden: '+str(p));return s
    need(not s.st_mode&0o022,'writable path: '+str(p))
    need(directory is None or (stat.S_ISDIR(s.st_mode) if directory else stat.S_ISREG(s.st_mode)),'unexpected path type: '+str(p))
    need(not any(a in ('system.posix_acl_access','system.posix_acl_default','security.capability') for a in os.listxattr(p,follow_symlinks=False)),'unexpected ACL or capabilities: '+str(p))
    return s

def protected_path(p, directory=None):
    need(p.is_absolute(),'absolute path required'); need(p.resolve(strict=True)==p,'noncanonical path: '+str(p))
    for parent in reversed(p.parents):safe_node(parent,True)
    return safe_node(p,directory)

def trusted_library(p):
    # Check every symlink and each parent before following; cap cycles.
    p=Path(p);need(p.is_absolute(),'absolute library required'); todo=list(p.parts[1:]);cur=Path('/');hops=0
    safe_node(cur,True)
    while todo:
        c=todo.pop(0); need(c not in ('','.','..'),'bad library component'); q=cur/c
        s=safe_node(q,True if todo and not q.is_symlink() else None,allow_symlink=True)
        if stat.S_ISLNK(s.st_mode):
            hops+=1;need(hops<=20,'library link loop'); target=os.readlink(q)
            absolute=Path(os.path.normpath(target if target.startswith('/') else str(cur/target)))
            todo=list(absolute.parts[1:])+todo;cur=Path('/')
        else:cur=q
    safe_node(cur,False);return cur

def verified_copy(src,dst,expected,size=None):
    fd=os.open(src,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd);need(stat.S_ISREG(s.st_mode) and (size is None or s.st_size==size),'source type/size mismatch')
        with os.fdopen(fd,'rb',closefd=False) as inp,dst.open('xb') as out:
            left=size if size is not None else 1024*1024
            while True:
                b=inp.read(min(1024*1024,left+1));
                if not b:break
                left-=len(b);need(left>=0,'copy exceeds bound');out.write(b)
        need(sha(dst)==expected and (size is None or dst.stat().st_size==size),'root copy mismatch');dst.chmod(0o600)
    finally:os.close(fd)

def extract_verified(tarpath,dest,manifest):
    # Private root-owned directory, explicit mkdir/write; no tar.extractall.
    for n,x in sorted(manifest.items(),key=lambda a:(a[0].count('/'),a[0])):
        if x['type']=='dir':(dest/n).mkdir(mode=x['mode']);(dest/n).chmod(x['mode'])
    with tarfile.open(tarpath,'r:') as t:
        for m in t:
            n=name_of(m)
            if not n.startswith(PREFIX+'/'):continue
            rel=n[len(PREFIX)+1:];x=manifest.get(rel)
            if not x or x['type']!='file':continue
            p=dest/rel
            with t.extractfile(m) as f,p.open('xb') as out:shutil.copyfileobj(f,out,1024*1024)
            need(p.stat().st_size==x['size'] and sha(p)==x['sha256'],'extracted file mismatch')
            p.chmod(x['mode'])
    verify_tree(dest,manifest)

def verify_tree(dest,manifest):
    need(not dest.is_symlink() and dest.is_dir(),'tree root invalid'); safe_node(dest,True)
    actual={p.relative_to(dest).as_posix() for p in dest.rglob('*')};need(actual==set(manifest),'tree member set mismatch')
    for n,x in manifest.items():
        p=dest/n;s=safe_node(p,x['type']=='dir');need(stat.S_IMODE(s.st_mode)==x['mode'],'mode mismatch '+n)
        if x['type']=='file':need(s.st_size==x['size'] and sha(p)==x['sha256'],'file integrity mismatch '+n)

def policy():
    enabled=Path('/sys/module/apparmor/parameters/enabled').read_text().strip();need(enabled=='Y','AppArmor not enabled')
    # Native distro profile only; no policy changes or reliance on vendor file.
    profile=Path('/etc/apparmor.d/chrome');protected_path(profile,False)
    s=profile.read_text();need(re.search(r'(?m)^\s*profile\s+chrome\s+/opt/google/chrome/chrome(?:\s|\{)',s),'native profile attachment unproven')
    loaded=Path('/sys/kernel/security/apparmor/profiles').read_text();matches=[x for x in loaded.splitlines() if x.startswith('chrome (')]
    need(len(matches)==1,'native profile not uniquely loaded')
    vals={}
    for n in ('apparmor_restrict_unprivileged_userns','apparmor_restrict_unprivileged_unconfined','unprivileged_userns_clone'):
        p=Path('/proc/sys/kernel')/n;vals[n]=p.read_text().strip() if p.exists() else None
    need(vals['apparmor_restrict_unprivileged_userns']=='1','expected Ubuntu userns restriction not active')
    return {'enabled':enabled,'profile_sha256':sha(profile),'loaded':matches[0],'loaded_profiles_sha256':hashlib.sha256('\n'.join(sorted(loaded.splitlines())).encode()).hexdigest(),'sysctl':vals}

def chrome_processes():
    found=[]
    for p in Path('/proc').iterdir():
        if not p.name.isdigit():continue
        try:
            c=(p/'comm').read_text().strip();e=os.readlink(p/'exe');args=(p/'cmdline').read_bytes()
            if re.match(r'^(chrome|chromium|google-chrome)',c) or '/opt/google/chrome/' in e or b'/opt/google/chrome/cron/google-chrome' in args:found.append(int(p.name))
        except (FileNotFoundError,ProcessLookupError,PermissionError):continue
    return found

def scheduler_refs():
    # Conservative bounded review of common scheduler paths. Reject unknown
    # Chrome references; only one exact vendor cron link may be isolated.
    known=Path('/etc/cron.daily/google-chrome');refs=[]; total=0
    roots=[Path(p) for p in ('/etc/crontab','/etc/anacrontab','/etc/cron.d','/etc/cron.daily','/etc/cron.hourly','/etc/cron.weekly','/etc/cron.monthly','/var/spool/cron/crontabs','/etc/systemd/system','/run/systemd/system','/usr/lib/systemd/system')]
    for root in roots:
        if not root.exists():continue
        # Only inspect known system scheduler directories. Never follow a directory link.
        for ancestor in reversed(root.parents):
            st=ancestor.lstat();need(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022,'untrusted scheduler ancestor')
        queue=[root]
        while queue:
            p=queue.pop();total+=1;need(total<20000,'scheduler inventory bound')
            st=p.lstat()
            if p==known:
                need(stat.S_ISLNK(st.st_mode) and st.st_uid==st.st_gid==0 and os.readlink(p)==LINKS['etc/cron.daily/google-chrome'],'unexpected cron link');refs.append(str(p));continue
            if stat.S_ISLNK(st.st_mode):
                target=os.readlink(p);resolved=os.path.normpath(target if target.startswith('/') else str(p.parent/target))
                if resolved.startswith('/lib/systemd/system/'):
                    # Ubuntu usrmerge alias must itself be the expected root-owned link.
                    alias=Path('/lib');st_alias=safe_node(alias,allow_symlink=True);need(stat.S_ISLNK(st_alias.st_mode) and os.readlink(alias) in ('usr/lib','/usr/lib'),'unreviewed /lib alias');resolved='/usr'+resolved
                need(st.st_uid==0 and not re.search('chrome|chromium',str(p)+' '+target,re.I),'unexpected scheduler link')
                need(resolved=='/dev/null' or any(resolved==str(r) or resolved.startswith(str(r)+'/') for r in roots),'scheduler link outside reviewed roots');continue
            if stat.S_ISDIR(st.st_mode):
                trusted=st.st_uid==0 and not st.st_mode&0o022
                if p==Path('/var/spool/cron/crontabs'):
                    trusted=st.st_uid==0 and st.st_gid==grp.getgrnam('crontab').gr_gid and stat.S_IMODE(st.st_mode)==0o1730
                need(trusted,'untrusted scheduler directory: '+str(p));queue.extend(p.iterdir());continue
            need(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022,'untrusted scheduler file: '+str(p))
            fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
            with os.fdopen(fd,'rb') as f:
                q=os.fstat(f.fileno());need(stat.S_ISREG(q.st_mode) and q.st_uid==0 and not q.st_mode&0o022 and q.st_size<=1024*1024,'scheduler file bound/identity')
                data=f.read(1024*1024+1);need(len(data)<=1024*1024,'scheduler file cap')
                if re.search(rb'google-chrome|/opt/google/chrome|chromium',data,re.I):raise RuntimeError('unexpected Chrome scheduler reference: '+str(p))
    timers=run([TOOLS['systemctl'],'list-timers','--all','--no-pager','--no-legend']).stdout
    need(not re.search(rb'chrome|chromium',timers,re.I),'Chrome timer exists');return refs

def installed_owner(path):
    # Dpkg metadata is corroborating evidence for the trusted runner OS, not
    # independent package signature verification. Handle only known usrmerge aliases.
    name=str(path);aliases=[name]
    if name.startswith('/usr/lib/'):aliases.append(name[4:])
    if name.startswith('/lib/'):aliases.append('/usr'+name)
    owners=set()
    for alias in aliases:
        q=run([TOOLS['dpkg-query'],'-S',alias],ok=(0,1))
        if q.returncode:continue
        for line in q.stdout.decode().splitlines():
            left,sep,right=line.partition(': ')
            if not sep or right!=alias:continue
            for n in left.split(', '):
                if re.fullmatch(r'[a-z0-9][a-z0-9+.-]*(?::(?:amd64|all))?',n):owners.add(n)
    need(owners,'system ELF lacks installed-package ownership: '+name)
    for n in sorted(owners):
        q=run([TOOLS['dpkg-query'],'-W','-f=${Status}\t${Architecture}\t${Version}',n],ok=(0,1))
        if q.returncode:continue
        fields=q.stdout.decode().split('\t');
        if len(fields)==3 and fields[0]=='install ok installed' and fields[1] in ('amd64','all') and fields[2]:return n+'='+fields[2]
    raise RuntimeError('system ELF package is not installed: '+name)

def dependency_proof(tree):
    cache={}
    for line in run([TOOLS['ldconfig'],'-p']).stdout.decode().splitlines():
        m=re.match(r'\s*(\S+)\s+\(([^)]+)\)\s+=>\s+(\S+)',line)
        if m and 'x86-64' in m[2]:cache.setdefault(m[1],[]).append(Path(m[3]))
    seen=set();q=[tree/'chrome',tree/'chrome-sandbox'];edges=0;packages=set()
    while q:
        p=trusted_library(q.pop());
        if p in seen:continue
        seen.add(p);need(len(seen)<=512,'dependency closure bound')
        if not p.is_relative_to(tree):packages.add(installed_owner(p))
        h=run([TOOLS['readelf'],'-hW',str(p)]).stdout.decode();need('ELF64' in h and 'Advanced Micro Devices X86-64' in h,'unexpected ELF ABI')
        ph=run([TOOLS['readelf'],'-lW',str(p)]).stdout.decode()
        for interp in re.findall(r'Requesting program interpreter: ([^\]]+)',ph):q.append(trusted_library(Path(interp)))
        dyn=run([TOOLS['readelf'],'-dW',str(p)]).stdout.decode();paths=[]
        need('(RPATH)' not in dyn,'legacy transitive RPATH requires separate review')
        for value in re.findall(r'\(RUNPATH\).*?\[([^\]]*)\]',dyn):
            for part in value.split(':'):
                v=part.replace('${ORIGIN}',str(p.parent)).replace('$ORIGIN',str(p.parent));need(v.startswith('/') and '$' not in v,'unsupported dynamic search path');paths.append(Path(os.path.normpath(v)))
        for lib in re.findall(r'\(NEEDED\).*?\[([^\]]+)\]',dyn):
            need('/' not in lib and lib not in ('','.','..'),'unsupported DT_NEEDED')
            candidates=[x/lib for x in paths]+cache.get(lib,[])+[Path(x)/lib for x in ('/lib/x86_64-linux-gnu','/usr/lib/x86_64-linux-gnu','/lib64','/usr/lib64')]
            chosen=next((x for x in candidates if x.is_file()),None);need(chosen is not None,'missing dependency '+lib);q.append(trusted_library(chosen));edges+=1
    need(run([TOOLS['fc-list']]).stdout.strip(),'no fonts discovered');return {'static_elf_files':len(seen),'needed_edges':edges,'installed_system_packages':sorted(packages),'dynamic_plugin_coverage':'runtime smoke required','system_package_signatures_independently_verified':False}

def uid_pids(uid):
    out=[]
    for p in Path('/proc').iterdir():
        if p.name.isdigit():
            try:
                s=(p/'status').read_text();m=re.search(r'^Uid:\s+([0-9]+)\s+([0-9]+)',s,re.M)
                if m and uid in (int(m[1]),int(m[2])):out.append(int(p.name))
            except (OSError,ProcessLookupError):pass
    return out

def main():
    os.umask(0o022)
    need(os.geteuid()==0 and len(sys.argv)==4 and sys.argv[0]=='-' and os.environ.get('RR_LH_ROOT_SCOPE')=='I12A-DISPOSABLE','privileged execution only in reviewed job');need(os.uname().machine=='x86_64','architecture mismatch')
    need('VERSION_ID="24.04"' in Path('/etc/os-release').read_text(),'runner OS mismatch')
    for tool in TOOLS.values():trusted_library(Path(tool))
    protected_path(BASE,True);need(not chrome_processes(),'existing Chrome process')
    protected_path(Path('/etc/ld.so.cache'),False)
    preload=Path('/etc/ld.so.preload');need(not preload.exists() or (protected_path(preload,False) and not preload.read_text().strip()),'system preload not reviewed')
    mounts=run([TOOLS['findmnt'],'-rn','-o','TARGET']).stdout.decode().splitlines();need(not any(x==str(DEST) or x.startswith(str(DEST)+'/') for x in mounts),'old Chrome contains mount points')
    pkg=run([TOOLS['dpkg-query'],'-W','-f=${Package} ${Version} ${Architecture} ${Status}', 'google-chrome-stable'],ok=(0,1));report('runner',{'os':os.uname().sysname,'kernel':os.uname().release,'architecture':os.uname().machine,'old_package_metadata':pkg.stdout.decode(errors='replace')[:400],'old_metadata_is_not_authentication':True})
    if DEST.exists() or DEST.is_symlink():
        s=DEST.lstat();need(stat.S_ISDIR(s.st_mode) and s.st_uid==s.st_gid==0 and not DEST.is_mount(),'old tree cannot be safely isolated')
    # Existing enterprise policy/enrollment is not part of this smoke scope.
    enterprise=Path('/etc/opt/chrome/policies')
    if enterprise.exists() or enterprise.is_symlink():
        protected_path(enterprise,True)
        for q in enterprise.rglob('*'):safe_node(q,True) # only protected empty policy directories allowed
    defaults=Path('/etc/default/google-chrome');need(not defaults.exists() or (protected_path(defaults,False) and 'install_device_trust_key_management_command=true' not in defaults.read_text()),'device trust configured')
    oldpolicy=policy();refs=scheduler_refs();report('inventory',{'policy':oldpolicy,'known_cron':refs,'old_tree_present':DEST.exists()})
    opts=run([TOOLS['findmnt'],'-n','-o','OPTIONS','-T',str(BASE)]).stdout.decode().strip().split(',');need(not set(opts)&{'nosuid','noexec','ro'},'mount incompatible with vendor sandbox')
    try:pwd.getpwnam(ACCOUNT);raise RuntimeError('runtime user already exists')
    except KeyError:pass
    try:grp.getgrnam(ACCOUNT);raise RuntimeError('runtime group already exists')
    except KeyError:pass
    root=Path(tempfile.mkdtemp(prefix='.rr-lh-',dir=BASE));root.chmod(0o700);protected_path(root,True)
    deb=root/'package.deb';verified_copy(sys.argv[1],deb,PKG_SHA,PKG_SIZE)
    smoke=root/'smoke.py';verified_copy(sys.argv[2],smoke,sys.argv[3]);
    # Bounded decompression under non-execution: root parses only rehashed official package.
    data=root/'data.tar'
    import resource
    def limit():resource.setrlimit(resource.RLIMIT_FSIZE,(2*1024**3,2*1024**3))
    with data.open('xb') as out:
        p=subprocess.run([TOOLS['dpkg-deb'],'--fsys-tarfile',str(deb)],stdout=out,stderr=subprocess.PIPE,env=CLEAN_ENV,timeout=240,preexec_fn=limit)
    need(p.returncode==0 and 0<data.stat().st_size<=2*1024**3,'data archive failure')
    with tarfile.open(data,'r:') as t:manifest=scan_tar(t)
    stage=root/'stage';stage.mkdir(mode=0o755);extract_verified(data,stage,manifest)
    # Approved exact symlink isolation only, never remove other scheduler files.
    if refs:
        need(refs==['/etc/cron.daily/google-chrome'],'unexpected cron inventory')
        cp=Path(refs[0]);protected_path(cp.parent,True);safe_node(cp,allow_symlink=True);need(os.readlink(cp)==LINKS['etc/cron.daily/google-chrome'],'cron changed')
        cq=Path(tempfile.mkdtemp(prefix='.rr-lh-cron-',dir='/etc'));cq.chmod(0o700);os.rename(cp,cq/'google-chrome')
    need(not scheduler_refs() and not chrome_processes(),'scheduler/process conflict after isolation')
    if DEST.exists():os.rename(DEST,root/'old-chrome')
    need(not DEST.exists() and not DEST.is_symlink(),'destination occupied');os.rename(stage,DEST);protected_path(DEST,True);verify_tree(DEST,manifest)
    report('root-integrity',{'files':len(manifest),'critical':{n:sha(DEST/n) for n in CRITICAL},'cron_excluded':True})
    deps=dependency_proof(DEST);need(policy()==oldpolicy,'security policy changed');report('dependencies',deps)
    run([TOOLS['useradd'],'--system','--user-group','--no-create-home','--shell','/usr/sbin/nologin',ACCOUNT]);u=pwd.getpwnam(ACCOUNT);need(u.pw_uid!=0 and u.pw_gid!=0 and os.getgrouplist(ACCOUNT,u.pw_gid)==[u.pw_gid],'runtime group boundary')
    sudo=run([TOOLS['sudo'],'-n','-l','-U',ACCOUNT],ok=(1,));need(b'not allowed to run sudo' in sudo.stdout+sudo.stderr,'sudo denial not proven')
    # root-only quarantine remains inaccessible; smoke source copied into separate root-owned directory.
    work=Path(tempfile.mkdtemp(prefix='rr-lh-smoke-',dir=BASE));work.chmod(0o755);protected_path(work,True)
    try:
        sp=work/'smoke.py';verified_copy(smoke,sp,sys.argv[3]);sp.chmod(0o644)
        home=work/'home';home.mkdir(mode=0o700);os.chown(home,u.pw_uid,u.pw_gid)
        cmd=[TOOLS['runuser'],'-u',ACCOUNT,'--','/usr/bin/env','-i','PATH=/usr/bin:/bin','LANG=C','LC_ALL=C','HOME='+str(home),'/usr/bin/python3','-I','-B',str(sp),str(home),str(u.pw_uid)]
        p=subprocess.run(cmd,env=CLEAN_ENV,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=100)
        if p.returncode:report('smoke-failure',{'exit':p.returncode,'detail':p.stderr.decode(errors='replace')[-1600:]})
        need(p.returncode==0,'smoke failed');proof=json.loads(p.stdout.decode());need(proof.get('sandbox') is True and proof.get('version')=='159.0.8154.112' and proof.get('uid')==u.pw_uid,'smoke proof incomplete');report('smoke',proof)
    finally:
        for pid in uid_pids(u.pw_uid):
            try:os.kill(pid,signal.SIGKILL)
            except ProcessLookupError:pass
        for _ in range(20):
            if not uid_pids(u.pw_uid):break
            time.sleep(.2)
        need(not uid_pids(u.pw_uid),'runtime processes remain');need(shutil.rmtree.avoids_symlink_attacks,'fd-safe cleanup unavailable');shutil.rmtree(work);verify_tree(DEST,manifest);need(policy()==oldpolicy,'security policy changed');need(not scheduler_refs() and not chrome_processes(),'background process or scheduler remains');report('cleanup',{'runtime_processes':0,'policy_unchanged':True,'tree_unchanged':True,'disposable_vm_only':True})
    report('disposition',{'provisioning_smoke_pass':True,'security_clearance':False,'lighthouse_executed':False,'owner_acceptance_required':True})

if __name__=='__main__':
    try:main()
    except Exception as e:
        report('PROVISIONING HOLD',{'reason':str(e),'security_clearance':False});sys.exit(1)
