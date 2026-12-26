# 🏔️ Garmin Adventure Maker (Web)

A lightweight, client-side web application that converts standard `.gpx` tracks and waypoints into native **Garmin Adventures** (`.adv` + `.gpx` packages) and writes them directly to your Garmin GPS device over USB.

Built specifically for **ChromeOS** and **Linux** users who cannot run Garmin BaseCamp.

## ✨ Features

* **100% Client-Side & Private:** Runs entirely in your browser and hosts cleanly on GitHub Pages. No servers, accounts, or data uploads.
* **Direct USB Device Writing:** Uses the browser's **File System Access API** to write `.adv` and `.gpx` files straight into your connected Garmin's `Garmin/Adventures/` and `Garmin/GPX/` directories.
* **Custom Adventure Metadata:** Set your Adventure's title, description, activity type (Hiking, Cycling, Geocaching, etc.), difficulty, and duration.
* **Waypoint Ordering:** Organize and sequence your GPX waypoints into ordered Adventure stages/chapters.

## 🧭 Supported Devices

Tested with and built for the **Garmin eTrex 32x**, though it should work with any Garmin handheld that supports the native `Adventures` menu:
* Garmin eTrex 20x / 22x / 30x / 32x
* Garmin GPSMAP 64 / 65 / 66 / 67 series
* Garmin Oregon & Montana series

## 🚀 How It Works

Garmin Adventures are composed of paired XML files linked via matching UUIDs:
1. **`Garmin/Adventures/<uuid>.adv`** — An XML manifest containing the Adventure's metadata, track reference GUID, and ordered waypoint list.
2. **`Garmin/GPX/<uuid>.gpx`** — The standard GPX file containing the track geometry and waypoints, injected with Garmin's required XML namespaces and GUID extensions.

## 🛠️ Usage

1. Open the web app in a Chromium-based browser (**Chrome**, **Edge**, **Brave**, or **ChromeOS**).
2. Upload or drag-and-drop a standard `.gpx` file exported from tools like GPX Studio, Komoot, or AllTrails.
3. Fill in your Adventure details and arrange your waypoints.
4. Plug your Garmin device into your computer via USB.
5. Click **"Write to Garmin"**, select the root `Garmin` folder on your device when prompted, and safely eject your GPS.
