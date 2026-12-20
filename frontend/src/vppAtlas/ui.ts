import { CATEGORY } from './scene';
const floorBtns = [6, 5, 4, 3, 2, 1, 0].map(i => `<button data-floor="${i}" aria-label="Floor ${i || 'ground'}">${i ? '0' + i : 'G'}</button>`).join('');
export const HTML = `
<header>
  <div class="brand"><b>VPP ATLAS</b><span>VPPCOE&amp;VA campus map</span></div>
  <nav aria-label="View mode"><button data-mode-btn="exterior">Exterior</button><button data-mode-btn="floor">Floors</button><button data-mode-btn="exploded">Exploded</button></nav>
  <div class="searchbox"><input id="search" type="search" placeholder="Search room, e.g. 211 or library" autocomplete="off" aria-label="Search rooms"><div id="results" hidden></div></div>
  <button id="routebtn">Directions</button><button id="fs">Fullscreen</button>
</header>
<main id="stage">
  <div id="labels"></div>
  <div id="loading">Building the 3D model…</div>
  <div class="heading"><h1 id="title"></h1><button id="openfloor" class="primary" hidden></button></div>
  <aside class="rail"><div class="floors" role="group" aria-label="Floor">${floorBtns}</div><button id="layersbtn">Layers</button></aside>
  <div id="layers" class="panel" hidden>
    <label><input type="checkbox" id="compare"> Compare with AICTE drawing</label>
    <label><input type="checkbox" id="lab-toggle" checked> Room labels</label>
    <label><input type="checkbox" id="sign-toggle" checked> Facade signage</label>
    <label><input type="checkbox" id="shadow-toggle" checked> Shadows</label>
  </div>
  <section id="info" class="panel side" hidden aria-label="Room information"><button class="x" id="closeinfo" aria-label="Close">×</button><div id="infobody"></div></section>
  <section id="route" class="panel side" hidden aria-label="Directions"><button class="x" id="closeroute" aria-label="Close">×</button>
    <h2>Directions</h2><label class="f">From<select id="from"></select></label><label class="f">To<select id="to"></select></label>
    <label><input type="checkbox" id="acc"> Step-free route</label><div id="routeout" aria-live="polite"></div></section>
  <label id="gapwrap" class="panel" hidden>Floor spacing<input id="gap" type="range" min="2" max="18" step="1" value="9"></label>
  <details id="legend" class="panel" open><summary>Legend</summary><div>${Object.values(CATEGORY).map(c => `<span><i style="background:${c.color}"></i>${c.label}</span>`).join('')}
    <span><i style="background:#ead9ae"></i>Corridor / lobby</span><span><i style="background:#8f8a7e"></i>Stairs</span><span><i style="background:#59636f"></i>Lift</span></div></details>
</main>
<footer>
  <div class="views"><button data-view="orbit">Orbit</button><button data-view="front">Front</button><button data-view="rear">Rear</button><button data-view="left">Left</button><button data-view="right">Right</button><button data-view="top">Top</button><button data-view="iso">Isometric</button><button id="reset">Reset</button></div>
  <p>Traced from AICTE drawings dated 31 Jan 2024. Heights, facade and site are approximate, not surveyed.</p>
</footer>`;
export const CSS = `
.vpp{--ink:#17232f;--mute:#5d6b78;--line:#d5dbe1;--bg:#fff;--accent:#c4541a;position:relative;display:flex;flex-direction:column;height:100%;min-height:420px;color:var(--ink);background:var(--bg);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.vpp.max{position:fixed;inset:0;z-index:999}
.vpp *{box-sizing:border-box}
.vpp [hidden]{display:none!important}
.vpp button,.vpp select,.vpp input{font:inherit;color:inherit}
.vpp button{background:#fff;border:1px solid var(--line);border-radius:6px;padding:6px 11px;cursor:pointer;white-space:nowrap}
.vpp button:hover{border-color:#8b99a6}
.vpp button:focus-visible,.vpp input:focus-visible,.vpp select:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.vpp button[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:#fff}
.vpp button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.vpp header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--line)}
.vpp .brand{margin-right:8px;line-height:1.15}.vpp .brand b{display:block;letter-spacing:.08em;font-size:16px}.vpp .brand span{font-size:11px;color:var(--mute)}
.vpp nav{display:flex;gap:4px}
.vpp .searchbox{position:relative;flex:1;min-width:170px;max-width:380px;margin-left:auto}
.vpp #search{width:100%;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:#fff}
.vpp #results{position:absolute;z-index:30;top:calc(100% + 4px);left:0;right:0;max-height:55vh;overflow:auto;background:#fff;border:1px solid var(--line);border-radius:8px;box-shadow:0 10px 30px #0002}
.vpp #results button{display:flex;gap:8px;width:100%;border:0;border-radius:0;text-align:left;white-space:normal}
.vpp #results i{margin-left:auto;font-style:normal;color:var(--mute)}.vpp #results p{margin:10px;color:var(--mute)}
.vpp main{position:relative;flex:1;min-height:0;overflow:hidden}
.vpp main canvas{display:block;width:100%;height:100%;touch-action:none}
.vpp #labels{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.vpp .lab{position:absolute;left:0;top:0;pointer-events:auto;padding:0 6px;font-size:12px;font-weight:600;line-height:19px;border-radius:4px;background:#ffffffe6}
.vpp .lab.core{font-weight:500;color:var(--mute);pointer-events:none}
.vpp .lab.sel{background:var(--accent);border-color:var(--accent);color:#fff;z-index:2}
.vpp .lab.floorlab,.vpp .lab.entry{background:var(--ink);color:#fff;border-color:var(--ink);pointer-events:none}
.vpp main{touch-action:none}
@media(pointer:coarse){.vpp .lab{pointer-events:none}}
.vpp #loading{position:absolute;inset:0;display:grid;place-items:center;background:#dfe5ea;z-index:40;overflow:auto}
.vpp .fallback{align-self:start;padding:16px}
.vpp .heading{position:absolute;top:10px;left:74px;display:flex;gap:10px;align-items:center;pointer-events:none}
.vpp .heading button{pointer-events:auto}
.vpp h1{margin:0;font-size:15px;background:#ffffffd9;border-radius:6px;padding:5px 10px}
.vpp .rail{position:absolute;left:10px;top:10px;display:flex;flex-direction:column;gap:8px;max-height:calc(100% - 20px)}
.vpp .floors{display:flex;flex-direction:column;gap:3px;background:#fff;border:1px solid var(--line);border-radius:8px;padding:3px;overflow:auto;min-height:0}
.vpp .floors button{border:0;padding:5px 0;width:44px;font-weight:600;flex:none}
.vpp #layersbtn{font-size:12px;padding:5px 4px;width:52px;flex:none}
.vpp .panel{background:#fffffff5;border:1px solid var(--line);border-radius:10px;box-shadow:0 6px 20px #0001}
.vpp #layers{position:absolute;left:70px;bottom:12px;padding:10px 12px;display:grid;gap:6px;z-index:5}
.vpp .side{position:absolute;right:10px;top:10px;width:300px;max-height:calc(100% - 20px);overflow:auto;padding:14px;z-index:4}
.vpp #route:not([hidden])~* {}
.vpp #info:not([hidden])+#route:not([hidden]){right:320px}
.vpp .x{position:absolute;right:8px;top:8px;padding:0 8px;font-size:18px}
.vpp .num{margin:0;font-size:26px;font-weight:700}.vpp h2{margin:0 0 8px;font-size:16px}
.vpp dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:12px 0}.vpp dt{color:var(--mute)}.vpp dd{margin:0}
.vpp .badge{display:inline-block;font-size:12px;border-radius:4px;padding:2px 7px;background:#e4f1e7;color:#1d6234}
.vpp .badge.drawing-only{background:#eef0f3;color:#46525e}.vpp .badge.conflict{background:#fdebd8;color:#8a3d08}
.vpp .note{background:#fdf3e4;border-radius:6px;padding:8px;font-size:12.5px}
.vpp .row{display:flex;gap:8px}
.vpp label.f{display:grid;gap:3px;margin-bottom:8px;color:var(--mute)}.vpp select{width:100%;padding:6px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}
.vpp ol{padding:0;margin:8px 0 0;list-style:none}.vpp ol button{display:flex;gap:8px;width:100%;text-align:left;white-space:normal;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:7px 0;background:none}
.vpp ol i{font-style:normal;font-weight:700;min-width:22px}
.vpp #gapwrap{position:absolute;left:70px;top:48px;padding:8px 12px;display:flex;gap:10px;align-items:center}
.vpp #legend{position:absolute;right:10px;bottom:10px;padding:6px 10px;font-size:12px;max-width:290px}
.vpp #legend div{display:flex;flex-wrap:wrap;gap:3px 12px;margin-top:4px}.vpp #legend summary{cursor:pointer;font-weight:600}
.vpp #legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
.vpp[data-mode=exterior] #legend,.vpp:has(.side:not([hidden])) #legend{display:none}
.vpp footer{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:7px 12px;border-top:1px solid var(--line)}
.vpp .views{display:flex;gap:4px;overflow-x:auto;max-width:100%}
.vpp footer p{margin:0 0 0 auto;font-size:11.5px;color:var(--mute)}
.vpp:fullscreen header .brand span,.vpp:fullscreen footer p{display:none}
@media(max-width:760px){
  .vpp header{padding:6px;gap:5px}.vpp .brand span{display:none}
  .vpp nav{order:3;width:100%}.vpp nav button{flex:1}
  .vpp .searchbox{order:2;flex-basis:100%;max-width:none}
  .vpp header>#routebtn{margin-left:auto}
  .vpp button{padding:6px 9px}
  .vpp .rail{left:6px;right:6px;top:6px;flex-direction:row;gap:5px}.vpp .floors{flex-direction:row-reverse;flex:1}.vpp .floors button{flex:1;width:auto;padding:7px 0}.vpp #layersbtn{width:auto}
  .vpp .heading{left:6px;top:54px;right:6px}.vpp h1{font-size:13px}
  .vpp #gapwrap{left:6px;top:88px;right:6px}.vpp #gapwrap input{flex:1;min-width:0}
  .vpp .side{left:0;right:0;top:auto;bottom:0;width:auto;max-height:48%;border-radius:14px 14px 0 0}
  .vpp #info:not([hidden])+#route:not([hidden]){right:0}
  .vpp #legend{right:6px;bottom:6px;max-width:220px}.vpp #layers{left:auto;right:6px;top:54px;bottom:auto}
  .vpp footer{padding:6px}.vpp footer p{display:none}
}`;
