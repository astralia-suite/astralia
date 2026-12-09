local B, L = require("utils.bootstrap"), require("utils.layout")

hl.config({
    cursor = {
        default_monitor = "HDMI-A-1",
    },
    input = {
        touchdevice = {
            output = "DP-1",
            transform = 3,
        },
    },
})

local has_dp3 = false
for _, mon in ipairs(hl.get_monitors()) do
    if mon.name == "DP-3" then
        has_dp3 = true
    end
end

B.setup_displays({
    { "HDMI-A-1", "1920x1080@60", "0x0" },
    { "DP-3", "5120x1440@120", "-1600x-1440", nil, nil, 10 },
    { "DP-2", "3440x1440@120", "-760x-2880" },
})

B.set_monitor("DP-1", "2560x688@60", has_dp3 and "3520x-1440" or "1920x0", nil, 3)
hl.workspace_rule({
    workspace = "name:HYTE",
    monitor = "DP-1",
    default = true,
    persistent = true,
})

B.auto_start({
    "fcitx5",
    "astralia",
    "sunshine",
})
L.register({
    ["DP-3"] = 4,
    ["DP-2"] = 3,
    ["HDMI-A-1"] = 2,
})
