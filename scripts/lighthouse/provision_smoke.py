"""Disposable nonroot Chrome smoke only. No Lighthouse, external navigation or install.
Local validation imports pure helpers; never invokes main or launches Chrome.
"""
import base64, hashlib, http.client, http.server, json, os, re, secrets, signal, socket, stat, struct, subprocess, sys, threading, time
from pathlib import Path

DEST=Path('/opt/google/chrome'); VERSION='159.0.8154.112'
HASHES={'chrome':'7df67a50442c15712d49a3d39bb9425d9c634cd1cb3f507546de3177807e85c7','chrome-sandbox':'7d623d855628ce7b83b23cd1e9274ae29ab8033fb02dfeaf5a55e60f101d88e1'}
BAD=re.compile(r'^--(?:no-sandbox|disable-(?:setuid-sandbox|namespace-sandbox|seccomp-filter-sandbox|gpu-sandbox|sandbox|web-security|site-isolation-trials)|single-process|no-zygote|ignore-certificate-errors|allow-insecure-localhost)(?:=|$)',re.I)
CAP=1024*1024

def need(x,m):
    if not x:raise RuntimeError(m)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def sandbox_ok(text):
    return bool(re.search(r'\bYou are adequately sandboxed\b',text,re.I) and not re.search(r'(?:not|inadequately) sandboxed',text,re.I) and re.search(r'(?:Namespace Sandbox|SUID Sandbox)\s+Yes\b',text,re.I) and re.search(r'Seccomp-BPF sandbox\s+Yes\b',text,re.I))
def command_ok(args):
    return (isinstance(args,list) and bool(args) and all(isinstance(a,str) for a in args) and not any(BAD.search(a) for a in args)
            and args[0]==str(DEST/'chrome') and '--remote-debugging-address=127.0.0.1' in args and '--remote-debugging-port=0' in args
            and '--enable-automation' in args and '--proxy-server=http://127.0.0.1:9' in args and '--proxy-bypass-list=127.0.0.1' in args)
def version_ok(v):return v in ('Chrome/'+VERSION,'HeadlessChrome/'+VERSION)
def endpoint(url,port):
    m=re.fullmatch(r'ws://127\.0\.0\.1:([0-9]{1,5})(/devtools/browser/[A-Za-z0-9-]+)',url or '')
    need(m and int(m[1])==port and 0<port<65536,'unexpected CDP URL');return m[2]

def proc_status(pid):
    return dict(line.split(':',1) for line in (Path('/proc')/str(pid)/'status').read_text().splitlines() if ':' in line)
def process_args(pid):
    return (Path('/proc')/str(pid)/'cmdline').read_bytes().rstrip(b'\0').decode().split('\0')
def assert_uid(pid,uid):
    s=proc_status(pid);need(all(int(x)==uid for x in s['Uid'].split()),'unexpected process UID');need(all(int(x)==os.getgid() for x in s['Gid'].split()),'unexpected process GID');need(int(s['CapEff'].strip(),16)==0,'effective capabilities present');return s

def recv_exact(sock,n):
    need(0<=n<=CAP,'websocket bound');b=bytearray()
    while len(b)<n:
        p=sock.recv(n-len(b));need(p,'CDP connection closed');b.extend(p)
    return bytes(b)

class CDP:
    """Bounded RFC6455 subset; no compression or remote destinations."""
    def __init__(self,port,path):
        need(path.startswith('/devtools/browser/'),'bad websocket path');self.s=socket.create_connection(('127.0.0.1',port),timeout=5);self.s.settimeout(5);self.seq=0
        key=base64.b64encode(secrets.token_bytes(16)).decode();req=f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'
        self.s.sendall(req.encode());raw=bytearray()
        while not raw.endswith(b'\r\n\r\n'):
            need(len(raw)<16384,'handshake bound');raw+=recv_exact(self.s,1)
        lines=raw.decode('ascii').split('\r\n');need(lines[0].startswith('HTTP/1.1 101 '),'websocket upgrade failed')
        headers={k.lower():v.strip() for k,v in (x.split(':',1) for x in lines[1:] if ':' in x)}
        want=base64.b64encode(hashlib.sha1((key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
        need(headers.get('sec-websocket-accept')==want and headers.get('upgrade','').lower()=='websocket' and not headers.get('sec-websocket-extensions'),'bad upgrade confirmation')
    def send(self,opcode,body):
        n=len(body);need(n<=CAP,'frame bound');hdr=bytes([0x80|opcode]);hdr+=bytes([0x80|n]) if n<126 else bytes([0x80|126])+struct.pack('!H',n) if n<=65535 else bytes([0x80|127])+struct.pack('!Q',n)
        mask=secrets.token_bytes(4);self.s.sendall(hdr+mask+bytes(c^mask[i%4] for i,c in enumerate(body)))
    def receive(self):
        parts=[];total=0
        for _ in range(256):
            a,b=recv_exact(self.s,2);need(not a&0x70 and not b&0x80,'invalid server frame');fin=bool(a&0x80);op=a&15;n=b&127
            if n==126:n=struct.unpack('!H',recv_exact(self.s,2))[0]
            if n==127:n=struct.unpack('!Q',recv_exact(self.s,8))[0]
            need(n<=CAP,'server frame oversized');body=recv_exact(self.s,n)
            if op==9:need(fin and n<=125,'bad ping');self.send(10,body);continue
            if op==10:continue
            need(op==1 if not parts else op==0,'unexpected frame opcode');total+=n;need(total<=CAP,'message bound');parts.append(body)
            if fin:return json.loads(b''.join(parts))
        raise RuntimeError('frame count bound')
    def call(self,method,params=None,session=None):
        self.seq+=1;i=self.seq;msg={'id':i,'method':method,'params':params or {}}
        if session:msg['sessionId']=session
        self.send(1,json.dumps(msg,separators=(',',':')).encode());deadline=time.monotonic()+12
        for _ in range(1000):
            need(time.monotonic()<deadline,'CDP response deadline');r=self.receive()
            if r.get('id')==i:
                need('error' not in r and isinstance(r.get('result'),dict),'CDP command error: '+method);return r['result']
        raise RuntimeError('CDP response bound')
    def close(self):self.s.close()

def http_json(port,path):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=3)
    try:
        c.request('GET',path,headers={'Host':f'127.0.0.1:{port}'});r=c.getresponse();need(r.status==200,'CDP HTTP failure');b=r.read(CAP+1);need(len(b)<=CAP,'HTTP evidence bound');return json.loads(b)
    finally:c.close()

def loopback_listener(port,pid):
    # Independent socket inode ownership check for the actual Chrome listener.
    owned=set()
    for p in (Path('/proc')/str(pid)/'fd').iterdir():
        try:
            m=re.fullmatch(r'socket:\[([0-9]+)\]',os.readlink(p));
            if m:owned.add(m[1])
        except FileNotFoundError:pass
    entries=[]
    for f in ('/proc/net/tcp','/proc/net/tcp6'):
        for line in Path(f).read_text().splitlines()[1:]:
            x=line.split();a,p=x[1].split(':');
            if int(p,16)==port and x[3]=='0A':entries.append((a,x[9]))
    need(entries and all(a in ('0100007F','00000000000000000000000001000000') and i in owned for a,i in entries),'debug listener not loopback-owned')
    return len(entries)

def renderers(uid):
    result=[]
    for p in Path('/proc').iterdir():
        if not p.name.isdigit():continue
        try:
            s=proc_status(int(p.name));
            if int(s['Uid'].split()[0])!=uid:continue
            args=process_args(int(p.name))
            need(not any('chrome-management-service' in a or '/cron/google-chrome' in a for a in args),'unexpected management or update process')
            if '--type=renderer' not in args:continue
            need(s['Seccomp'].strip()=='2','renderer seccomp not filtering');need(all(int(x)==uid for x in s['Uid'].split()) and all(int(x)==os.getgid() for x in s['Gid'].split()),'renderer UID/GID mismatch');need(int(s['CapEff'].strip(),16)==0,'renderer capabilities');result.append(int(p.name))
        except (FileNotFoundError,ProcessLookupError,PermissionError):continue
    need(result,'no renderer evidence');return len(result)

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path!='/proof':self.send_error(404);return
        data=b'<!doctype html><html><head><title>RR I12 smoke</title></head><body>RR-LH-I12-LOCAL-ONLY</body></html>'
        self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def log_message(self,*args):pass

def evaluate(c,session,expr):
    r=c.call('Runtime.evaluate',{'expression':expr,'returnByValue':True},session);need(not r.get('exceptionDetails'),'evaluation failed');return r.get('result',{}).get('value')
def page_text(c,session,url,expected):
    nav=c.call('Page.navigate',{'url':url},session);need(not nav.get('errorText'),'navigation failed')
    until=time.monotonic()+15
    while time.monotonic()<until:
        try:
            v=evaluate(c,session,'({url:location.href,text:document.body?.innerText||""})')
            if isinstance(v,dict) and v.get('url')==url and expected(v.get('text','')):return v['text']
        except RuntimeError:pass
        time.sleep(.25)
    raise RuntimeError('expected document not verified: '+url)

def main():
    need(len(sys.argv)==3,'invalid arguments');home=Path(sys.argv[1]);uid=int(sys.argv[2]);need(os.getuid()==os.geteuid()==uid!=0,'wrong runtime identity');need(os.getgroups()==[os.getgid()] and os.getgid()!=0,'unexpected group membership');assert_uid(os.getpid(),uid)
    need(set(os.environ)<= {'PATH','LANG','LC_ALL','HOME','LC_CTYPE'},'unexpected environment inherited')
    need(os.environ.get('HOME')==str(home),'wrong HOME');need(home.is_dir() and home.stat().st_uid==uid,'runtime home invalid')
    for p in [DEST,*DEST.parents,*DEST.rglob('*')]:need(not os.access(p,os.W_OK),'runtime can write protected path: '+str(p))
    for n,h in HASHES.items():need(digest(DEST/n)==h,'critical fingerprint mismatch')
    for p in (DEST/'chrome',DEST/'chrome-sandbox'):need(not p.is_symlink() and p.stat().st_uid==0,'runtime path mismatch')
    font=subprocess.run(['/usr/bin/fc-list'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,env=dict(os.environ));need(font.returncode==0 and font.stdout.strip(),'no runtime fonts')
    profile=home/'profile';profile.mkdir(mode=0o700);server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    args=[str(DEST/'chrome'),'--headless=new','--user-data-dir='+str(profile),'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--enable-automation','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1','about:blank'];need(command_ok(args),'unsafe command')
    proc=None;cdp=None
    try:
        # Browser stdout/stderr intentionally discarded; no uncontrolled logs or credential leakage.
        proc=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,env=dict(os.environ));deadline=time.monotonic()+20;f=profile/'DevToolsActivePort'
        while not f.is_file() and time.monotonic()<deadline:need(proc.poll() is None,'browser exited');time.sleep(.2)
        need(f.is_file() and f.stat().st_size<512,'debug port unavailable');port=int(f.read_text().splitlines()[0]);need(0<port<65536,'debug port invalid')
        need(Path(os.readlink(Path('/proc')/str(proc.pid)/'exe'))==DEST/'chrome','actual executable path differs');assert_uid(proc.pid,uid);need(command_ok(process_args(proc.pid)) and process_args(proc.pid)==args,'unsafe process argv');listeners=loopback_listener(port,proc.pid)
        label=(Path('/proc')/str(proc.pid)/'attr/current').read_text().strip();need(label.startswith('chrome ('),'native AppArmor attachment unproven')
        v=http_json(port,'/json/version');need(version_ok(v.get('Browser')),'actual version differs');cdp=CDP(port,endpoint(v.get('webSocketDebuggerUrl'),port));cmd=cdp.call('Browser.getBrowserCommandLine').get('arguments');need(command_ok(cmd) and set(args)<=set(cmd),'unsafe CDP argv')
        tid=cdp.call('Target.createTarget',{'url':'about:blank'})['targetId'];session=cdp.call('Target.attachToTarget',{'targetId':tid,'flatten':True})['sessionId']
        # Internal sandbox page before and after the sole synthetic loopback document.
        page_text(cdp,session,'chrome://sandbox/',sandbox_ok)
        url=f'http://127.0.0.1:{server.server_port}/proof';page_text(cdp,session,url,lambda t:'RR-LH-I12-LOCAL-ONLY' in t)
        count=renderers(uid);page_text(cdp,session,'chrome://sandbox/',sandbox_ok);loopback_listener(port,proc.pid);need(command_ok(cdp.call('Browser.getBrowserCommandLine').get('arguments')),'post smoke command differs')
        print(json.dumps({'sandbox':True,'version':VERSION,'uid':uid,'renderer_seccomp_count':count,'cdp_listeners':listeners,'native_apparmor_label':label,'loopback_document_verified':True,'network_isolation_claim':False},sort_keys=True),flush=True)
    finally:
        if cdp:cdp.close()
        if proc and proc.poll() is None:
            try:os.killpg(proc.pid,signal.SIGTERM);proc.wait(timeout=5)
            except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=5)
            except ProcessLookupError:pass
        server.shutdown();server.server_close()
if __name__=='__main__':main()
