local B, L = require("utils.bootstrap"), require("utils.layout")

hl.config({ input = { scroll_method = "no_scroll" } })
B.auto_start({
	"astralia",
	"fcitx5",
	"mate",
})
B.setup_displays({ { "eDP-1", "preferred", "0x0" } })
L.register(2)
