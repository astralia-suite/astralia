#
# ~/.zshrc
#

# 1. SHELL OPTIONS & HISTORY
export HISTFILE=~/.zsh_history
export HISTSIZE=10000
export SAVEHIST=10000
setopt appendhistory
unsetopt prompt_sp
typeset -g _hist_cmd=""

# Only keep successful commands in history
zshaddhistory() { return 1; }
preexec() { _hist_cmd="$1"; setopt prompt_sp; }
precmd() {
  local s=$?
  [[ $s -eq 0 && -n "$_hist_cmd" ]] && print -s -- "$_hist_cmd"
  _hist_cmd=""
}

# 2. AUTOCOMPLETION & PLUGINS
autoload -Uz compinit
_zdump=(~/.zcompdump(N.mh-24))
if (( $#_zdump )); then compinit -C; else compinit; fi
unset _zdump
zstyle ':completion:*' menu select
[[ -r /usr/share/zsh/plugins/zsh-autosuggestions/zsh-autosuggestions.zsh ]] &&
  source /usr/share/zsh/plugins/zsh-autosuggestions/zsh-autosuggestions.zsh

# 3. SHARED CONFIG (env, functions, aliases, aur/git/noglob, greet, starship, zoxide)
source "$HOME/astralia-suite/astralia/shell/shell.sh"
