# 1. ENVIRONMENT & PATH
export ASTRALIA_ROOT="$HOME/astralia-suite/astralia"
export -U PATH="$HOME/.local/bin:$PATH"
export CRYPTOGRAPHY_OPENSSL_NO_LEGACY=1
CONDA_SRC="$HOME/miniconda3/etc/profile.d/conda.sh"

# 2. SHELL OPTIONS & HISTORY
export HISTFILE=~/.zsh_history
export HISTSIZE=10000
export SAVEHIST=10000
setopt appendhistory
unsetopt prompt_sp
typeset -g _hist_cmd=""

# 3. AUTOCOMPLETION & PLUGINS
autoload -Uz compinit
_zdump=(~/.zcompdump(N.mh-24))
if (( $#_zdump )); then compinit -C; else compinit; fi
unset _zdump
zstyle ':completion:*' menu select
source /usr/share/zsh/plugins/zsh-autosuggestions/zsh-autosuggestions.zsh

# 4. FUNCTIONS
zshaddhistory() { return 1; }
preexec() { _hist_cmd="$1"; setopt prompt_sp; }
precmd() {
  local s=$?
  [[ $s -eq 0 && -n "$_hist_cmd" ]] && print -s -- "$_hist_cmd"
  if [[ $s -ne 0 && -n "$_hist_cmd" ]]; then
    local -a q=("Right idea, wrong time..." "I will not go quietly..." "What a let-down...")
    print -P "%F{red}${q[RANDOM % $#q + 1]}%f"
  fi
  _hist_cmd=""
}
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
greet() { if [[ -z "$TERM_PROGRAM" && -z "$TERMINAL_EMULATOR" && -z "$NVIM" ]]; then message; fetch; fi; }
clear() { command kclear 2>/dev/null || command clear 2>/dev/null || printf '\033[H\033[2J\033[3J'; greet; }
clearpycache() { find . -path '*/miniconda3' -prune -o -type d -name "__pycache__" -exec rm -rf {} +; }
own() { sudo chown -R $USER $1; }
run() {
  local filename="$1" compiler="g++"
  [[ "$filename" == *.c ]] && compiler="gcc"
  $compiler "$filename" -o main && ./main
}
[ -f "$CONDA_SRC" ] && conda() { unfunction conda; source "$CONDA_SRC" && conda "$@"; }
_cached_init() {
  local bin=$commands[$1] f=~/.cache/zsh/$1.zsh
  [[ -n $bin ]] || return
  [[ $f -nt $bin ]] || { mkdir -p ${f:h}; "$@" >| $f; }
  source $f
}

# 5. ALIASES
alias grep="grep --color=auto"
alias ls="ls --color=auto"

# 6. GIT ALIASES & FUNCTIONS
typeset -A _git_aliases=(
    ga   "add"
    gaa  "add -A"
    gb   "branch"
    gcm  "commit -m"
    gco  "checkout"
    gd   "diff"
    glog "log --oneline --graph --decorate"
    gp   "push"
    gpr  "pull --rebase"
    gs   "status"
)

for _a _cmd in "${(kv)_git_aliases[@]}"; do
    alias "$_a"="git $_cmd"
done
unset _a _cmd _git_aliases

gf() {
    git add -A
    git commit -m update
    git push
}

# 7. PARU ALIASES & FUNCTIONS
_pa() { paru "-${(C)1}" "${@:2}"; }

_paru_flags=(
    q qq qdt qdtq qe qeq qi qiq qm qmq qq qs qsq
    r rcs rns
    s si ss sy syu
)

for _flag in "${_paru_flags[@]}"; do
    alias "$_flag"="_pa $_flag"
done
unset _flag _paru_flags

# 8. NOGLOB: alias every script in scripts/ that has "# noglob" on line 2
# (name comes from the filename, so renaming a script needs no other edit)
for _f in "$ASTRALIA_ROOT/scripts/"*(N.x); do
    { IFS= read -r _l; IFS= read -r _l; } < "$_f"
    [[ $_l == "# noglob" ]] && alias "${_f:t}"="noglob ${_f:t}"
done
unset _f _l

# 9. STARTUP EXECUTION
greet

# 10. EXTERNAL TOOL INITIALIZATION
_cached_init starship init zsh --print-full-init
_cached_init zoxide init zsh --cmd cd
unfunction _cached_init

