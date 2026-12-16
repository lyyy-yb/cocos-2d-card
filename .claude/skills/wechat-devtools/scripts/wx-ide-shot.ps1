# wx-ide-shot.ps1 - fallback: capture the WeChat DevTools IDE window by title.
# NOTE: keep this file pure ASCII. PowerShell 5.1 on Chinese Windows reads UTF-8
# scripts as GBK and corrupts non-ASCII string literals (2026-12-16 hit in practice).
# The IDE window title is the PROJECT NAME ("sanguo"), not the tool name.
param([string]$Out = 'E:\youxiworkspace\_tmp\wx-ide-window.png')

Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WShot {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  public struct R { public int L, T, Rt, B; }

  public static string Find() {
    string found = null;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int len = GetWindowTextLength(h);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(h, sb, len + 1);
      var t = sb.ToString();
      if (t.IndexOf("sanguo", StringComparison.Ordinal) >= 0) {
        R r; GetWindowRect(h, out r);
        found = t + "|" + r.L + "," + r.T + "," + r.Rt + "," + r.B;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found ?? "NOT-FOUND";
  }

  public static string Shot(string file) {
    string f = Find();
    if (f == "NOT-FOUND") return "NOT-FOUND";
    var parts = f.Split('|')[1].Split(',');
    int l = int.Parse(parts[0]), t = int.Parse(parts[1]);
    int rt = int.Parse(parts[2]), b = int.Parse(parts[3]);
    var bmp = new System.Drawing.Bitmap(rt - l, b - t);
    var g = System.Drawing.Graphics.FromImage(bmp);
    g.CopyFromScreen(l, t, 0, 0, bmp.Size);
    bmp.Save(file);
    return "SAVED " + f;
  }
}
'@

$result = [WShot]::Shot($Out)
Write-Output $result
