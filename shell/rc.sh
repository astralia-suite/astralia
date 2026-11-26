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

# 4. MODULES (every shell/*.sh except the shared rc/profile files)
for f in "$ASTRALIA_ROOT/shell/"*.sh; do
  case ${f##*/} in rc.sh|profile.sh) continue ;; esac
  [[ -r $f ]] && source "$f"
done
unset f

# 5. STARTUP EXECUTION
greet

# 6. EXTERNAL TOOL INITIALIZATION
_cached_init starship init "$_sh" --print-full-init
_cached_init zoxide init "$_sh" --cmd cd
unset -f _cached_init
unset _sh
