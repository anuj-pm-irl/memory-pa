function placeMarkers(nodes, width, height) {
  const count = nodes.length;
  if (count > 240) {
    const columns = Math.max(1, Math.round(Math.sqrt(count * width / height)));
    nodes.forEach((node, i) => {
      node.x = (i % columns + .5) * width / columns;
      node.y = (Math.floor(i / columns) + .5) * height / Math.ceil(count / columns);
    });
    return;
  }
  // Keep disconnected parts of the archive apart, so a trail never crosses an
  // unrelated cluster simply because two names happen to sort beside each other.
  const components = [];
  const seen = new Set();
  for (const seed of nodes) {
    if (seen.has(seed)) continue;
    const members = [];
    const queue = [seed];
    seen.add(seed);
    while (queue.length) {
      const node = queue.pop();
      members.push(node);
      for (const edge of node.layoutTrails || node.trails) {
        const other = edge.a === node ? edge.b : edge.a;
        if (!seen.has(other)) { seen.add(other); queue.push(other); }
      }
    }
    components.push(members);
  }
  function placeGroup(members, box) {
    const {x, y, w, h} = box;
    const cx = x + w / 2, cy = y + h / 2;
    members.forEach((node, i) => {
      const radius = Math.sqrt((i + .5) / members.length);
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      node.x = cx + w * .35 * radius * Math.cos(angle);
      node.y = cy + h * .37 * radius * Math.sin(angle);
    });
    const localTrails = members.flatMap(node => (node.layoutTrails || node.trails).filter(edge => edge.a === node));
    for (let iteration = 0; iteration < 110; iteration++) {
      for (const node of members) {
        node.dx = (cx - node.x) * .012;
        node.dy = (cy - node.y) * .012;
      }
      members.forEach((a, i) => {
        for (let j = i + 1; j < members.length; j++) {
          const b = members[j];
          const dx = a.x - b.x, dy = a.y - b.y;
          const distance = Math.max(1, Math.hypot(dx, dy * 1.32));
          const force = .28 * Math.max(0, 205 - distance) / distance;
          a.dx += dx * force;
          a.dy += dy * force;
          b.dx -= dx * force;
          b.dy -= dy * force;
        }
      });
      for (const {a, b} of localTrails) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const force = .048 * (distance - 148) / distance;
        a.dx += dx * force;
        a.dy += dy * force;
        b.dx -= dx * force;
        b.dy -= dy * force;
      }
      const px = Math.min(86, w * .24), py = Math.min(62, h * .22);
      for (const n of members) {
        n.x = Math.max(x + px, Math.min(x + w - px, n.x + n.dx));
        n.y = Math.max(y + py, Math.min(y + h - py, n.y + n.dy));
      }
    }
    if (snapshot.archive) {
      // Leave room for each pin's icon and label after the links settle.
      for (let pass = 0; pass < 30; pass++) {
        let overlaps = 0;
        members.forEach((a, i) => {
          for (const b of members.slice(i + 1)) {
            const dx = b.x - a.x, dy = b.y - a.y;
            const spaceX = (a.labelWidth + b.labelWidth) / 2 + 9 - Math.abs(dx);
            const spaceY = 99 - Math.abs(dy);
            if (spaceX <= 0 || spaceY <= 0) continue;
            overlaps++;
            if (spaceX < spaceY) {
              const move = (Math.sign(dx) || 1) * (spaceX + 1) / 2;
              a.x -= move; b.x += move;
            } else {
              const move = (Math.sign(dy) || 1) * (spaceY + 1) / 2;
              a.y -= move; b.y += move;
            }
          }
        });
        if (!overlaps) break;
        for (const n of members) {
          const px = Math.min(n.labelWidth / 2 + 5, w / 2), py = Math.min(50, h / 2);
          n.x = Math.max(x + px, Math.min(x + w - px, n.x));
          n.y = Math.max(y + py, Math.min(y + h - py, n.y));
        }
      }
    }
  }
  function divide(groups, box) {
    if (!groups.length) return;
    if (groups.length === 1) { placeGroup(groups[0], box); return; }
    const size = groups.reduce((sum, group) => sum + group.length, 0);
    let weight = groups[0].length, split = 1;
    while (split < groups.length - 1 && weight + groups[split].length / 2 < size / 2) {
      weight += groups[split++].length;
    }
    const share = weight / size;
    const first = {...box}, rest = {...box};
    if (box.w >= box.h) {
      first.w = box.w * share; rest.x += first.w; rest.w -= first.w;
    } else {
      first.h = box.h * share; rest.y += first.h; rest.h -= first.h;
    }
    divide(groups.slice(0, split), first);
    divide(groups.slice(split), rest);
  }
  components.sort((a, b) => b.length - a.length);
  divide(components, {x: 0, y: 0, w: width, h: height});
}

function paintTerrain(canvas, width, height) {
  const margin = 420;
  const paperWidth = width + margin * 2;
  const paperHeight = height + margin * 2;
  const ratio = Math.min(1.5, 2500 / Math.max(paperWidth, paperHeight));
  canvas.width = Math.round(paperWidth * ratio);
  canvas.height = Math.round(paperHeight * ratio);
  Object.assign(canvas.style, {
    width: paperWidth + "px", height: paperHeight + "px",
    left: -margin + "px", top: -margin + "px"
  });
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.translate(margin, margin);
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.fillStyle = "#f4f3e8";
  ctx.fillRect(-margin, -margin, paperWidth, paperHeight);

  function hills(x, y, rx, ry, seed, shades) {
    for (let ring = 0; ring < 6; ring++) {
      ctx.beginPath();
      for (let step = 0; step < 184; step++) {
        const a = step * 2 * Math.PI / 184;
        const r = (1 - ring * .096) * (1 + .13 * Math.cos(3 * a + seed) + .06 * Math.sin(5 * a - seed) + .025 * Math.cos(9 * a));
        const px = x + rx * r * Math.cos(a) + ring * 1.8;
        const py = y + ry * r * Math.sin(a) - ring * 2.1;
        if (step) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = shades[Math.floor(ring / 2)];
      ctx.fill();
      ctx.strokeStyle = "#a6b09562";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  hills(.17 * width, .20 * height, .32 * width, .37 * height, 1.4, ["#eaecda", "#e4e8d3", "#dde4c9"]);
  hills(.9 * width, .59 * height, .36 * width, .43 * height, 3.2, ["#e9ecda", "#e4e9d2", "#dce4ca"]);
  hills(.24 * width, 1.16 * height, .38 * width, .34 * height, .5, ["#edebda", "#e8e6d4", "#e4e3cd"]);

  const river = new Path2D();
  river.moveTo(.57 * width, -margin);
  river.bezierCurveTo(.89 * width, .02 * height, .47 * width, .16 * height, .52 * width, .43 * height);
  river.bezierCurveTo(.57 * width, .66 * height, .32 * width, .75 * height, .4 * width, .98 * height);
  river.bezierCurveTo(.43 * width, 1.1 * height, .53 * width, 1.2 * height, .47 * width, height + margin);
  for (const [stroke, thickness] of [["#bfcdb6", 37], ["#e5eee1", 34], ["#c6ded5", 28], ["#c1dcd3", 16]]) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = thickness;
    ctx.stroke(river);
  }

  let seed = 183;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = "#70846628";
    ctx.fillRect(random() * paperWidth - margin, random() * paperHeight - margin, 1.3, 1.3);
  }
  const groves = [[.12,.19], [.76,.78], [.24,.67], [.88,.38], [.3,.13], [.13,.84], [.72,.18]];
  for (const [cx, cy] of groves) {
    for (let i = 0; i < 4; i++) {
      const x = width * cx + random() * 26;
      const y = height * cy + random() * 16;
      const h = 8 + random() * 6;
      ctx.fillStyle = "#91a583";
      ctx.strokeStyle = "#7a9274";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - h * .6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y - h);
      ctx.lineTo(x - h * .32, y - h * .25);
      ctx.quadraticCurveTo(x, y - h * .12, x + h * .32, y - h * .25);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// Both levels share the same drag threshold, pinch, keyboard and trackpad input.
function bindCamera(map, pointers, pan, zoom, hidePeek) {
  let dragged = false;
  map.addEventListener("wheel", event => {
    event.preventDefault();
    hidePeek();
    const rect = map.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * .009), event.clientX - rect.left, event.clientY - rect.top);
    else {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.clientHeight : 1;
      pan(-event.deltaX * unit, -event.deltaY * unit);
    }
  }, {passive: false});
  map.onkeydown = event => {
    if (event.target !== map) return;
    const offsets = {ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 50], ArrowDown: [0, -50]};
    if (offsets[event.key]) {
      event.preventDefault();
      const [dx, dy] = offsets[event.key];
      pan(dx,dy);
    } else if (event.key === "+" || event.key === "=") zoom(1.25);
    else if (event.key === "-") zoom(.8);
  };
  map.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest(".map-tools,.scope-button,.map-stamp,.orbit-pages")) return;
    if (!pointers.size) dragged = false;
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY});
    if (pointers.size > 1) dragged = true;
    event.target.setPointerCapture(event.pointerId);
    hidePeek();
  });
  map.addEventListener("pointermove", event => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    if (!dragged && Math.hypot(event.clientX - p.startX, event.clientY - p.startY) < 4) return;
    dragged = true;
    map.classList.add("dragging");
    if (other) {
      const frame = map.getBoundingClientRect();
      const oldDistance = Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      const newDistance = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      zoom(newDistance / oldDistance, (p.x + other.x) / 2 - frame.left, (p.y + other.y) / 2 - frame.top);
    }
    pan((event.clientX - p.x) / (other ? 2 : 1), (event.clientY - p.y) / (other ? 2 : 1));
    p.x = event.clientX; p.y = event.clientY;
    paint();
  });
  function finishPointer(event) {
    pointers.delete(event.pointerId);
    if (!pointers.size) map.classList.remove("dragging");
  }
  map.onpointerup = map.onpointercancel = finishPointer;
  map.addEventListener("click", event => {
    if (dragged && event.detail && !event.target.closest(".map-tools,.scope-button,.map-stamp,.orbit-pages")) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    dragged = false;
  }, true);
}

function createAtlasMap(nodes, trails, selectNode, selectTrail) {
  const map = document.getElementById("map");
  const world = document.getElementById("world");
  const edgeLayer = document.getElementById("edges");
  const peek = document.getElementById("map-peek");
  const width = Math.max(920, Math.ceil(Math.sqrt(nodes.length * 1.25)) * 215);
  const height = Math.max(700, width * .78);
  for (const node of nodes) {
    node.pinName = node.name;
    if (snapshot.archive) {
      node.pinName = recordMapLabel(node) || node.name.replace(/\s*\(\d{4}-\d{2}-\d{2}[^)]*\)\s*$/, "")
        .replace(/\s+—\s+(\d{4}-\d{2}-\d{2}) recording context$/i, (_, date) => " · " + dateLabel(date).split(" ").slice(0,2).join(" ")) || node.name;
      if (snapshot.live && node.kind==="event") {
        node.pinName = node.pinName.replace(/ · \d{1,2} [A-Za-z]+$/, "");
      }
      node.labelWidth = Math.max(68, Math.min(181, 20 + node.pinName.length * 7.2));
    }
  }
  placeMarkers(nodes, width, height);
  if (snapshot.archive && nodes.length > 1) {
    const cols = Math.max(1,Math.floor(width/196));
    const rows = Math.max(Math.ceil(nodes.length/cols),Math.floor(height/117));
    const slots = Array.from({length:cols*rows},(_,i)=>({
      x:(i%cols+.5)*width/cols, y:(Math.floor(i/cols)+.5)*height/rows
    }));
    for (const n of [...nodes].sort((a,b)=>b.trails.length-a.trails.length)) {
      const distance = point => Math.hypot(point.x-n.x, point.y-n.y);
      const closest = slots.reduce((best,slot)=>distance(slot)<distance(best)?slot:best);
      slots.splice(slots.indexOf(closest),1);
      Object.assign(n,closest);
    }
  }
  if (!snapshot.live) paintTerrain(document.getElementById("terrain"), width, height);
  world.style.width = width + "px";
  world.style.height = height + "px";
  edgeLayer.setAttribute("width", width);
  edgeLayer.setAttribute("height", height);
  const edgeLabel = snapshot.product === "imprint" ? "connection" : "trail";
  document.getElementById("map-count").textContent = quantity(nodes.length, "marker") + " · " + quantity(trails.length, edgeLabel);

  let scale = Math.min(1.08, Math.max(.82, map.clientWidth / 800));
  let lastWidth = map.clientWidth, lastHeight = map.clientHeight;
  let tx = 0;
  let ty = 0;
  let selected = null;
  let traced = null;
  let hovered = null;
  let neighborhood = null;
  const layout = snapshot.live ? connectionLayout(map) : null;
  const pointers = new Map();

  function highlight() {
    const active = hovered || selected;
    layout?.trace(traced);
    const nearby = new Set([active]);
    for (const edge of trails) {
      const related = edge.a === active || edge.b === active;
      if (related) { nearby.add(edge.a); nearby.add(edge.b); }
      if (snapshot.archive) {
        const inFocus = neighborhood && (edge.a === neighborhood || edge.b === neighborhood);
        const visible = neighborhood ? inFocus && (!layout || (layout.visible.has(edge.a) && layout.visible.has(edge.b))) :
          edge.overview || related || edge === traced;
        edge.element.style.display = visible ? "" : "none";
        edge.element.classList.toggle("quiet", layout && traced ? edge!==traced : Boolean(active) && !related && edge !== traced);
      }
      edge.element.classList.toggle("related", related);
      edge.element.classList.toggle("tracing", edge === traced);
    }
    for (const n of nodes) {
      n.pin.classList.toggle("central", n === neighborhood);
      n.pin.classList.toggle("active", n === selected || (traced && (n === traced.a || n === traced.b)));
      n.pin.classList.toggle("faded", Boolean(hovered) && !nearby.has(n));
      n.pin.setAttribute("aria-pressed", String(n === selected));
    }
  }
  function hidePeek() {
    peek.hidden = true;
    if (hovered) {
      hovered.pin.removeAttribute("aria-describedby");
      hovered = null;
      highlight();
    }
  }
  function showPeek(node) {
    if (pointers.size || document.getElementById("reader").open) return;
    const entry = node.entries.find(item => item.facts.length) || node.entries[0];
    if (!entry) return;
    hovered = node;
    highlight();
    const hasFact = entry.facts.length > 0;
    const body = hasFact ? entry.facts[0] : entry.note.summary;
    const meta = entry.fact_meta?.[0];
    const markerLabel = meta ? claimLabel(meta) : (hasFact ? "Recorded fact" : "Memory");
    peek.replaceChildren(
      element("span", "kicker", markerLabel),
      element("p", "peek-text", body || entry.note.title),
      element("span", "peek-source", body ? entry.note.title : dateLabel(entry.note.date))
    );
    if (layout) {
      const evidence = neighborhood && node.trails.find(e=>counterpart(e,node)===neighborhood);
      if (evidence) peek.prepend(element("div","peek-link",linkLabel(evidence)+" · "+evidenceCount(evidence)));
    }
    peek.hidden = false;
    node.pin.setAttribute("aria-describedby", "map-peek");
    const frame = map.getBoundingClientRect();
    const pin = node.pin.getBoundingClientRect();
    const left = (pin.left + pin.right) / 2 - frame.left - peek.offsetWidth / 2;
    const above = pin.top - frame.top - peek.offsetHeight - 5;
    const top = above >= 5 ? above : pin.bottom - frame.top + 5;
    peek.style.left = Math.max(5, Math.min(left, frame.width - peek.offsetWidth - 5)) + "px";
    peek.style.top = Math.max(5, Math.min(top, frame.height - peek.offsetHeight - 5)) + "px";
  }
  for (const trail of trails) {
    const {a, b} = trail;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const bend = (a.id < b.id ? 1 : -1) * .07;
    const d = "M" + a.x + "," + a.y + " Q" + ((a.x + b.x) / 2 - dy * bend) + "," +
      ((a.y + b.y) / 2 + dx * bend) + " " + b.x + "," + b.y;
    const group = document.createElementNS(edgeLayer.namespaceURI, "g");
    group.setAttribute("class", trail.records.length ? "trail recorded" : "trail");
    if (snapshot.archive) {
      const title = document.createElementNS(edgeLayer.namespaceURI,"title");
      title.textContent = a.name + " · " + linkLabel(trail) + " · " + b.name;
      group.append(title);
    }
    for (const cls of ["trail-stroke", "trail-hit"]) {
      const path = document.createElementNS(edgeLayer.namespaceURI, "path");
      path.setAttribute("d", d);
      path.setAttribute("class", cls);
      group.append(path);
    }
    group.addEventListener("click", () => selectTrail(trail));
    edgeLayer.append(group);
    trail.element = group;
  }
  for (const node of nodes) {
    const pin = actionButton("", event => selectNode(node, {keyboard: event.detail === 0}), "pin");
    const label = recordMapLabel(node);
    pin.setAttribute("aria-label", label || node.name);
    if (label) pin.title = sourceLocalIds.has(node.id) ? node.name + " · source reference" : node.name;
    pin.dataset.node = node.id;
    if (snapshot.archive && node.trails.length >= 4) pin.classList.add("hub");
    pin.style.left = node.x + "px";
    pin.style.top = node.y + "px";
    const name = element("span", "pin-label");
    name.append(element("span","",node.pinName));
    pin.append(AtlasArt.artwork(node),name);
    pin.onpointerenter = event => { if (event.pointerType === "mouse") showPeek(node); };
    pin.onpointerleave = hidePeek;
    pin.onfocus = () => { if (pin.matches(":focus-visible")) showPeek(node); };
    pin.onblur = hidePeek;
    world.append(pin);
    node.pin = pin;
  }
  function paint() {
    // Keep part of the atlas reachable even after a large trackpad fling.
    tx = Math.max(map.clientWidth * .25 - width * scale, Math.min(map.clientWidth * .75, tx));
    ty = Math.max(map.clientHeight * .25 - height * scale, Math.min(map.clientHeight * .75, ty));
    world.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
    if (snapshot.archive) world.classList.toggle("distant",scale < .68);
    if (snapshot.live) {
      map.style.backgroundPosition = tx + "px " + ty + "px";
      map.style.backgroundSize = 23 * Math.max(.6, scale) + "px " + 23 * Math.max(.6, scale) + "px";
    }
    document.getElementById("zoom").textContent = Math.round(scale * 100) + "%";
  }
  function center(x, y) {
    lastWidth = map.clientWidth;
    lastHeight = map.clientHeight;
    tx = lastWidth / 2 - x * scale;
    ty = lastHeight / 2 - y * scale;
    paint();
  }
  function fit() {
    hidePeek();
    if (layout && neighborhood) {arrange(neighborhood);return;}
    if (neighborhood) arrange(null);
    frameNodes(nodes);
  }
  function arrange(node,position,reflow=false) {
    neighborhood = node;
    const peers = node ? node.trails.map(edge=>edge.a===node ? edge.b : edge.a) : [];
    const positions = new Map();
    if (layout) {
      layout.place(node,peers,positions,{x:width/2,y:height/2},position);
    } else if (node) {
      positions.set(node,{x:width/2,y:height/2});
      const columns = Math.max(3,Math.ceil(Math.sqrt(peers.length / 1.6)) | 1);
      const rowCount = Math.ceil((peers.length+1)/columns) | 1;
      const slots = [];
      for (let row=0;row<rowCount;row++) {
        for (let col=0;col<columns;col++) {
          const dx=col-(columns-1)/2, dy=row-(rowCount-1)/2;
          if (dx || dy) slots.push({x:width/2+dx*197,y:height/2+dy*119,dist:Math.hypot(dx,dy)});
        }
      }
      slots.sort((a,b)=>a.dist-b.dist);
      peers.forEach((peer,index)=>positions.set(peer,slots[index]));
    }
    for (const n of nodes) {
      const pos=positions.get(n) || n;
      n.pin.hidden=Boolean(node && !positions.has(n));
      n.pin.style.left=pos.x+"px";
      n.pin.style.top=pos.y+"px";
    }
    for (const edge of trails) {
      const a=positions.get(edge.a) || edge.a, b=positions.get(edge.b) || edge.b;
      layout?.describe(edge,a,b,selectTrail);
      for (const path of edge.element.children) {
        if (path.tagName!=="path") continue;
        if (!path.dataset.original) path.dataset.original=path.getAttribute("d");
        if (layout && node) joinThread(path,a,b,.065);
        else path.setAttribute("d",node ? "M"+a.x+","+a.y+" L"+b.x+","+b.y : path.dataset.original);
      }
    }
    if (node && !reflow) {
      scale=layout ? 1 : Math.min(1.08,Math.max(.74,map.clientWidth/700));
      center(width/2,height/2);
      if (layout) {
        if (map.clientWidth<570) tx-=25;
        ty-=map.clientWidth<590 ? 53 : 24;
        paint();
      }
    }
    if (scopeButton) {
      scopeButton.textContent=node ? (layout ? "Show all "+nodes.length : "Show entire map") : "Focus connections";
      scopeButton.hidden=!(node || selected?.trails.length);
    }
    highlight();
  }
  function frameNodes(group) {
    if (!group.length) { center(width / 2, height / 2); return; }
    let left = width, right = 0, top = height, bottom = 0;
    for (const n of group) {
      left = Math.min(left, n.x - n.pin.offsetWidth / 2);
      right = Math.max(right, n.x + n.pin.offsetWidth / 2);
      top = Math.min(top, n.y - n.pin.offsetHeight * .6);
      bottom = Math.max(bottom, n.y + n.pin.offsetHeight * .4);
    }
    scale = Math.min((map.clientWidth - 24) / Math.max(1, right - left),
      (map.clientHeight - 98) / Math.max(1, bottom - top), 1.35);
    scale = Math.max(.035, scale);
    center((left + right) / 2, (top + bottom) / 2);
  }
  function zoom(factor, x = map.clientWidth / 2, y = map.clientHeight / 2) {
    hidePeek();
    const minScale = Math.max(.035, Math.min(.25, map.clientWidth / width, map.clientHeight / height));
    const next = Math.max(minScale, Math.min(3, scale * factor));
    tx = x - (x - tx) * next / scale;
    ty = y - (y - ty) * next / scale;
    scale = next;
    paint();
  }
  function frameInteraction(node) {
    const edges = node.trails.filter(edge => edge.records.some(record => record.type === "interaction"));
    if (!edges.length || edges.length > 3) return false;
    const group = [node, ...edges.map(edge => edge.a === node ? edge.b : edge.a)];
    frameNodes(group);
    return true;
  }
  function focus(node, trail = null, move = false) {
    hidePeek();
    if (neighborhood && layout) {
      selected=node;
      traced=trail;
      if (!node) { highlight();return; }
      if (trail && layout.visible.has(trail.a) && layout.visible.has(trail.b)) {
        highlight();return;
      }
      if (!trail && node.trails.length) {arrange(node);return;}
      arrange(null);
    } else if (neighborhood && (node !== neighborhood || trail)) arrange(null);
    selected = node;
    traced = trail;
    if (scopeButton) scopeButton.hidden=!node?.trails.length || Boolean(trail);
    highlight();
    if (move && trail) frameNodes([trail.a, trail.b]);
    else if (move && node) {
      if (snapshot.archive) scale = Math.max(scale,.9);
      center(node.x, node.y);
    }
  }
  let scopeButton;
  if (snapshot.archive?.explore) {
    scopeButton=actionButton("Focus connections",()=>{
      if (neighborhood) {
        const hub=neighborhood;
        arrange(null);
        if (layout) fit();
        else center(hub.x,hub.y);
      } else if (selected) arrange(selected);
    },"scope-button");
    map.append(scopeButton);
  }
  document.getElementById("minus").onclick = () => zoom(.8);
  document.getElementById("plus").onclick = () => zoom(1.25);
  document.getElementById("fit").onclick = fit;
  bindCamera(map, pointers, (dx,dy) => { tx += dx; ty += dy; paint(); }, zoom, hidePeek);
  const resize = new ResizeObserver(() => {
    if (layout && neighborhood && lastWidth && map.clientWidth) {
      tx+=25*(Number(lastWidth<570)-Number(map.clientWidth<570));
      ty+=29*(Number(lastWidth<590)-Number(map.clientWidth<590));
    }
    if (layout && neighborhood) arrange(neighborhood,undefined,true);
    tx += (map.clientWidth - lastWidth) / 2;
    ty += (map.clientHeight - lastHeight) / 2;
    lastWidth = map.clientWidth;
    lastHeight = map.clientHeight;
    hidePeek();
    paint();
  });
  resize.observe(map);
  center(width / 2, height / 2);
  function frameStart(node) {
    if (!node || (nodes.length <= 26 && map.clientWidth >= 560)) { fit(); return; }
    if (!snapshot.archive?.explore && frameInteraction(node)) return;
    if (snapshot.archive && nodes.length > 26) { center(node.x,node.y); return; }
    const near = node.trails.map(edge => edge.a === node ? edge.b : edge.a);
    const x = near.reduce((sum, n) => sum + n.x, 0);
    const y = near.reduce((sum, n) => sum + n.y, 0);
    center((2 * node.x + x) / (near.length + 2), (2 * node.y + y) / (near.length + 2));
  }
  return {focus, hidePeek, fit, frameStart, arrange,
    camera: () => ({tx,ty,scale,focusId:neighborhood?.id,offset:layout?.offset()}),
    restore: position => {
      if (position.focusId) arrange(nodes.find(n=>n.id===position.focusId) || null,position.offset);
      ({tx,ty,scale}=position);
      paint();
    }, dispose: () => resize.disconnect()};
}
