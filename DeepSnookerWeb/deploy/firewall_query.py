"""Fixed Windows PowerShell queries. Keep paths, addresses and event records on the host."""

QUERY = r'''
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ip = $env:DS_AUDIT_IP
$ports = @(8798,18443,443)
$d = @{elevated=([Security.Principal.WindowsPrincipal]::new(
    [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator))}
try {
    $net = @(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $ip | Where-Object AddressState -eq Preferred)
    if ($net.Count -eq 1) {
        $d.found = $true
        $d.prefix = $net[0].PrefixLength
        $interface = $net[0].InterfaceIndex
        $d.profile = [string](Get-NetConnectionProfile -InterfaceIndex $interface | Select-Object -First 1).NetworkCategory
        if ($d.profile -eq 'DomainAuthenticated') { $d.profile='Domain' }
    } else { $d.found=$false }
} catch {
    try { $d.found = [bool](Get-NetIPAddress -AddressFamily IPv4 | Where-Object IPAddress -eq $ip) } catch {}
}
if ($d.found) {
    try {
        $selected = @(Find-NetRoute -RemoteIPAddress '223.5.5.5' | Where-Object DestinationPrefix)
        if ($selected.Count -eq 1) { $d.sameRoute = ($selected[0].InterfaceIndex -eq $interface) }
    } catch {}
}
try { $d.service = ((Get-Service -Name MpsSvc).Status -eq 'Running') } catch {}
try {
    $d.otherFirewall = (@(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName FirewallProduct).Count -gt 0)
} catch {}
try {
    $d.listeners = @(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in $ports } |
        ForEach-Object {
            $proc=$null
            try { $proc = Get-Process -Id $_.OwningProcess } catch {}
            @{port=[int]$_.LocalPort; bind=$_.LocalAddress; path=[string]$proc.Path; exe=[string]$proc.ProcessName}
        })
} catch {}
if ($d.profile -in 'Private','Public','Domain') {
    try {
        $fw = Get-NetFirewallProfile -PolicyStore ActiveStore -Name $d.profile
        $d.fw = @{enabled=[string]$fw.Enabled; default=[string]$fw.DefaultInboundAction;
            inbound=[string]$fw.AllowInboundRules; local=[string]$fw.AllowLocalFirewallRules;
            log=[string]$fw.LogBlocked; excluded=[bool]($fw.DisabledInterfaceAliases -contains $net[0].InterfaceAlias)}
    } catch {}
}
# Query only prior blocked TCP traffic to the specific test listener on this PC.
$start=(Get-Date).AddHours(-2)
if ($d.found -and $d.elevated) {
    $xpath="*[System[(EventID=5152 or EventID=5157) and TimeCreated[timediff(@SystemTime) <= 7200000]]] and *[EventData[Data[@Name='DestAddress']='$ip' and Data[@Name='DestPort']='18443' and Data[@Name='Protocol']='6']]"
    try {
        $events=@(Get-WinEvent -LogName Security -FilterXPath $xpath -MaxEvents 200)
        $d.wfp=@(foreach ($e in $events) {
            $fields=@{}
            ([xml]$e.ToXml()).Event.EventData.Data | ForEach-Object { $fields[$_.Name]=$_.'#text' }
            if ($fields.Direction -eq '%%14592') { $fields.SourceAddress }
        })
    } catch {
        if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') { $d.wfp=@() }
    }
}
if ($d.fw.log -eq 'True') {
    try {
        $name=[Environment]::ExpandEnvironmentVariables($fw.LogFileName)
        $dir=Join-Path $env:SystemRoot 'System32\LogFiles\Firewall'
        if ([IO.Path]::GetDirectoryName($name) -eq $dir -and $name -like '*.log' -and
            !((Get-Item -LiteralPath $name).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            $tail=Get-Content -LiteralPath $name -Tail 5000
            $d.drops=@(foreach ($line in $tail) {
                $x=$line -split '\s+'
                if ($x.Count -ge 8 -and $x[2] -eq 'DROP' -and $x[3] -eq 'TCP' -and $x[5] -eq $ip -and
                    $x[7] -eq '18443' -and [datetime]::ParseExact(($x[0]+' '+$x[1]),'yyyy-MM-dd HH:mm:ss',$null) -ge $start) {
                    $x[4]
                }
            })
        }
    } catch {}
}
function Test-TargetPort($values) {
    foreach ($v in $values) {
        if ($v -in 'Any','*','443','8798','18443') { return $true }
        if ($v -match '^(\d+)-(\d+)$') {
            foreach ($p in $ports) { if ($p -ge [int]$Matches[1] -and $p -le [int]$Matches[2]) { return $true } }
        }
    }
    return $false
}
function Get-FilterMap($items, $query) {
    $map=@{}
    if ($items.Count) {
        $items | & $query | ForEach-Object { $map[$_.InstanceID] = $_ }
        foreach ($r in $items) { if (!$map.ContainsKey($r.InstanceID)) { throw 'Incomplete filter set' } }
    }
    return $map
}
if ($d.found -and $d.fw) {
    try {
        $items=@(Get-NetFirewallRule -PolicyStore ActiveStore -Enabled True -Direction Inbound)
        $pf=Get-FilterMap $items 'Get-NetFirewallPortFilter'
        $items=@(foreach ($r in $items) {
            $p=$pf[$r.InstanceID]
            if ($p.Protocol -in 'TCP','6','Any','256' -and (Test-TargetPort $p.LocalPort) -and
                $p.DynamicTransport -in 'Any','None','',$null) { $r }
        })
        $af=Get-FilterMap $items 'Get-NetFirewallApplicationFilter'
        $items=@(foreach ($r in $items) {
            $app=$af[$r.InstanceID]
            if ($app.Package -in 'Any','*','',$null -and ($app.Program -in 'Any','*' -or
                $app.Program -match '\\(pythonw?|caddy)\.exe$')) { $r }
        })
        $svc=Get-FilterMap $items 'Get-NetFirewallServiceFilter'
        $items=@($items | Where-Object { $svc[$_.InstanceID].Service -in 'Any','*','',$null })
        $addr=Get-FilterMap $items 'Get-NetFirewallAddressFilter'
        $alias=Get-FilterMap $items 'Get-NetFirewallInterfaceFilter'
        $type=Get-FilterMap $items 'Get-NetFirewallInterfaceTypeFilter'
        $sec=Get-FilterMap $items 'Get-NetFirewallSecurityFilter'
        $d.rules=@(foreach ($r in $items) {
            $k=$r.InstanceID
            $filter=$sec[$k]
            $limited = ($filter.Authentication -notin 'NotRequired','Any','',$null -or
                $filter.Encryption -notin 'NotRequired','Any','',$null -or
                [string]$filter.OverrideBlockRules -eq 'True' -or
                $filter.RemoteUser -notin 'Any','*','',$null -or $filter.RemoteMachine -notin 'Any','*','',$null -or
                $filter.LocalUser -notin 'Any','*','',$null -or
                (@($alias[$k].InterfaceAlias) -notcontains 'Any' -and @($alias[$k].InterfaceAlias) -notcontains $net[0].InterfaceAlias) -or
                [string]$type[$k].InterfaceType -notin 'Any','*','',$null -or
                @($pf[$k].RemotePort) -notcontains 'Any')
            @{action=[string]$r.Action; profiles=[string]$r.Profile; enforcement=[string]$r.EnforcementStatus;
              fromLocal=([string]$r.PolicyStoreSourceType -eq 'Local'); limited=$limited;
              program=[Environment]::ExpandEnvironmentVariables([string]$af[$k].Program);
              ports=@($pf[$k].LocalPort); local=@($addr[$k].LocalAddress); remote=@($addr[$k].RemoteAddress)}
        })
    } catch { $d.ruleReadError=$true }
}
$d | ConvertTo-Json -Depth 6 -Compress
'''
