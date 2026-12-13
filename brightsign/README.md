# brightsign/

`autorun.zip` is what the street sign's BrightSign player (LS425, serial 26G3AU003629) installs
when it is set up or set up again from BrightSign Control (bsn.cloud, network "The Jade",
setup file "Jade Street Sign", publishing mode CMS URL):

    https://aboyajian-lab.github.io/jade-signs/brightsign/autorun.zip

It holds two files: `autorun.brs` (the script, same as the copy beside it) and `autozip.brs`, the small unpack script BrightSign requires inside every autorun.zip. Without `autozip.brs` the player downloads the zip, cannot open it, and starts setup over in a loop (2026-12-12).
The script opens `street.html?fit=fill` full screen. It contains no passwords: Wi-Fi and the
status page password are already saved inside the player.

To change the player's script: replace `autorun.brs`, rebuild `autorun.zip` with both files
at the top level (not in a folder), push, then use Reprovision for the player in BrightSign Control.
