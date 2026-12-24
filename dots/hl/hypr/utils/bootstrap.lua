-- BOOTSTRAP

local B = {}

B.WPM = 5

-- Bind every key in map to its action with shared opts.
function B.binds(opts, map)
	for k, v in pairs(map) do
		hl.bind(k, v, opts)
	end
end

-- Show a short desktop notification.
function B.notify(text)
	hl.exec_cmd("notify-send -t 1500 '" .. text .. "'")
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

local listed, owners, per_monitor = {}, {}, B.WPM

-- Filter the configured monitors down to the connected ones, keeping list order; skip names one being removed.
local function connected_monitors(skip)
	local connected = {}
	for _, mon in ipairs(hl.get_monitors()) do
		if not (skip and mon.name == skip.name) then
			connected[mon.name] = true
			connected[mon.description] = true
		end
	end
	local result = {}
	for _, name in ipairs(listed) do
		if connected[name] then
			table.insert(result, name)
		end
	end
	return result
end

-- Pin WPM persistent workspaces to each connected monitor, in list order.
function B.assign_workspaces(monitor_names, wpm)
	listed, per_monitor = monitor_names, wpm or B.WPM
	owners = connected_monitors()
	for m, monitor_name in ipairs(owners) do
		for i = 1, per_monitor do
			hl.workspace_rule({
				workspace = (m - 1) * per_monitor + i,
				monitor = B.sel(monitor_name),
				persistent = true,
			})
		end
	end
end

-- Find a connected monitor by port name or EDID description.
local function find_monitor(name)
	for _, mon in ipairs(hl.get_monitors()) do
		if mon.name == name or mon.description == name then
			return mon
		end
	end
end

-- Renumber windows for a new monitor set: each keeps its display and slot, and a removed display's windows
-- merge into the same slot on the next display (the previous one if it was last), spilling into the following
-- slots once a workspace holds that display's column count. If every slot is full they stay in the same slot.
local function remap_windows(new)
	if #new == 0 then
		return
	end
	local index = {}
	for i, name in ipairs(new) do
		index[name] = i
	end

	local kept, merged, tiled = {}, {}, {}
	for i = 1, #owners do
		local owner = index[owners[i]]
		local list = owner and kept or merged
		for j = i + 1, #owners do
			owner = owner or index[owners[j]]
		end
		owner = owner or #new
		for slot = 1, per_monitor do
			for _, w in ipairs(hl.get_workspace_windows((i - 1) * per_monitor + slot)) do
				table.insert(list, { win = w, owner = owner, slot = slot })
			end
		end
	end

	local function place(item, slot)
		local dst = (item.owner - 1) * per_monitor + slot
		if not item.win.floating then
			tiled[dst] = (tiled[dst] or 0) + 1
		end
		if dst ~= item.win.workspace.id then
			hl.dispatch(
				hl.dsp.window.move({ window = "address:" .. item.win.address, workspace = dst, follow = false })
			)
		end
	end

	for _, item in ipairs(kept) do
		place(item, item.slot)
	end
	for _, item in ipairs(merged) do
		local slot = item.slot
		if not item.win.floating then
			local cols = require("utils.layout").default_cols(find_monitor(new[item.owner]))
			for step = 0, per_monitor - 1 do
				local try = (item.slot - 1 + step) % per_monitor + 1
				if (tiled[(item.owner - 1) * per_monitor + try] or 0) < cols then
					slot = try
					break
				end
			end
		end
		place(item, slot)
	end
	owners = new
end

-- Remap windows and re-evaluate persistence on hotplug.
for _, event in ipairs({ "monitor.added", "monitor.removed" }) do
	hl.on(event, function(mon)
		remap_windows(connected_monitors(event == "monitor.removed" and mon or nil))
		hl.dispatch(hl.dsp.reload_config())
	end)
end

-- Bring monitors left on a workspace outside their range back to the same slot inside it.
hl.on("config.reloaded", function()
	for m, name in ipairs(owners) do
		local mon = find_monitor(name)
		local id = mon and mon.active_workspace and mon.active_workspace.id
		if id and id > 0 and math.floor((id - 1) / per_monitor) + 1 ~= m then
			mon:set_workspace((m - 1) * per_monitor + (id - 1) % per_monitor + 1)
		end
	end
end)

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
