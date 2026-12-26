// Wayline | Armor, Season 3
// The controller keeps grid coordinates in tiles. Only the observation and
// order boundaries use the engine's Q16 fixed-point format.
globalThis.controller = (function () {
  const F = 65536, rad = Math.PI / 2048;
  const norm = a => ((a + 6144) & 4095) - 2048;
  const angle = (x,y) => Math.round(Math.atan2(y,x) / rad);
  const clip = n => Math.max(-1, Math.min(1,n));
  const len = (x,y) => Math.sqrt(x*x+y*y);
  let w, h, tiles, travel, sites, slots, spec, enemyBase, last;
  const index = (x,y) => Math.floor(y)*w + Math.floor(x);

  // A reverse shortest-path field for each capture site. Integer edge costs
  // let us use an array of buckets instead of sorting a long frontier.
  function field(goal) {
    const size = w*h, dist = new Int32Array(size), next = new Int32Array(size);
    const queue = [[goal]], dirs = [1,-1,w,-w];
    dist.fill(1e7);
    dist[goal] = 0;
    next[goal] = goal;
    for (let i=0; i<queue.length; i++) {
      const bucket = queue[i];
      if (!bucket) continue;
      for (let p=0; p<bucket.length; p++) {
        const c = bucket[p];
        if (i!==dist[c]) continue;
        const col = c%w;
        for (let j=0; j<4; j++) {
          if ((!col && j===1) || (col===w-1 && j===0)) continue;
          const n = c+dirs[j], cost = travel[n];
          if (!cost || dist[n]<=i+cost) continue;
          const d = i+cost;
          dist[n] = d;
          next[n] = c;
          (queue[d] || (queue[d]=[])).push(n);
        }
      }
      queue[i] = null;
    }
    return {dist,next};
  }

  function clear(x,y,tx,ty) {
    const dx=tx-x, dy=ty-y, steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*3);
    for (let i=1; i<=steps; i++)
      if (!travel[index(x+dx*i/steps,y+dy*i/steps)]) return false;
    return true;
  }

  function waypoint(x,y,goal,ox,oy) {
    const targetX=goal.x+ox, targetY=goal.y+oy;
    if (len(goal.x-x,goal.y-y)<10 && clear(x,y,targetX,targetY)) return [targetX,targetY];
    let n=index(x,y), best=[goal.x,goal.y];
    for (let j=0; j<11 && goal.dist[n]>0; j++) {
      const m=goal.next[n], cx=m%w+0.5, cy=(m/w|0)+0.5;
      if (j>0 && !clear(x,y,cx,cy)) break;
      best=[cx,cy];
      n=m;
    }
    return best;
  }

  function hello(data) {
    const map=data.map;
    w=map.width; h=map.height; tiles=map.terrain;
    spec=data.rules.units;
    enemyBase=map.spawns[1-data.side];
    last={}; slots={};
    travel=new Uint8Array(w*h);
    for (let c=0; c<travel.length; c++) {
      const speed=data.rules.terrainSpeed[tiles[c]];
      travel[c]=speed>0 ? Math.round(5*F/speed) : 0;
    }
    const base=map.spawns[data.side], home=index(base[0],base[1]);
    sites=data.objectives.map((p,i)=>{
      const x=p.x/F, y=p.y/F;
      const f=field(index(x,y));
      return {x,y,r:p.radius/F,i,weight:p.weight,dist:f.dist,next:f.next,home:f.dist[home]};
    }).sort((a,b)=>b.weight-a.weight || a.home-b.home);
    const across=angle(enemyBase[0]-base[0],enemyBase[1]-base[1])*rad;
    const lateral=u=>(u.y/F-base[1])*Math.cos(across)-(u.x/F-base[0])*Math.sin(across);
    const order=data.units.slice().sort((a,b)=>lateral(a)-lateral(b));
    const flank=sites[1], center=sites[0];
    const nearLeft=(flank.y-center.y)*Math.cos(across)-(flank.x-center.x)*Math.sin(across)<0;
    const wing=nearLeft ? order.shift() : order.pop();
    order.push(wing);
    order.forEach((u,i)=>{
      const side=i===0 ? -1 : 1;
      slots[u.id]={wing:i===2, ox:-Math.cos(across)*2.4-side*Math.sin(across)*2.45,
        oy:-Math.sin(across)*2.4+side*Math.cos(across)*2.45, blocked:0,back:0,side};
    });
  }

  // Test the segment to the predicted impact point, including friendly
  // hulls. A spotter may see a contact through a gap that a teammate cannot.
  function lane(u,x,y,tx,ty,team) {
    const dx=tx-x, dy=ty-y, dd=dx*dx+dy*dy;
    if (dd<0.1) return false;
    for (const a of team) {
      if (a.id===u.id) continue;
      const rx=a.x/F-x, ry=a.y/F-y, t=(rx*dx+ry*dy)/dd;
      if (t>0 && t<1 && len(rx-t*dx,ry-t*dy)<0.88) return false;
    }
    const steps=Math.ceil(2.5*Math.max(Math.abs(dx),Math.abs(dy)));
    let prev=-1, trees=0;
    for (let i=1; i<=steps; i++) {
      const c=index(x+i*dx/steps,y+i*dy/steps);
      if (prev===c) continue;
      prev=c;
      if (tiles[c]===6 || tiles[c]===8 || (tiles[c]===1 && ++trees>=4)) return false;
    }
    return true;
  }

  function select(u,x,y,enemies,team) {
    const gun=spec[u.kind].gun;
    let best=null, top=-Infinity;
    for (const e of enemies) {
      if (e.kind==='drone' && !gun.antiAir) continue;
      const dx=e.x/F-x, dy=e.y/F-y, d=len(dx,dy);
      if (d>gun.maxRange/F+3) continue;
      const flight=Math.max(1,Math.ceil((d-0.7)*F/gun.shellSpeed));
      const old=last[e.id], tracked=old && old.fresh;
      const vx=tracked ? (e.x-old.x)/F : e.speed*Math.cos(e.heading*rad)/F;
      const vy=tracked ? (e.y-old.y)/F : e.speed*Math.sin(e.heading*rad)/F;
      const tx=e.x/F+vx*flight, ty=e.y/F+vy*flight;
      const open=lane(u,x,y,tx,ty,team);
      const priority=(open?45:0)+(e.kind==='mbt'?8:0)+(1-e.hpFrac/F)*25-d*0.65;
      if (priority>top) {
        top=priority;
        best={tx,ty,d,open:open && d<=gun.maxRange/F,
          point:[Math.round(tx*F),Math.round(ty*F)]};
      }
    }
    return best;
  }

  function tick(o) {
    const team=o.units.filter(u=>u.alive), commands=[];
    const center=sites[0], flank=sites[1], mid=o.objectives[center.i];
    const lead=o.score[o.side]-o.score[1-o.side];
    for (const u of team) {
      const x=u.x/F, y=u.y/F, s=slots[u.id];
      const reinforce=team.length===1 || (o.tick>700 && mid.owner===1-o.side && lead<0);
      const goal=s.wing && !reinforce ? flank : center;
      const distance=len(x-goal.x,y-goal.y);
      const inside=distance<goal.r-0.65;
      const enemy=select(u,x,y,o.contacts,team);
      const order={id:u.id};
      if (enemy) {
        order.aimAt=enemy.point;
        const turn=Math.abs(norm(angle(enemy.tx-x,enemy.ty-y)-u.turret));
        if (enemy.open && u.ammo!==0 && u.reload===0 && turn<spec[u.kind].turretRate+6 &&
            (Math.abs(u.speed)<0.062*F || enemy.d<9 || distance<goal.r+1.5))
          order.fire=enemy.point;
      } else {
        order.aimAt=distance>12 ? [Math.round(goal.x*F),Math.round(goal.y*F)] :
          [Math.round(enemyBase[0]*F),Math.round(enemyBase[1]*F)];
      }
      if (o.canMove) {
        const hold=inside || (enemy && enemy.open && u.reload<15 && u.ammo!==0);
        let yaw=0, throttle=0;
        if (hold) {
          yaw=enemy ? angle(enemy.tx-x,enemy.ty-y) : angle(enemyBase[0]-x,enemyBase[1]-y);
          s.blocked=0;
        } else {
          const off=!s.wing && travel[index(goal.x+s.ox,goal.y+s.oy)];
          const [tx,ty]=waypoint(x,y,goal,off?s.ox:0,off?s.oy:0);
          let dx=tx-x, dy=ty-y;
          for (const a of team) {
            if (a.id===u.id) continue;
            const rx=a.x/F-x, ry=a.y/F-y, d=len(rx,ry);
            if (d<3.4 && rx*dx+ry*dy>0) {
              const sign=rx*dy-ry*dx>=0 ? 1 : -1;
              const push=sign*(3.4-d)*0.38*len(dx,dy)/d;
              dx-=ry*push; dy+=rx*push;
            }
          }
          yaw=angle(dx,dy);
          const diff=Math.abs(norm(yaw-u.heading));
          throttle=diff>800 ? 0 : diff>360 ? 0.35 : 1;
          if (u.blocked) s.blocked++; else s.blocked=Math.max(0,s.blocked-1);
          if (s.blocked>12 && !s.back) {s.back=20;s.blocked=0;s.side*=-1;}
          if (s.back>0) {s.back--; throttle=-0.85; yaw+=s.side*350;}
        }
        const err=norm(yaw-u.heading);
        const steer=Math.abs(err)<5 ? 0 : clip(err/spec[u.kind].turnRate);
        order.steer=Math.round(F*steer);
        order.throttle=Math.round(F*throttle);
      }
      commands.push(order);
    }
    last={};
    for (const c of o.contacts) last[c.id]={x:c.x,y:c.y,fresh:true};
    return {units:commands};
  }
  return {draft(){return ['mbt','mbt','mbt'];},hello,tick};
})();
