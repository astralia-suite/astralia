# SHARED INTERACTIVE CONFIG: sourced by ~/.bashrc and ~/.zshrc.
# Must stay valid in both bash and zsh; shell-only parts live in those files.

# 1. ENVIRONMENT & PATH
export ASTRALIA_ROOT="$HOME/astralia-suite/astralia"
case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) export PATH="$HOME/.local/bin:$PATH" ;;
esac
export CRYPTOGRAPHY_OPENSSL_NO_LEGACY=1
CONDA_SRC="$HOME/miniconda3/etc/profile.d/conda.sh"
if [ -n "$ZSH_VERSION" ]; then _sh=zsh; else _sh=bash; fi

# 2. FUNCTIONS
fetch() { command -v fastfetch &>/dev/null && fastfetch; }
message() {
  printf '\e[35m'
  cat <<'EOF' | sed 's/^/      /'

    __ __                     _
   / //_/   ___     ____ _   (_)  ____     ____ _
  / ,<     / _ \   / __ `/  / /  / __ \   / __ `/
 / /| |   /  __/  / /_/ /  / /  / / / /  / /_/ /
/_/ |_|   \___/   \__, /  /_/  /_/ /_/   \__, /
                    /_/                 /____/

EOF
  printf '\e[0m'
}
greet() { [[ -z "$TERM_PROGRAM" && -z "$TERMINAL_EMULATOR" && -z "$NVIM" ]] && { message; fetch; }; }
clear() { command clear 2>/dev/null || printf '\033[H\033[2J\033[3J'; greet; }
clearpycache() { find . -type d -name "__pycache__" -exec rm -rf {} +; }
own() { sudo chown -R "$USER" "$1"; }
run() {
  local filename="$1" compiler="g++"
  [[ "$filename" == *.c ]] && compiler="gcc"
  "$compiler" "$filename" -o main && ./main
}
[[ -f "$CONDA_SRC" ]] && conda() { unset -f conda; source "$CONDA_SRC" && conda "$@"; }
_cached_init() { # <tool> <args…>: source the tool's init output, cached until the binary changes
  local bin f="$HOME/.cache/$_sh/$1.$_sh"
  bin=$(command -v "$1") || return
  [[ $f -nt $bin ]] || { mkdir -p "${f%/*}"; "$@" >| "$f"; }
  source "$f"
}

# 3. ALIASES
alias grep="grep --color=auto"
alias ls="ls --color=auto"

# 4. AUR HELPER ALIASES (paru preferred, yay as fallback)
_aur() {
  local h
  if command -v paru &>/dev/null; then h=paru
  elif command -v yay &>/dev/null; then h=yay
  else echo "_aur: neither paru nor yay is installed" >&2; return 127
  fi
  # capitalize the first letter (syu -> -Syu) in a way both bash and zsh accept
  local op=$1; shift
  "$h" "-$(printf %s "${op%"${op#?}"}" | tr a-z A-Z)${op#?}" "$@"
}
for _a in \
  q qdt qdtq qe qeq qi qiq qm qmq qq qs qsq \
  r rcs rns \
  s si ss sy syu
do
  alias "$_a"="_aur $_a"
done

# 5. GIT ALIASES & FUNCTIONS ("alias=git subcommand" pairs; a plain list so it works in both bash and zsh)
for _a in \
  "ga=add" \
  "gaa=add -A" \
  "gb=branch" \
  "gcm=commit -m" \
  "gco=checkout" \
  "gd=diff" \
  "glog=log --oneline --graph --decorate" \
  "gp=push" \
  "gpr=pull --rebase" \
  "gs=status"
do
  alias "${_a%%=*}=git ${_a#*=}"
done
unset _a
gf() {
  git add -A
  git commit -m update
  git push
}

# 6. NOGLOB: alias every script in scripts/ that has "# noglob" on line 2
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

# 7. STARTUP EXECUTION
greet

# 8. EXTERNAL TOOL INITIALIZATION
_cached_init starship init "$_sh" --print-full-init
_cached_init zoxide init "$_sh" --cmd cd
unset -f _cached_init
unset _sh
