---
name: installer-nginx
description: Explains the Happy Hare Console's installer — install.sh, the release zip it downloads, the nginx site it writes from nginx/happy-hare-console.conf, the port choice, the rollback when nginx rejects a configuration, the [update_manager happy-hare-console] entry in moonraker.conf, and how tests/install/test_install.py exercises all of it with a stub nginx and no root. Use this whenever touching install.sh, the nginx template, tests/install/test_install.py or the install section of README.md, adding an install option, or debugging a 403, a port clash or a Console missing from the Mainsail/Fluidd update list.
---

# Installer and nginx site

`./install.sh` makes the Console available on a printer the way Mainsail and Fluidd are: a folder
holding a built release, an nginx site, and an entry in Moonraker's update manager. `./install.sh -u`
removes all three.

## What it does, in order

1. Finds nginx laid out the Debian way (`sites-available`, `sites-enabled`). If it is missing the
   script says so, changes nothing and exits 0.
2. Chooses a port: the one its existing site already uses, else the first free port from 8090,
   skipping every `listen` port in `nginx.conf`, `conf.d/*.conf` and `sites-enabled/*`. `-p` starts
   the search from another port and replaces the one in use.
3. Asks before using `sudo` (`-y` skips the question).
4. Downloads `happy-hare-console.zip` from the latest stable release (with `-b`, from the newest
   release of any kind, found through GitHub's releases API) and unpacks it into
   `~/happy-hare-console`, unless a release is already there (`index.html` and `release_info.json`).
5. Renders `nginx/happy-hare-console.conf` (`%ROOT%`, `%PORT%`, `%UPSTREAM%`) into
   `sites-available/happy-hare-console` and links it into `sites-enabled`.
6. Runs `nginx -t`. On failure it restores the previous site, or removes the new one, and exits
   non-zero. Only then does it reload nginx.
7. Appends `[update_manager happy-hare-console]` to `moonraker.conf` if it is not already there, with
   the folder written from the home directory (`path: ~/happy-hare-console`) as Mainsail's is, and
   restarts the `moonraker` service, which reads the entry only when it starts. With no
   `moonraker.conf` it prints the section for the user to add.
8. Adds the Console to Mainsail's navigation: an entry titled "Happy Hare" in
   `.theme/navi.json`, in the folder that holds `moonraker.conf`, linking to
   `http://<address>:<port>`. `-a` gives the address; otherwise it is the printer's first IP.

## Decisions

- **The site proxies Moonraker** (`/websocket` and the API paths) so the page and the API share an
  origin. That is why no `cors_domains` entry is needed and why the page's default connection
  address is its own origin.
- **The update manager type is `web`.** The site is built, and the build is not committed, so a
  printer gets it as a release asset. Moonraker names the asset after the section
  (`happy-hare-console.zip`), needs `release_info.json` at the zip's root (`make zip` writes it, with
  the tag as its version) and refuses a path inside a git repository, which is why the folder is
  outside the checkout. A release with no such asset cannot be installed or updated to.
- **Releases are made by two workflows, never by hand.** `prerelease.yml` runs on a merge to `main`
  that changes the site (or from the Actions tab, for a change outside the site such as the
  installer, which is not in the zip) and publishes `v<next patch>-beta.<n>` as a pre-release, keeping the newest
  five. `promote.yml`, run from the Actions tab, builds the newest pre-release's commit again as the
  next stable version (the version in `release_info.json` must match the tag, so the zip cannot be
  reused). `.github/scripts/next-version.sh` chooses both versions from the tags, and
  `tests/install/test_release.py` tests it. The installer's `-b` writes `channel: beta`.
- **An installed release is left alone.** Running the installer again does not download it again:
  updating is the update manager's job.
- **Uninstall removes the folder only when it holds `release_info.json`,** so a folder that is not a
  release of ours is never deleted.
- **It is a site of its own.** It shares no file with Mainsail or Fluidd, so removing it cannot
  affect them. Keep it that way.
- **`navi.json` is shared, and is merged, never written over.** Mainsail reads it as a JSON list
  (anything else it ignores) that the user and other tools add to. The installer's `navigation`
  function (inline `python3`, since `sh` cannot edit JSON) touches only the entry with our title: it
  appends it, or on a rerun updates only its `href`, so a position, icon or target the user edited
  is kept. Uninstall removes the entry, and the file and `.theme` folder if that leaves them empty. A
  file that is not a list is left alone and the entry is printed. The link is a full URL because the
  Console is on another port, so it holds whatever address the installer was given. Its `target` is
  `embed`, which Mainsail 2.20.0 and later shows in an iframe inside its own page; that works only
  while the nginx site sends no `X-Frame-Options` or frame-blocking `Content-Security-Policy`
  header, so do not add one. Fluidd has no
  such list (two pull requests for one were open in December 2026, one reading this same file).
- **Only the commands that need root use `sudo`.** Editing `moonraker.conf` does not.
- **Realistic failures only.** The script handles nginx missing, a rejected configuration, a taken
  port and an unreadable home directory (it prints the `chmod o+x ~` hint). Do not add guards for
  failures that need two unlikely things to go wrong.
- The names `happy-hare-console` (site, log files, update manager section) are installed on users'
  machines. Renaming any of them strands existing installs.

## Testing without root

`tests/install/test_install.py` runs the real script against a temporary directory:

- `NGINX_DIR` points at a fake `/etc/nginx`, `NGINX_BIN` at a stub that records its arguments and
  fails when `FAIL_NGINX` is set, `SUDO` is empty and `NO_RELOAD` skips the reload.
- `CONSOLE_DIR`, `CONSOLE_ZIP` and `MOONRAKER_CONF` point at stand-ins: a folder that does not exist
  yet, a small zip made by the test in place of the download, and a `moonraker.conf`. Nothing is
  fetched and nothing real is touched.
- One test renders the site and runs a real `nginx -t` on it. It is skipped where no working nginx
  is installed and runs in CI.
- `TestConsoleIsHostable` is the check that `index.html` and `src/` use no root-absolute URLs.

The script is POSIX `sh`, not bash; CI runs `sh -n install.sh`.
