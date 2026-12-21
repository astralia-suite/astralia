local B, L = require("utils.bootstrap"), require("utils.layout")

hl.config({ input = { scroll_method = "no_scroll" } })
B.auto_start({
	"astralia",
	"fcitx5",
	"mate",
})
B.setup_displays({ { "eDP-1", "preferred", "0x0" } })

local hdmi_mode = "Mirrored"

-- Read the connector state from sysfs, since hl.get_monitors() omits mirrored outputs.
local function hdmi_connected()
	local pipe = io.popen("cat /sys/class/drm/card*-DP-2/status 2>/dev/null")
	local status = pipe and pipe:read("*l")
	if pipe then
		pipe:close()
	end
	return status == "connected"
end

local function apply_hdmi()
	-- Hyprland never damages the blank bars of a mirror, so stale frames flicker there; 1 repaints whole monitors.
	local full_repaint = hdmi_mode == "Mirrored" and hdmi_connected()
	hl.config({ debug = { damage_tracking = full_repaint and 1 or 2 } })
	if hdmi_mode == "Mirrored" then
		hl.monitor({ output = "DP-2", mode = "preferred", position = "auto", scale = 1, mirror = "eDP-1" })
	else
		hl.monitor({ output = "DP-2", mode = "preferred", position = "auto-center-up", scale = 1, mirror = "" })
	end
end

apply_hdmi()

hl.bind(B.mod("P"), function()
	hdmi_mode = hdmi_mode == "Mirrored" and "Extended" or "Mirrored"
	apply_hdmi()
	hl.exec_cmd("notify-send -t 1500 'Display: " .. hdmi_mode .. "'")
end, {})
L.register(2)
