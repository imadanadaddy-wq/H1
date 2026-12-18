param([int]$Wait = 90)
# Discord app on this PC: presses ONLY the approval (OAuth) button of the dialog that names Violet. It reads no chats and prints no names.
# Output (last line): APPROVED | NO_APP (Discord is not running) | NO_WINDOW (no approval dialog came up)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$E = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]; $C = [System.Windows.Automation.ControlType]
function Is($prop, $value) { New-Object System.Windows.Automation.PropertyCondition($prop, $value) }
# "Authorize" and its two Korean names (written as codes: PowerShell 5.1 reads this file as ANSI)
$names = 'Authorize', ([string][char]0xC2B9 + [char]0xC778), ([string][char]0xC778 + [char]0xC99D)
$any = New-Object System.Windows.Automation.OrCondition([System.Windows.Automation.Condition[]]($names | ForEach-Object { Is $E::NameProperty $_ }))
$button = New-Object System.Windows.Automation.AndCondition((Is $E::ControlTypeProperty $C::Button), $any)
$text = Is $E::ControlTypeProperty $C::Text
$walk = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$end = (Get-Date).AddSeconds($Wait)
do {
  $app = @(Get-Process Discord -ErrorAction SilentlyContinue)
  foreach ($p in ($app | Where-Object { $_.MainWindowHandle -ne 0 })) {
    try {
      $found = @($E::FromHandle($p.MainWindowHandle).FindAll($T::Descendants, $button))
      for ($k = $found.Count - 1; $k -ge 0; $k--) {        # the newest dialog is the last one
        $d = $found[$k]
        for ($i = 0; $i -lt 8 -and $d; $i++) {
          $words = @($d.FindAll($T::Descendants, $text))
          if ($words.Count -gt 60) { break }               # bigger than a dialog: that is the app itself, stop climbing
          if (@($words | Where-Object { $_.Current.Name -match 'violet' }).Count) {
            if ($found[$k].Current.IsEnabled) { $found[$k].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); 'APPROVED'; exit 0 }
            break
          }
          $d = $walk.GetParent($d)
        }
      }
    } catch { }                                            # the window changed while we looked: look again
  }
  Start-Sleep -Milliseconds 700
} while ((Get-Date) -lt $end)
if ($app.Count) { 'NO_WINDOW' } else { 'NO_APP' }
exit 4
