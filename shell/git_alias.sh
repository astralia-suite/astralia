# GIT ALIASES & FUNCTIONS

# "alias=git subcommand" pairs; a plain list so it works in both bash and zsh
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
