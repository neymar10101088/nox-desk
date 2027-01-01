# Limit test input to a native dialog in the isolated Nox Desk test process.
param(
  [Parameter(Mandatory)][int]$AppProcess,
  [Parameter(Mandatory)][ValidateSet('Cancel','No','Yes')][string]$Choice
)
$ErrorActionPreference = 'Stop'
$process = Get-Process -Id $AppProcess -ErrorAction Stop
if ($process.Path -ne $env:NOX_TARGET -or $process.Name -ne 'NoxDesk') { throw 'Not the test application' }
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NoxDialogTest {
  [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h,int id);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int id);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder value,int count);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,int message,IntPtr id,IntPtr button);
  public static bool Answer(IntPtr owner, int pid, int choice) {
    if(owner==IntPtr.Zero)return false;
    var dialog=GetLastActivePopup(owner);
    int process;
    GetWindowThreadProcessId(dialog,out process);
    var type=new StringBuilder(64);
    GetClassName(dialog,type,type.Capacity);
    if(dialog==owner || process!=pid || type.ToString()!="#32770" || !IsWindowVisible(dialog))return false;
    var button=GetDlgItem(dialog,choice);
    if(button==IntPtr.Zero || !IsWindowEnabled(button) || !IsWindowVisible(button))return false;
    return PostMessage(dialog,0x111,new IntPtr(choice),button);
  }
}
'@
$button = @{Cancel=2; Yes=6; No=7}[$Choice]
$end = [DateTime]::UtcNow.AddSeconds(4)
while (-not $process.HasExited -and [DateTime]::UtcNow -lt $end) {
  $process.Refresh()
  if ([NoxDialogTest]::Answer($process.MainWindowHandle,$AppProcess,$button)) {
    Write-Output ("Native dialog checked: " + $Choice)
    exit 0
  }
  Start-Sleep -Milliseconds 80
}
throw "No matching native test dialog for $Choice"
