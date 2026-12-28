// Run with node --test tests/graph.cjs
const assert = require("node:assert/strict");
const test = require("node:test");
global.HTMLElement = class {};
global.window = {};
global.customElements = { get:()=>null, define:(_,c)=>global.Card=c };
require("../custom_components/matter_network_monitor/card.js");
const card = Object.create(Card.prototype);
const rows = Array.from({length:39}, (_,i)=>({
  node_id:String(i), name:"Test", area:i===38?null:"Room "+(i%8),
  floor:i===36?"Upper":"Ground", online:i!==12, role:i===0?"router":"end_device",
  peer_id:i===1?"0":null,peer_reported:i===1,
  links:i===0?[{node_id:"1"},{node_id:null}]:[{node_id:"0"}]
}));
test("Stable room bubbles on phone and tablet",()=>{
  for (const portrait of [true,false]) {
    const {groups,nodes,edges}=card.graphLayout(rows,portrait);
    assert.equal(groups.length,10);
    assert.equal(nodes.size,39);
    assert.equal(edges.length,37);
    assert.equal(edges.filter(e=>e.reported).length,1);
    assert.equal(nodes.get("12").links.length,0);
    assert.equal(nodes.get("38").room.name,"Ohne Raum");
    for (const g of groups) {
      for (const other of groups)
        if (g!==other) assert.ok(Math.hypot(g.x-other.x,g.y-other.y)>=g.radius+other.radius);
      for (const n of g.members) {
        assert.ok(Math.hypot(n.x-g.x,n.y-g.y)<g.radius-17);
        for (const m of g.members)
          if (n!==m) assert.ok(Math.hypot(n.x-m.x,n.y-m.y)>36);
      }
    }
  }
});
test("Missing IDs do not merge identically named devices",()=>{
  const data=rows.slice(0,2).map(r=>({...r,links:[{name:"Test",node_id:null}]}));
  assert.equal(card.graphLayout(data).edges.length,0);
});
