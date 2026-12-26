let parsedData = null;

// --- 1. Device Diagnostic Helper ---
document.getElementById('btnInspectDevice').addEventListener('click', async () => {
  const logEl = document.getElementById('deviceLog');
  logEl.classList.remove('hidden');
  logEl.textContent = 'Requesting folder access...';

  try {
    const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
    let output = `Selected Folder: ${dirHandle.name}\n\n`;

    // Check GarminDevice.xml for Adventures schema definition
    try {
      const deviceFile = await dirHandle.getFileHandle('GarminDevice.xml');
      const text = await (await deviceFile.getFile()).text();
      const match = text.match(/<DataType>[\s\S]*?Adventures[\s\S]*?<\/DataType>/i);
      output += '--- GarminDevice.xml (Adventures DataType) ---\n';
      output += match ? match[0] : 'No Adventures DataType block found in GarminDevice.xml.';
      output += '\n\n';
    } catch {
      output += 'GarminDevice.xml not found in selected root (make sure you selected the "Garmin" folder).\n\n';
    }

    // Check existing .adv files
    try {
      const advDir = await dirHandle.getDirectoryHandle('Adventures');
      output += '--- Existing Files in Garmin/Adventures ---\n';
      for await (const entry of advDir.values()) {
        output += `• ${entry.name}\n`;
        if (entry.kind === 'file' && entry.name.endsWith('.adv')) {
          const sampleText = await (await entry.getFile()).text();
          output += `\nSample (${entry.name}):\n${sampleText.slice(0, 1500)}\n`;
        }
      }
    } catch {
      output += 'No Garmin/Adventures subfolder found yet.\n';
    }

    logEl.textContent = output;
  } catch (err) {
    logEl.textContent = `Cancelled or error: ${err.message}`;
  }
});

// --- 2. Parse Uploaded GPX & Geocache Files ---
document.getElementById('gpxInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files);
  if (!files.length) return;

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  let trkName = '';
  let allTrkpts = [];
  let allWaypoints = [];

  for (const file of files) {
    const xmlText = await file.text();
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

    // Grab track name and track points if present
    const docTrkName = xmlDoc.querySelector('trk > name')?.textContent;
    if (docTrkName && !trkName) trkName = docTrkName;

    const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt')).map((pt) => ({
      lat: pt.getAttribute('lat'),
      lon: pt.getAttribute('lon'),
      ele: pt.querySelector('ele')?.textContent || null,
      time: pt.querySelector('time')?.textContent || null,
    }));
    allTrkpts.push(...trkpts);

    // Grab standard waypoints AND Groundspeak geocaches
    const wpts = Array.from(xmlDoc.querySelectorAll('wpt')).map((wpt, idx) => {
      const gsCache = wpt.getElementsByTagNameNS('*', 'cache')[0];
      const cacheName = gsCache?.getElementsByTagNameNS('*', 'name')[0]?.textContent;
      const gcCode = wpt.querySelector('name')?.textContent || `WPT-${idx + 1}`;
      const wptType = wpt.querySelector('type')?.textContent || (gsCache ? 'Geocache|Traditional Cache' : 'user');

      // Serialize raw Groundspeak XML block intact if this waypoint is a geocache
      const rawExtensionXml = gsCache ? serializer.serializeToString(gsCache) : null;

      return {
        id: crypto.randomUUID(),
        isGeocache: Boolean(gsCache),
        gcCode,
        displayName: gsCache && cacheName ? `${gcCode} - ${cacheName}` : gcCode,
        desc: wpt.querySelector('desc')?.textContent || '',
        sym: wpt.querySelector('sym')?.textContent || (gsCache ? 'Geocache' : 'Flag, Blue'),
        type: wptType,
        lat: wpt.getAttribute('lat'),
        lon: wpt.getAttribute('lon'),
        ele: wpt.querySelector('ele')?.textContent || null,
        rawExtensionXml,
      };
    });
    allWaypoints.push(...wpts);
  }

  if (allTrkpts.length === 0) {
    alert('No <trkpt> track points found. Please include at least one GPX file containing a route/track.');
    return;
  }

  if (!trkName) trkName = files[0].name.replace(/\.gpx$/i, '');

  parsedData = {
    adventureGuid: crypto.randomUUID(),
    trackGuid: crypto.randomUUID(),
    trkName,
    trkpts: allTrkpts,
    waypoints: allWaypoints,
  };

  document.getElementById('advName').value = trkName;
  const cacheCount = allWaypoints.filter((w) => w.isGeocache).length;
  const wptCount = allWaypoints.length - cacheCount;

  // Auto-switch Activity Type to Geocaching if geocaches were loaded
  if (cacheCount > 0) {
    document.getElementById('advActivity').value = 'Geocaching';
  }

  const summary = document.getElementById('gpxSummary');
  summary.classList.remove('hidden');
  summary.textContent = `Loaded "${trkName}": ${allTrkpts.length} track points, ${cacheCount} geocaches, ${wptCount} standard waypoints.`;

  renderWaypoints();
  document.getElementById('btnWriteGarmin').disabled = false;
  document.getElementById('btnDownloadPair').disabled = false;
});

function renderWaypoints() {
  const list = document.getElementById('waypointList');
  list.innerHTML = '';
  if (!parsedData.waypoints.length) {
    list.innerHTML = '<li style="color:#94a3b8;">No waypoints or geocaches loaded (Adventure will use track only).</li>';
    return;
  }
  parsedData.waypoints.forEach((wpt, index) => {
    const badge = wpt.isGeocache ? '🧭 Geocache' : '📍 Waypoint';
    const li = document.createElement('li');
    li.innerHTML = `<span><strong>#${index + 1}</strong> [${badge}] ${escapeXml(wpt.displayName)}</span>
      <span>
        <button type="button" class="secondary" onclick="moveWpt(${index}, -1)" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="secondary" onclick="moveWpt(${index}, 1)" ${index === parsedData.waypoints.length - 1 ? 'disabled' : ''}>↓</button>
      </span>`;
    list.appendChild(li);
  });
}

window.moveWpt = (idx, dir) => {
  const arr = parsedData.waypoints;
  const target = idx + dir;
  if (target < 0 || target >= arr.length) return;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  renderWaypoints();
};

// --- 3. Build Paired .adv & .gpx XML (With Groundspeak Namespace) ---
function buildAdventurePackage() {
  const title = document.getElementById('advName').value.trim() || parsedData.trkName;
  const desc = document.getElementById('advDesc').value.trim();
  const activity = document.getElementById('advActivity').value;
  const difficulty = document.getElementById('advDifficulty').value;
  const duration = document.getElementById('advDuration').value;
  const nowIso = new Date().toISOString();

  const startPt = parsedData.trkpts[0];
  const endPt = parsedData.trkpts[parsedData.trkpts.length - 1];

  const wptXml = parsedData.waypoints
    .map(
      (w) => `  <wpt lat="${w.lat}" lon="${w.lon}">
    ${w.ele ? `<ele>${w.ele}</ele>` : ''}
    <name>${escapeXml(w.gcCode)}</name>
    ${w.desc ? `<desc>${escapeXml(w.desc)}</desc>` : ''}
    <sym>${escapeXml(w.sym)}</sym>
    <type>${escapeXml(w.type)}</type>
    <extensions>
      <gpxx:WaypointExtension>
        <gpxx:DisplayMode>SymbolAndName</gpxx:DisplayMode>
      </gpxx:WaypointExtension>
      ${w.rawExtensionXml ? w.rawExtensionXml : ''}
    </extensions>
  </wpt>`
    )
    .join('\n');

  const trkptXml = parsedData.trkpts
    .map(
      (pt) => `      <trkpt lat="${pt.lat}" lon="${pt.lon}">
        ${pt.ele ? `<ele>${pt.ele}</ele>` : ''}
        ${pt.time ? `<time>${pt.time}</time>` : ''}
      </trkpt>`
    )
    .join('\n');

  const gpxString = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<gpx xmlns="http://topografix.com"
     xmlns:gpxx="http://garmin.com"
     xmlns:groundspeak="http://groundspeak.com"
     creator="GarminAdventureMakerWeb"
     version="1.1"
     xmlns:xsi="http://w3.org"
     xsi:schemaLocation="http://topografix.com http://topografix.com http://garmin.com http://garmin.com http://groundspeak.com http://groundspeak.com">
  <metadata>
    <link href="https://github.com">
      <text>Garmin Adventure Maker</text>
    </link>
    <time>${nowIso}</time>
  </metadata>
${wptXml}
  <trk>
    <name>${escapeXml(title)}</name>
    <extensions>
      <gpxx:TrackExtension>
        <gpxx:DisplayColor>DarkRed</gpxx:DisplayColor>
      </gpxx:TrackExtension>
    </extensions>
    <trkseg>
${trkptXml}
    </trkseg>
  </trk>
</gpx>`;

  const itemEntries = parsedData.waypoints
    .map(
      (w, idx) => `    <Item>
      <WaypointName>${escapeXml(w.gcCode)}</WaypointName>
      <Order>${idx}</Order>
    </Item>`
    )
    .join('\n');

  const advString = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<Adventure xmlns="http://garmin.com"
           xmlns:xsi="http://w3.org"
           xsi:schemaLocation="http://garmin.com http://garmin.com">
  <GlobalId>${parsedData.adventureGuid}</GlobalId>
  <Name>${escapeXml(title)}</Name>
  <Description>${escapeXml(desc)}</Description>
  <Activity>${escapeXml(activity)}</Activity>
  <Difficulty>${difficulty}</Difficulty>
  <Duration>${duration}</Duration>
  <StartPosition lat="${startPt.lat}" lon="${startPt.lon}" />
  <EndPosition lat="${endPt.lat}" lon="${endPt.lon}" />
  <MainTrack>
    <GpxFile>${parsedData.adventureGuid}.gpx</GpxFile>
    <TrackName>${escapeXml(title)}</TrackName>
  </MainTrack>
  <Items>
${itemEntries}
  </Items>
</Adventure>`;

  return {
    baseName: parsedData.adventureGuid,
    gpxString,
    advString,
  };
}

// --- 4. Write Directly to Connected Garmin Device ---
document.getElementById('btnWriteGarmin').addEventListener('click', async () => {
  const status = document.getElementById('statusMsg');
  try {
    const garminDir = await window.showDirectoryPicker({ mode: 'readwrite' });
    const advDir = await garminDir.getDirectoryHandle('Adventures', { create: true });
    const gpxDir = await garminDir.getDirectoryHandle('GPX', { create: true });

    const pkg = buildAdventurePackage();

    const advFileHandle = await advDir.getFileHandle(`${pkg.baseName}.adv`, { create: true });
    const advWritable = await advFileHandle.createWritable();
    await advWritable.write(pkg.advString);
    await advWritable.close();

    const gpxFileHandle = await gpxDir.getFileHandle(`${pkg.baseName}.gpx`, { create: true });
    const gpxWritable = await gpxFileHandle.createWritable();
    await gpxWritable.write(pkg.gpxString);
    await gpxWritable.close();

    status.textContent = `✅ Success! Wrote ${pkg.baseName}.adv and .gpx to your Garmin. Safely eject USB to test.`;
  } catch (err) {
    status.textContent = `❌ Write failed: ${err.message}`;
  }
});

// --- Fallback Download ---
document.getElementById('btnDownloadPair').addEventListener('click', () => {
  const pkg = buildAdventurePackage();
  triggerDownload(`${pkg.baseName}.adv`, pkg.advString, 'application/xml');
  triggerDownload(`${pkg.baseName}.gpx`, pkg.gpxString, 'application/gpx+xml');
});

function triggerDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
