# Lumen-Graph

A futuristic, minimal, interactive **2D and 3D graph view** plugin for [Obsidian](https://obsidian.md), built for zero-dependency performance and clean visual clarity.

---

## Highlights

- **Minimal Frosted-Glass Interface**: Keeps ~98% of the canvas unobstructed with a compact floating pill bar, collapsible controls drawer, and bottom telemetry + hotkeys ribbon.
- **2D Planar & True 3D Orbital Modes**: Switch smoothly between 2D planar and 3D perspective views with inertial camera orbit, atmospheric depth fog, parallax cosmic starfield, and 3D polar horizon rings.
- **Glowing Nodes & Custom Shapes**:
  - Cached additive bloom halos with pulsing active-note beacon and rotating telemetry arcs on hub notes.
  - Distinct node geometry: **Hexagons** for hubs/MOCs, **Double-rings** for daily/journal notes, **Crystal diamonds** for `#tag` nodes, **Hollow dashed rings** for unresolved links, and **Specular orbs** for standard notes.
- **Adaptive Animated Energy Links**:
  - Directional arrowheads and organic curved arcs (with automatic separation for bidirectional links).
  - **Adaptive pulses by link count**: both pulse speed and pulse count scale smoothly relative to connected node degrees so major knowledge hubs visibly stream more energy than outer leaves.
  - Distinct styling for **YAML frontmatter links**, **body wikilinks**, and optional **unlinked mention suggestions**.
- **Tag Cluster Nebulae**: Notes sharing `#tags` gravitate into harmonic constellations wrapped in translucent nebula clouds, with interactive cluster chips to highlight or isolate tags.
- **6 Geometric Layouts**:
  - **Constellation** (organic force-directed + tag cluster cohesion)
  - **Orbital** (concentric gravitational degree rings)
  - **Tag galaxy** (tag clusters arranged on a galactic ring)
  - **DNA helix** (chronological double-helix / sinusoidal wave)
  - **Solar system** (tag/folder planetary systems orbiting local hub stars)
  - **Neural sphere** (Fibonacci spherical lattice / golden-angle phyllotaxis)
- **4 Node Color Modes**: **Tag clusters**, **Recency heatmap**, **Bridge centrality** (Brandes betweenness centrality), and **Note length**.
- **8 Curated Color Themes**: *Quantum cyan*, *Nebula violet*, *Solaris amber*, *Emerald matrix*, *Crimson neon*, *Arctic aurora*, *Monochrome holo*, and *Obsidian adaptive* (plus custom accent override and custom `#tag` / `path:` color rules).
- **Rich In-Graph Workflows**:
  - **Click** to select and focus (2-hop cascade with incoming vs. outgoing link tinting); **`Ctrl/Cmd + Click`** to open in a new tab.
  - **Hover 1.5s** to expand a **Headings & Subheadings Preview Card**.
  - **Mini-Inspector (`I`)** with clickable headings, neighbor pills, and split-open actions.
  - **Drag-to-Link (`Ctrl+Shift+Drag`)**, **Tag Drop**, **Lasso Multi-Select (`Shift+Drag`)**, **Shortest Path Tracer (`Shift+Click`)**, **Vault Growth Replay**, **Orphan Sweep (`S`)**, **Saved View Presets**, and **PNG Snapshot Export**.
- **Large-Vault Ready**: Uses Barnes-Hut quadtree/octree spatial repulsion when graphs exceed 180 nodes.

---
![img_1](images\img_01.png)
![img_2](images\img_02.png)
![img_3](images\img_03.png)
![img_4](images\img_04.png)
---

## Controls & Hotkeys

| Input | Action |
| :--- | :--- |
| **Click node** | Select / deselect node and illuminate 1–2 hop neighborhood |
| **`Ctrl/Cmd + Click` node** | Open note in a new tab (or filter tag for `#tag` nodes) |
| **Hover node (1.5s)** | Show headings & subheadings preview card |
| **`Ctrl/Cmd + Shift + Drag`** | Draw a link tether from one note to another (or onto a `#tag`) |
| **`Shift + Drag` (canvas)** | Box / lasso multi-select nodes |
| **`Shift + Click` two nodes** | Trace and highlight the shortest link path between them |
| **`Alt + Click` node** | Open a Local Graph anchored on that note |
| **Double-click node** | Pin / unpin node position |
| **Double-click canvas** | Fit and reset camera |
| **Right-click** | Open node or canvas context menu |
| **`O`** | Open selected / hovered note in an adjacent companion split |
| **`I`** | Dock the Mini-Inspector card for the active node |
| **`N`** | Create a new note (tagged with active cluster filter if set) |
| **`S`** | Sweep camera sequentially through orphan notes |
| **`Space`** | Pause / resume physics simulation |
| **`3`** | Toggle 2D / 3D orbital mode |
| **`R` or `F`** | Fit and reset camera to viewport |
| **`/`** | Focus search bar (press **`Enter`** to fly camera to top match) |
| **`?`** | Toggle the bottom **Hotkeys** reference card |
| **`Esc`** | Clear selection / path and close open HUD panels |

---

## Dedicated Settings Page

Configure everything under **Settings → Lumen-Graph**:
- **Theme and appearance**: Visual swatch cards, custom accent override, minimal toolbar mode, corner telemetry, spatial background grid, parallax starfield, default layout geometry, and node color mode.
- **Glowing nodes and labels**: Glow intensity, node size scale, label zoom threshold, hub telemetry rings, 2-hop hover focus, custom node shapes, anti-overlap label guard, orphans, unresolved links, and `#tag` hub nodes.
- **Links and animated arrows**: Directional arrows, arrow size, animated energy pulses, adaptive pulses by link count, suggest unlinked mentions, pulse speed/density, curved links, and link opacity.
- **Tag clusters and color groups**: Tag cohesion strength, cluster nebulae, cluster headers, and custom `#tag` / `path:folder` color rules.
- **3D view and camera**: Default dimension, perspective FOV, atmospheric depth fog, and idle auto-orbit speed.
- **Physics and interaction**: Repulsion force, link distance, center gravity, default local depth (1–3 hops), follow active note, and 1.5s hover headings preview card.

---

## Installation

### Manual Installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release.
2. Copy them into `<YourVault>/.obsidian/plugins/lumen-graph/`.
3. Reload Obsidian and enable **Lumen-Graph** under **Settings → Community plugins**.

### Development Setup
```bash
npm install
npm run dev     # Watch mode (compiles src/main.ts -> main.js)
npm run build   # Type-check + minified production bundle
npm run lint    # ESLint with eslint-plugin-obsidianmd
```

---

## Project Architecture

```text
src/
  main.ts               # Plugin lifecycle, view & hover-link registration, ribbon icon
  settings.ts           # Default settings and view IDs
  types.ts              # Shared TypeScript interfaces and domain types
  commands/
    index.ts            # Command palette registrations
  graph/
    analysis.ts         # Betweenness centrality, heatmaps, unlinked mentions, vault helpers
    data.ts             # Vault/cache graph builder, frontmatter links, BFS pathfinder
    physics.ts          # 2D/3D force simulation, Barnes-Hut quadtree/octree, 6 layouts
    renderer.ts         # High-DPI Canvas2D engine, 3D projection, glow cache, pulses
    themes.ts           # 8 color palettes and color conversion utilities
  ui/
    controlsHud.ts      # Floating pill bar, drawer, inspector, hotkeys card, replay bar
    graphView.ts        # ItemView orchestration, ResizeObserver, pointer/key handlers
    settingsTab.ts      # Dedicated PluginSettingTab UI
```

---

## Privacy & Offline Operation

- **100% Local & Offline**: All graph analysis, centrality calculations, unlinked-mention scanning, and rendering run locally inside your Obsidian app.
- **No Telemetry or Network Requests**: This plugin makes zero external network calls and transmits no vault data.

---

## License

See [LICENSE](LICENSE) for license details.
