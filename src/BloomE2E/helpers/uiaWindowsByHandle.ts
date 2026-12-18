// PowerShell, shared by the helpers that drive Bloom's native windows over Windows UI Automation,
// that finds a process's windows by their window handles rather than by walking UI Automation's
// tree.
//
// On a busy machine, UI Automation's tree leaves out things that are showing: the root element's
// children lack an open dialog, and a dialog's descendants lack its controls, sometimes for a
// minute and more, while AutomationElement.FromHandle on the same windows finds them at once. Win32
// (EnumWindows, EnumChildWindows) lists every window, so these functions list the windows by handle
// and give the UI Automation element of each. A dialog that another window owns is a top-level
// window in Win32, so TopLevelWindowsOf finds it whether or not UI Automation shows it inside its
// owner. Each WinForms control, and each control of a plain Win32 dialog (a message box's text and
// buttons), is a window of its own, so WindowsInside finds them. A common file dialog and a WebView2
// have parts with no window of their own, which only the tree reaches: a helper still searches the
// tree inside such a window, once it has found the window by handle.
//
// The script that includes this must have loaded UIAutomationClient first. It defines:
// - TopLevelWindowsOf $processId: the elements of the process's visible top-level windows.
// - WindowsInside $element: the elements of the visible windows inside the element's window, at any
//   depth. A window is visible only when every window that contains it is, so the controls of a
//   page or panel that is not showing, which WinForms keeps hidden, are left out. With -Direct,
//   only the windows whose parent is the element's window.
// - TopLevelWindowWithId $processId $id: the process's top-level window whose UI Automation id is
//   $id (a WinForms form's Name), or $null.
// - ControlWithId $controls $id [$controlType]: the element in $controls (a list that WindowsInside
//   gave) whose UI Automation id is $id (a WinForms control's Name, or a Win32 control's id), and,
//   when $controlType is given, whose control type is that one; or $null. A script that looks for
//   several controls lists them once and passes the list to each lookup.
// A window that closes while it is being listed is left out.
export const kUiaWindowsByHandle = `
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class BloomUiaWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  public static List<IntPtr> TopLevel(int pid) {
    var found = new List<IntPtr>();
    EnumWindows((h, l) => {
      int p; GetWindowThreadProcessId(h, out p);
      if (p == pid && IsWindowVisible(h)) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  const uint GA_PARENT = 1;
  public static List<IntPtr> Inside(IntPtr parent, bool directOnly) {
    var found = new List<IntPtr>();
    EnumChildWindows(parent, (h, l) => {
      if (IsWindowVisible(h) && (!directOnly || GetAncestor(h, GA_PARENT) == parent)) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
function ElementOf($handle) {
  try {
    $element = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $null = $element.Current.AutomationId
    return $element
  }
  catch [System.Windows.Automation.ElementNotAvailableException] { return $null }
}
function TopLevelWindowsOf($processId) {
  foreach ($handle in [BloomUiaWindows]::TopLevel([int]$processId)) {
    $window = ElementOf $handle
    if ($window) { $window }
  }
}
function WindowsInside($element, [switch]$Direct) {
  foreach ($handle in [BloomUiaWindows]::Inside([IntPtr]$element.Current.NativeWindowHandle, [bool]$Direct)) {
    $control = ElementOf $handle
    if ($control) { $control }
  }
}
function TopLevelWindowWithId($processId, $id) {
  foreach ($window in TopLevelWindowsOf $processId) {
    if ($window.Current.AutomationId -eq $id) { return $window }
  }
  return $null
}
function ControlWithId($controls, $id, $controlType = $null) {
  foreach ($control in $controls) {
    if ($control.Current.AutomationId -ne $id) { continue }
    if ($controlType -and $control.Current.ControlType -ne $controlType) { continue }
    return $control
  }
  return $null
}
`;
