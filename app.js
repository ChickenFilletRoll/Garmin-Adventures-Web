let parsedData = null;

// --- 1. Device Diagnostic Helper ---
document.getElementById('btnInspectDevice').addEventListener('click', async () => {
  const logEl = document.getElementById('deviceLog');
  logEl.classList.remove('hidden');
  logEl.textContent = 'Requesting folder access...';

  try {
    const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
    let output = `Selected Folder: ${dirHandle.name}\n\n`;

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

    try {
      const advDir = await dirHandle.getDirectoryHandle('Adventures');
      output += '--- Existing Files in Garmin/Adventures ---\n';
      for await (const entry of advDir.values()) {
        output += `• ${entry.name}\n`;
        if (entry.kind === 'file' && entry.name.toUpperCase().endsWith('.ADV')) {
          const sampleText = await (await entry.getFile()).text();
          output += `\nSample (${entry.name}):\n${sampleText.slice(0, 1500)}\n`;
        }
      }
    } catch {
      output += 'No Garmin/Adventures subfolder found yet (will be created automatically on write).\n';
    }

    logEl.textContent = output;
  } catch (err) {
    logEl.textContent = `Cancelled or error: ${err.message}`;
  }
});

// --- 2. Parse & Append Uploaded GPX & Geocache Files ---
document.getElementById('btnClearGpx').addEventListener('click', () => {
  parsedData = null;
  document.getElementById('gpxInput').value = '';
  document.getElementById('advName').value = '';
  document.getElementById('gpxSummary').classList.add('hidden');
  document.getElementById('waypointList').innerHTML = '';
  document.getElementById('btnWriteGarmin').disabled = true;
  document.getElementById('btnDownloadPair').disabled = true;
  document.getElementById('btnStripNonCaches').disabled = true;
  document.getElementById('statusMsg').textContent = '';
});

document.getElementById('btnStripNonCaches').addEventListener('click', () => {
  if (!parsedData) return;
  parsedData.waypoints = parsedData.waypoints.filter((w) => w.isGeocache);
  updateSummaryAndUI();
});

document.getElementById('gpxInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files);
  if (!files.length) return;

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  if (!parsedData) {
    parsedData = {
      adventureGuid: crypto.randomUUID().toUpperCase(),
      trackGuid: crypto.randomUUID().toUpperCase(),
      trkName: '',
      trkpts: [],
      waypoints: [],
    };
  }

  for (const file of files) {
    const xmlText = await file.text();
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

    const docTrkName = xmlDoc.querySelector('trk > name, rte > name')?.textContent;
    if (docTrkName && !parsedData.trkName) {
      parsedData.trkName = docTrkName;
    }

    let pts = Array.from(xmlDoc.querySelectorAll('trkpt'));
    if (pts.length === 0) {
      pts = Array.from(xmlDoc.querySelectorAll('rtept'));
    }

    const mappedPts = pts.map((pt) => ({
      lat: pt.getAttribute('lat'),
      lon: pt.getAttribute('lon'),
      ele: pt.querySelector('ele')?.textContent || null,
      time: pt.querySelector('time')?.textContent || null,
    }));

    if (mappedPts.length > 0) {
      parsedData.trkpts.push(...mappedPts);
      if (!parsedData.trkName) {
        parsedData.trkName = file.name.replace(/\.gpx$/i, '');
      }
    }

    const wpts = Array.from(xmlDoc.querySelectorAll('wpt')).map((wpt, idx) => {
      const gsCache = wpt.getElementsByTagNameNS('*', 'cache')[0];
      const cacheName = gsCache?.getElementsByTagNameNS('*', 'name')[0]?.textContent;
      const gcCode = wpt.querySelector('name')?.textContent || `WPT-${parsedData.waypoints.length + idx + 1}`;
      const wptType = wpt.querySelector('type')?.textContent || (gsCache ? 'Geocache|Traditional Cache' : 'user');
      const rawExtensionXml = gsCache ? serializer.serializeToString(gsCache) : null;

      return {
        id: crypto.randomUUID().toUpperCase(),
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

    for (const w of wpts) {
      if (!parsedData.waypoints.some((existing) => existing.gcCode === w.gcCode)) {
        parsedData.waypoints.push(w);
      }
    }
  }

  e.target.value = '';

  const titleInput = document.getElementById('advName');
  if (!titleInput.value.trim() && parsedData.trkName) {
    titleInput.value = parsedData.trkName;
  }

  if (parsedData.waypoints.some((w) => w.isGeocache)) {
    document.getElementById('advActivity').value = 'Geocaching';
  }

  updateSummaryAndUI();
});

function updateSummaryAndUI() {
  if (!parsedData) return;
  const cacheCount = parsedData.waypoints.filter((w) => w.isGeocache).length;
  const wptCount = parsedData.waypoints.length - cacheCount;

  const summary = document.getElementById('gpxSummary');
  summary.classList.remove('hidden');

  if (parsedData.trkpts.length === 0) {
    summary.style.color = '#fbbf24';
    summary.textContent = `Loaded ${cacheCount} geocaches and ${wptCount} waypoints — now upload your route .gpx file to enable export.`;
    document.getElementById('btnWriteGarmin').disabled = true;
    document.getElementById('btnDownloadPair').disabled = true;
  } else {
    summary.style.color = '#34d399';
    summary.textContent = `Ready! "${parsedData.trkName || 'Route'}": ${parsedData.trkpts.length} track points, ${cacheCount} geocaches, ${wptCount} standard waypoints.`;
    document.getElementById('btnWriteGarmin').disabled = false;
    document.getElementById('btnDownloadPair').disabled = false;
  }

  document.getElementById('btnStripNonCaches').disabled = wptCount === 0;
  renderWaypoints();
}

function renderWaypoints() {
  const list = document.getElementById('waypointList');
  list.innerHTML = '';
  if (!parsedData || !parsedData.waypoints.length) {
    list.innerHTML = '<li style="color:#94a3b8;">No waypoints or geocaches loaded (Adventure will use track only).</li>';
    return;
  }
  parsedData.waypoints.forEach((wpt, index) => {
    const badge = wpt.isGeocache ? '🧭 Geocache' : '📍 Waypoint';
    const li = document.createElement('li');
    li.innerHTML = `<span><strong>#${index + 1}</strong> [${badge}] ${escapeXml(wpt.displayName)}</span>
      <span style="display: flex; gap: 0.25rem;">
        <button type="button" class="secondary" onclick="moveWpt(${index}, -1)" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="secondary" onclick="moveWpt(${index}, 1)" ${index === parsedData.waypoints.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="secondary" style="color:#f87171;" onclick="removeWpt(${index})" title="Remove">✕</button>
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

window.removeWpt = (idx) => {
  parsedData.waypoints.splice(idx, 1);
  updateSummaryAndUI();
};

// --- 3. Build Paired .ADV & .GPX XML ---
function buildAdventurePackage() {
  const title = document.getElementById('advName').value.trim() || parsedData.trkName;
  const desc = document.getElementById('advDesc').value.trim();
  const activity = document.getElementById('advActivity').value;
  const difficulty = document.getElementById('advDifficulty').value;
  const duration = document.getElementById('advDuration').value;
  const nowIso = new Date().toISOString();

  const startPt = parsedData.trkpts[0];
  const endPt = parsedData.trkpts[parsedData.trkpts.length - 1];

  // Construct full XML schema URIs safely
  const NS_GPX = ['http://', 'www.topografix.com/GPX/1/1'].join('');
  const NS_GPXX = ['http://', 'www.garmin.com/xmlschemas/GpxExtensions/v3'].join('');
  const NS_ADV_EXT = ['http://', 'www.garmin.com/xmlschemas/AdventuresExtensions/v1'].join('');
  const NS_GS = ['http://', 'groundspeak.com'].join('');
  const NS_XSI = ['http://', 'www.w3.org/2001/XMLSchema-instance'].join('');
  const NS_ADV = ['http://', 'garmin.com'].join('');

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
      <adv:AdventureExtension>
        <adv:GlobalId>${w.id}</adv:GlobalId>
      </adv:AdventureExtension>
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
<gpx xmlns="${NS_GPX}"
     xmlns:gpxx="${NS_GPXX}"
     xmlns:adv="${NS_ADV_EXT}"
     xmlns:groundspeak="${NS_GS}"
     creator="Garmin Desktop App"
     version="1.1"
     xmlns:xsi="${NS_XSI}">
  <metadata>
    <time>${nowIso}</time>
  </metadata>
${wptXml}
  <trk>
    <name>${escapeXml(title)}</name>
    <extensions>
      <gpxx:TrackExtension>
        <gpxx:DisplayColor>DarkRed</gpxx:DisplayColor>
      </gpxx:TrackExtension>
      <adv:AdventureExtension>
        <adv:GlobalId>${parsedData.trackGuid}</adv:GlobalId>
      </adv:AdventureExtension>
    </extensions>
    <trkseg>
${trkptXml}
    </trkseg>
  </trk>
</gpx>`;

  const itemEntries = parsedData.waypoints
    .map(
      (w, idx) => `    <Item>
      <WaypointGlobalId>${w.id}</WaypointGlobalId>
      <WaypointName>${escapeXml(w.gcCode)}</WaypointName>
      <Order>${idx}</Order>
    </Item>`
    )
    .join('\n');

  const advString = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<Adventure xmlns="${NS_ADV}"
           xmlns:xsi="${NS_XSI}">
  <GlobalId>${parsedData.adventureGuid}</GlobalId>
  <Name>${escapeXml(title)}</Name>
  <Description>${escapeXml(desc)}</Description>
  <Activity>${escapeXml(activity)}</Activity>
  <Difficulty>${difficulty}</Difficulty>
  <Duration>${duration}</Duration>
  <StartPosition lat="${startPt.lat}" lon="${startPt.lon}" />
  <EndPosition lat="${endPt.lat}" lon="${endPt.lon}" />
  <MainTrack>
    <TrackGlobalId>${parsedData.trackGuid}</TrackGlobalId>
    <GpxFile>${parsedData.adventureGuid}.GPX</GpxFile>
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

    const advFileHandle = await advDir.getFileHandle(`${pkg.baseName}.ADV`, { create: true });
    const advWritable = await advFileHandle.createWritable();
    await advWritable.write(pkg.advString);
    await advWritable.close();

    const gpxFileHandle = await gpxDir.getFileHandle(`${pkg.baseName}.GPX`, { create: true });
    const gpxWritable = await gpxFileHandle.createWritable();
    await gpxWritable.write(pkg.gpxString);
    await gpxWritable.close();

    status.textContent = `✅ Success! Wrote ${pkg.baseName}.ADV and .GPX to your Garmin. Safely eject USB to test.`;
  } catch (err) {
    status.textContent = `❌ Write failed: ${err.message}`;
  }
});

// --- Fallback Download ---
document.getElementById('btnDownloadPair').addEventListener('click', () => {
  const pkg = buildAdventurePackage();
  triggerDownload(`${pkg.baseName}.ADV`, pkg.advString, 'application/xml');
  triggerDownload(`${pkg.baseName}.GPX`, pkg.gpxString, 'application/gpx+xml');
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
