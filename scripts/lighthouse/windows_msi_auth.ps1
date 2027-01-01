# RR-LH-001-I12Q bundle download-only, no runtime clearance, no trust-store writes.
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$script:stage='scope';$script:evidenceBytes=[long]0
$script:holds=[Collections.Generic.List[string]]::new()
$script:source='https://support.google.com/chrome/a/answer/7650032?hl=en'
# Pin the exact observed href without publishing vendor instance/analytics identifiers.
$script:bundleHrefSha256='9c89ad67e2d6d7e6a4c94d4f3d41f1036bf0c3567f163fb01a9413763e869471'
$script:versions=@('159.0.8154.112','159.0.8154.113')
$script:digests=@('2.16.840.1.101.3.4.2.1','2.16.840.1.101.3.4.2.2','2.16.840.1.101.3.4.2.3')
function Need([bool]$Ok,[string]$Reason){if(-not $Ok){throw $Reason}}
function Emit([string]$Kind,$Data){$s='RR_WIN_MSI '+(@{kind=$Kind;data=$Data}|ConvertTo-Json -Depth 16 -Compress);$script:evidenceBytes += [Text.Encoding]::UTF8.GetByteCount($s);if($script:evidenceBytes -gt 8MB -and $Kind -ne 'hold'){throw 'Evidence cap'};Write-Host $s}
function Hold([string]$Code){if(-not $script:holds.Contains($Code)){$script:holds.Add($Code)}}
function HashBytes([byte[]]$Bytes){return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Bytes)).ToLowerInvariant()}
function IsVendorUri([string]$Value){
    $u=$null
    if(-not [Uri]::TryCreate($Value,[UriKind]::Absolute,[ref]$u)){return $false}
    # Only a literal untagged stable x64 MSI endpoint. No automatic tag rewriting,
    # alternate channels, telemetry parameters, arbitrary redirects or mirrors.
    return ($u.Scheme -ceq 'https' -and $u.IdnHost -ceq 'dl.google.com' -and $u.IsDefaultPort -and $u.UserInfo -eq '' -and $u.Query -eq '' -and $u.Fragment -eq '' -and $u.AbsolutePath -match '^/(?:dl|edgedl)/chrome/install/googlechromestandaloneenterprise64\.msi\z' -and $Value -match '^https://dl\.google\.com/(?:dl|edgedl)/chrome/install/googlechromestandaloneenterprise64\.msi\z')
}
function SelectEndpoint([string]$Html){
    # Deliberately conservative: identify only an actual href or quoted URL in
    # the current vendor HTML; no guessing an endpoint or executing page JS.
    $found=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach($m in [regex]::Matches($Html,'(?i)["''](https://dl\.google\.com/(?:dl|edgedl)/chrome/install/googlechromestandaloneenterprise64\.msi)["'']')){
        $v=$m.Groups[1].Value;if(IsVendorUri $v){[void]$found.Add($v)}
    }
    Need ($found.Count -eq 1) 'Current official HTML does not expose exactly one reviewed untagged Stable x64 MSI URL'
    foreach($v in $found){return $v}
}
function TestPolicy {
    $good='https://dl.google.com/dl/chrome/install/googlechromestandaloneenterprise64.msi'
    $other='https://dl.google.com/edgedl/chrome/install/GoogleChromeStandaloneEnterprise64.msi'
    $bad=@('http://dl.google.com/dl/chrome/install/googlechromestandaloneenterprise64.msi','https://dl.google.com.evil.test/dl/chrome/install/googlechromestandaloneenterprise64.msi','https://dl.google.com:444/dl/chrome/install/googlechromestandaloneenterprise64.msi','https://user@dl.google.com/dl/chrome/install/googlechromestandaloneenterprise64.msi',($good+'?x=1'),($good+'#x'),($good+'/'),($good -replace '/dl/','/beta/'),($good -replace '64\.msi','32.msi'),($good -replace '/dl/','/dl/../dl/'))
    Need (IsVendorUri $good) 'Positive endpoint control';Need (IsVendorUri $other) 'Second positive endpoint control';foreach($v in $bad){Need (-not (IsVendorUri $v)) 'Negative endpoint control'}
    Need ((SelectEndpoint ('<a href="'+$good+'">Stable x64</a>')) -ceq $good) 'Endpoint selection control'
    foreach($html in @('<html>no MSI</html>',('"'+$good+'" "'+$other+'"'))){$rejected=$false;try{[void](SelectEndpoint $html)}catch{if($_.Exception.Message -notlike 'Current official HTML*'){throw};$rejected=$true};Need $rejected 'Endpoint ambiguity control'}
    Need (PublisherOk @('CN=Google LLC','O=Google LLC','C=US')) 'Publisher positive control'
    foreach($case in @(@{fields=@('CN=Google LLC impostor','O=Google LLC','C=US')},@{fields=@('CN=Google LLC','O=Other','C=US')},@{fields=@('CN=Google LLC','O=Google LLC','C=GB')},@{fields=@('CN=Google LLC','O=Google LLC','C=US','CN=Other')},@{fields=@('CN=Google LLC','O=Google LLC','C=US','O=Other')},@{fields=@('CN=Google LLC','O=Google LLC','C=US','C=GB')},@{fields=@('CN=Microsoft Windows','O=Microsoft Corporation','C=US')})){Need (-not (PublisherOk $case.fields)) 'Publisher negative control'}
    Need (ChainPass $true $true 0) 'Chain positive control'
    foreach($state in @(@{built=$false;root=$true;status=0},@{built=$true;root=$false;status=0},@{built=$true;root=$true;status=1},@{built=$false;root=$false;status=3})){Need (-not (ChainPass $state.built $state.root $state.status)) 'Chain negative control'}
    foreach($digest in $script:digests){StrongDigest $digest}
    foreach($digest in @('1.3.14.3.2.26','1.2.840.113549.2.5','')){$rejected=$false;try{StrongDigest $digest}catch{if($_.Exception.Message -cne 'Unreviewed signing digest'){throw};$rejected=$true};Need $rejected 'Digest negative control'}
    Emit 'native-policy-controls' @{passed=34;total=34;synthetic=$true;securityClearance=$false}
}
# Standalone endpoint helpers above are retained solely for the 34 inherited controls.
# Production acquisition is exclusively the reviewed bundle route below.
function IsBundleUri([string]$Value,[string]$ExpectedHash=$script:bundleHrefSha256){
    # The optional hash is used ONLY by isolated synthetic controls; runtime calls use the pin.
    if($Value.Length -gt 2048 -or $ExpectedHash -cnotmatch '^[0-9a-f]{64}\z'){return $false}
    if($Value -cnotmatch '^https://dl\.google\.com/tag/s/[A-Za-z0-9%._-]+/dl/chrome/install/GoogleChromeEnterpriseBundle64\.zip\?[A-Za-z0-9%._-]+\z'){return $false}
    $u=$null
    if(-not [Uri]::TryCreate($Value,[UriKind]::Absolute,[ref]$u)){return $false}
    return ($u.Scheme -ceq 'https' -and $u.IdnHost -ceq 'dl.google.com' -and $u.IsDefaultPort -and $u.UserInfo -eq '' -and $u.Fragment -eq '' -and $u.Query.Length -gt 1 -and (HashBytes ([Text.Encoding]::UTF8.GetBytes($Value))) -ceq $ExpectedHash)
}
function SelectBundle([string]$Html,[bool]$Report=$false,[string]$ExpectedHash=$script:bundleHrefSha256){
    # Conservative quoted-anchor parser, not a browser or JS evaluator. Reject ambiguity.
    $opts=[Text.RegularExpressions.RegexOptions]::IgnoreCase -bor [Text.RegularExpressions.RegexOptions]::Singleline -bor [Text.RegularExpressions.RegexOptions]::CultureInvariant
    $timeout=[TimeSpan]::FromSeconds(3)
    # Tokenize complete tags (including quoted attributes), comments and raw-text blocks.
    # Never accept link-looking text inside another element's attribute or script/template.
    $tagBody='(?:[^"''<>]|"[^"]*"|''[^'']*'')*'
    $tokenPattern='<!--.*?-->|<(script|style|template|textarea|title|noscript|iframe|xmp|noembed|noframes)\b'+$tagBody+'>.*?</\1\s*>|<(?<close>/)?(?<tag>[A-Za-z][A-Za-z0-9:_-]*)(?<attrs>'+$tagBody+')>|<![^>]*>'
    $found=[Collections.Generic.List[object]]::new();$open=$null
    foreach($t in [regex]::Matches($Html,$tokenPattern,$opts,$timeout)){
        if($t.Groups['tag'].Value -ine 'a'){continue}
        if(-not $t.Groups['close'].Success){Need ($null -eq $open) 'Nested bundle source anchors';$open=$t;continue}
        Need ($null -ne $open) 'Unpaired source anchor'
        $start=$open.Index+$open.Length;$labelHtml=$Html.Substring($start,$t.Index-$start)
        $label=[Net.WebUtility]::HtmlDecode([regex]::Replace($labelHtml,$tokenPattern,' ',$opts,$timeout))
        $label=([regex]::Replace($label,'\s+',' ')).Trim();$a=$open;$open=$null
        if($label -ine 'Bundle 64 bit'){continue}
        $attrText=$a.Groups['attrs'].Value;$pos=0;$hrefs=[Collections.Generic.List[string]]::new()
        foreach($attr in [regex]::Matches($attrText,'\G\s+(?<name>[^\s=<>"''/]+)(?:\s*=\s*(?:"(?<dq>[^"]*)"|''(?<sq>[^'']*)''|(?<bare>[^\s<>"''=]+)))?',$opts,$timeout)){
            Need ($attr.Index -eq $pos) 'Malformed bundle anchor attributes';$pos=$attr.Index+$attr.Length
            if($attr.Groups['name'].Value -ieq 'href'){
                Need ($attr.Groups['dq'].Success -or $attr.Groups['sq'].Success) 'Bundle href must be quoted'
                $hrefs.Add($(if($attr.Groups['dq'].Success){$attr.Groups['dq'].Value}else{$attr.Groups['sq'].Value}))
            }
        }
        Need ($attrText.Substring($pos).Trim() -eq '' -and $hrefs.Count -eq 1) 'Bundle anchor attributes missing or ambiguous'
        $found.Add(@{url=$hrefs[0];label=$label;anchorSha256=(HashBytes ([Text.Encoding]::UTF8.GetBytes($Html.Substring($a.Index,$t.Index+$t.Length-$a.Index))))})
        Need ($found.Count -le 16) 'Bundle anchor evidence cap'
    }
    Need ($null -eq $open) 'Unclosed source anchor'
    if($Report){Emit 'bundle-provenance-candidates' @{count=$found.Count;anchors=@($found|ForEach-Object {@{label=$_.label;anchorSha256=$_.anchorSha256;hrefSha256=(HashBytes ([Text.Encoding]::UTF8.GetBytes($_.url)));reviewed=(IsBundleUri $_.url $ExpectedHash)}})}}
    Need ($found.Count -eq 1) 'Current official Help HTML does not expose one x64 bundle anchor'
    Need (IsBundleUri $found[0].url $ExpectedHash) 'Current official x64 bundle href differs from reviewed literal'
    return $found[0]
}
function TestBundlePolicy([string]$Scratch){
    $good='https://dl.google.com/tag/s/fixture%253D1/dl/chrome/install/GoogleChromeEnterpriseBundle64.zip?fixture%3D1';$fixtureHash=HashBytes ([Text.Encoding]::UTF8.GetBytes($good));$a='<a href="'+$good+'">Bundle 64 bit</a>'
    Need (IsBundleUri $good $fixtureHash) 'Bundle URI positive';$passed=1
    foreach($bad in @($good.Replace('https:','http:'),$good.Replace('dl.google.com','dl.google.com.evil.test'),$good.Replace('dl.google.com','dl.google.com:443'),$good.Replace('dl.google.com','user@dl.google.com'),($good+'?x=1'),($good+'#x'),$good.Replace('64.zip','32.zip'),$good.Replace('/dl/','/edgedl/'),$good.Replace('/dl/','/dl/../dl/'))){Need (-not (IsBundleUri $bad $fixtureHash)) 'Bundle URI negative';$passed++}
    Need ((SelectBundle $a $false $fixtureHash).url -ceq $good) 'Bundle anchor positive';$passed++
    Need ((SelectBundle ('<a class="x" href="'+$good+'"><span>Bundle 64 bit</span></a>') $false $fixtureHash).url -ceq $good) 'Bundle nested label positive';$passed++
    foreach($badHtml in @('<html>nothing</html>',($a+$a),('<!--'+$a+'-->'),('<script>'+$a+'</script>'),$a.Replace('Bundle 64 bit','Bundle 32 bit'),$a.Replace('64.zip','32.zip'),('<a href="'+$good+'" href="'+$good+'">Bundle 64 bit</a>'),('<a data-test="'+$good+'">Bundle 64 bit</a>'),('<textarea>'+$a+'</textarea>'),('<div data-test='''+$a+'''>ignored</div>'))){
        $rejected=$false;try{[void](SelectBundle $badHtml $false $fixtureHash)}catch{$rejected=$true};Need $rejected 'Bundle anchor negative';$passed++
    }
    # Native ZIP implementation gets actual synthetic archives, never vendor data.
    $n=[RRBundleNative]::SelfTest($Scratch);Need ($n -eq 10) 'Native ZIP fixture count mismatch';$passed+=$n
    Need ($passed -eq 32) 'Bundle native control count mismatch';Emit 'bundle-native-controls' @{passed=$passed;total=32;synthetic=$true;securityClearance=$false}
}
function TestTaggedEndpointPolicy {
    $fixture='https://dl.google.com/tag/s/fixture%253D1/dl/chrome/install/GoogleChromeEnterpriseBundle64.zip?fixture%3D1'
    $fixtureHash=HashBytes ([Text.Encoding]::UTF8.GetBytes($fixture));$passed=0
    Need (IsBundleUri $fixture $fixtureHash) 'Tagged fixture positive';$passed++
    Need (-not (IsBundleUri $fixture)) 'Synthetic hash cannot authorize production';$passed++
    Need (-not (IsBundleUri 'https://dl.google.com/dl/chrome/install/GoogleChromeEnterpriseBundle64.zip')) 'Bare endpoint rejected';$passed++
    foreach($v in @($fixture.Replace('fixture%253D1','fixture%253D0'),$fixture.Replace('fixture%3D1','fixture%3D0'),$fixture.Replace('%253D','%3D'),$fixture.Replace('%253D','%253d'),$fixture.Split('?')[0],($fixture+'#fragment'),($fixture+'%20'),$fixture.Replace('dl.google.com','dl.google.com:443'))){Need (-not (IsBundleUri $v $fixtureHash)) 'Tagged mutation rejected';$passed++}
    Need (-not (IsBundleUri $fixture ('0'*64))) 'Wrong digest rejected';$passed++
    Need ($passed -eq 12) 'Tagged controls count mismatch';Emit 'tagged-endpoint-controls' @{passed=$passed;total=12;synthetic=$true;securityClearance=$false}
}
function FetchBounded([string]$Url,[string]$Path,[long]$Limit,[bool]$Package){
    # No automatic redirects. Each redirect is checked before any further request.
    $handler=[Net.Http.HttpClientHandler]::new();$handler.AllowAutoRedirect=$false;$handler.UseCookies=$false;$handler.UseDefaultCredentials=$false;$handler.CheckCertificateRevocationList=$true
    $client=[Net.Http.HttpClient]::new($handler);$client.Timeout=[TimeSpan]::FromSeconds(120)
    $ct=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(150));$current=$Url;$trail=[Collections.Generic.List[string]]::new()
    try{for($i=0;$i -le 2;$i++){
        Need ($(if($Package){IsBundleUri $current}else{$current -ceq $script:source})) 'Unreviewed network destination'
        $trail.Add($(if($Package){'sha256:'+(HashBytes ([Text.Encoding]::UTF8.GetBytes($current)))}else{$current}));$response=$client.GetAsync($current,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$ct.Token).GetAwaiter().GetResult()
        try{
            $code=[int]$response.StatusCode
            if($code -in @(301,302,303,307,308)){
                throw 'Bundle route redirect rejected; review exact current vendor href'
            }
            Need ($code -eq 200) ('HTTP status '+$code)
            $length=$response.Content.Headers.ContentLength
            if($null -ne $length){Need ($length -gt 0 -and $length -le $Limit) 'Advertised size cap'}
            $contentType=if($response.Content.Headers.ContentType){$response.Content.Headers.ContentType.MediaType}else{''}
            if(-not $Package){Need ($contentType -eq 'text/html') 'Official source content is not HTML'}
            $inputStream=$response.Content.ReadAsStreamAsync($ct.Token).GetAwaiter().GetResult()
            try{$outputStream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{
                $buf=[byte[]]::new(65536);$total=[long]0
                while(($n=$inputStream.ReadAsync($buf,0,$buf.Length,$ct.Token).GetAwaiter().GetResult()) -gt 0){$total+=$n;Need ($total -le $Limit) 'Actual download size cap';$outputStream.Write($buf,0,$n)}
                Need ($total -gt 0 -and ($null -eq $length -or $total -eq $length)) 'Empty or incomplete response'
            }finally{$outputStream.Dispose()}}finally{$inputStream.Dispose()}
            return @{urls=$trail.ToArray();status=$code;contentType=$contentType;bytes=$total;sha256=(Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
        }finally{$response.Dispose()}
    };throw 'Redirect bound'}catch{if($Package){$m=$_.Exception.Message;if($m -cmatch '^(?:Bundle route redirect rejected; review exact current vendor href|HTTP status [0-9]{3}|Advertised size cap|Actual download size cap|Empty or incomplete response|Unreviewed network destination|Redirect bound)\z'){throw $m};throw ('Bundle transfer failed; URL omitted; exception type: '+$_.Exception.GetType().FullName)};throw}finally{$ct.Dispose();$client.Dispose();$handler.Dispose()}
}
function RootSnapshot {
    $set=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach($location in @([Security.Cryptography.X509Certificates.StoreLocation]::LocalMachine,[Security.Cryptography.X509Certificates.StoreLocation]::CurrentUser)){
        $store=[Security.Cryptography.X509Certificates.X509Store]::new('Root',$location)
        try{$store.Open([Security.Cryptography.X509Certificates.OpenFlags]::ReadOnly -bor [Security.Cryptography.X509Certificates.OpenFlags]::OpenExistingOnly);foreach($c in $store.Certificates){[void]$set.Add((HashBytes $c.RawData));$c.Dispose()}}finally{$store.Dispose()}
    }
    Need ($set.Count -gt 0) 'No preexisting system roots';return ,$set
}
function CertRecord($Cert){return @{sha256=(HashBytes $Cert.RawData);derBase64=[Convert]::ToBase64String($Cert.RawData);subject=$Cert.Subject;issuer=$Cert.Issuer;serial=$Cert.SerialNumber;notBefore=$Cert.NotBefore.ToUniversalTime().ToString('o');notAfter=$Cert.NotAfter.ToUniversalTime().ToString('o')}}
function ChainCheck($Leaf,$Extra,[string]$Purpose,$Roots){
    Need ($null -ne $Leaf) 'Missing leaf'
    $eku=@($Leaf.Extensions|Where-Object {$_.Oid.Value -eq '2.5.29.37'});Need ($eku.Count -eq 1) 'Explicit EKU required'
    $ekuValues=@($eku[0].EnhancedKeyUsages|ForEach-Object {$_.Value});Need ($Purpose -cin $ekuValues) 'Wrong certificate purpose'
    $chain=[Security.Cryptography.X509Certificates.X509Chain]::new()
    try{$p=$chain.ChainPolicy;$p.RevocationMode=[Security.Cryptography.X509Certificates.X509RevocationMode]::Online;$p.RevocationFlag=[Security.Cryptography.X509Certificates.X509RevocationFlag]::ExcludeRoot;$p.VerificationFlags=[Security.Cryptography.X509Certificates.X509VerificationFlags]::NoFlag;$p.TrustMode=[Security.Cryptography.X509Certificates.X509ChainTrustMode]::System;$p.DisableCertificateDownloads=$true;$p.UrlRetrievalTimeout=[TimeSpan]::FromSeconds(15);$p.VerificationTime=[DateTime]::Now;[void]$p.ApplicationPolicy.Add([Security.Cryptography.Oid]::new($Purpose));foreach($c in $Extra){[void]$p.ExtraStore.Add($c)}
        $ok=$chain.Build($Leaf);$elements=@($chain.ChainElements|ForEach-Object {CertRecord $_.Certificate});$status=@($chain.ChainStatus|ForEach-Object {$_.Status.ToString()})
        $rootKnown=($elements.Count -ge 2 -and $Roots.Contains($elements[-1].sha256))
        Emit 'chain' @{purpose=$Purpose;pass=(ChainPass $ok $rootKnown $status.Count);status=$status;elements=$elements;preexistingRoot=$rootKnown;onlineRevocation=$true;verificationTime='current';extraStoreOnly=$true;rawOcspCrlNotRetained=$true}
        return (ChainPass $ok $rootKnown $status.Count)
    }finally{$chain.Dispose()}
}
function StrongDigest([string]$Oid){Need ($Oid -cin $script:digests) 'Unreviewed signing digest'}
function ChainPass([bool]$Built,[bool]$KnownRoot,[int]$StatusCount){return ($Built -and $KnownRoot -and $StatusCount -eq 0)}
function PublisherOk([string[]]$Fields){return (@($Fields|Where-Object {$_ -ceq 'CN=Google LLC'}).Count -eq 1 -and @($Fields|Where-Object {$_ -ceq 'O=Google LLC'}).Count -eq 1 -and @($Fields|Where-Object {$_ -ceq 'C=US'}).Count -eq 1 -and @($Fields|Where-Object {$_ -cmatch '^CN='}).Count -eq 1 -and @($Fields|Where-Object {$_ -cmatch '^O='}).Count -eq 1 -and @($Fields|Where-Object {$_ -cmatch '^C='}).Count -eq 1)}
function ImprintHash([string]$Oid,[byte[]]$Bytes){StrongDigest $Oid;switch($Oid){'2.16.840.1.101.3.4.2.1'{return ,([Security.Cryptography.SHA256]::HashData($Bytes))};'2.16.840.1.101.3.4.2.2'{return ,([Security.Cryptography.SHA384]::HashData($Bytes))};'2.16.840.1.101.3.4.2.3'{return ,([Security.Cryptography.SHA512]::HashData($Bytes))}}}
function VerifyContainer([string]$Path,$Handle,$Roots){
    $s=Get-AuthenticodeSignature -LiteralPath $Path
    Need ($s.Status -eq 'Valid' -and $s.SignatureType.ToString() -eq 'Authenticode' -and $null -ne $s.SignerCertificate -and $null -ne $s.TimeStamperCertificate) 'Platform signature or timestamp missing/invalid'
    $native=[RRMSINative]::Verify($Path,$Handle)
    Need ($native.SecondarySignatures -eq 0 -and $native.VerifiedIndex -eq 0) 'Unreviewed extra signatures'
    $cms=[Security.Cryptography.Pkcs.SignedCms]::new();$cms.Decode($native.Cms);Need ($cms.ContentInfo.ContentType.Value -ceq '1.3.6.1.4.1.311.2.1.4' -and $cms.SignerInfos.Count -eq 1) 'Unexpected Authenticode CMS'
    $cms.CheckSignature($true) # CMS mathematical check only; full trust checks below remain mandatory.
    $si=$cms.SignerInfos[0];StrongDigest $si.DigestAlgorithm.Value
    $fileDigest=[RRMSINative]::IndirectDigest($cms.ContentInfo.Content);StrongDigest $fileDigest.Oid
    $leaf=$si.Certificate;Need ($null -ne $leaf) 'No embedded signer certificate'
    Need ((HashBytes $leaf.RawData) -ceq (HashBytes $s.SignerCertificate.RawData) -and (HashBytes $leaf.RawData) -ceq (HashBytes $native.SignerChain[0])) 'Signer certificate identity mismatch'
    # Exact CN plus organization and country fields, not a substring/simple-name alone.
    $subject=$leaf.SubjectName.Decode([Security.Cryptography.X509Certificates.X500DistinguishedNameFlags]::UseNewLines)
    $fields=@($subject -split '\r?\n' | ForEach-Object {$_.Trim()} | Where-Object {$_})
    Need (PublisherOk $fields) 'Unreviewed MSI publisher identity'
    $attrs=@($si.UnsignedAttributes);Need ($attrs.Count -eq 1 -and $attrs[0].Oid.Value -ceq '1.3.6.1.4.1.311.3.3.1' -and $attrs[0].Values.Count -eq 1 -and $si.CounterSignerInfos.Count -eq 0) 'Unsupported or ambiguous timestamp attributes'
    $ts=[Security.Cryptography.Pkcs.SignedCms]::new();$ts.Decode($attrs[0].Values[0].RawData);Need ($ts.ContentInfo.ContentType.Value -ceq '1.2.840.113549.1.9.16.1.4' -and $ts.SignerInfos.Count -eq 1) 'Unexpected RFC3161 token'
    $ts.CheckSignature($true);$tsi=$ts.SignerInfos[0];StrongDigest $tsi.DigestAlgorithm.Value;Need ($tsi.UnsignedAttributes.Count -eq 0 -and $tsi.CounterSignerInfos.Count -eq 0) 'Unreviewed nested timestamp signature'
    $imprint=[RRMSINative]::TimestampImprint($ts.ContentInfo.Content);$actual=ImprintHash $imprint.Oid ($si.GetSignature())
    Need ([Convert]::ToHexString($actual) -ceq [Convert]::ToHexString($imprint.Hash)) 'Timestamp imprint mismatch'
    $stamp=$tsi.Certificate;Need ($null -ne $stamp -and (HashBytes $stamp.RawData) -ceq (HashBytes $s.TimeStamperCertificate.RawData) -and (HashBytes $stamp.RawData) -ceq (HashBytes $native.TimestampChain[0])) 'Timestamp certificate identity mismatch'
    $time=[DateTimeOffset]::Parse($imprint.TimeUtc);$nativeTime=[DateTimeOffset]::Parse($native.VerifyAsOfUtc)
    Need ([Math]::Abs(($time-$nativeTime).TotalSeconds) -le 1 -and $time.UtcDateTime -le [DateTime]::UtcNow.AddMinutes(5) -and $time.UtcDateTime -ge $leaf.NotBefore.ToUniversalTime() -and $time.UtcDateTime -le $leaf.NotAfter.ToUniversalTime() -and $time.UtcDateTime -ge $stamp.NotBefore.ToUniversalTime() -and $time.UtcDateTime -le $stamp.NotAfter.ToUniversalTime()) 'Timestamp chronology or native binding mismatch'
    $extra=[Security.Cryptography.X509Certificates.X509Certificate2Collection]::new();$extra.AddRange($cms.Certificates);$extra.AddRange($ts.Certificates)
    # Only ephemeral extra store. Platform provider certificates are diagnostic candidates, not roots.
    foreach($chainBytes in @($native.SignerChain,$native.TimestampChain)){foreach($der in $chainBytes){[void]$extra.Add([Security.Cryptography.X509Certificates.X509Certificate2]::new([byte[]]$der))}}
    Emit 'signature' @{platformStatus='Valid';nativeWinVerifyTrust=0;publisher=$leaf.Subject;signer=(CertRecord $leaf);timestamp=(CertRecord $stamp);cmsSha256=(HashBytes $native.Cms);signatureDigest=$si.DigestAlgorithm.Value;fileDigestOid=$fileDigest.Oid;fileDigestHex=[Convert]::ToHexString($fileDigest.Hash);timestampDigest=$tsi.DigestAlgorithm.Value;timestampImprintOid=$imprint.Oid;timestampUtc=$imprint.TimeUtc;nativeVerifyAsOfUtc=$native.VerifyAsOfUtc;timestampImprintMatch=$true;nativeFileBinding=$true;secondarySignatures=0;containerOnly=$true}
    $signerOk=ChainCheck $leaf $extra '1.3.6.1.5.5.7.3.3' $Roots
    $stampOk=ChainCheck $stamp $extra '1.3.6.1.5.5.7.3.8' $Roots
    Need ($signerOk -and $stampOk) 'Current certificate chain or revocation verification failed'
}
Hold 'Q08_RUNTIME_INTEGRITY';Hold 'Q09_RUNTIME_PATCH_LEVEL'
Hold 'WINDOWS_MSI_PAYLOAD_VERSION_UNPROVEN';Hold 'WINDOWS_PAYLOAD_MANIFEST_AND_PUBLISHERS_UNVERIFIED';Hold 'WINDOWS_MSI_CUSTOM_ACTION_AND_EXTERNAL_MEDIA_REVIEW'
$tmp=$null;$lock=$null;$before=$null;$done=$false;$failed=$false
try{
    Need ($IsWindows -and $env:RUNNER_OS -eq 'Windows' -and $env:RR_LH_STAGE -eq 'windows-bundle-auth' -and $env:RR_LH_SECURITY_CLEARANCE -eq 'no' -and $env:PUBLIC_RR_INDEXING -eq 'false') 'Unexpected scope'
    Need ($env:GITHUB_REPOSITORY -eq 'MrLluminati/ruleandratio' -and $env:GITHUB_EVENT_NAME -eq 'pull_request' -and $env:GITHUB_RUN_ATTEMPT -eq '1' -and $env:GITHUB_BASE_REF -eq 'rr-lh-001-i06' -and $env:GITHUB_HEAD_REF -eq 'rr-lh-001-proof-disposable') 'Unexpected CI identity'
    $script:stage='native-compile-and-controls';$os=Get-CimInstance Win32_OperatingSystem;Need ($os.Caption -like '*Windows Server 2025*' -and [Environment]::Is64BitProcess) 'Unexpected runner'
    Add-Type -AssemblyName System.Security.Cryptography.Pkcs
    Add-Type -Path (Join-Path $PSScriptRoot 'windows_msi_native.cs')
    TestPolicy
    Add-Type -Path (Join-Path $PSScriptRoot 'windows_bundle_native.cs')
    $script:stage='bundle-native-controls';$tmp=Join-Path $env:RUNNER_TEMP ('rr-msi-'+[Guid]::NewGuid().ToString('N'));[void][IO.Directory]::CreateDirectory($tmp)
    TestBundlePolicy $tmp
    TestTaggedEndpointPolicy
    $script:stage='eocd-native-controls';$eocdTests=[RRBundleNative]::EocdSelfTest($tmp);Need ($eocdTests -eq 16) 'EOCD native fixture count mismatch';Emit 'eocd-native-controls' @{passed=$eocdTests;total=16;synthetic=$true;securityClearance=$false}
    $script:stage='root-baseline';$before=RootSnapshot;Emit 'root-baseline' @{count=$before.Count;sha256=@($before|Sort-Object)}
    $script:stage='source-provenance'
    $sourceFile=Join-Path $tmp 'official.html';$prov=FetchBounded $script:source $sourceFile 8MB $false
    Emit 'source' $prov
    $anchor=SelectBundle ([IO.File]::ReadAllText($sourceFile,[Text.UTF8Encoding]::new($false,$true))) $true;$url=$anchor.url;Emit 'endpoint' @{source=$script:source;sourceSha256=$prov.sha256;hrefSha256=(HashBytes ([Text.Encoding]::UTF8.GetBytes($url)));urlOmitted=$true;distributionTagsPresent=$true;anchorSha256=$anchor.anchorSha256;label=$anchor.label;selection='exact current official x64 Help anchor; no guessed URL';securityClearance=$false}
    $script:stage='download-only-bundle';$zipPath=Join-Path $tmp 'vendor.zip';$bundle=FetchBounded $url $zipPath 512MB $true;Emit 'bundle' $bundle
    $script:stage='passive-zip-eocd';$eocd=[RRBundleNative]::InspectEndRecord($zipPath);Emit 'zip-eocd' @{offset=$eocd.Offset;centralOffset=$eocd.CentralOffset;centralSize=$eocd.CentralSize;members=$eocd.Members;commentBytes=$eocd.CommentBytes;tailBytes=$eocd.TailBytes;tailSignatures=$eocd.Signatures;commentContentOmitted=$true;securityClearance=$false}
    $script:stage='passive-zip-inspection';$path=Join-Path $tmp 'vendor.msi';$selected=[RRBundleNative]::InspectAndSelect($zipPath,$path)
    Need ((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $bundle.sha256) 'Bundle changed during inspection'
    $package=@{sha256=$selected.Sha256;bytes=$selected.Bytes;bundleSha256=$bundle.sha256;entry=$selected.Selected;containerAuthenticationOnly=$true};Emit 'zip-inventory' @{members=$selected.Members;expandedDeclared=$selected.ExpandedDeclared;archiveBytes=$selected.ArchiveBytes;entries=$selected.Entries;selected=$selected.Selected;onlySelectedDecompressed=$true};Emit 'package' $package
    $lock=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    Need ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $package.sha256) 'Selected MSI hash mismatch before authentication'
    $magic=[byte[]]::new(8);Need ($lock.Read($magic,0,8) -eq 8 -and [Convert]::ToHexString($magic) -ceq 'D0CF11E0A1B11AE1') 'Not compound MSI data';$lock.Position=0
    $script:stage='native-authenticode-and-revocation'
    VerifyContainer $path ($lock.SafeFileHandle.DangerousGetHandle()) $before
    $script:stage='read-only-msi';$inv=[RRMSINative]::Inspect($path)
    Emit 'summary' $inv.Summary
    foreach($table in $inv.Tables){Emit 'table-schema' @{table=$table.Name;columns=$table.Columns;types=$table.Types;rows=$table.Rows.Count};$i=0;foreach($row in $table.Rows){Emit 'table-row' @{table=$table.Name;row=$i;values=$row};$i++}}
    $properties=@($inv.Tables|Where-Object {$_.Name -ceq 'Property'});Need ($properties.Count -eq 1) 'MSI Property table missing or ambiguous'
    $pTable=$properties[0];Need ($pTable.Columns.Count -eq 2 -and $pTable.Columns[0] -ceq 'Property' -and $pTable.Columns[1] -ceq 'Value') 'Unexpected Property schema'
    $props=@{};foreach($row in $pTable.Rows){Need ($null -ne $row[0] -and -not $props.ContainsKey([string]$row[0])) 'Duplicate or null property';$props.Add([string]$row[0],$row[1])}
    Need ($props.ContainsKey('ProductName') -and $props['ProductName'] -ceq 'Google Chrome' -and $props.ContainsKey('Manufacturer') -and $props['Manufacturer'] -ceq 'Google LLC') 'Unreviewed MSI product metadata'
    foreach($key in @('ProductCode','UpgradeCode')){Need ($props.ContainsKey($key) -and [string]$props[$key] -match '^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$') 'Missing product identity'}
    Need ($props.ContainsKey('ProductVersion') -and [string]$props['ProductVersion'] -match '^\d+(\.\d+){1,3}$') 'Missing MSI product version'
    $script:stage='payload-boundary'
    Emit 'identity' @{product=$props['ProductName'];manufacturer=$props['Manufacturer'];productCode=$props['ProductCode'];upgradeCode=$props['UpgradeCode'];msiProductVersion=$props['ProductVersion'];reviewedChromeVersions=$script:versions;wrapperTemplate=$inv.Summary['7'];packageCode=$inv.Summary['9'];tables=$inv.Tables.Count;rows=$inv.RowCount;streamBytes=$inv.StreamBytes;payloadVersionProven=$false;payloadArchitectureProven=$false;publisherPolicy='Google LLC container; Microsoft components require separate exact package-linked review; no broad exception';containerAuthenticationOnly=$true}
    $script:stage='post-read-integrity';Need ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $package.sha256) 'Package changed during inspection';$done=$true
}catch{$failed=$true;Emit 'hold' @{stage=$script:stage;reason=$_.Exception.Message;errorId=$_.FullyQualifiedErrorId;line=$_.InvocationInfo.ScriptLineNumber;holds=$script:holds.ToArray();securityClearance=$false}}
finally{
    $rootCompared=$false;$removed=$false
    try{if($null -ne $lock){$lock.Dispose()}}catch{$failed=$true;Emit 'hold' @{stage='file-handle-cleanup';reason=$_.Exception.Message;securityClearance=$false}}
    try{if($null -ne $before){$after=RootSnapshot;Need ($before.SetEquals($after)) 'Preexisting root set changed during native verification';$rootCompared=$true}}catch{$failed=$true;Emit 'hold' @{stage='root-set-check';reason=$_.Exception.Message;securityClearance=$false}}
    try{if($null -ne $tmp -and [IO.Directory]::Exists($tmp)){[IO.Directory]::Delete($tmp,$true)};$removed=($null -eq $tmp -or -not [IO.Directory]::Exists($tmp));Need $removed 'Temporary directory cleanup incomplete'}catch{$failed=$true;Emit 'hold' @{stage='temporary-cleanup';reason=$_.Exception.Message;securityClearance=$false}}
    Emit 'cleanup' @{temporaryBytesRetained=(-not $removed);noExplicitTrustStoreWrite=$true;rootSetCompared=$rootCompared;nativeChainCacheEffectsPossible=$true}
}
Emit 'disposition' @{inspectionComplete=($done -and -not $failed);holds=$script:holds.ToArray();securityClearance=$false;runtimeCleared=$false;packagePayloadAuthenticated=$false;browserExecuted=$false;accountCreated=$false;installerExecuted=$false;artifactUploaded=$false}
if($failed -or -not $done){exit 1}
