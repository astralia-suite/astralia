#
# ~/.bashrc
#

# If not running interactively, don't do anything
[[ $- != *i* ]] && return

# ble.sh (inline history suggestions, like zsh-autosuggestions); attached at the end
_BLE=/usr/share/blesh/ble.sh
[[ -r $_BLE ]] && source "$_BLE" --noattach

# 1. SHELL OPTIONS & HISTORY
HISTFILE=~/.bash_history
HISTSIZE=10000
HISTFILESIZE=10000
HISTCONTROL=ignoreboth:erasedups
shopt -s histappend checkwinsize autocd globstar

# Only keep successful commands in history; also re-enable globbing if a noglob alias was interrupted
_hist_filter() {
  local s=$?
  set +f
  (( s != 0 )) && history -d -1 2>/dev/null
  history -a
  return $s
}

# 2. AUTOCOMPLETION
[[ -r /usr/share/bash-completion/bash_completion ]] && source /usr/share/bash-completion/bash_completion
bind 'set show-all-if-ambiguous on'
bind 'set completion-ignore-case on'
bind 'TAB:menu-complete'
bind '"\e[Z":menu-complete-backward'
bind '"\e[A":history-search-backward'
bind '"\e[B":history-search-forward'

# 3. PROMPT FALLBACK (starship replaces it when installed)
PS1='[\u@\h \W]\$ '

# 4. SHARED CONFIG (env, functions, aliases, aur/git/noglob, greet, starship, zoxide)
source "$HOME/astralia-suite/astralia/shell/shell.sh"

# Registered last so it runs first and still sees the command's real exit status
PROMPT_COMMAND="_hist_filter${PROMPT_COMMAND:+;$PROMPT_COMMAND}"

[[ ${BLE_VERSION-} ]] && ble-attach
unset _BLE
