# Happy Hare Console

![The Console on the Happy Hare simulator: a BoxTurtle gate loading with its espooler assisting, the filament at the toolhead sensor and the last cut fragment still in the nozzle](docs/console.jpg)

A web interface for [Happy Hare](https://github.com/moggieuk/Happy-Hare) that shows the MMU working:
the filament path from spool to nozzle, drawn to your machine's own geometry and animated move by
move. It follows the printer live, replays what has just happened a step at a time, or plays a
recording saved earlier. It installs beside Mainsail or Fluidd and talks to the printer through
Moonraker, as they do.

https://github.com/user-attachments/assets/cecbef30-8be5-4c18-ae10-d93f04adebb3

The launch video (24 seconds): the Spoolman library, a spool dragged onto a gate, and loads and tool
changes on a BoxTurtle, an ERCF, a QIDI Box and a ViViD.

**[Documentation](https://moggieuk.github.io/Happy-Hare-Doc/Happy-Hare-Console/)** describes every
panel. In short:

- **The scene** draws every unit, gate and spool, the selector, gears, sensors, encoder,
  sync-feedback buffer, cutter, extruder and nozzle, with the purge and the residual filament in
  their real colors. Dimensions are labeled, and clicking one opens its parameter.
- **Two views.** *Live* follows the printer's status and needs nothing but Happy Hare. *Telemetry*
  replays each recorded move, homing result and cut exactly as it happened, with a trace of every
  step and a timeline to scrub through.
- **Control.** Click a spool for a menu of select, load, unload, eject and more; TD-1 scanners and
  NFC readers have menus of their own. Remap tools and endless spool groups by dragging in the tool
  map, change parameters and macro variables live, toggle sensors, and answer a macro's prompts.
- **Toolhead movement** shows the build plate from above with the path of a park, a tip cut or a
  purge, the positions the macros use, and the height along the way.
- **Spoolman library** shows every spool Spoolman knows. Drag one onto a gate to assign it.
- **Your layout.** Panels can be reordered, resized and shut. Settings are kept on the printer, so
  every browser gets them.

| Toolhead movement | Spoolman library |
|---|---|
| ![The Toolhead movement panel: the build plate from above with the path of a tip cut and the height beside it](docs/toolhead-movement.png) | ![The Spoolman library open as a drawer under the scene, two shelves of spools](docs/spoolman-library.jpg) |

It is a Vue application. A printer installs a built release, so there is nothing to compile there.

## What you need

- A printer running Klipper, Moonraker and Happy Hare 4.3.0 or later.
- nginx, which Mainsail and Fluidd images already include.
- For animated movement, telemetry
  turned on (`default_telemetry_mode` in `mmu.cfg`, or `MMU_TELEMETRY`). Without it the Console still
  follows the printer's live status.

## Install

On the printer:

```bash
cd ~
git clone https://github.com/moggieuk/Happy-Hare-Console.git
cd Happy-Hare-Console
./install.sh
```

The installer does four things and prints the Console's address when it finishes:

1. **Downloads the latest release** into `~/happy-hare-console`, as Mainsail and Fluidd are kept in
   folders of their own.
2. **Adds an nginx site of its own**, beside Mainsail or Fluidd, on the first free port from 8090 (for
   example `http://<printer>:8090/`). It serves that folder and proxies `/websocket` and the
   Moonraker API paths to Moonraker, exactly as Mainsail's own site does, so the page and the API share
   an origin and nothing needs adding to `cors_domains`.
3. **Registers it with Moonraker's update manager** and restarts Moonraker, so the Console appears
   in the update list of Mainsail and Fluidd.
4. **Adds the Console to Mainsail's navigation**, as an entry in `.theme/navi.json` in the config
   directory, beside any entries already there. Reload Mainsail to see it. Mainsail 2.20.0 and later
   shows the Console inside its own page, with its sidebar and top bar around it. Fluidd has no such
   list.

It asks before using `sudo`, runs `nginx -t` before reloading, and puts the old configuration back if
nginx rejects it. Running it again keeps the same port.

| Option | Does |
|---|---|
| `-p <port>` | First port to try for the Console (default 8090) |
| `-m <port>` | Moonraker's port (default 7125) |
| `-c <dir>` | Klipper config directory holding `moonraker.conf` (default `~/printer_data/config`) |
| `-a <host>` | Name or address browsers reach the printer by, for the link in Mainsail's navigation (default the printer's first IP address) |
| `-b` | Install the newest release, pre-releases included, and follow the beta channel |
| `-y` | Answer yes to the prompt |
| `-u` | Uninstall |

The checkout is only needed to run the installer. It can be deleted afterwards, or kept for uninstalling.

### Updating

Use the update manager in Mainsail or Fluidd. It downloads each new release into the same folder, so
there is nothing to reinstall.

The entry the installer adds to `moonraker.conf`:

```ini
[update_manager happy-hare-console]
type: web
# set channel to `beta` for latest features under development
channel: stable
repo: moggieuk/Happy-Hare-Console
path: ~/happy-hare-console
```

Every change merged is published as a pre-release first. To follow those, install with `-b`, or set
`channel: beta` in that entry and restart Moonraker.

### The link in Mainsail

Mainsail's navigation links to the Console by a full address, since the Console is on a port of its
own. The installer writes the printer's IP address; if that address changes, or you reach the printer by
a name, run the installer again with the name:

```bash
./install.sh -a voron.local
```

Running it again changes only the address of the entry, so a position, icon or target you have edited
in `.theme/navi.json` is kept. A `navi.json` that is not a list of entries is left alone, and the
installer prints the entry instead.

The address ends in `?expand=true`, which has the Console use the whole width of the frame whatever
"Use the window's whole width" is set to; in Settings that choice is then shown ticked and dimmed. Any
address of the Console takes it, and `expand=false`, or leaving it off, goes by the setting.

The entry's `target` is `embed`, which frames the Console in Mainsail's page. To have the link replace
Mainsail in the tab, or open a new one, change it to `_self` or `_blank`. A Mainsail served over HTTPS
cannot frame the Console's `http://` address, so use `_blank` there.

### Moving from an install that served the checkout

Before the Console had releases, the site served the checkout's `console/` folder and the update
manager entry was `type: git_repo`. That folder is gone, so such an install stops working when its
checkout is updated. Remove it and install again; the port is chosen afresh, so pass `-p` to keep one:

```bash
cd ~/Happy-Hare-Console
git pull
./install.sh -u
./install.sh
```

### Uninstalling

```bash
./install.sh -u
```

This removes the nginx site, the update manager entry, the entry in Mainsail's navigation and
`~/happy-hare-console`. No other site is
touched. Delete the checkout afterwards if you no longer want it.

### Troubleshooting

- **nginx was not found.** The installer says so and changes nothing. Install nginx with your system's
  package manager, or host the folder another way (below).
- **The page shows a 403.** nginx's user cannot read the folder, usually because the home directory is
  private. Allow it to be traversed with `chmod o+x ~`.
- **Access.** The site exposes the same Moonraker API as Mainsail does on its port; Moonraker's own
  authorization rules apply.

## Other ways to host it

Any static web server can serve the files in a release's `happy-hare-console.zip`, or the `dist/`
folder that `make build` makes. The page connects to Moonraker at its own
origin, so either proxy Moonraker's paths as `nginx/happy-hare-console.conf` does, or set the
connection address in the page and allow the page's host in Moonraker's `cors_domains`.

A recording (`.jsonl`) can be loaded and played with no printer at all.

## Development

```bash
make dev          # the Console from source at http://127.0.0.1:8000/, reloading as files change
make build        # the site, built into dist/
make test         # JavaScript and component tests, the type check and the installer tests
make test-browser # the browser tests, against the built site
make lint         # ruff and ESLint
make format       # Prettier
make spellcheck   # CSpell
```

These need Node.js 22.18 or later and Python 3; `make setup` installs the Node packages. The same checks
run on every pull request. The Happy Hare simulator serves `dist/` from a checkout beside it.

Releases need no tag or zip made by hand:

- **Pre-release.** Each merge to `main` that changes the site is built and published as a pre-release
  (`v1.0.4-beta.1`, `v1.0.4-beta.2`, …), which printers on the beta channel update to. The newest five
  are kept.
- **Stable.** Run the **Promote** workflow from the Actions tab (or `gh workflow run promote.yml`).
  It builds the newest pre-release's commit again as the next stable version and publishes it.
  Its one input raises the patch (the default), minor or major number: `-f bump=minor`.
Pull request titles follow conventional commits (`feat`, `fix`, `chore` or `docs`).

[docs/README.md](docs/README.md) describes the modules, the data sources, how telemetry is drawn
and the fixtures.

## License

GPL-3.0, the same as Happy Hare. See [LICENSE](LICENSE).
