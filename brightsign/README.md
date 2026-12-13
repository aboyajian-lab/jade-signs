# brightsign/

`autorun.zip` is what the street sign's BrightSign player (LS425, serial 26G3AU003629) installs
when it is set up or set up again from BrightSign Control (bsn.cloud, network "The Jade",
setup file "Jade Street Sign", publishing mode CMS URL):

    https://aboyajian-lab.github.io/jade-signs/brightsign/autorun.zip

It holds one file, `autorun.brs` (the same file as `autorun.brs` beside it, kept readable here).
The script opens `street.html?fit=fill` full screen. It contains no passwords: Wi-Fi and the
status page password are already saved inside the player.

To change the player's script: replace `autorun.brs`, rebuild `autorun.zip` with that one file
at the top level (not in a folder), push, then use Reprovision for the player in BrightSign Control.
