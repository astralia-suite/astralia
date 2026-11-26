# SHARED LOGIN CONFIG: sourced by ~/.bash_profile and ~/.zprofile.
# Must stay valid in both bash and zsh.

# tty-greet: on a real tty (1-6) with no graphical session yet.
# No `exec`: quitting the picker leaves you in the shell; a started session replaces it.
if [ -z "$DISPLAY" ] && [ -z "$WAYLAND_DISPLAY" ] && [ -n "$XDG_VTNR" ] && [ "$XDG_VTNR" -le 6 ] && command -v tty-greet >/dev/null; then
    tty-greet
fi
