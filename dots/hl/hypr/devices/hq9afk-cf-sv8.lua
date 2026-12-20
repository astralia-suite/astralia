local B, L = require("utils.bootstrap"), require("utils.layout")

hl.config({ input = { scroll_method = "no_scroll" } })
B.auto_start({
	"astralia",
	"fcitx5",
	"mate",
})
B.setup_displays({ { "eDP-1", "preferred", "0x0" } })

-- HDMI-A-1: mirrored (default) or extended above eDP-1, centered. SUPER+P toggles.
local hdmi_mode = "Mirrored"

local function apply_hdmi()
	if hdmi_mode == "Mirrored" then
		hl.monitor({ output = "HDMI-A-1", mode = "preferred", position = "auto", scale = 1, mirror = "eDP-1" })
	else
		hl.monitor({ output = "HDMI-A-1", mode = "preferred", position = "auto-center-up", scale = 1 })
	end
end

apply_hdmi()

hl.bind(B.mod("P"), function()
	hdmi_mode = hdmi_mode == "Mirrored" and "Extended" or "Mirrored"
	apply_hdmi()
	hl.exec_cmd("notify-send -t 1500 'Display: " .. hdmi_mode .. "'")
end, {})
L.register(2)
