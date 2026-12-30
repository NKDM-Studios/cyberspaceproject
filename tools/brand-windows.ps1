# Windows' own resource editor, applied to the disposable build copy only.
param([Parameter(Mandatory=$true)][string]$Copy, [Parameter(Mandatory=$true)][string]$Resources)
$ErrorActionPreference='Stop'
if ([IO.Path]::GetFileName($Copy) -ne 'cyberspace-runtime.exe' -or
    [IO.Path]::GetDirectoryName($Copy) -ne [IO.Path]::GetDirectoryName($Resources)) { throw 'Expected build copy' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ResourceEditor {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool UpdateResource(IntPtr handle, IntPtr kind, IntPtr id, ushort language, byte[] bytes, uint size);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool EndUpdateResource(IntPtr handle, bool discard);
}
'@
$items = Get-Content -LiteralPath $Resources -Encoding UTF8 -Raw | ConvertFrom-Json
$h = [ResourceEditor]::BeginUpdateResource($Copy,$false)
if ($h -eq [IntPtr]::Zero) { throw [ComponentModel.Win32Exception]::new() }
$discard = $true
try {
  foreach ($item in $items) {
    $b = [Convert]::FromBase64String($item.value)
    if (![ResourceEditor]::UpdateResource($h,[IntPtr][int]$item.kind,[IntPtr][int]$item.id,1033,$b,$b.Length)) {
      throw [ComponentModel.Win32Exception]::new()
    }
  }
  $discard = $false
} finally {
  if (![ResourceEditor]::EndUpdateResource($h,$discard)) { throw [ComponentModel.Win32Exception]::new() }
}
