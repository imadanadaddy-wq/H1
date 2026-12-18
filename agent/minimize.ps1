param([string]$H)
# Minimizes the given MapleStory windows and nothing else (pc_care.py starts this as administrator, only on a PC that does not ask first).
Add-Type @"
using System; using System.Runtime.InteropServices;
public class VcwMin { [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); }
"@
foreach ($x in ($H -split ',')) {
  $w = [IntPtr][int64]$x; $p = [uint32]0; [void][VcwMin]::GetWindowThreadProcessId($w, [ref]$p)
  if ($p -and (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName -like 'MapleStory*') { [void][VcwMin]::ShowWindowAsync($w, 7) }
}
