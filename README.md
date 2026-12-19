<div align="center">

<img src="docs/images/icon.png" width="110" alt="Pier icon">

# Pier Server

**Pier in any browser, running on your own computer.**

Set it up once on a computer that stays on. Then every laptop, tablet and TV browser in the house gets the whole Pier app, with your profiles, library, add-ons and keys already there.

[**Quick start**](#quick-start) · [**What you get**](#what-you-get) · [**Install**](#install) · [**Keep it private**](#keep-it-private) · [**Settings**](#settings)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node 22.12+](https://img.shields.io/badge/node-22.12%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Docker](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)](#with-docker)
[![Windows, Mac, Linux](https://img.shields.io/badge/runs%20on-Windows%20%C2%B7%20Mac%20%C2%B7%20Linux-555)](#install)

<img src="docs/images/anime.jpg" width="90%" alt="The Anime page of Pier in a browser">

<img src="docs/images/movies.jpg" width="44%" alt="Movies"> <img src="docs/images/home.jpg" width="44%" alt="Home">

</div>

> [!NOTE]
> Pier is based on [Harbor](https://github.com/HarborCommunity/Harbor) by HarborCommunity (MIT license). It is not the official Harbor. Please report problems with Pier Server [here](https://github.com/dynnx/pier-server/issues), not there.

Questions or ideas? Join [PIER Community on Discord](https://discord.gg/XyCFpTjRcE).

## Quick start

With [Docker](https://www.docker.com/products/docker-desktop/) installed:

```bash
git clone https://github.com/dynnx/pier-server
cd pier-server
docker compose up -d
docker compose logs harbor
```

The container and the settings have "harbor" in their names, after the open source app Pier is based on. The last command prints a **setup code**. Open <http://localhost:8787>, type the code and choose a password. That's it.

No Docker? See [Without Docker](#without-docker). It takes two installs and a double click.

## What you get

- **The whole Pier app in a browser.** Movies, shows, anime, manga, books, sports and live TV, from the add-ons and sources you choose. Nothing to install on the other devices.
- **One home for your setup.** Profiles, library, watch history, add-ons and keys (TorBox, Real-Debrid, TMDB and so on) live on the server. Sign in from a new browser and everything is already there.
- **Videos that just play.** When a browser can't play a video's format, the server changes it on the fly with ffmpeg. Seeking still works. A graphics card can do the heavy lifting.
- **Torrents without a debrid service.** The server fetches them and plays while it fetches. [How it works](#torrents).
- **Record live TV.** Now, or later from the guide. The server records, so your devices can be off. [How it works](#recordings-and-saved-files).
- **Save for later.** Videos, books and manga kept on the server, for when the internet is down. [How it works](#recordings-and-saved-files).
- **Cast to a TV.** Chromecast, Google TV, Roku, DLNA TVs and other Pier apps, from any browser. Your server does the casting. [How it works](#cast-to-a-tv).
- **Subling.** Learn a language from the subtitles: click a word for its meaning and keep it as a card. Type Subling in the search box of Settings to turn it on or off.
- **Your iPhone as the remote.** [How it works](#use-an-iphone-as-the-remote).
- **Watch Together.** Start a room and send friends the code. It also works with Pier for Mac.
- **Your own libraries.** Komga, Kavita, OPDS feeds and Audiobookshelf work like they do in the app.
- **Plugins.** Nuvio, Seanime, Sora and Luna, Mangayomi, Aidoku, LNReader and Grayjay, each in its own closed box.
- **Safe by default.** A password on every page, keys encrypted on disk, a read-only Docker container with no extra rights, and a guard that keeps add-ons away from the other devices in your home.
- **Updates itself.** It tells you when a new version is out, and a small script installs it, keeps the old one, and goes back if something breaks. Pick Public or Beta.
- **Small.** Plain JavaScript, and nothing to compile. It runs happily on an old laptop or a NAS.

### The Pier apps

| Device | App | Get it |
| --- | --- | --- |
| Any browser, from your own computer | **Pier Server** (you are here) | [Install](#install) |
| Mac | [Pier for Mac](https://github.com/dynnx/pier-mac) | [Install](https://github.com/dynnx/pier-mac#install) |
| iPhone, iPad | [Pier for iPhone and iPad](https://github.com/dynnx/pier-ios) | [Install](https://github.com/dynnx/pier-ios#install) |
| Apple TV | [Pier for Apple TV](https://github.com/dynnx/pier-apple-tv) | [Install](https://github.com/dynnx/pier-apple-tv#install) |
| Google TV, Android TV | [Pier for Google TV](https://github.com/dynnx/pier-google-tv) | [Install](https://github.com/dynnx/pier-google-tv#install) |
| Windows | [Pier for Windows](https://github.com/dynnx/pier-windows) | [Releases](https://github.com/dynnx/pier-windows/releases) |
| Linux | [Harbor](https://github.com/HarborCommunity/Harbor), the original app | [Releases](https://github.com/HarborCommunity/Harbor/releases) |

## How it works

```mermaid
flowchart LR
    subgraph home["Your home"]
        B1["Laptop browser"]
        B2["TV browser"]
        B3["Tablet browser"]
        S["Pier Server<br/>sign-in · saved data · ffmpeg"]
    end
    I["Add-ons, debrid,<br/>TMDB, AniList…"]
    B1 & B2 & B3 -- "password, then the app" --> S
    S -- "only public addresses" --> I
```

The server gives each browser the Pier app and keeps everything you set up. The app's calls to add-ons and services go through the server, which only opens public internet addresses, never another device in your home, unless you [allow it](#use-your-own-library-servers). TVs you [cast to](#cast-to-a-tv) are the only exception, and add-ons can't use it.

## Install

| | You need | Best if |
| --- | --- | --- |
| [**With Docker**](#with-docker) | Docker | You want updates with one command and a locked-down container |
| [**Without Docker**](#without-docker) | Node.js and ffmpeg | You want to use the graphics card, or Docker is too much |

### With Docker

Works the same on Windows, Mac and Linux.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it.
2. Get Pier Server: press **Code > Download ZIP** on this page and unpack it, or run `git clone https://github.com/dynnx/pier-server`.
3. Open a terminal in that folder and run:

   ```bash
   docker compose up -d
   docker compose logs harbor
   ```

4. The second command shows a **setup code**. Open <http://localhost:8787>, type the code and choose a password.

Docker starts Pier again by itself after a restart.

### Without Docker

<details open>
<summary><b>Windows</b></summary>

1. Open a terminal and run:

   ```powershell
   winget install OpenJS.NodeJS.LTS
   winget install Gyan.FFmpeg
   ```

2. Get Pier Server: **Code > Download ZIP** on this page, or `git clone https://github.com/dynnx/pier-server`.
3. Open `start.cmd` in the folder. If Windows asks about the network, allow **private networks**.
4. The window shows a **setup code**. Open <http://localhost:8787>, type the code and choose a password.

Pier runs while that window is open. To start it when you sign in to Windows, press <kbd>Win</kbd> + <kbd>R</kbd>, type `shell:startup`, and put a shortcut to `start.cmd` in the folder that opens.

</details>

<details>
<summary><b>Mac and Linux</b></summary>

Install [Node.js](https://nodejs.org) 24 and ffmpeg (`brew install ffmpeg` or `sudo apt install ffmpeg`), then:

```bash
git clone https://github.com/dynnx/pier-server
cd pier-server
./start.sh
```

The window shows a **setup code**. Open <http://localhost:8787>, type the code and choose a password.

</details>

## Open it on your other devices

Use the server's address instead of `localhost` (and your port, if you changed it), for example `http://192.168.1.20:8787`.

- **Without Docker,** the window shows the address when Pier starts.
- **With Docker,** run `ipconfig` on Windows or `hostname -I` on Linux to find it.

Pier is made for big screens. It works on a phone too, best held sideways.

## Keep it private

> [!CAUTION]
> **Do not open this port to the internet.** Over plain `http`, anyone on the way can read your password, and your debrid keys sit behind it.

- **Away from home:** use [Tailscale](https://tailscale.com). Install it on the server and on your other devices, and only they can reach Pier. Run `tailscale serve 8787` on the server for a safe `https` address too.
- **Your own domain:** put a web server with HTTPS in front (Caddy, for example). Set `HARBOR_HOSTS` to your domain and `HARBOR_TRUST_PROXY` to `1`.

You can change the password, or sign out every browser, at `/server` on your Pier address. Settings in Pier has a link to it.

<p align="center">
  <img src="docs/images/sign-in.png" width="42%" alt="The sign-in page">&nbsp;&nbsp;<img src="docs/images/server-page.png" width="30%" alt="The /server page: status, updates, password and sign out">
</p>

## Update

Pier Server looks for a new version on GitHub when it starts and every 6 hours. Open `/server` on your Pier address (Settings in Pier has a link) to see it, press **Check now**, and pick a channel:

- **Public** (the default): only normal releases
- **Beta**: test versions too, whichever is newest. Most new things come to Beta first

### Install an update

Docker can't replace itself from inside, so a small script does it on the server, from the Pier Server folder:

- **Windows:** `powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1`
- **Linux or Mac:** `scripts/self-update.sh`

It downloads the new version, keeps the old folder next to it (`pier-server.previous`) and the old Docker image as `harbor-server:previous`, copies the new files in, and runs `docker compose up -d --build`. Your data, `.env` and `docker-compose.override.yml` stay.

> [!TIP]
> If the new version does not start, the script goes back to the old one by itself. To go back by hand, add `-Rollback` (Windows) or `--rollback`. `-DryRun` / `--dry-run` shows what it would do and changes nothing.

Without Docker it does the same and runs `npm ci`; then stop Pier and start it again.

**Installed with `git clone`?** The script leaves a git folder alone. Run `git pull`, then `docker compose up -d --build` (Docker) or `npm ci --omit=dev --omit=optional` and a restart (without Docker).

### Update by itself

Run the script every hour with `-Auto` / `--auto`. It only installs when **Install updates by itself** is on at `/server` (it is by default), or when you pressed **Install** there. What it did is in `update.log`.

- **Windows** (Task Scheduler, as the user that runs Docker Desktop):

  ```powershell
  schtasks /Create /TN "Pier Server update" /SC HOURLY /TR "powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\pier-server\scripts\self-update.ps1 -Auto"
  ```

- **Linux or Mac** (`crontab -e`):

  ```
  17 * * * * cd /path/to/pier-server && scripts/self-update.sh --auto
  ```

Updates replace `docker-compose.yml`. If you changed it, put your changes in `.env` (`HARBOR_HOST_PORT` for another port) or in `docker-compose.override.yml` instead. The old file is kept as `docker-compose.yml.before-update` when it changed.

## Back up

Your settings are in one folder: `data` without Docker, or the `harbor-data` volume with Docker. Stop Pier and copy all of it. To copy it out of Docker:

```bash
docker compose stop
docker compose cp harbor:/data ./pier-backup
docker compose start
```

Recordings and saved files are in `data/files` without Docker, and in the `harbor-files` volume with Docker (`/files`). They can be large. If you leave them out, Pier lists them but can't play them.

> [!IMPORTANT]
> Your keys are encrypted, but `secret.key` in the same folder opens them. Keep the backup somewhere private, and keep that file: without it the rest can't be read.

## Forgot the password

Nothing is lost. These steps only remove the password, and the next start shows a new setup code.

**Docker:**

```bash
docker compose stop
docker compose run --rm harbor node src/main.js reset-password
docker compose up -d
docker compose logs harbor
```

**Without Docker:** stop Pier, run `npm run reset-password` in the folder, and start it again.

## Cast to a TV

Play something and press the cast button. The list shows the Chromecasts, Google TVs, Rokus, DLNA TVs and other Pier apps your server can find. While the TV plays, the browser is the remote: pause, skip, volume, stop, or carry on in the browser from the same spot.

Open Pier by your server's home address, like `http://192.168.1.20:8787`. A TV can't open `localhost`.

**Nothing in the list?** Type the TV's address (it is in the TV's network settings) and press Add. Pier remembers it.

- **Docker on Windows or Mac** can't search your home network, so add TVs by their address.
- **Docker on Linux** can search when it uses the network of the computer itself. Put this in `docker-compose.override.yml` and start Pier again. Pier then uses port 8787, and `HARBOR_HOST_PORT` no longer does anything:

  ```yaml
  services:
    harbor:
      network_mode: host
      ports: !reset []
  ```

The TV gets a secret link to that one video. It stops working when you stop casting, sign out or change the password.

A few limits: Chromecast, Google TV and Roku can't play some live channels, DLNA TVs can't show the subtitles inside a file (subtitles from a site work on many of them), and a Roku may first ask you to allow control by mobile apps.

## Use your own library servers

Komga, Kavita, OPDS feeds and Audiobookshelf work here like they do in the app. If one runs in your home, Pier won't open it until you say so: add its address and port to `HARBOR_ALLOW_HOSTS`, with commas between several, and start Pier again. Pier shows you the exact text to add when you connect the server.

For example, with Komga and Audiobookshelf on the computer 192.168.1.20:

```bash
HARBOR_ALLOW_HOSTS=192.168.1.20:25600,192.168.1.20:13378
```

With Docker, put that line in a file called `.env` next to `docker-compose.yml` and run `docker compose up -d`. In Docker, `localhost` means the container itself, so use the computer's own address.

List only servers you trust: everything Pier opens can reach the addresses in this list.

## Plugins

Plugins work here like they do in the app: Nuvio, Seanime, Sora and Luna, Mangayomi, Aidoku, LNReader and Grayjay. Add them in **Settings > Plugins**. Pier comes with none, and asks before it adds one from a new address.

Plugin code runs in a closed box in your browser. Its calls go through your server, which only opens public addresses for it, never one in your home.

These can't work:

- CloudStream plugins, which are made for the app
- Sites that first check whether you are a person, and sites you have to sign in to

## Torrents

With a debrid service in your settings, Pier uses that first. Without one, the server joins the torrent itself.

> [!IMPORTANT]
> Other people in a torrent can see the internet address of your server. Only use torrents you are allowed to.

- It fetches what you are about to watch, and deletes the oldest pieces when 30 GB are used. `HARBOR_TORRENT_GB` changes that.
- It shares a little while you watch, and leaves the torrent a few minutes after you stop.
- It runs in a closed box of its own. It can't write outside its folder, and it never calls a device in your home.
- `HARBOR_TORRENTS=0` switches it off for everybody. Without Docker it needs Node 22.15 or newer.

## Recordings and saved files

**Recordings** need ffmpeg and a channel list. A plan is kept on the server and starts by itself, also after a restart. Two channels can be recorded at the same time (`HARBOR_RECORDINGS_PARALLEL`), up to 50 GB in all.

**Saved files** are videos, books and manga chapters, up to 100 GB in all. Downloads go on where they stopped. Playlists (HLS) can't be saved.

Both are for everybody who signs in, and can be opened on any of your devices at home while the internet is down.

They need space. Pier always leaves 1 GB of the disk free. To put them on another disk with Docker, write the folder in `.env`. It has to belong to user 1000, the one Pier runs as:

```bash
sudo mkdir -p /mnt/big/pier && sudo chown 1000:1000 /mnt/big/pier
echo "HARBOR_FILES_FOLDER=/mnt/big/pier" >> .env
docker compose up -d
```

Without Docker set `HARBOR_FILES` to the folder.

## Use an iPhone as the remote

1. In the browser, open Settings, Remotes and turn on "Use an iPhone as the remote".
2. In Pier on the iPhone, open TV remote, choose "Add by address" and type the address the browser shows, like `192.168.1.5:8787`. You can also scan the code there with the iPhone's camera.
3. Type the four digits the browser shows.

Without Docker the iPhone lists this server by itself. Docker keeps that inside, so there the address is needed once.

The iPhone controls the page you used last, and that page has to stay open. It works on your own Wi-Fi only, over plain http. A browser needs one click in the page before it may play sound, so it can ask you to click once.

## What's different from the app

A browser can't do everything the app can. These are left out:

- Music and Games
- The app's own voices for reading eBooks aloud. Your device's voices read them instead
- Linking with Pier on a TV
- Upscaling and other picture effects of the app's own player
- Themes that run their own code (other themes work)

Some things stay in the browser you made them in: themes you made yourself, your own fonts and pictures, and plugins.

Changing videos while you watch takes work from the processor, most of all for 4K. If a video stutters, pick a 1080p one, or let the graphics card help with [`HARBOR_ENCODER`](#settings).

## Settings

All of these are optional. Docker reads them from a file called `.env` next to `docker-compose.yml`. Without Docker, set them as environment variables.

| Name | What it does |
| --- | --- |
| `HARBOR_PASSWORD` | Sets the password, so there is no setup code |
| `HARBOR_ALLOW_HOSTS` | Addresses in your home that Pier may call, for add-ons and libraries you run yourself: `192.168.1.5:7000, nas.local`. All others in your home are blocked |
| `HARBOR_HOSTS` | Your own domain, if you open Pier with one |
| `HARBOR_TRUST_PROXY` | `1` when a web server with HTTPS is in front. Leave it out otherwise |
| `HARBOR_MAX_STREAMS` | How many videos may be changed at the same time |
| `HARBOR_TORRENTS`, `HARBOR_RECORDINGS`, `HARBOR_SAVED` | `0` switches that part off |
| `HARBOR_TORRENT_GB`, `HARBOR_RECORDINGS_GB`, `HARBOR_SAVED_GB` | The most space each may use: 30, 50 and 100 if you leave it out. `0` means no limit but the disk |
| `HARBOR_RECORDINGS_PARALLEL` | How many channels may be recorded at the same time, if not 2 |
| `HARBOR_FILES_FOLDER` | With Docker, the folder on your server for recordings, saved files and torrents |
| `HARBOR_FILES` | The same without Docker, if not `data/files` |
| `HARBOR_NAME` | What an iPhone calls this server in its list |
| `HARBOR_ANNOUNCE` | `0` stops iPhones from finding this server by themselves. `1` turns it on in Docker, where it only works with host networking |
| `HARBOR_PORT` | The port, if not 8787. Not for Docker: use `HARBOR_HOST_PORT` |
| `HARBOR_HOST_PORT` | With Docker, the port on your server, if not 8787 |
| `HARBOR_CAST_DISCOVERY` | `0` stops the search for TVs. Adding one by its address still works |
| `HARBOR_UPDATE_CHECK` | `0` stops the checks for new versions |
| `HARBOR_UPDATE_TOKEN` | A read-only GitHub token, only for update checks on a private copy of this repository |
| `HARBOR_DATA` | Where the data folder is. Not for Docker |
| `HARBOR_ENCODER` | `h264_nvenc` (NVIDIA), `h264_qsv` (Intel), `h264_amf` (AMD) or `h264_videotoolbox` (Mac). Not for Docker |
| `HARBOR_FFMPEG`, `HARBOR_FFPROBE` | Where these programs are, if Pier can't find them |

## Questions

<details>
<summary><b>Does it host or come with any movies or shows?</b></summary>

No. Pier hosts no media and comes with no content add-ons. You add the sources you want. Use it with media you have the right to watch.

</details>

<details>
<summary><b>What computer do I need?</b></summary>

Anything that stays on: an old laptop, a mini PC, a NAS that runs Docker. Most videos play as they are. Only videos a browser can't play get changed by the server, and those use more processor, most of all 4K.

</details>

<details>
<summary><b>Can my whole family use it?</b></summary>

Yes. Everyone signs in with the same server password, then picks their own Pier profile, each with its own library and history.

</details>

<details>
<summary><b>Is my data sent anywhere?</b></summary>

It stays on your server. The only outside calls are the ones Pier makes for you, to the add-ons and services you set up.

</details>

<details>
<summary><b>Where's the official Harbor?</b></summary>

At [HarborCommunity/Harbor](https://github.com/HarborCommunity/Harbor). Pier is based on it. Pier Server serves a build of Pier, with the changes it needs to run in a browser.

</details>

## For developers

The server is plain JavaScript (Node 22.12 or newer) with two packages: `ws`, and `webtorrent` for torrents. Nothing is compiled, and no package may run a script when it is installed.

`npm audit` names `ip`, which comes with `webtorrent`. Pier does not rely on it: its own guard checks every address the torrent part calls.

| Folder | What's in it |
| --- | --- |
| `src` | The server: sign-in, saved data, address guard, add-on relay, socket proxy, update checks, the ffmpeg video pieces, torrents, recordings and saved files |
| `pages` | The sign-in and `/server` pages |
| `web` | The built Pier app that browsers get |
| `scripts` | `self-update.sh` / `.ps1` install updates, `release.sh` makes a release, `update-web.mjs` builds `web` again, `notices.mjs` collects the licences |
| `test` | Tests for all of the above |

```bash
npm ci
npm test                                       # the video tests need ffmpeg
npm start                                      # http://localhost:8787
npm run update-web -- <folder of the Pier app>
scripts/release.sh beta --dry-run              # what a beta release would do
```

The **Check** workflow in GitHub Actions builds the Docker image and starts Pier on Linux and Windows the way this README says. Start it from **Actions > Check > Run workflow**.

## Credits and licence

[MIT](LICENSE). Harbor, which Pier is based on, is made by [HarborCommunity](https://github.com/HarborCommunity/Harbor) and its contributors. The licences of everything inside are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

Pier hosts no media and comes with no content add-ons. It is not affiliated with Stremio.
