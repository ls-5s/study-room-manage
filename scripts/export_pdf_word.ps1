# Export DOCX to PDF via WPS COM (KWPS.Application), refreshing TOC & fields
# and writing back the updated DOCX so Word/WPS opens with fresh page numbers.
param(
    [string]$Docx = "C:\Users\11385\Desktop\bj\docs\论文终稿\论文终稿.docx",
    [string]$Pdf  = "C:\Users\11385\Desktop\bj\docs\论文终稿\论文终稿.pdf"
)

$ErrorActionPreference = "Stop"

# Ensure user-installed STXingkai.ttf / STZhongsong.ttf (if present) are loaded into the GDI font table for WPS
$userFonts = @(
    (Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Fonts\STXingkai.ttf"),
    (Join-Path $env:LOCALAPPDATA "Microsoft\Windows\Fonts\STZhongsong.ttf")
) | Where-Object { Test-Path $_ }

if ($userFonts.Count -gt 0) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class FontLoader {
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
    public static extern int AddFontResourceW(string lpFileName);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint Msg, UIntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
"@ -ErrorAction SilentlyContinue
    $anyAdded = $false
    foreach ($fontPath in $userFonts) {
        if ([FontLoader]::AddFontResourceW($fontPath) -gt 0) {
            $anyAdded = $true
        }
    }
    if ($anyAdded) {
        $res = [UIntPtr]::Zero
        [FontLoader]::SendMessageTimeoutW([IntPtr]0xffff, 0x001D, [UIntPtr]::Zero, [IntPtr]::Zero, 0x0002, 500, [ref]$res) | Out-Null
    }
}

Get-Process wps, wpspdf -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

$stamp = Get-Date -Format "HHmmssfff"
$tmpDocx = Join-Path $env:TEMP ("thesis_" + $stamp + ".docx")
$tmpPdf  = Join-Path $env:TEMP ("thesis_" + $stamp + ".pdf")
Copy-Item -Force $Docx $tmpDocx

$wps = $null
$doc = $null
try {
    $wps = New-Object -ComObject KWPS.Application
    $wps.Visible = $true
    $wps.DisplayAlerts = 0
    $doc = $wps.Documents.Open($tmpDocx)
    Start-Sleep -Seconds 2

    for ($pass = 1; $pass -le 2; $pass++) {
        try { $doc.Repaginate() } catch { }
        Start-Sleep -Milliseconds 600
        try { $doc.Fields.Update() | Out-Null } catch { }
        Start-Sleep -Milliseconds 400
        try {
            if ($doc.TablesOfContents.Count -gt 0) {
                $doc.TablesOfContents.Item(1).Update() | Out-Null
            }
        } catch { }
        Start-Sleep -Milliseconds 800
    }
    try { $doc.Repaginate() } catch { }
    Start-Sleep -Milliseconds 500

    $doc.Save()
    $doc.ExportAsFixedFormat($tmpPdf, 17)
    Start-Sleep -Seconds 2

    if ((Test-Path $tmpPdf) -and ((Get-Item $tmpPdf).Length -gt 0)) {
        Copy-Item -Force $tmpPdf $Pdf
        # Terminate WPS processes cleanly without blocking on COM Quit/Close UI prompts
        $doc = $null
        $wps = $null
        Get-Process wps, wpspdf -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 800
        Copy-Item -Force $tmpDocx $Docx
        Write-Output ("EXPORT_OK pdf=" + (Get-Item $Pdf).Length + " docx=" + (Get-Item $Docx).Length)
    } else {
        throw "Export failed: PDF not created."
    }
}
finally {
    Get-Process wps, wpspdf -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Remove-Item $tmpDocx -Force -ErrorAction SilentlyContinue
    Remove-Item $tmpPdf -Force -ErrorAction SilentlyContinue
}
