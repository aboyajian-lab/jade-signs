' Unpacks autorun.zip onto the card and restarts the player.
' BrightSign runs this file (and only this file) straight out of autorun.zip.
' Same calls as BrightSign's documented roBrightPackage example.
Sub Main()
    package = CreateObject("roBrightPackage", "SD:/autorun.zip")
    package.Unpack("SD:/")
    package = invalid
    DeleteFile("SD:/autozip.brs")
    ok = MoveFile("SD:/autorun.zip", "SD:/autorun.zip_invalid")
    if not ok then DeleteFile("SD:/autorun.zip")
    a = RebootSystem()
End Sub
