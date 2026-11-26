# NOGLOB: alias every script in scripts/ that has "# noglob" on line 2
# (name comes from the filename, so renaming a script needs no other edit)
# zsh: the alias uses the built-in `noglob` precommand modifier.
# bash: there is no `noglob` (and `set -f` means NO_RCS in zsh, so this form is bash-only);
# the alias runs `set -f` before bash expands the arguments and _noglob turns globbing back on.

[ -z "$ZSH_VERSION" ] && _noglob() { command "$@"; local s=$?; set +f; return $s; }

_noglob_setup() {
    local f l ng
    if [ -n "$ZSH_VERSION" ]; then
        setopt localoptions nullglob
    else
        ng=$(shopt -p nullglob)
        shopt -s nullglob
    fi
    for f in "$ASTRALIA_ROOT/scripts/"*; do
        [[ -f $f && -x $f ]] || continue
        { IFS= read -r l; IFS= read -r l; } < "$f"
        [[ $l == "# noglob" ]] || continue
        if [ -n "$ZSH_VERSION" ]; then
            alias "${f##*/}"="noglob ${f##*/}"
        else
            alias "${f##*/}"="set -f; _noglob ${f##*/}"
        fi
    done
    [ -n "$ng" ] && eval "$ng"
    return 0
}
_noglob_setup
unset -f _noglob_setup
