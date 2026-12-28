class MatterMonitorCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.hours = 24;
    this.mode = "Alle";
    this.area = "";
    this.query = "";
  }
  setConfig(config) {
    this.config = config;
    this.graph = {all:false, id:null, camera:null};
    this.view = config.view === "graph" ? "Netzgraph" : config.view === "map" ? "Raumkarte" : "Übersicht";
    this.map = {filter:"Alle", floor:"", zoom:0};
    this.area = config.area || "";
    this.refs = [];
  }
  static getStubConfig() {
    return { entity: "sensor.matter_network_health" };
  }
  getCardSize() {
    return 8;
  }
  set hass(hass) {
    this.h = hass;
    const main =
      hass.states[this.config.entity || "sensor.matter_network_health"];
    const refs = [
      main,
      ...(main?.attributes.links || []).map(
        (id) =>
          hass.states[this.config.nodes?.[id] || "sensor.matter_link_" + id],
      ),
    ];
    const batteries = refs.slice(1).flatMap((n) => {
      const r = n?.attributes || {};
      return [
        this.config.batteries?.[r.node_id],
        ...(r.child_batteries ??
          this.config.child_batteries?.[r.node_id] ??
          []),
      ]
        .filter(Boolean)
        .map((id) => hass.states[id]);
    });
    if (
      batteries.length === this.batteryRefs?.length &&
      batteries.every((item, i) => item === this.batteryRefs[i]) &&
      refs.length === this.refs.length &&
      refs.every((v, i) => v === this.refs[i])
    )
      return;
    this.batteryRefs = batteries;
    this.refs = refs;
    if (!this.dragging) this.draw();
  }
  notificationControls(parent, row, add) {
    if (!row.notification_mode || !this.h.user?.is_admin) return;
    const block = add(parent, "div", null, "notify-options");
    const muted = row.notification_mode !== "on";
    const status = add(block, "small", {
      on: "Warnungen aktiv · Änderung gilt für alle Empfänger",
      weak: "Signalwarnungen dauerhaft aus · Ausfälle werden gemeldet",
      all: "Alle Warnungen für dieses Gerät dauerhaft aus",
    }[row.notification_mode]);
    const choices = [
      ["weak", "Signalwarnungen ausschalten"],
      ["all", "Dieses Gerät dauerhaft stummschalten"],
      ["on", "Alle Warnungen wieder aktivieren"],
    ];
    for (const [mode, title] of choices) {
      if (mode === row.notification_mode || (muted && mode !== "on")) continue;
      const button = add(block, "button", title);
      button.onclick = async () => {
        if (mode === "all" && !window.confirm(
          row.name + " – auch Ausfälle und Wiederverbindungen für alle Empfänger dauerhaft stummschalten?"
        )) return;
        const buttons = block.querySelectorAll("button");
        buttons.forEach(b => b.disabled = true);
        try {
          await this.h.callService("matter_network_monitor", "set_notifications",
            {node_id: String(row.node_id), mode});
          status.textContent = "Gespeichert · Anzeige wird aktualisiert";
        } catch {
          status.textContent = "Änderung fehlgeschlagen. Berechtigung und Integration prüfen.";
          buttons.forEach(b => b.disabled = false);
        }
      };
    }
  }
  // Solve the spring network in two stages. Rooms collide as circles, then
  // devices settle inside their own room with a pull toward linked neighbors.
  graphLayout(rows, portrait=false) {
    const rooms = new Map(), nodes = new Map(), edges = new Map();
    const isRouter = r => ["router", "leader"].includes(r.role);
    for (const r of [...rows].sort((a,b) => Number(a.node_id)-Number(b.node_id))) {
      const id = String(r.node_id);
      const key = JSON.stringify([r.floor, r.area]);
      if (!rooms.has(key)) rooms.set(key, {
        key, name:r.area || "Ohne Raum", floor:r.floor, members:[], links:new Set()
      });
      const room = rooms.get(key);
      const n = {id, room, r, router:isRouter(r), links:[], radius:36};
      room.members.push(n);
      nodes.set(id,n);
    }
    for (const n of nodes.values()) {
      if (!n.r.online) continue;
      for (const link of n.r.links || []) {
        const to = nodes.get(String(link.node_id));
        if (!to?.r.online || to === n) continue;
        const key = [n.id,to.id].sort().join("/");
        const primary = String(n.r.peer_id) === to.id;
        if (!edges.has(key) || primary)
          edges.set(key,{from:n,to,link,primary,reported:primary && n.r.peer_reported});
      }
    }
    for (const e of edges.values()) {
      const {from:a,to:b} = e;
      a.links.push(b);
      b.links.push(a);
      if (a.room !== b.room && e.primary) {
        a.room.links.add(b.room);
        b.room.links.add(a.room);
      }
    }
    const groups = [...rooms.values()].sort((a,b)=>b.members.length-a.members.length);
    function seed(list,scale) {
      list.forEach((v,i)=>{
        const angle=i*2.39996, d=Math.sqrt(i)*scale;
        v.x=Math.cos(angle)*d;
        v.y=Math.sin(angle)*d;
      });
    }
    function separate(list,aspect,gap) {
      for (let i=0;i<list.length;i++) {
        const a=list[i];
        for(let j=0;j<i;j++) {
          const b=list[j], x=(a.x-b.x)/aspect, y=a.y-b.y;
          const d=Math.hypot(x,y) || 0.001;
          const push=(a.radius+b.radius+gap-d)/(2*d);
          if(push<=0) continue;
          a.x+=x*push*aspect; a.y+=y*push;
          b.x-=x*push*aspect; b.y-=y*push;
        }
      }
    }
    seed(groups,185);
    for(const g of groups) {
      g.x*=1.35;
      g.y*=.77;
      g.radius=Math.max(83, 50*Math.sqrt(g.members.length)+31, Math.min(140,5*g.name.length+32));
      seed(g.members,46);
    }
    for(let i=0;i<150;i++) {
      const cooling=(1-i/150)**2;
      for(const g of groups) {
        g.x*=1-.016*cooling;
        g.y*=1-.034*cooling;
        for(const other of g.links) {
          const d=Math.hypot(other.x-g.x,other.y-g.y) || 1;
          const pull=Math.max(0,1-(g.radius+other.radius+24)/d)*.048*cooling;
          g.x+=(other.x-g.x)*pull; g.y+=(other.y-g.y)*pull;
        }
      }
      separate(groups,1,16);
    }
    if (portrait) for (const g of groups) [g.x,g.y]=[g.y,g.x];
    for(const g of groups) {
      for(let i=0;i<100;i++) {
        const cooling=(1-i/100)**2;
        for(const n of g.members) {
          n.x*=1-.065*cooling; n.y*=1-.065*cooling;
          for(const other of n.links) {
            const x=other.room===g ? other.x-n.x : other.room.x-g.x;
            const y=other.room===g ? other.y-n.y : other.room.y-g.y;
            const force=cooling*1.6/(Math.hypot(x,y)||1)/Math.sqrt(n.links.length);
            n.x+=x*force; n.y+=y*force;
          }
          const limit=g.radius-49;
          const factor=Math.min(1,limit/(Math.hypot(n.x,n.y)||1));
          n.x*=factor; n.y*=factor;
        }
        separate(g.members,1,1);
      }
      for(const n of g.members) {
        n.x+=g.x; n.y+=g.y+7;
      }
    }
    return {groups,nodes,edges:[...edges.values()]};
  }

  drawGraph(card,rows,add,color) {
    const state=this.graph;
    if(!rows.length) { add(card,"small","Keine Geräte verfügbar"); return; }

    const root=this.shadowRoot;
    const signal=r=>r.online ? color(r.quality) : "#dc475b";
    const paint=(parent,tag,attrs={},text)=>{
      const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
      for(const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
      if(text!=null) el.textContent=text;
      parent.append(el);
      return el;
    };
    add(root,"style",`
      .networkBar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0}
      .networkBar select{flex:1;min-width:130px;width:0}
      .networkBar button{min-height:36px}
      .network{display:block;width:100%;height:clamp(390px,63vh,780px);border:1px solid var(--edge);
        border-radius:18px;box-sizing:border-box;touch-action:none;user-select:none;cursor:grab;
        background:radial-gradient(circle,#8ca4ad29 1px,transparent 1.2px) 0 0/18px 18px,var(--wash)}
      .network text{pointer-events:none;fill:var(--primary-text-color,#193649);font-family:system-ui}
      .network [role=button]{cursor:pointer;outline:none}
      .network [role=button]:focus-visible .surface{stroke:#199988;stroke-width:4}
      .graphInfo{padding:12px;margin:9px 0;border:1px solid var(--edge);border-radius:14px;overflow-wrap:anywhere}
      .graphInfo .line{flex-wrap:wrap;justify-content:space-between}
      .graphInfo button{margin:4px 4px 0 0}
      .graphKey{display:flex;flex-wrap:wrap;gap:6px 15px;margin-top:8px;align-items:center}
      .graphKey span{display:inline-flex;align-items:center;gap:5px}
      .graphKey em{width:21px;border-top:2px solid #248f82}
      .graphKey .likely{border-top-style:dashed}
      .graphKey .neighbor{border-top:2px dotted #8899a6}
    `);
    const bar=add(card,"div",null,"networkBar");
    const button=(parent,title,fn,active=false)=>{
      const b=add(parent,"button",title,active?"active":"");
      b.onclick=fn;
      return b;
    };
    const picker=add(bar,"select");
    picker.setAttribute("aria-label","Raum vergrößern");
    add(picker,"option","Alle Räume").value="";
    const view=add(card,"div");
    const svg=paint(view,"svg",{class:"network",role:"group","aria-label":"Thread-Netz mit Raumblasen"});
    const world=paint(svg,"g");
    const width=svg.clientWidth||Math.max(290,card.clientWidth-48), height=svg.clientHeight||570;
    const {groups,nodes,edges}=this.graphLayout(rows,width<height);
    const selected=nodes.get(state.id);
    if(!selected) state.id=null;
    if(state.size!==width+"/"+height) {
      state.size=width+"/"+height;
      state.camera=null;
    }
    if(typeof ResizeObserver!=="undefined") {
      this.graphObserver=new ResizeObserver(()=>{
        if(svg.isConnected && svg.clientWidth && svg.clientHeight &&
           (svg.clientWidth!==width || svg.clientHeight!==height)) this.draw();
      });
      this.graphObserver.observe(svg);
    }
    for(const g of [...groups].sort((a,b)=>a.name.localeCompare(b.name,"de")))
      add(picker,"option",[g.name,g.floor].filter(Boolean).join(" · ")).value=g.key;
    svg.setAttribute("viewBox","0 0 "+width+" "+height);
    const bounds=(arr,axis,side)=>Math[side===1?"max":"min"](...arr.map(g=>g[axis]+side*(g.radius+13)));
    const fit=(arr)=>{
      const x=bounds(arr,"x",-1), y=bounds(arr,"y",-1);
      const w=bounds(arr,"x",1)-x, h=bounds(arr,"y",1)-y;
      return {x:x+w/2,y:y+h/2,k:Math.min(width/w,height/h)};
    };
    const base=fit(groups);
    const camera=state.camera ||= {...base};
    const labels=[], headings=[];
    function render() {
      world.setAttribute("transform",`translate(${width/2} ${height/2}) scale(${camera.k}) translate(${-camera.x} ${-camera.y})`);
      for(const [title,g] of headings) {
        const scale=Math.min(1.75,Math.max(1,.70/camera.k));
        title.setAttribute("transform",`translate(${g.x} ${g.y-g.radius+10}) scale(${scale})`);
      }
      for(const label of labels) label.setAttribute("visibility",camera.k<.62?"hidden":"visible");
    }
    function focus(g) {
      Object.assign(camera,g?fit([g]):base);
      picker.value=g?.key||"";
      render();
    }
    function zoom(factor,x=width/2,y=height/2) {
      const k=Math.max(base.k*.65,Math.min(Math.max(6,base.k),camera.k*factor));
      camera.x+=(x-width/2)*(1/camera.k-1/k);
      camera.y+=(y-height/2)*(1/camera.k-1/k);
      camera.k=k;
      render();
    }
    picker.onchange=()=>focus(groups.find(g=>g.key===picker.value));
    button(bar,"Alle Funklinks",()=>{state.all=!state.all;this.draw()},state.all);
    button(bar,"−",()=>zoom(.76)).title="Verkleinern";
    button(bar,"+",()=>zoom(1.32)).title="Vergrößern";
    button(bar,"Einpassen",()=>{state.camera=null;state.id=null;this.draw()});
    const choose=n=>{
      state.id=state.id===n.id?null:n.id;
      this.draw();
      if(state.id) root.querySelector(".graphInfo")?.scrollIntoView({block:"nearest"});
    };
    const interactive=(el,name,fn)=>{
      el.setAttribute("role","button"); el.setAttribute("tabindex","0");
      el.setAttribute("aria-label",name);
      el.onclick=e=>{if(!moved || e.detail===0) fn()};
      el.onkeydown=e=>{if(["Enter"," "].includes(e.key)){e.preventDefault();fn()}};
    };
    const colors=["#169d91","#5281d0","#996aca","#ca8840","#398eaf","#ba638e"];
    groups.forEach((g,i)=>{
      const hue=colors[i%colors.length];
      const circle=paint(world,"circle",{class:"surface",cx:g.x,cy:g.y,r:g.radius,
        fill:hue,"fill-opacity":.095,stroke:hue,"stroke-opacity":.54,"stroke-width":1.6});
      interactive(circle,g.name,()=>focus(g));
    });
    const endpoints=new Set();
    for(const {from:a,to:b,link,primary,reported} of edges) {
      const direct=selected===a || selected===b;
      if(!primary && !state.all && !direct) continue;
      if(direct) { endpoints.add(a); endpoints.add(b); }
      paint(world,"line",{x1:a.x,y1:a.y,x2:b.x,y2:b.y,
        stroke:color(link.quality),"stroke-width":direct?3.5:primary?2.4:1.6,
        "stroke-linecap":"round","stroke-dasharray":reported?"none":primary?"7 5":"1 6",
        opacity:selected && !direct ? .09 : direct ? .98 : primary ? .84 : .42,"pointer-events":"none"});
    }
    const short=(str,max)=>str.length<=max?str:str.slice(0,max-1)+"…";
    for(const g of groups) {
      const title=paint(world,"g",{transform:`translate(${g.x} ${g.y-g.radius+9})`});
      headings.push([title,g]);
      const name=short(g.name,23), w=Math.min(g.radius*1.85,Math.max(92,name.length*8.6+36));
      paint(title,"rect",{class:"surface",x:-w/2,y:-14,width:w,height:28,rx:14,
        fill:"var(--card-background-color,#fff)",stroke:"var(--divider-color,#d7e3eb)"});
      paint(title,"text",{"text-anchor":"middle",y:5,"font-weight":650,"font-size":14},name+" · "+g.members.length);
      interactive(title,g.name+" vergrößern",()=>focus(g));
    }
    for(const n of nodes.values()) {
      const r=n.r, chosen=n===selected;
      const el=paint(world,"g",{transform:`translate(${n.x} ${n.y})`,
        opacity:selected && !chosen && !endpoints.has(n) ? .36 : 1});
      paint(el,"title",{},r.name+" · "+n.room.name+(r.rssi!=null?" · "+r.rssi+" dBm":""));
      paint(el,"circle",{r:30,fill:"transparent"});
      const fill=n.router?"#3878c9":signal(r);
      if(chosen) paint(el,"circle",{r:25,fill:"none",stroke:"#158e87","stroke-width":3});
      paint(el,n.router?"rect":"circle",{class:"surface",...(n.router?
        {x:-17,y:-17,width:34,height:34,rx:10}:{r:15}),
        fill:r.online?fill:"#dc475b",stroke:"var(--card-background-color,#fff)","stroke-width":2.5});
      paint(el,"path",{d:!r.online?"M-5 -5L5 5M5 -5L-5 5":n.router?
        "M-9 -3Q0 -11 9 -3M-5 1Q0 -3 5 1M-1 5H1":"M-5 3V5M0 -1V5M5 -5V5",
        stroke:"#fff","stroke-width":2.5,fill:"none","stroke-linecap":"round"});
      const label=paint(el,"g");
      labels.push(label);
      const words=r.name.replace(/ Matter$/i,"").split(" ").filter(word=>word!==n.room.name).join(" ").trim()||r.name;
      const text=words.length>11 ? words.slice(0,5)+"…"+words.slice(-4) : words;
      paint(label,"text",{"text-anchor":"middle",y:33,"font-size":11,"font-weight":600,
        "paint-order":"stroke",stroke:"var(--card-background-color,#fff)","stroke-width":3},text);
      interactive(el,r.name+" · "+n.room.name,()=>choose(n));
    }
    const points=new Map();
    let moved=false,start;
    function point(e) {
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      return {x:p.x,y:p.y};
    }
    function center() {
      const [a,b]=points.values();
      return b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)} : a;
    }
    svg.onpointerdown=e=>{
      if(!points.size) moved=false;
      points.set(e.pointerId,point(e));
      start=center();
      this.dragging=true;
      e.target.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{
      if(!points.has(e.pointerId)) return;
      points.set(e.pointerId,point(e));
      const p=center(), dx=p.x-start.x,dy=p.y-start.y;
      if(!moved && points.size===1 && Math.hypot(dx,dy)<4) return;
      moved=true;
      camera.x-=dx/camera.k; camera.y-=dy/camera.k;
      if(p.d && start.d) zoom(p.d/start.d,p.x,p.y);
      start=p; picker.value=""; render();
    };
    svg.onpointerup=svg.onpointercancel=svg.onlostpointercapture=e=>{
      points.delete(e.pointerId);
      start=center();
      this.dragging=points.size>0;
    };
    svg.addEventListener("wheel",e=>{
      if(!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const p=point(e);
      zoom(Math.exp(-e.deltaY*.004),p.x,p.y);
    },{passive:false});
    render();
    const legend=add(card,"small",null,"graphKey");
    for(const [name,cls] of [["Gemeldet",""],["Vermutet","likely"],["Nachbar","neighbor"]]){
      const item=add(legend,"span");add(item,"em",null,cls);add(item,"span",name);
    }
    add(legend,"span","Blaues Quadrat · Router");
    add(legend,"span","Grün → Rot · stark bis kritisch");
    add(legend,"span","Grau · unbekannt");
    add(legend,"span","Rotes Kreuz · offline");
    const panel=add(card,"div",null,"graphInfo");
    if(!selected){
      add(panel,"small","Raum antippen zum Vergrößern. Gerät antippen für Nachbarn und Messwerte. Mit zwei Fingern zoomen.");
      add(panel,"small","Schematische Anordnung. Abstände zeigen keine Entfernungen. Linien erfordern zwei bekannte Geräte.");
      return;
    }
    const r=selected.r, top=add(panel,"div",null,"line");
    add(top,"bdi",r.name);
    button(top,"Schließen",()=>choose(selected));
    add(panel,"small",[r.floor,r.area,r.online?(selected.router?"Router":"Online"):"Offline",
      r.online && r.rssi!=null?r.rssi+" dBm":"",r.lowest<=100?r.lowest+" % Batterie":""].filter(Boolean).join(" · "));
    if(r.peer) add(panel,"div",(r.peer_reported?"Gemeldet · ":"Vermutet · ")+r.peer);
    if(!selected.links.length) add(panel,"small","Kein zuordenbarer Funklink zwischen erfassten Geräten.");
    for(const other of selected.links) {
      const link=edges.find(e=>(e.from===selected && e.to===other) ||
        (e.to===selected && e.from===other)).link;
      button(panel,other.r.name+(link.rssi==null?"":" · "+link.rssi+" dBm"),
        ()=>{focus(other.room);choose(other)});
    }
    for(const link of r.links||[]) if(link.node_id==null) add(panel,"small","Externer Nachbar · "+link.name);
    button(panel,"In Raumkarte öffnen",()=>{
      this.map.selected=selected.id;
      Object.assign(this.map,{filter:"Alle",floor:"",room:null,edit:false});
      this.view="Raumkarte";this.draw();
    });
  }
  roomMap(card, rows, add, charge, color) {
    const m = this.map;
    const root = this.shadowRoot;
    const key = "matter-layout-4:" + (this.config.entity || "sensor.matter_network_health") + ":" + (this.h.user?.id || "");
    if (!m.layout) {
      try { m.layout = JSON.parse(localStorage.getItem(key)); } catch {}
      m.layout ||= {};
    }
    const save = () => {
      try { localStorage.setItem(key, JSON.stringify(m.layout)); }
      catch { m.temporary = true; }
      this.draw();
    };
    const btn = (parent, text, click, active = false) => {
      const el = add(parent, "button", text, active ? "active" : "");
      el.onclick = click;
      return el;
    };
    const change = (values) => {
      Object.assign(m, values);
      this.draw();
    };
    const room = r => r.area || "Ohne Raum";
    const floor = r => r.floor || "Ohne Etage";
    const router = r => ["router","leader"].includes(r.role);
    const leaf = r => ["end_device","sleepy_end_device","reed"].includes(r.role) && r.network === "thread";
    const byId = new Map(rows.map(r => [String(r.node_id), r]));
    const resolve = (id, name) => {
      if (id !== undefined) return id == null ? null : byId.get(String(id));
      // Beta 3 only exposed names. Avoid merging duplicate or generic labels.
      const hits = rows.filter(r => r.name === name);
      return hits.length === 1 && !["Border Router","Unbekannter Nachbar"].includes(name) ? hits[0] : null;
    };
    const rooms = new Map();
    for (const r of rows) {
      const id = JSON.stringify([floor(r),room(r)]);
      if (!rooms.has(id)) rooms.set(id, []);
      rooms.get(id).push(r);
      r.roomKey = id;
      const p = resolve(r.peer_id, r.peer);
      if (r.online && leaf(r) && p?.online && router(p)) {
        r.parent = p;
      }
    }
    for (const r of rows) {
      if (r.parent) r.cross = !!(r.area && r.parent.area && r.parent.roomKey !== r.roomKey);
    }
    for (const group of rooms.values()) {
      if (!group[0].area) continue;
      const sets = new Map();
      for (const r of group.filter(r => r.online && leaf(r) && (r.parent || r.peer))) {
        const mesh = r.mesh_group ?? r.parent?.mesh_group ?? "?";
        if (!sets.has(mesh)) sets.set(mesh, []);
        sets.get(mesh).push(r);
      }
      for (const set of sets.values()) {
        const counts = new Map();
        for (const r of set) {
          if (r.parent) counts.set(r.parent,(counts.get(r.parent)||0)+1);
        }
        if (!counts.size) continue;
        const [main,n] = [...counts].sort((a,b)=>b[1]-a[1])[0];
        if (counts.size < 2 && !set.some(r => !r.parent)) continue;
        for (const r of set) {
          r.mixed = true;
          r.unresolved = counts.size < 2;
          if (r.parent && set.length >= 3 && n > set.length/2 && r.parent !== main)
            r.other = main.name + " (" + n + "/" + set.length + ")";
        }
      }
    }
    const bad = r => !r.online || r.weak || r.unstable || r.quality <= 1 && r.quality != null || r.lowest <= 20;
    const signal = r => !r.online ? "Offline" : (["Kritisch","Schwach","Mittel","Stark"][r.quality] || "Unbekannt") +
      (r.rssi == null ? "" : " · " + r.rssi + " dBm");
    const tint = r => r.online ? color(r.quality) : "#cf4050";
    add(root,"style",`
      .mapbar,.roomsTitle,.device,.layout,.route,.chiprow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .mapbar{justify-content:space-between;margin:10px 0}
      .mapbar select{width:auto;flex:1}
      .atlas{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--unit)),1fr));gap:12px;align-items:start}
      .room,.focus{min-width:0;border:1px solid var(--edge);border-radius:18px;padding:12px;background:color-mix(in srgb,var(--wash) 58%,transparent);overflow-wrap:anywhere}
      .room.wide{grid-column:1/-1}
      .roomsTitle{justify-content:space-between;margin:0 0 7px}
      .roomsTitle button{font-weight:700;font-size:16px;text-align:left;background:none;padding:3px;overflow-wrap:anywhere}
      .device{width:100%;text-align:left;flex-wrap:nowrap;border:1px solid var(--edge);background:var(--card-background-color,#fff);padding:10px;border-radius:12px;margin:6px 0 0;white-space:normal;line-height:1.35}
      .device .info{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:600;font-size:var(--size)}
      .device small{font-weight:400;margin-top:3px}
      .device.router{border-left:4px solid #498cd5}
      .device.picked,.focus{border-color:#189986;box-shadow:0 0 0 1px #189986}
      .device:hover{border-color:#189986}
      .focus{margin:14px 0;padding:16px}
      .route{flex-wrap:nowrap;margin:10px 0}
      .route button{flex:1;min-width:0;overflow-wrap:anywhere;white-space:normal;background:var(--card-background-color,#fff);border:1px solid var(--edge);border-radius:12px}
      .route span{width:23%;text-align:center;font-size:11px}
      .route i{display:block;background:none;border-radius:0;border-top:3px solid;margin:4px 0}
      .violet{color:light-dark(#7342be,#cda6ff);font-weight:600!important}
      .layout{margin:10px 0}
      .chiprow{margin:8px 0}
      .chiprow button{font-size:12px}
      h3{margin:20px 0 9px;font-size:15px}
      .mapnote{padding:10px 0}
      .layout button:disabled{opacity:.4}
      .move{touch-action:none;cursor:grab}
      .target{outline:2px dashed #249b8d}
      .device .charge{flex:none}
      .device .charge em{margin-right:2px}
      @container(max-width:410px){.device .charge em{display:none}.room{padding:9px}.mapbar select{width:100%}.route button{padding:6px;font-size:12px}}
    `);
    const floors = [...new Set(rows.map(floor))].sort((a,b)=>a.localeCompare(b,"de"));
    if (!floors.includes(m.floor)) m.floor = "";
    const bar = add(card,"div",null,"mapbar");
    const select = add(bar,"select");
    select.setAttribute("aria-label","Etage");
    for (const f of ["",...floors]) add(select,"option",f || "Alle Etagen").value=f;
    select.value=m.floor;
    select.onchange=()=>change({floor:select.value, selected:null, room:null});
    btn(bar,m.edit ? "Fertig" : "Anordnen",()=>change({edit:!m.edit,selected:null,room:null,filter:"Alle"}),m.edit);
    const zoom = add(bar,"div",null,"chiprow");
    for (const delta of [-1,1]) {
      const b = btn(zoom,delta===1?"＋":"−",()=>change({zoom:m.zoom+delta}));
      b.title=delta===1?"Räume vergrößern":"Räume verkleinern";
      b.disabled=Math.abs(m.zoom+delta)>2;
    }
    if (m.edit) {
      add(card,"small","Am Griff ziehen oder Pfeile nutzen. Die Anordnung gilt für diesen Browser.");
      btn(card,"Anordnung zurücksetzen",()=>{m.layout={};save()});
      if(m.temporary) add(card,"small","Speichern im Browser nicht möglich.");
    } else {
      const filters = add(card,"div",null,"chiprow");
      for (const f of ["Alle","Auffällig","Andere Router","Raumübergreifend","Batterie ≤ 20 %","Wechsel"])
        btn(filters,f,()=>change({filter:f,selected:null,room:null}),m.filter===f);
    }
    const selected = byId.get(m.selected);
    const choose = r => {
      change({selected:String(r.node_id),room:null});
      root.querySelector(".focus")?.scrollIntoView({block:"nearest"});
    };
    const related = new Set();
    if (selected) {
      const s = selected;
      const focus = add(card,"div",null,"focus");
      const top = add(focus,"div",null,"roomsTitle");
      add(top,"div",s.name + " · " + room(s));
      btn(top,"Schließen",()=>change({selected:null}));
      add(focus,"small", (router(s)?"Router · ":"") + signal(s) + " · " + (s.moves||0) + " Nachbarwechsel in 24 h" +
        (s.last_move ? " · zuletzt " + new Date(s.last_move*1000).toLocaleString("de-DE") : ""));
      if (s.other) add(focus,"small","Häufigster Router im Raum · " + s.other,"violet");
      if (s.other && (bad(s) || s.quality===2))
        add(focus,"small","Empfang am Gerät und Standort des Routers prüfen. Eine abweichende Verbindung allein ist kein Fehler.");
      const route = (from,to,link,note) => {
        const line = add(focus,"div",null,"route");
        const endpoint = r => {
          related.add(r);
          const b = btn(line,r.name,()=>choose(r));
          add(b,"small",room(r));
        };
        endpoint(from);
        const mid=add(line,"span",link.rssi == null ? "–" : link.rssi+" dBm");
        const wire=add(mid,"i");
        wire.style.borderColor=tint(link);
        if(from.area && to.area && from.roomKey!==to.roomKey) wire.style.borderTopStyle="dashed";
        add(mid,"div",note);
        endpoint(to);
      };
      for (const r of rows.filter(r=>r.parent && (r===s || r.parent===s)))
        route(r,r.parent,r,r.peer_reported?"Gemeldet":"Vermutet");
      if(s.online) for(const link of s.links || []) {
        const dest=resolve(link.node_id,link.name);
        if(dest && !related.has(dest)) route(s,dest,{...link,online:true},"Nachbar");
        else if(!dest) add(focus,"small","Nachbar · "+link.name);
      }
      if(!related.size && s.peer) add(focus,"small","Nachbar · "+s.peer);
      if(!related.size) add(focus,"small","Keine eindeutige Verbindung zu einem erfassten Router.");
      for(const cell of s.cells) add(focus,"small",cell.name+" · "+(cell.level==null?"–":cell.level+" %"));
      this.notificationControls(focus,s,add);
      btn(focus,"Sensor & Verlauf",()=>this.dispatchEvent(new CustomEvent("hass-more-info",{
        bubbles:true,composed:true,detail:{entityId:this.config.nodes?.[s.node_id] || "sensor.matter_link_"+s.node_id}
      })));
    }
    const show = r => {
      if (m.room && m.room!==r.roomKey) return false;
      switch(m.filter) {
        case "Auffällig": return bad(r);
        case "Andere Router": return r.mixed && !r.unresolved;
        case "Raumübergreifend": return r.cross;
        case "Batterie ≤ 20 %": return r.lowest<=20;
        case "Wechsel": return r.moves>0;
        default: return true;
      }
    };
    if(m.room && !rooms.has(m.room)) m.room=null;
    if(m.room) btn(card,"Alle Räume anzeigen",()=>change({room:null}));
    add(card,"small","Blau · Router   /   Violett · abweichend von der Mehrheit   /   Gestrichelt · anderer Raum","mapnote");
    add(card,"small","Vermutet = eindeutiger Nachbar. Gemeldet = zusätzlich in der Kindtabelle des Routers. Vergleich bei fehlender Netzkennung vorläufig.");
    let visible=0;
    for (const f of floors) {
      if(m.floor && m.floor!==f) continue;
      const ids=[...rooms.keys()].filter(id=>floor(rooms.get(id)[0])===f);
      const layout=m.layout[JSON.stringify([f])] ||= {order:[],wide:[]};
      const index=id=>layout.order.includes(id)?layout.order.indexOf(id):Infinity;
      ids.sort((a,b)=>index(a)-index(b)||room(rooms.get(a)[0]).localeCompare(room(rooms.get(b)[0]),"de"));
      let grid;
      const move=(i,j)=>{
        if(j<0 || j>=ids.length || i===j) return;
        ids.splice(j,0,...ids.splice(i,1));
        layout.order=ids;
        save();
      };
      ids.forEach((id,i)=>{
        const group=rooms.get(id);
        const list=group.filter(show).sort((a,b)=>Number(router(b))-Number(router(a)));
        if(!list.length) return;
        if(!grid){
          add(card,"h3",f);
          grid=add(card,"div",null,"atlas");
          grid.style.setProperty("--size",(13+m.zoom)+"px");
          grid.style.setProperty("--unit", (294 + 52*m.zoom)+"px");
        }
        visible+=list.length;
        const wide=layout.wide.includes(id);
        const box=add(grid,"div",null,"room"+(wide?" wide":""));
        box.dataset.index=i;
        const title=add(box,"div",null,"roomsTitle");
        btn(title,room(list[0]),()=>change({room:m.room?null:id,selected:null})).disabled=m.edit;
        add(title,"small",list.length+" / "+group.length);
        if(m.edit){
          const tools=add(box,"div",null,"layout");
          const handle=btn(tools,"⠿",()=>{});
          handle.className="move";
          handle.title="Raum verschieben";
          let target;
          handle.onpointerdown=e=>{handle.setPointerCapture(e.pointerId);this.dragging=true};
          handle.onpointermove=e=>{
            if(!handle.hasPointerCapture(e.pointerId)) return;
            target?.classList.remove("target");
            target=root.elementFromPoint(e.clientX,e.clientY)?.closest(".room");
            if(target?.parentNode!==grid) target=null;
            target?.classList.add("target");
          };
          handle.onpointerup=()=>{this.dragging=false;if(target) move(i,Number(target.dataset.index));target?.classList.remove("target");target=null};
          handle.onlostpointercapture=()=>{this.dragging=false;target?.classList.remove("target");target=null};
          btn(tools,"←",()=>move(i,i-1)).disabled=!i;
          btn(tools,"→",()=>move(i,i+1)).disabled=i===ids.length-1;
          btn(tools,wide?"Normal":"Breit",()=>{
            layout.wide=wide?layout.wide.filter(x=>x!==id):[...layout.wide,id];save();
          });
          return;
        }
        if(group.some(r=>r.mixed)) add(box,"small",group.some(r=>r.other)?"Mehrere Router":
          group.some(r=>r.unresolved)?"Zuordnung unvollständig":"Mehrere Router · keine Mehrheit");
        for (const r of list) {
          const b=btn(box,null,()=>choose(r));
          b.className="device"+(router(r)?" router":"")+(r===selected||related.has(r)?" picked":"");
          add(b,"b").style.background=tint(r);
          const info=add(b,"div",r.name,"info");
          add(info,"small",router(r)?(r.online?"Router · "+rows.filter(n=>n.parent===r).length+" zugeordnet":"Router · Offline"):signal(r));
          if(r.parent) add(info,"small",(r.peer_reported?"Gemeldet · ":"Vermutet · ")+r.parent.name+(r.cross?" · "+room(r.parent):""));
          else if(leaf(r)&&r.online) add(info,"small",r.peer?"Nachbar · "+r.peer:"Router unbekannt");
          if(r.other) add(info,"small","Abweichend · meist "+r.other,"violet");
          if(r.moves) add(info,"small",r.moves+" Wechsel · 24 h");
          if(r.has || r.cells.length) charge(b,r.lowest<=100?r.lowest:null);
        }
      });
    }
    if(!visible) add(card,"p","Keine passenden Geräte");
  }
  draw() {
    this.graphObserver?.disconnect();
    this.graphObserver=null;
    const root = this.shadowRoot;
    const input =
      root.activeElement?.type === "search" ? root.activeElement : null;
    const pos = input?.selectionStart;
    const old = root.querySelector("section")?.scrollTop || 0;
    const opened = new Set(
      [...root.querySelectorAll("details[open]")].map((d) => d.id),
    );
    root.replaceChildren();
    function add(parent, tag, text, cls) {
      const el = document.createElement(tag);
      if (text != null) el.textContent = text;
      if (cls) el.className = cls;
      parent.append(el);
      return el;
    }
    const card = add(root, "ha-card");
    add(
      root,
      "style",
      `
      ha-card{padding:18px;color:var(--primary-text-color,#182f41);font:14px/1.45 system-ui;display:block}
      header,nav,summary,.line{display:flex;align-items:center;gap:8px;justify-content:space-between}
      h2{font-size:19px;letter-spacing:-.4px;margin:0}strong{font-size:24px;color:var(--primary-color,#147d78)}
      small,aside{color:var(--secondary-text-color,#667580);font-size:12px;display:block}
      nav{margin:12px 0;justify-content:flex-start;flex-wrap:wrap}
      button{border:0;color:inherit;padding:7px 12px;border-radius:20px;cursor:pointer;background:var(--secondary-background-color,#edf1f4)}
      .active{color:white;background:#096f70}
      article{display:grid;grid-template-columns:repeat(4,1fr);margin:14px 0;gap:5px}
      article div{padding:9px 3px;text-align:center;border-radius:12px;background:var(--secondary-background-color,#edf1f4);font-size:18px}
      figure{height:48px;display:flex;margin:8px 0;align-items:end;gap:2px}
      i{flex:1;background:#249b8d;border-radius:3px;min-height:2px}
      p{font-size:13px;border-left:3px solid #e29a37;padding:5px 10px;margin:8px 0;overflow-wrap:anywhere}
      section{max-height:420px;overflow:auto}
      summary{cursor:pointer;padding:11px 1px;border-top:1px solid var(--divider-color,#dce5eb)}
      summary div{flex:1;overflow-wrap:anywhere}summary::-webkit-details-marker{display:none}
      b{height:10px;width:10px;display:inline-block;border-radius:50%;flex:none}
      aside{padding:0 0 12px 18px;overflow-wrap:anywhere}
      .mesh{display:grid;grid-template-columns: minmax(0,1fr) 12% minmax(0,1fr);align-items:center;row-gap:5px;margin:12px 0}
      .mesh div{height:3px;grid-column:2}
      .mesh span{border-radius:8px;padding:7px;background:var(--secondary-background-color,#edf1f4);text-align:center}
      .mesh span:first-child{grid-column:1;align-self:stretch;display:grid;align-content:center}
      .line{justify-content:flex-start;padding:4px 0}
    `,
    );
    add(
      root,
      "style",
      `
    :host{display:block;max-width:1080px;margin:auto}
    ha-card{container-type:inline-size;padding:clamp(12px,3vw,26px);--edge:var(--divider-color,#dce5eb);--wash:var(--secondary-background-color,#edf3f6)}
    header{background:linear-gradient(115deg,#113549,#116361);color:#fff;border-radius:16px;padding:18px 20px}
    header strong{color:#b0f3df;letter-spacing:-.7px;font-size:28px}
    header small{color:#c6e7ea;margin-top:3px}
    article{gap:8px}article div{font-weight:650;font-size:22px;border-radius:12px;padding:12px 0}
    article small{font-weight:450}
    article .offline{color:#d84654}article .weak{color:#c17d15}
    .tools{display:grid;grid-template-columns:1.35fr 1fr;gap:8px;margin:15px 0 0}
    input,select{box-sizing:border-box;min-width:0;width:100%;padding:10px 11px;background:var(--wash);color:inherit;border:1px solid var(--edge);border-radius:11px;font:inherit}
    section{max-height:62vh;display:grid;align-items:start;gap:8px;grid-template-columns:minmax(0,1fr);padding:3px}
    details{border:1px solid var(--edge);border-radius:13px;overflow:hidden}
    details[open]{border-color:#249b8d;grid-column:1/-1}
    summary{border:0;padding:13px 10px;gap:10px}
    summary:after{content:"⌄";color:var(--secondary-text-color);font-size:16px}
    details[open] summary:after{transform:rotate(180deg)}
    summary div{font-weight:600;min-width:0}summary small{font-weight:400;margin-top:3px}
    summary .level{flex:none;text-align:right;font-size:12px;font-weight:650}
    .bars{display:flex;gap:2px;align-items:flex-end;justify-content:center;min-width:20px}
    .bars b{width:5px;border-radius:2px}
    aside{padding:0 12px 14px;font-size:13px}
    aside button{margin-top:10px;color:var(--primary-text-color,inherit)}
    nav{gap:6px}button{padding:8px 11px}
    .charge{display:flex;align-items:center;gap:6px;margin-top:5px;font:600 12px system-ui;color:var(--secondary-text-color,#526673)}
    .charge em{position:relative;display:inline-block;width:25px;height:10px;border:1px solid currentColor;border-radius:3px;padding:1px;box-sizing:border-box}
    .charge em:after{position:absolute;content:"";right:-3px;top:2px;height:4px;width:2px;background:currentColor;border-radius:1px}
    .charge em span{height:100%;display:block;background:var(--fill);border-radius:1px}
    .charge.low{color:#d54c36}
    .cellrow{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:6px 0}
    .notify-options{margin:10px 0;padding:10px;border-radius:12px;background:var(--wash)}
    .notify-options button{border:1px solid var(--edge);margin:7px 5px 0 0;background:var(--card-background-color,#fff)}
    .total{margin:0 0 7px 4px}
    @container(min-width:680px){section{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @container(max-width:365px){header{padding:14px}header strong{font-size:23px}h2{font-size:17px}article small{font-size:11px}summary{gap:6px}.tools{grid-template-columns:1fr}button{padding:7px 9px}}
    `,
    );
    const [main, ...nodes] = this.refs;
    let top = add(card, "header");
    const title = add(top, "div");
    add(title, "h2", "Matter Network Monitor");
    if (!main || main.state === "unavailable") {
      add(
        card,
        "p",
        "Überwachung nicht verfügbar. Matter-Server und Entität prüfen.",
      );
      return;
    }
    const a = main.attributes;
    add(
      title,
      "small",
      a.total - a.offline + " von " + a.total + " erreichbar",
    );
    add(top, "strong", /^\d+$/.test(main.state) ? main.state + " %" : "–");
    if (!a.ready)
      add(card, "small", "Startphase · Benachrichtigungen pausiert");
    if (!a.map_available)
      add(
        card,
        "p",
        "Keine Karte verfügbar. Nur die Erreichbarkeit wird überwacht.",
      );
    let stats = add(card, "article");
    for (const [k, t] of [
      ["total", "Geräte"],
      ["offline", "Offline"],
      ["weak", "Schwach"],
      ["routers", "Router"],
    ])
      add(add(stats, "div", a[k] ?? "–", a[k] ? k : ""), "small", t);
    const tabs = (values, key, fmt) => {
      let nav = add(card, "nav");
      for (const v of values) {
        const el = add(nav, "button", fmt(v), v === this[key] ? "active" : "");
        el.onclick = () => {
          this[key] = v;
          this.draw();
        };
      }
    };
    const color = (q) =>
      ["#ce4252", "#df6734", "#d49d24", "#179884"][q] || "#8899a6";
    const rank = (r) =>
      !r.online ? 0 : r.weak || r.unstable ? 1 : (r.quality ?? 4);
    const read = (id) => {
      const state = this.h.states[id];
      if (
        state?.attributes?.device_class !== "battery" ||
        state.attributes.unit_of_measurement !== "%" ||
        !state.state?.trim()
      )
        return null;
      const value = Number(state.state);
      return Number.isFinite(value) && value >= 0 && value <= 100
        ? value
        : null;
    };
    const charge = (parent, num) => {
      const el = add(
        parent,
        "span",
        null,
        "charge" + (num != null && num <= 20 ? " low" : ""),
      );
      const bar = add(el, "em");
      const fill = add(bar, "span");
      fill.style.width = (num ?? 0) + "%";
      fill.style.background =
        num <= 20 ? "#d54c36" : num <= 40 ? "#db951c" : "#199a85";
      add(el, "span", num == null ? "Unbekannt" : num + " %");
      el.title = "Batteriestand";
      el.setAttribute("aria-label", "Batteriestand " + el.textContent);
    };
    let rows = nodes
      .filter((n) => n?.attributes?.name && n.state !== "unavailable")
      .map(({ attributes: r }) => {
        const fallback = this.config.batteries?.[r.node_id];
        const has = r.has_battery ?? (r.battery != null || !!fallback);
        const value = r.online
          ? "battery" in r
            ? r.battery
            : read(fallback)
          : null;
        const cells = (
          r.child_batteries ??
          this.config.child_batteries?.[r.node_id] ??
          []
        )
          .map((id) => ({
            name: this.h.states[id]?.attributes.friendly_name || id,
            level: r.online ? read(id) : null,
          }))
          .sort((a, b) => (a.level ?? 101) - (b.level ?? 101));
        return {
          ...r,
          has,
          value,
          cells,
          lowest: Math.min(value ?? 101, cells[0]?.level ?? 101),
        };
      })
      .sort(
        (a, b) =>
          (this.mode === "Batterie"
            ? a.lowest - b.lowest
            : rank(a) - rank(b)) || a.name.localeCompare(b.name),
      );
    tabs(["Übersicht","Raumkarte","Netzgraph"], "view", v=>v);
    if (this.view === "Netzgraph") {
      this.drawGraph(card,rows,add,color);
      return;
    }
    if (this.view === "Raumkarte") {
      this.roomMap(card, rows, add, charge, color);
      return;
    }
    tabs([24, 168, 720], "hours", (v) =>
      v === 24 ? "24 Std." : v / 24 + " Tage",
    );
    const fig = add(card, "figure");
    const size = this.hours === 24 ? 1 : 24,
      vals = (a.trend || []).slice(-this.hours);
    for (let i = 0; i < vals.length; i += size) {
      const points = vals.slice(i, i + size).filter(Number.isFinite);
      let bar = add(fig, "i");
      const date = new Date(Date.now() - (vals.length - i - 1) * 3600000);
      bar.title = date.toLocaleString("de-DE", {
        dateStyle: "short",
        timeStyle: "short",
      });
      if (!points.length) {
        bar.style.background = "#97a4ad";
        bar.title += " · keine Daten";
        continue;
      }
      let val = Math.min(...points);
      bar.style.height = val + "%";
      bar.title += " · " + val + " %";
      if (val < 100) bar.style.background = val < 90 ? "#cf5353" : "#de952e";
    }
    add(
      card,
      "small",
      "Netzwerkindex · Minimum je " +
        (size === 1 ? "Stunde" : "24 Std.") +
        " · Grau = keine Daten",
    );
    for (const t of a.tips || []) add(card, "p", t);
    const tools = add(card, "div", null, "tools");
    const search = add(tools, "input");
    search.type = "search";
    search.placeholder = "Gerät, Raum oder Nummer";
    search.setAttribute("aria-label", "Gerät suchen");
    search.value = this.query;
    search.oninput = () => {
      this.query = search.value;
      this.draw();
    };
    const area = add(tools, "select");
    area.setAttribute("aria-label", "Raum filtern");
    add(area, "option", "Alle Räume").value = "";
    for (const name of [
      ...new Set(
        nodes
          .filter((n) => n?.attributes?.name)
          .map((n) => n.attributes.area || "Ohne Raum"),
      ),
    ].sort((a, b) => a.localeCompare(b, "de"))) {
      add(area, "option", name).value = name;
    }
    area.value = this.area;
    if (area.selectedIndex < 0) {
      this.area = "";
      area.value = "";
    }
    area.onchange = () => {
      this.area = area.value;
      this.draw();
    };
    tabs(
      ["Alle", "Auffällig", "Offline", "Batterie", "Thread", "Router", "Stumm"],
      "mode",
      (v) => v,
    );
    const count = add(card, "small", null, "total");
    const section = add(card, "section");
    for (const r of rows) {
      if (
        (this.area && this.area !== (r.area || "Ohne Raum")) ||
        (this.mode === "Stumm" && !["weak","all"].includes(r.notification_mode)) ||
        (this.mode === "Offline" && r.online) ||
        (this.mode === "Batterie" && !r.has && !r.cells.length) ||
        ![
          r.name,
          r.area,
          r.floor,
          r.node_id,
          r.peer,
          ...r.cells.map((c) => c.name),
        ]
          .join(" ")
          .toLowerCase()
          .includes(this.query.trim().toLowerCase().replace(/^#/, "")) ||
        (this.mode === "Auffällig" && rank(r) > 1) ||
        (this.mode === "Thread" && r.network !== "thread") ||
        (this.mode === "Router" && !["router", "leader"].includes(r.role))
      )
        continue;
      let d = add(section, "details");
      d.id = "node" + r.node_id;
      d.open = opened.has(d.id);
      let s = add(d, "summary");
      const bars = add(s, "span", null, "bars");
      for (let j = 1; j <= 3; j++) {
        const bar = add(bars, "b");
        bar.style.height = j * 5 + 3 + "px";
        bar.style.background = r.online ? color(r.quality) : "#ce4252";
        bar.style.opacity = r.online && j > r.quality ? "0.3" : "1";
      }
      const net =
        { thread: "Thread", wifi: "WLAN", ethernet: "LAN" }[r.network] ||
        "Matter";
      add(
        add(s, "div", r.name),
        "small",
        [r.area, r.floor, net].filter(Boolean).join(" · "),
      );
      const label = s.querySelector("div");
      if (r.has) charge(label, r.value);
      if (r.cells.length)
        add(label, "small", r.cells.length + " Untergeräte mit Batterie");
      const level = add(
        s,
        "span",
        !r.online
          ? "Offline"
          : r.unstable
            ? "Instabil"
            : ["Kein Link", "Schwach", "Mittel", "Stark"][r.quality] ||
              "Online",
        "level",
      );
      if (r.rssi != null && r.online) add(level, "small", r.rssi + " dBm");
      if (!r.online) level.style.color = "#d84654";
      if (r.notification_mode && r.notification_mode !== "on")
        add(label, "small", r.notification_mode === "all" ? "Warnungen aus" : "Signalwarnungen aus");
      let sub = add(d, "aside");
      this.notificationControls(sub, r, add);
      for (const cell of r.cells) {
        const line = add(sub, "div", null, "cellrow");
        add(line, "span", cell.name);
        charge(line, cell.level);
      }
      add(
        sub,
        "div",
        r.failures + " Ausfälle und " + r.moves + " Nachbarwechsel in 24 Std.",
      );
      if (r.frame_error != null || r.message_error != null)
        add(
          sub,
          "div",
          "Höchste Fehlerquote · Frames " +
            (r.frame_error ?? "–") +
            " % · Nachrichten " +
            (r.message_error ?? "–") +
            " %",
        );
      if (r.since)
        add(
          sub,
          "div",
          "Offline seit " + new Date(r.since * 1000).toLocaleString("de-DE"),
        );
      add(
        sub,
        "div",
        "Knoten " +
          r.node_id +
          " · " +
          ({
            sleepy_end_device: "Schlafendes Endgerät",
            end_device: "Endgerät",
            router: "Router",
            leader: "Thread-Leader",
            reed: "Routerfähiges Endgerät",
            station: "WLAN-Gerät",
          }[r.role] || net) +
          " · " +
          r.neighbors +
          (r.neighbors === 1 ? " direkter Nachbar" : " direkte Nachbarn"),
      );
      if (r.links?.length) {
        const mesh = add(sub, "div", null, "mesh");
        const origin = add(mesh, "span", r.name);
        origin.style.gridRow = "1 / span " + r.links.length;
        for (const [index, link] of r.links.entries()) {
          const wire = add(mesh, "div");
          wire.style.background = color(link.quality);
          wire.style.gridRow = index + 1;
          const dest = add(mesh, "span", link.name);
          dest.style.gridRow = index + 1;
          dest.style.gridColumn = 3;
        }
      }
      const more = add(sub, "button", "Sensor öffnen");
      more.onclick = () =>
        this.dispatchEvent(
          new CustomEvent("hass-more-info", {
            bubbles: true,
            composed: true,
            detail: {
              entityId:
                this.config.nodes?.[r.node_id] ||
                "sensor.matter_link_" + r.node_id,
            },
          }),
        );
      for (const link of r.links || []) {
        let line = add(sub, "div", null, "line");
        add(line, "b").style.background = color(link.quality);
        add(
          line,
          "span",
          "↔ " +
            link.name +
            " · " +
            (["Kein Link", "Schwach", "Mittel", "Stark"][link.quality] ||
              "Unbekannt") +
            (link.rssi == null ? "" : " · " + link.rssi + " dBm"),
        );
      }
    }
    count.textContent =
      section.children.length +
      " von " +
      a.total +
      " Geräten · " +
      (a.borders ?? "–") +
      " Border Router";
    if (input) {
      search.focus({ preventScroll: true });
      search.setSelectionRange(pos, pos);
    }
    if (!section.children.length)
      add(section, "small", "Keine passenden Geräte");
    section.scrollTop = old;
  }
}
if (!customElements.get("matter-network-monitor"))
  customElements.define("matter-network-monitor", MatterMonitorCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "matter-network-monitor"))
  window.customCards.push({
    type: "matter-network-monitor",
    name: "Matter Network Monitor",
    description: "Geräte nach Raum, Signal und Erreichbarkeit durchsuchen.",
  });
