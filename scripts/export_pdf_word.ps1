# Export DOCX to PDF via WPS COM (KWPS.Application), refreshing TOC & fields
# and writing back the updated DOCX so Word/WPS opens with fresh page numbers.
param(
    [string]$Docx = "C:\Users\11385\Desktop\bj\docs\论文终稿\论文终稿.docx",
    [string]$Pdf  = "C:\Users\11385\Desktop\bj\docs\论文终稿\论文终稿.pdf"
)

$ErrorActionPreference = "Stop"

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

    try { $doc.Close(0) } catch { }
    $doc = $null
    try { $wps.Quit() } catch { }
    $wps = $null
    Start-Sleep -Milliseconds 500

    if (Test-Path $tmpPdf) {
        Copy-Item -Force $tmpDocx $Docx
        Copy-Item -Force $tmpPdf $Pdf
        Write-Output ("EXPORT_OK pdf=" + (Get-Item $Pdf).Length + " docx=" + (Get-Item $Docx).Length)
    } else {
        throw "Export failed: PDF not created."
    }
}
finally {
    if ($doc -ne $null) { try { $doc.Close(0) } catch { } }
    if ($wps -ne $null) { try { $wps.Quit() } catch { } }
    Remove-Item $tmpDocx -Force -ErrorAction SilentlyContinue
    Remove-Item $tmpPdf -Force -ErrorAction SilentlyContinue
}
