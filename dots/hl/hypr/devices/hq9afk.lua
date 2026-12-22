local B, L = require("utils.bootstrap"), require("utils.layout")

-- Monitors matched by EDID description, so each keeps its setup on any port.
local MONITORS = {
	"Audio Processing Technology  Ltd EPM16F60P",
	"Samsung Electric Company Odyssey G91F HNTY700002",
	"Samsung Electric Company LC34G55T HNTXA00054",
	"Invalid Vendor Codename - RTK HYTE Y70ti",
}

hl.config({
	cursor = {
		default_monitor = B.sel(MONITORS[1]),
	},
	input = {
		touchdevice = {
			output = B.sel(MONITORS[4]),
			transform = 3,
		},
	},
})

B.setup_displays({
	{ MONITORS[1], "1920x1080@60", "0x0" },
	{ MONITORS[2], "5120x1440@120", "-1600x-1440", nil, nil, 10 },
	{ MONITORS[3], "3440x1440@100", "-760x-2880" },
})

B.set_monitor(MONITORS[4], "2560x688@60", "1920x0", nil, 3)
hl.workspace_rule({
	workspace = "name:HYTE",
	monitor = B.sel(MONITORS[4]),
	default = true,
	persistent = true,
})
require("utils.tiling").exclude_monitors({ MONITORS[4] })

B.auto_start({
	"astralia",
	"fcitx5",
	"mate",
	"sunshine",
})
-- Flip mouse buttons between right- and left-handed.
local left_handed = false
B.binds({}, {
	[B.mod("M")] = function()
		left_handed = not left_handed
		hl.config({ input = { left_handed = left_handed } })
		B.notify("Mouse: " .. (left_handed and "Left" or "Right") .. "-handed")
	end,
})

L.register({
	[MONITORS[2]] = 4,
	[MONITORS[3]] = 3,
	[MONITORS[1]] = 2,
})
