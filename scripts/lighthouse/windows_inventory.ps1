# RR-LH-001-I12E read-only inventory. No browser launch or account/policy/ACL mutation.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$script:holds = [Collections.Generic.List[string]]::new()
$script:chainCache = @{}
$script:evidenceBytes = [long]0
function Emit([string]$Kind, $Data) {
    $line='RR_WIN_INVENTORY ' + (@{kind=$Kind;data=$Data} | ConvertTo-Json -Depth 12 -Compress)
    $script:evidenceBytes += [Text.Encoding]::UTF8.GetByteCount($line)
    if ($script:evidenceBytes -gt 8MB -and $Kind -ne 'inventory-hold') { throw 'Evidence byte cap' }
    Write-Output $line
}
function Hold([string]$Code) { if (-not $script:holds.Contains($Code)) { $script:holds.Add($Code) } }
function Need([bool]$Condition,[string]$Reason) { if (-not $Condition) { throw $Reason } }
function VersionFloor([string]$Version) {
    if ($Version -notmatch '^\d+\.\d+\.\d+\.\d+$') { return $false }
    # Reviewed Windows branch, .112 and .113 published; never auto-adopt newer bytes.
    return ($Version -in @('159.0.8154.112','159.0.8154.113'))
}
function CertChain($Certificate,[string]$Purpose) {
    if ($null -eq $Certificate) { return @{pass=$false;status=@('missing-certificate')} }
    $key = "$Purpose/$($Certificate.Thumbprint)"
    if ($script:chainCache.ContainsKey($key)) { return $script:chainCache[$key] }
    $chain = [Security.Cryptography.X509Certificates.X509Chain]::new()
    try {
        $policy=$chain.ChainPolicy
        $policy.RevocationMode=[Security.Cryptography.X509Certificates.X509RevocationMode]::Online
        $policy.RevocationFlag=[Security.Cryptography.X509Certificates.X509RevocationFlag]::ExcludeRoot
        $policy.VerificationFlags=[Security.Cryptography.X509Certificates.X509VerificationFlags]::NoFlag
        $policy.UrlRetrievalTimeout=[TimeSpan]::FromSeconds(8)
        $policy.DisableCertificateDownloads=$true
        [void]$policy.ApplicationPolicy.Add([Security.Cryptography.Oid]::new($Purpose))
        $ok=$chain.Build($Certificate)
        $result=@{pass=$ok;status=@($chain.ChainStatus | ForEach-Object {$_.Status.ToString()});elements=@($chain.ChainElements | ForEach-Object {@{subject=$_.Certificate.Subject;issuer=$_.Certificate.Issuer;thumbprint=$_.Certificate.Thumbprint}});onlineRevocation=$true;verificationTime='current';purpose=$Purpose}
        $script:chainCache[$key]=$result
        return $result
    } finally { $chain.Dispose() }
}
function Signature([string]$Path) {
    $s=Get-AuthenticodeSignature -LiteralPath $Path
    $signer=$s.SignerCertificate; $stamp=$s.TimeStamperCertificate
    $name=if($signer){$signer.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)}else{''}
    $chain=CertChain $signer '1.3.6.1.5.5.7.3.3'
    $timestamp=CertChain $stamp '1.3.6.1.5.5.7.3.8'
    # Strict current-time chain screen; timestamped historical certificate cases stay held for review.
    $ok=($s.Status -eq 'Valid' -and $name -ceq 'Google LLC' -and $chain.pass -and $timestamp.pass -and $s.SignatureType.ToString() -eq 'Authenticode')
    if (-not $ok) { Hold 'WINDOWS_CODE_SIGNATURE_REVIEW' }
    return @{pass=$ok;status=$s.Status.ToString();type=$s.SignatureType.ToString();publisher=$name;signerThumbprint=if($signer){$signer.Thumbprint}else{$null};timestampThumbprint=if($stamp){$stamp.Thumbprint}else{$null};chain=$chain;timestampChain=$timestamp;timestampInstantVerifiedSeparately=$false}
}
# Conservative broad-principal screen, not an effective-rights decision for a future user.
# Only SYSTEM, Administrators, TrustedInstaller, and Creator Owner as inherit-only may be assumed trusted.
$TrustedSids=@('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
$MutationMask=[uint32]0x500D0156 # generic write/all, WRITE_OWNER, WRITE_DAC, DELETE, DELETE_CHILD, write/append/attributes/EA
function AclEvidence([string]$Path) {
    $acl=Get-Acl -LiteralPath $Path
    if (-not $acl.AreAccessRulesCanonical) { Hold 'WINDOWS_NONCANONICAL_DACL' }
    $raw=[Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(),0)
    $owner=$raw.Owner.Value
    if ($owner -notin $TrustedSids) { Hold 'WINDOWS_UNREVIEWED_OWNER' }
    if ($null -eq $raw.DiscretionaryAcl) { Hold 'WINDOWS_NULL_DACL'; throw 'Null DACL' }
    Need ($raw.DiscretionaryAcl.Count -le 128) 'DACL ACE count bound'
    $risky=@();$unknown=0
    foreach($ace in $raw.DiscretionaryAcl) {
        if ($ace -isnot [Security.AccessControl.CommonAce] -or $ace.IsCallback) { $unknown++;continue }
        $sid=$ace.SecurityIdentifier.Value
        $mask=[BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$ace.AccessMask),0)
        $inheritOnly=($ace.AceFlags -band [Security.AccessControl.AceFlags]::InheritOnly) -ne 0
        if ($ace.AceQualifier -eq [Security.AccessControl.AceQualifier]::AccessAllowed -and ($mask -band $MutationMask) -ne 0 -and $sid -notin $TrustedSids -and -not ($sid -eq 'S-1-3-0' -and $inheritOnly)) {
            $risky+=@{sid=$sid;mask=('0x{0:x8}' -f $mask);flags=$ace.AceFlags.ToString()}
        }
    }
    if ($risky.Count -gt 0) { Hold 'WINDOWS_UNREVIEWED_MUTATION_ACE' }
    if ($unknown -gt 0) { Hold 'WINDOWS_UNREVIEWED_ACE_TYPE' }
    $granted=[RRInventoryNative]::CurrentTokenDacl($acl.GetSecurityDescriptorBinaryForm())
    return @{ownerSid=$owner;daclProtected=$acl.AreAccessRulesProtected;daclCanonical=$acl.AreAccessRulesCanonical;daclSddl=$acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access);unreviewedAllowMutation=$risky;unknownAceCount=$unknown;currentTokenDaclMask=('0x{0:x8}' -f $granted);currentTokenMutationAllowed=(($granted -band $MutationMask) -ne 0);prospectiveRuntimeEffectiveRights='not-tested';mandatoryIntegrityLabel='not-collected'}
}
function PeMachine([string]$Path) {
    $fs=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    $reader=[IO.BinaryReader]::new($fs)
    try {
        if($fs.Length -lt 64 -or $reader.ReadUInt16() -ne 0x5a4d){return $null}
        $fs.Position=60;$offset=$reader.ReadInt32()
        Need ($offset -ge 64 -and [long]$offset+6 -le $fs.Length) 'Invalid PE offset'
        $fs.Position=$offset;Need ($reader.ReadUInt32() -eq 0x4550) 'Invalid PE signature'
        return ('0x{0:x4}' -f $reader.ReadUInt16())
    } finally {$reader.Dispose();$fs.Dispose()}
}
function Attributes([string]$Path) {
    $a=[IO.File]::GetAttributes($Path)
    Need (($a -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'Reparse point in protected path'
    return $a
}
function Ancestors([string]$Path) {
    $p=[IO.Path]::GetFullPath($Path)
    Need ($p -ceq $Path -and $p -match '^[A-Za-z]:\\') 'Noncanonical local path'
    $paths=[Collections.Generic.List[string]]::new()
    while($p){$paths.Add($p);$next=[IO.Path]::GetDirectoryName($p);if($next -eq $p){break};$p=$next}
    $paths.Reverse()
    foreach($q in $paths){[void](Attributes $q);Emit 'ancestor' @{path=$q;acl=(AclEvidence $q)}}
}
try {
    Need ($IsWindows -and $env:RUNNER_OS -eq 'Windows' -and $env:RR_LH_STAGE -eq 'windows-inventory' -and $env:RR_LH_SECURITY_CLEARANCE -eq 'no') 'Unexpected scope'
    Need ($env:GITHUB_REPOSITORY -eq 'MrLluminati/ruleandratio' -and $env:GITHUB_EVENT_NAME -eq 'pull_request' -and $env:GITHUB_RUN_ATTEMPT -eq '1' -and $env:GITHUB_BASE_REF -eq 'rr-lh-001-i06' -and $env:GITHUB_HEAD_REF -eq 'rr-lh-001-proof-disposable') 'Unexpected CI identity'
    $os=Get-CimInstance -ClassName Win32_OperatingSystem
    Need ($os.Caption -like '*Windows Server 2025*' -and [Environment]::Is64BitOperatingSystem -and [Environment]::Is64BitProcess) 'Unexpected OS/architecture'
    Add-Type -Path (Join-Path $PSScriptRoot 'windows_inventory_native.cs')
    $id=[Security.Principal.WindowsIdentity]::GetCurrent()
    $principal=[Security.Principal.WindowsPrincipal]::new($id)
    $who=Join-Path ([Environment]::SystemDirectory) 'whoami.exe'
    $groups=@(& $who /groups /fo csv /nh);Need ($LASTEXITCODE -eq 0) 'whoami groups failed'
    $priv=@(& $who /priv /fo csv /nh);Need ($LASTEXITCODE -eq 0) 'whoami privileges failed'
    $integrity=@($groups | ForEach-Object {[regex]::Matches($_,'S-1-16-\d+').Value} | Where-Object {$_})
    Need ($integrity.Count -eq 1) 'Token integrity SID missing or ambiguous'
    $uac=Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
    Emit 'host' @{image=$env:ImageVersion;imageOS=$env:ImageOS;caption=$os.Caption;build=$os.BuildNumber;version=$os.Version;architecture=$os.OSArchitecture;enableLUA=$uac.EnableLUA;powerShell=$PSVersionTable.PSVersion.ToString()}
    Emit 'token' @{currentUserSid=$id.User.Value;currentGroupSids=@($id.Groups | ForEach-Object {$_.Value});groupRows=$groups;privilegeRows=$priv;integritySid=$integrity[0];elevationType=[RRInventoryNative]::TokenValue(18);elevated=([RRInventoryNative]::TokenValue(20) -ne 0);admin=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);prospectiveStandardUser='not-created-or-tested'}
    $id.Dispose()
    # Read only selected registry data; no enterprise policy values, service commands or task actions logged.
    foreach($key in @('HKLM:\SOFTWARE\Policies\Google\Chrome','HKLM:\SOFTWARE\WOW6432Node\Policies\Google\Chrome','HKCU:\SOFTWARE\Policies\Google\Chrome','HKLM:\SOFTWARE\Policies\Google\Update')) {
        $present=Test-Path -LiteralPath $key
        $count=if($present){(Get-Item -LiteralPath $key).ValueCount}else{0}
        if($present){Hold 'WINDOWS_POLICY_REVIEW'}
        Emit 'policy-key' @{key=$key;present=$present;valueCount=$count}
    }
    $services=@(Get-CimInstance -ClassName Win32_Service -Filter "Name LIKE '%Google%' OR Name LIKE '%Chrome%'" | Select-Object Name,State,StartMode)
    $tasks=@(Get-ScheduledTask | Where-Object {$_.TaskName -match 'Google|Chrome' -or $_.TaskPath -match 'Google|Chrome'} | Select-Object TaskName,TaskPath,State)
    $processes=@(Get-Process | Where-Object {$_.ProcessName -match '^(chrome|GoogleUpdate|GoogleUpdater|GoogleCrashHandler)' } | Select-Object Id,ProcessName)
    Emit 'background' @{services=$services;tasks=$tasks;processes=$processes}
    if($services.Count -or $tasks.Count -or $processes.Count){Hold 'WINDOWS_BACKGROUND_REVIEW'}
    foreach($key in @('HKLM:\SOFTWARE\Google\Chrome\BLBeacon','HKLM:\SOFTWARE\WOW6432Node\Google\Chrome\BLBeacon','HKCU:\SOFTWARE\Google\Chrome\BLBeacon')) {
        if(Test-Path -LiteralPath $key){$v=(Get-ItemProperty -LiteralPath $key -Name version -ErrorAction SilentlyContinue);Emit 'registry-version' @{key=$key;version=if($v){$v.version}else{$null};authentication=$false}}
    }
    # Fixed machine-wide x64 candidate only, never use arbitrary PATH, registry or per-user path.
    $root=Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Google\Chrome\Application'
    $exe=Join-Path $root 'chrome.exe'
    Need (Test-Path -LiteralPath $exe -PathType Leaf) 'No machine-wide Chrome candidate'
    $drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
    Need ($drive.DriveType -eq [IO.DriveType]::Fixed -and $drive.DriveFormat -eq 'NTFS') 'Non-fixed or non-NTFS volume'
    Emit 'volume' @{path=$drive.Name;format=$drive.DriveFormat;freeBytes=$drive.AvailableFreeSpace}
    Ancestors $root
    [void](Attributes $exe)
    $vi=[Diagnostics.FileVersionInfo]::GetVersionInfo($exe)
    $version='{0}.{1}.{2}.{3}' -f $vi.FileMajorPart,$vi.FileMinorPart,$vi.FileBuildPart,$vi.FilePrivatePart
    Need ((PeMachine $exe) -eq '0x8664') 'Main executable not AMD64 PE'
    $versionOk=VersionFloor $version
    if(-not $versionOk){Hold 'WINDOWS_VERSION_REVIEW'}
    Emit 'chrome-version' @{path=$exe;fileVersion=$version;productVersion=$vi.ProductVersion;reviewedVersion=$versionOk;floor='2026-12-17 Windows Stable';metadataOnly=$true}
    # Breadth-first enumeration; reject reparse points before descending; bounded full inventory.
    $queue=[Collections.Generic.Queue[string]]::new();$queue.Enqueue($root)
    $nodes=0;$total=[long]0;$files=0;$signed=0;$unsignedResources=0;$mainObserved=$false
    while($queue.Count){
        $dir=$queue.Dequeue()
        foreach($p in [IO.Directory]::EnumerateFileSystemEntries($dir)){
            $nodes++;Need ($nodes -le 4000) 'Node count bound'
            $a=Attributes $p;$rel=[IO.Path]::GetRelativePath($root,$p)
            $acl=AclEvidence $p
            if(($a -band [IO.FileAttributes]::Directory) -ne 0){$queue.Enqueue($p);Emit 'directory' @{path=$rel;acl=$acl};continue}
            $fi=[IO.FileInfo]::new($p);$files++;$total+=$fi.Length;Need ($total -le 4GB) 'Total bytes bound'
            $links=[RRInventoryNative]::Links($p);if($links -ne 1){Hold 'WINDOWS_HARDLINK_REVIEW'}
            $streams=@(Get-Item -LiteralPath $p -Stream * | ForEach-Object {$_.Stream});if(@($streams | Where-Object {$_ -ne ':$DATA'}).Count){Hold 'WINDOWS_ALTERNATE_STREAM_REVIEW'}
            $hash=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()
            # Recognize PE by file magic, not extension alone. No executable loading.
            $machine=PeMachine $p;$mz=$null -ne $machine
            $sig=$null
            if($mz -or [IO.Path]::GetExtension($p) -in @('.exe','.dll','.ocx','.sys','.cpl')){$sig=Signature $p;$signed++}else{$unsignedResources++}
            if($p -eq $exe){$mainObserved=$true;Need ($machine -eq '0x8664' -and $null -ne $sig) 'Main executable evidence incomplete'}
            Emit 'file' @{path=$rel;bytes=$fi.Length;sha256=$hash;hardlinks=$links;streams=$streams;acl=$acl;signature=$sig;peMachine=$machine}
        }
    }
    Need ($files -gt 0 -and $signed -gt 0 -and $mainObserved) 'Empty runtime evidence'
    Hold 'WINDOWS_UNSIGNED_RESOURCE_MANIFEST_UNANCHORED'
    Hold 'WINDOWS_STANDARD_USER_EFFECTIVE_ACL_UNTESTED'
    Hold 'WINDOWS_NATIVE_SANDBOX_UNTESTED'
    Emit 'disposition' @{inventoryComplete=$true;files=$files;nodes=$nodes;bytes=$total;codeSignatureChecks=$signed;otherResources=$unsignedResources;holds=@($script:holds);securityClearance=$false;browserExecuted=$false;accountCreated=$false;systemMutationAuthorized=$false}
} catch {
    Emit 'inventory-hold' @{reason=$_.Exception.Message;holds=@($script:holds);inventoryComplete=$false;securityClearance=$false}
    exit 1
}
