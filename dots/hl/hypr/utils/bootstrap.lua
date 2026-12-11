-- BOOTSTRAP

local B = {}

B.WPM = 5

-- Bind every key in map to its action with shared opts.
function B.binds(opts, map)
    for k, v in pairs(map) do
        hl.bind(k, v, opts)
    end
end

-- Resolve a port name or EDID description to a port (touchdevice:output only matches ports), else "desc:".
function B.sel(mon)
    if not (mon and mon:find(" ")) then
        return mon
    end
    for _, m in ipairs(hl.get_monitors()) do
        if m.description == mon then
            return m.name
        end
    end
    return "desc:" .. mon
end

-- Pin WPM persistent workspaces to each connected monitor, in list order.
function B.assign_workspaces(monitor_names, wpm)
    wpm = wpm or B.WPM
    local connected = {}
    for _, mon in ipairs(hl.get_monitors()) do
        connected[mon.name] = true
        connected[mon.description] = true
    end
    local base = 0
    for _, monitor_name in ipairs(monitor_names) do
        if connected[monitor_name] then
            for i = 1, wpm do
                hl.workspace_rule({ workspace = base + i, monitor = B.sel(monitor_name), persistent = true })
            end
            base = base + wpm
        end
    end
end

-- Re-evaluate persistence on hotplug.
for _, event in ipairs({ "monitor.added", "monitor.removed" }) do
    hl.on(event, function()
        hl.dispatch(hl.dsp.reload_config())
    end)
end

-- Run each command once on Hyprland start.
function B.auto_start(cmds)
    return hl.on("hyprland.start", function()
        for _, cmd in ipairs(cmds) do
            hl.exec_cmd(cmd)
        end
    end)
end

-- Build a SUPER keybind string; mods letters c/a/s add CTRL/ALT/SHIFT.
function B.mod(key, mods)
    mods = mods or ""
    local parts = { "SUPER" }
    if mods:find("c") then
        table.insert(parts, "CTRL")
    end
    if mods:find("a") then
        table.insert(parts, "ALT")
    end
    if mods:find("s") then
        table.insert(parts, "SHIFT")
    end
    table.insert(parts, key)
    return table.concat(parts, " + ")
end

-- Configure one monitor, filling unset fields with defaults.
function B.set_monitor(mon, mode, pos, scale, rot, bitdepth)
    hl.monitor({
        output = B.sel(mon) or "",
        mode = mode or "preferred",
        position = pos or "auto",
        scale = scale or 1,
        transform = rot or 0,
        bitdepth = bitdepth,
    })
end

-- Configure the given monitors (or all connected ones) and assign their workspaces.
function B.setup_displays(monitors, wpm)
    local monitor_names = {}

    if monitors then
        for _, monitor in ipairs(monitors) do
            table.insert(monitor_names, monitor[1])
            B.set_monitor(monitor[1], monitor[2], monitor[3], monitor[4], monitor[5], monitor[6])
        end
    else
        for _, mon in ipairs(hl.get_monitors()) do
            table.insert(monitor_names, mon.name)
            B.set_monitor(mon.name)
        end
    end

    B.assign_workspaces(monitor_names, wpm)
end

return B
