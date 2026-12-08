# Happy Hare Console

![The Console connected to the Happy Hare simulator (boxturtle2_ercf profile), mid-load on a BoxTurtle gate with its espooler assisting](docs/boxturtle2-ercf-load.jpg)

A web interface for [Happy Hare](https://github.com/moggieuk/Happy-Hare) that animates what the MMU
is doing: the filament in every gate, the selector, gears, sensors, buffer, spools and toolhead, live
or replayed from a recording. It installs beside Mainsail or Fluidd and talks to the printer through
Moonraker, as they do.

It is a Vue application. A printer installs a built release, so there is nothing to compile there.

## What you need

- A printer running Klipper, Moonraker and Happy Hare v4.
- nginx, which Mainsail and Fluidd images already include.
- For animated movement, a Happy Hare version with motion telemetry (after v4.2.0) and telemetry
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

The installer does three things and prints the Console's address when it finishes:

1. **Downloads the latest release** into `~/happy-hare-console`, as Mainsail and Fluidd are kept in
   folders of their own.
2. **Adds an nginx site of its own**, beside Mainsail or Fluidd, on the first free port from 8090 (for
   example `http://<printer>:8090/`). It serves that folder and proxies `/websocket` and the
   Moonraker API paths to Moonraker, exactly as Mainsail's own site does, so the page and the API share
   an origin and nothing needs adding to `cors_domains`.
3. **Registers it with Moonraker's update manager**, so the Console appears in the update
   list of Mainsail and Fluidd. Restart Moonraker once to see it there.

It asks before using `sudo`, runs `nginx -t` before reloading, and puts the old configuration back if
nginx rejects it. Running it again keeps the same port.

| Option | Does |
|---|---|
| `-p <port>` | First port to try for the Console (default 8090) |
| `-m <port>` | Moonraker's port (default 7125) |
| `-c <dir>` | Klipper config directory holding `moonraker.conf` (default `~/printer_data/config`) |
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
channel: stable
repo: moggieuk/Happy-Hare-Console
path: ~/happy-hare-console
```

Every change merged is published as a pre-release first. To follow those, install with `-b`, or set
`channel: beta` in that entry and restart Moonraker.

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

This removes the nginx site, the update manager entry and `~/happy-hare-console`. No other site is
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

These need Node.js 22 or later and Python 3; `make setup` installs the Node packages. The same checks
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
