#
# agent-dotnet-tree.ps1 -- choose and claim the build tree for one agent-dotnet command.
#
# agent-dotnet.sh and agent-dotnet.ps1 give each terminal its own tree under output/agent/<key>/,
# but one terminal can run two commands at once: an agent that puts a full test run in the
# background and goes on to build, or two subagents of one Claude session (they share its
# CLAUDE_CODE_SESSION_ID). The test host locks the assemblies that it loaded, so a build into the
# same tree fails with MSB3027 ("Bloom.dll ... locked by: testhost"), which reads as a real build
# break. Stopping a backgrounded test task does not stop its testhost.exe either, so an orphaned
# test host can hold the tree after nothing else uses it.
#
# So each command claims a tree before it builds:
#   1. A tree is in use while the agent-dotnet command whose Windows process id is in the tree's
#      agent-dotnet.owner file is alive, or while any process runs from the tree or names it on
#      its command line (a build's dotnet has -p:OutDir=<tree>/bin/ there; a test host runs from
#      <tree>/bin/).
#   2. A process that runs from the tree and whose parent has exited is an orphan of a command
#      that was stopped. Nothing can collect its results, so it is stopped, with its children.
#   3. The first tree of <base>, <base>-2, ... <base>-9 that is not in use is claimed by writing
#      the caller's process id into its owner file, and its path is printed on stdout. What this
#      script has to say goes to stderr, so that the caller can read the path alone.
#
# The caller deletes the owner file when its command ends, if the file still holds its process
# id. One that is killed leaves the file behind, naming a process that no longer runs, and the
# next command takes the tree over.
#
# Usage: agent-dotnet-tree.ps1 -BaseDir <output/agent/key> -OwnerPid <the wrapper's process id>
# Exits 1, printing nothing on stdout, when every tree is in use.
#
param(
    [Parameter(Mandatory = $true)][string]$BaseDir,
    [Parameter(Mandatory = $true)][int]$OwnerPid
)
$ErrorActionPreference = 'Stop'

$ownerFileName = 'agent-dotnet.owner'
$maxTrees = 9

function Write-Note([string]$text) {
    [Console]::Error.WriteLine("[agent-dotnet] $text")
}

# Paths compare in one form: forward slashes, lower case, ending in a slash, so that a tree's own
# path does not match its sibling's ("/agent/key/" is no prefix of "/agent/key-2/").
function ConvertTo-Comparable([string]$path) {
    $p = $path.Replace('\', '/').ToLowerInvariant()
    if (-not $p.EndsWith('/')) { $p += '/' }
    return $p
}

function Get-ProcessDescription($process) {
    return "$($process.Name) (pid $($process.ProcessId))"
}

function Test-ProcessAlive([int]$processId) {
    return $null -ne (Get-Process -Id $processId -ErrorAction SilentlyContinue)
}

# The live owner of a tree, as a process id, or $null when the tree has no owner file or the
# process that it names has exited.
function Get-LiveOwner([string]$tree) {
    $file = Join-Path $tree $ownerFileName
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    $text = (Get-Content -LiteralPath $file -Raw -ErrorAction SilentlyContinue)
    $ownerId = 0
    if ($text -and [int]::TryParse($text.Trim(), [ref]$ownerId) -and $ownerId -ne $OwnerPid -and (Test-ProcessAlive $ownerId)) {
        return $ownerId
    }
    return $null
}

# Writes the caller's process id into the tree's owner file, replacing any file that a killed
# command left. Only called while holding the mutex below, after Get-LiveOwner found no live owner.
function Register-Owner([string]$tree) {
    New-Item -ItemType Directory -Force -Path $tree | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $tree $ownerFileName), [string]$OwnerPid)
}

# Two commands that start at the same moment would both find a tree free and both claim it, so
# choosing and claiming happen under one mutex per base tree. Its name cannot hold a path, so it
# is made from a hash of the base tree's path.
$sha = [System.Security.Cryptography.SHA1]::Create()
$hash = -join ($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Comparable $BaseDir))) | ForEach-Object { $_.ToString('x2') })
$mutex = New-Object System.Threading.Mutex($false, "Local\agent-dotnet-tree-$hash")
try {
    [void]$mutex.WaitOne()
}
catch {
    # A helper that was killed while holding the mutex leaves it abandoned, and the wait then
    # throws although the mutex is now ours. PowerShell wraps the exception, so look inside.
    $inner = $_.Exception
    while ($inner -and -not ($inner -is [System.Threading.AbandonedMutexException])) { $inner = $inner.InnerException }
    if (-not $inner) { throw }
}
try {
    # Every other process, with its exe path and command line in the form that ConvertTo-Comparable
    # gives, so that each tree's checks below only compare strings. Taken under the mutex, so that a
    # command that claimed a tree before this helper got the mutex shows here or in its owner file.
    $processes = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine |
            Where-Object { $_.ProcessId -ne $PID -and $_.ProcessId -ne $OwnerPid } |
            ForEach-Object {
                [pscustomobject]@{
                    ProcessId       = [int]$_.ProcessId
                    ParentProcessId = [int]$_.ParentProcessId
                    Name            = $_.Name
                    Exe             = if ($_.ExecutablePath) { ConvertTo-Comparable $_.ExecutablePath } else { '' }
                    CommandLine     = if ($_.CommandLine) { ConvertTo-Comparable $_.CommandLine } else { '' }
                }
            })
    # Assigned one at a time, since agent-dotnet.ps1 runs this script in its own process, so that
    # $PID and $OwnerPid are often the same, and a hash literal refuses a duplicate key.
    $liveIds = @{}
    $liveIds[[int]$PID] = $true
    $liveIds[[int]$OwnerPid] = $true
    foreach ($p in $processes) { $liveIds[$p.ProcessId] = $true }

    $baseName = Split-Path -Leaf $BaseDir
    for ($n = 1; $n -le $maxTrees; $n++) {
        $tree = if ($n -eq 1) { $BaseDir } else { "$BaseDir-$n" }
        $treeName = Split-Path -Leaf $tree

        $owner = Get-LiveOwner $tree
        if ($null -ne $owner) {
            Write-Note "another agent-dotnet command (pid $owner) is using output/agent/$treeName, so this one does not build there."
            continue
        }

        # The processes that run from the tree or name it on their command line. @() because a
        # single match would otherwise be a bare object, whose Count is empty in Windows PowerShell.
        $prefix = ConvertTo-Comparable $tree
        $users = @($processes | Where-Object { $_.Exe.StartsWith($prefix) -or $_.CommandLine.Contains($prefix) })
        $orphans = @($users | Where-Object { $_.Exe.StartsWith($prefix) -and -not $liveIds.ContainsKey($_.ParentProcessId) })
        if ($orphans.Count -gt 0) {
            # taskkill writes to stderr when the process has exited meanwhile, which Windows
            # PowerShell would turn into a terminating error under 'Stop'.
            $ErrorActionPreference = 'Continue'
            foreach ($orphan in $orphans) {
                Write-Note "stopping $(Get-ProcessDescription $orphan), which runs from output/agent/$treeName although the command that started it has exited, and would lock the tree's files."
                & taskkill.exe /PID $orphan.ProcessId /T /F 2>&1 | Out-Null
            }
            # taskkill /T also stopped the orphans' children, which are among the users too.
            $orphanIds = @($orphans | ForEach-Object { $_.ProcessId })
            $stopped = @($users | Where-Object { $orphanIds -contains $_.ProcessId -or $orphanIds -contains $_.ParentProcessId })
            Wait-Process -Id ($stopped | ForEach-Object { $_.ProcessId }) -Timeout 5 -ErrorAction SilentlyContinue
            $ErrorActionPreference = 'Stop'
            $users = @($users | Where-Object { Test-ProcessAlive $_.ProcessId })
        }
        if ($users.Count -gt 0) {
            $names = ($users | ForEach-Object { Get-ProcessDescription $_ }) -join ', '
            Write-Note "another agent-dotnet command is using output/agent/$treeName ($names), so this one does not build there."
            continue
        }

        Register-Owner $tree
        if ($n -gt 1) {
            Write-Note "building in output/agent/$treeName instead of output/agent/$baseName. Its first build there compiles everything."
        }
        Write-Output $tree
        exit 0
    }

    Write-Note "*** every build tree from output/agent/$baseName to output/agent/$baseName-$maxTrees is in use by another agent-dotnet command, so this one cannot run. Wait for one of them to finish. ***"
    exit 1
}
finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
