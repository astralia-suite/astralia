local B, L = require("utils.bootstrap"), require("utils.layout")

hl.config({ cursor = { default_monitor = "HDMI-A-1" } })
B.setup_displays({
    { "HDMI-A-1", "1920x1080@60", "0x0" },
    { "DP-3", "5120x1440@120", "-1600x-1440", nil, nil, 10 },
    { "DP-2", "3440x1440@120", "-760x-2880" },
    { "DP-1", "2560x688@60", "3520x-1440", nil, 3 },
})
B.auto_start({ "fcitx5", "astralia", "sunshine" })
L.register({ ["DP-3"] = 4, ["DP-2"] = 3, ["HDMI-A-1"] = 2 })
