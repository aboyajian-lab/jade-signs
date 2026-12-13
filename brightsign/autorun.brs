' ============================================================================
'  Jade URL Player - BrightSign autorun.brs  (v10, 2026-11-12)
'
'  Shows the street sign page full screen on a BrightSign LS425 (OS 9.0.x).
'  The player must have been FACTORY RESET after Rockbot (see README).
'
'  FILES ON THE CARD (all on the card itself, not in a folder)
'    autorun.brs         this file, named exactly that
'    wifi-name.txt       optional: the Wi-Fi network name, nothing else
'    wifi-password.txt   optional: the Wi-Fi password, nothing else
'    dws-password.txt    optional: password for the player's status page
'                        (letters and numbers only), user name: admin
'    offline\            optional folder: a copy of the street page that plays
'                        when the player starts with no connection
'
'  To change Wi-Fi or a password later: replace the text file (status page,
'  SD tab, Upload) and restart the player. The script notices the change.
'
'  The script writes jade-status.txt (every start) and jade-dws-log.txt (when
'  the status page password is applied). Neither contains a password.
'
'  WITH NO CONNECTION
'    - A page that is already playing keeps playing. Nothing here reloads it.
'    - If the page cannot load at start-up, the copy in offline\ plays after
'      three tries. That copy switches itself to the live page when the
'      connection returns.
'
'  Every command used here is either used the same way by the software that
'  ran on this player before, or comes from BrightSign's documentation
'  examples.
' ============================================================================

function JadeSettings()
    s = CreateObject("roAssociativeArray")
    s["version"] = "v10"
    s["url"] = "https://aboyajian-lab.github.io/jade-signs/street.html?fit=fill"
    s["offline_url"] = "file:///sd:/offline/street.html?fit=fill"
    s["offline_file"] = "sd:/offline/street.html"
    s["video_mode"] = "1920x1080x60p"
    s["max_failures"] = 20
    s["dws_port"] = 80
    s["dws_config_ver"] = "jade-dws-v4"
    s["wifi_config_ver"] = "jade-wifi-v1"
    return s
end function

sub Main()
    cfg = JadeSettings()

    ApplyVideoMode(cfg)
    wifiNote = ApplyWifi(cfg)
    dwsNote = ApplyStatusPagePassword(cfg)
    haveOffline = FileHasText(cfg["offline_file"])
    WriteStatus(cfg, wifiNote, dwsNote, haveOffline)

    mp = CreateObject("roMessagePort")
    widget = MakeWidget(cfg["url"], mp)
    failures = 0

    while true
        msg = wait(0, mp)
        if type(msg) = "roHtmlWidgetEvent" then
            data = msg.GetData()
            if type(data) = "roAssociativeArray" then
                if data.DoesExist("reason") then
                    if data.reason = "load-error" then
                        ' The page did not load: no connection yet, or the clock is not set yet.
                        failures = failures + 1
                        if failures >= cfg["max_failures"] then
                            RebootSystem()
                        end if
                        if haveOffline and (failures mod 3) = 0 then
                            ' Third miss in a row: play the copy on the card.
                            widget = invalid
                            widget = MakeWidget(cfg["offline_url"], mp)
                        else
                            sleep(15000)
                            widget = invalid
                            widget = MakeWidget(cfg["url"], mp)
                        end if
                    else if data.reason = "load-finished" then
                        failures = 0
                    end if
                end if
            end if
        end if
    end while
end sub

function MakeWidget(url, mp)
    vm = CreateObject("roVideoMode")
    w = vm.GetResX()
    h = vm.GetResY()
    vm = invalid
    if w < 16 or h < 16 then
        w = 1920
        h = 1080
    end if

    rect = CreateObject("roRectangle", 0, 0, w, h)
    widgetConfig = CreateObject("roAssociativeArray")
    widgetConfig["url"] = url
    widgetConfig["port"] = mp
    widget = CreateObject("roHtmlWidget", rect, widgetConfig)
    widget.Show()
    return widget
end function

' The sign's LED processor was fed 1920x1080 at 60 by the previous software.
' Set the same output once. On this player a real change restarts the script
' one time; the saved flag makes sure it is only ever attempted once.
sub ApplyVideoMode(cfg)
    wanted = cfg["video_mode"]
    if wanted = "" then return
    reg = CreateObject("roRegistrySection", "jade")
    if reg.Read("vmode") = wanted then return
    reg.Write("vmode", wanted)
    reg.Flush()
    reg = invalid
    vm = CreateObject("roVideoMode")
    ok = vm.SetMode(wanted)
    vm = invalid
end sub

' Joins the Wi-Fi network named in wifi-name.txt with the password in
' wifi-password.txt. Same three calls as BrightSign's documented example.
' Done once per name/password; the player remembers the network after that.
' Returns a short note for jade-status.txt.
function ApplyWifi(cfg)
    ssid = FirstLine(ReadAsciiFile("sd:/wifi-name.txt"))
    pass = FirstLine(ReadAsciiFile("sd:/wifi-password.txt"))
    if len(ssid) = 0 then return "no wifi-name.txt on the card, so Wi-Fi was left as it is"

    marker = cfg["wifi_config_ver"] + "-" + TextMark(ssid) + "-" + TextMark(pass)
    reg = CreateObject("roRegistrySection", "jade")
    if reg.Read("wificfg") = marker then return "network [" + ssid + "] is saved in the player"
    if reg.Read("wifitry") = marker then return "the Wi-Fi step for [" + ssid + "] was started once before and did not finish, so it was skipped"

    ' Mark the attempt first, so a failure here can never repeat on every start.
    reg.Write("wifitry", marker)
    reg.Flush()

    wifi = CreateObject("roNetworkConfiguration", 1)
    if type(wifi) <> "roNetworkConfiguration" then return "this player reports no Wi-Fi hardware, so Wi-Fi was not set"
    wifi.SetWiFiESSID(ssid)
    if len(pass) > 0 then wifi.SetWiFiPassphrase(pass)
    wifi.Apply()
    wifi = invalid

    reg.Write("wificfg", marker)
    reg.Flush()
    reg = invalid
    return "network [" + ssid + "] was saved on this start (password length " + IntToText(len(pass)) + ")"
end function

' Sets the status page (BrightSign "Diagnostic Web Server") to the password in
' dws-password.txt. Same calls, in the same order, as BrightSign's documented
' example. Done once per password; the player restarts once afterwards.
' Returns a short note for jade-status.txt.
function ApplyStatusPagePassword(cfg)
    pw = CleanPassword(ReadAsciiFile("sd:/dws-password.txt"))
    if len(pw) = 0 then return "no dws-password.txt on the card, so the status page was left as it is"

    marker = cfg["dws_config_ver"] + "-" + TextMark(pw)
    reg = CreateObject("roRegistrySection", "jade")
    if reg.Read("dwscfg") = marker then return "your password is applied"
    if reg.Read("dwstry") = marker then return "the password step was started once before and did not finish, so it was skipped"

    ' Mark the attempt first. If anything below fails, the next start skips
    ' this step instead of failing again, and the sign still plays.
    reg.Write("dwstry", marker)
    reg.Flush()

    nl = chr(10)
    logFile = "sd:/jade-dws-log.txt"
    txt = "Jade status page setup (" + cfg["version"] + ")" + nl
    txt = txt + "password length read from dws-password.txt: " + IntToText(len(pw)) + nl
    WriteAsciiFile(logFile, txt + "step 1 of 4 started (set password)" + nl)

    nc = CreateObject("roNetworkConfiguration", 0)
    dwsConfig = CreateObject("roAssociativeArray")
    dwsConfig["port"] = cfg["dws_port"]
    dwsConfig["open"] = pw
    rebootRequired = nc.SetupDWS(dwsConfig)
    txt = txt + "step 1 of 4 done (set password)" + nl
    WriteAsciiFile(logFile, txt + "step 2 of 4 started (apply)" + nl)

    nc.Apply()
    nc = invalid
    txt = txt + "step 2 of 4 done (apply)" + nl
    WriteAsciiFile(logFile, txt + "step 3 of 4 started (save enabled flag)" + nl)

    netreg = CreateObject("roRegistrySection", "networking")
    netreg.Write("dwse", "yes")
    netreg.Flush()
    netreg = invalid
    txt = txt + "step 3 of 4 done (save enabled flag)" + nl

    reg.Write("dwscfg", marker)
    reg.Flush()
    reg = invalid
    txt = txt + "step 4 of 4: restarting the player once so the password takes effect" + nl
    WriteAsciiFile(logFile, txt)

    RebootSystem()
    return "restarting"
end function

sub WriteStatus(cfg, wifiNote, dwsNote, haveOffline)
    nl = chr(10)
    txt = "Jade player status" + nl
    txt = txt + "script: " + cfg["version"] + nl
    txt = txt + "page: " + cfg["url"] + nl
    if haveOffline then
        txt = txt + "copy on the card for starts with no connection: yes" + nl
    else
        txt = txt + "copy on the card for starts with no connection: none" + nl
    end if
    txt = txt + "Wi-Fi: " + wifiNote + nl
    txt = txt + "status page: " + dwsNote + nl
    txt = txt + "wired address at start-up (blank = none yet): " + AddressOf(0) + nl
    txt = txt + "Wi-Fi address at start-up (blank = none yet): " + AddressOf(1) + nl

    netreg = CreateObject("roRegistrySection", "networking")
    ru = netreg.Read("ru")
    if ru = "" then
        txt = txt + "recovery address saved in the player: none" + nl
    else
        txt = txt + "recovery address saved in the player: " + ru + nl
    end if
    txt = txt + "status page enabled flag: " + netreg.Read("dwse") + nl
    netreg = invalid

    WriteAsciiFile("sd:/jade-status.txt", txt)
end sub

' Address of the wired (0) or Wi-Fi (1) connection, or "" when there is none.
function AddressOf(interfaceNumber)
    result = ""
    nc = CreateObject("roNetworkConfiguration", interfaceNumber)
    if type(nc) = "roNetworkConfiguration" then
        configuration = nc.GetCurrentConfig()
        if type(configuration) = "roAssociativeArray" then
            if configuration.DoesExist("ip4_address") then result = configuration.ip4_address
        end if
    end if
    nc = invalid
    return result
end function

function FileHasText(path)
    raw = ReadAsciiFile(path)
    if raw = invalid then return false
    return len(raw) > 0
end function

' First line of a text file, without the line break or spaces around it.
function FirstLine(raw)
    if raw = invalid then return ""
    t = raw
    p = instr(1, t, chr(10))
    if p > 0 then t = left(t, p - 1)
    p = instr(1, t, chr(13))
    if p > 0 then t = left(t, p - 1)
    return t.trim()
end function

' Keeps only letters and numbers (drops spaces, line breaks, anything Notepad adds).
function CleanPassword(raw)
    allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    out = ""
    if raw = invalid then return out
    n = len(raw)
    for i = 1 to n
        ch = mid(raw, i, 1)
        if len(ch) = 1 then
            if instr(1, allowed, ch) > 0 then out = out + ch
        end if
    end for
    return out
end function

' A short number worked out from a piece of text, so a changed name or password
' is applied again without the text itself being stored anywhere.
function TextMark(t)
    allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 !#$%&()*+,-./:;<=>?@[]^_{|}~"
    total = 7
    n = len(t)
    for i = 1 to n
        total = (total * 31 + instr(1, allowed, mid(t, i, 1))) mod 1000003
    end for
    return IntToText(total)
end function

function IntToText(n)
    return stri(n).trim()
end function
